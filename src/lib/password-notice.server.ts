import { findUserById } from "./db.server";
import { consumeRateLimit, refundRateLimit } from "./rate-limit.server";
import { getUserTelegramChatId } from "./telegram-notifications.server";
import { escapeHtml, sendTelegramMessage, telegramPublicOrigin } from "./telegram.server";
import {
  emailConfigured,
  escapeEmailHtml,
  isDeliverableEmail,
  sendEmail,
} from "@/services/email/resend";

/**
 * «Your password changed» — told on every channel the member has, after the
 * fact, so a change they did not make is noticed by the person it locks out.
 *
 * Called by the settings screen after a change or a first password, and by the
 * password reset when it sets one. Three rules:
 *
 * - Never the password, nor anything derived from it a reader could use. The
 *   message says *that* it changed, *when*, and what to do if it was not them.
 * - Not subject to the member's notification switches: those choose which shop
 *   news reaches them, and a security notice is not shop news. A member who
 *   turned off «messages» must still hear that their account changed hands.
 * - Never throws. The change already happened; a Telegram or Resend outage is
 *   logged and reported back, not turned into a failed password change.
 *
 * Email goes to any deliverable address on the account, verified or not: an
 * address somebody typed at sign-up without proving it is exactly the one whose
 * real owner most needs to hear that a password was set on it. That same fact
 * makes the email a way to send mail from us to a stranger, so it is built so
 * nobody can use it for that:
 *
 * - The email is a fixed template. Nothing the account holder typed — not the
 *   name, not anything else — appears in the subject or the body. (Telegram may
 *   say more: that chat is the member's own.)
 * - To an address the account never proved, at most EMAIL_DAILY_CAP a day,
 *   counted per account and address, and only for emails that actually went.
 *   An account whose address is verified is always told: its own changes are
 *   the only ones that count against it, and its owner proved the inbox.
 *
 * The cap is per account, not per address, on purpose: keyed on the address
 * alone, a stranger's accounts carrying the same address could use it up and
 * silence the real member's notice. (Sign-up keeps an email to one account, so
 * per account and address is in practice per address too.)
 */
const EMAIL_DAILY_CAP = 3;
const EMAIL_CAP_SCOPE = "password-notice-email";
const DAY_SECONDS = 24 * 60 * 60;

/*
  The limiter is keyed on account and recipient alone (`anyAddress`), so it
  never reads the request's network address; it still takes a Request, and this
  notice runs after the reply with none of its own. A fixed stand-in keeps the
  signature.
*/
const NO_REQUEST = new Request("https://banan.to/");

export type PasswordNoticeKind = "changed" | "created" | "reset";

export interface PasswordNoticeResult {
  telegram: boolean;
  email: boolean;
}

const HEADLINE: Record<PasswordNoticeKind, string> = {
  changed: "تم تغيير كلمة مرور حسابك",
  created: "تمت إضافة كلمة مرور إلى حسابك",
  reset: "تمت إعادة تعيين كلمة مرور حسابك",
};

/** Baghdad wall-clock time, written the same way on every server. */
function baghdadTime(date: Date): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Baghdad",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  }
}

/**
 * Resend sends one email per key per day. The key names this change — the
 * account and a digest of the stored hash it produced — so a retried call does
 * not email twice, while a second real change the same day still does. The
 * stored hash is salted and one-way already; only 16 hex characters of a
 * digest of it leave the server, which tells nobody anything.
 */
async function changeKey(kind: PasswordNoticeKind, userId: string, passwordHash: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`password-notice:${passwordHash}`),
  );
  const hex = Array.from(new Uint8Array(digest).slice(0, 8))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `password-${kind}-${userId}-${hex}`;
}

export async function sendPasswordChangedNotice(
  userId: string,
  options: { kind?: PasswordNoticeKind; at?: Date } = {},
): Promise<PasswordNoticeResult> {
  const result: PasswordNoticeResult = { telegram: false, email: false };
  const kind = options.kind ?? "changed";
  const when = baghdadTime(options.at ?? new Date());
  const headline = HEADLINE[kind];
  const settingsUrl = `${telegramPublicOrigin()}/profile`;

  let user: Awaited<ReturnType<typeof findUserById>>;
  try {
    user = await findUserById(userId);
  } catch (error) {
    console.warn("[password-notice] user lookup failed", (error as Error)?.message);
    return result;
  }
  if (!user) return result;

  const notYou =
    "إذا لم تكن أنت: افتح صفحة تسجيل الدخول واختر «نسيت كلمة المرور» لتعيين كلمة جديدة، ثم تواصل معنا فوراً.";

  try {
    const chatId = await getUserTelegramChatId(user.id);
    if (chatId) {
      const text =
        `🔐 <b>${escapeHtml(headline)}</b>\n\n` +
        `الوقت: ${escapeHtml(when)} (بتوقيت بغداد)\n\n` +
        `إذا كنت أنت، فلا داعي لأي إجراء.\n` +
        escapeHtml(notYou);
      const sent = await sendTelegramMessage(chatId, text, {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "⚙️ إعدادات الحساب", url: settingsUrl }]] },
      });
      result.telegram = Boolean(sent?.ok);
    }
  } catch (error) {
    console.warn("[password-notice] telegram failed", (error as Error)?.message);
  }

  try {
    const deliverable = emailConfigured() && isDeliverableEmail(user.email);
    const verified = Boolean(user.emailVerifiedAt);
    const capKey = `${user.id}:${user.email.trim().toLowerCase()}`;
    /*
      Charged before the send, so two notices at once cannot both slip under
      the cap, and given back if the send fails: only emails that went count.
    */
    const withinCap =
      deliverable &&
      (verified ||
        (
          await consumeRateLimit(
            NO_REQUEST,
            EMAIL_CAP_SCOPE,
            EMAIL_DAILY_CAP,
            DAY_SECONDS,
            capKey,
            { anyAddress: true },
          )
        ).allowed);
    if (deliverable && !withinCap) {
      console.warn("[password-notice] email skipped: daily cap for an unverified address");
    }
    if (withinCap) {
      const greeting = "مرحباً،";
      const text = [
        greeting,
        "",
        `${headline} في بنانا ستور.`,
        `الوقت: ${when} (بتوقيت بغداد)`,
        "",
        "إذا كنت أنت، فلا داعي لأي إجراء.",
        notYou,
        "",
        settingsUrl,
      ].join("\n");
      const html =
        `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;line-height:1.7">` +
        `<p>${escapeEmailHtml(greeting)}</p>` +
        `<p><strong>${escapeEmailHtml(headline)} في بنانا ستور.</strong><br>` +
        `الوقت: ${escapeEmailHtml(when)} (بتوقيت بغداد)</p>` +
        `<p>إذا كنت أنت، فلا داعي لأي إجراء.<br>${escapeEmailHtml(notYou)}</p>` +
        `<p><a href="${escapeEmailHtml(settingsUrl)}">إعدادات الحساب</a></p>` +
        `</div>`;
      const sent = await sendEmail({
        to: user.email,
        subject: `${headline} — بنانا ستور`,
        text,
        html,
        idempotencyKey: await changeKey(kind, user.id, user.passwordHash || ""),
      });
      result.email = sent.success;
      if (!sent.success && !verified) {
        await refundRateLimit(NO_REQUEST, EMAIL_CAP_SCOPE, capKey, { anyAddress: true });
      }
    }
  } catch (error) {
    console.warn("[password-notice] email failed", (error as Error)?.message);
  }

  return result;
}
