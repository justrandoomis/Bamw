import { findUserById } from "./db.server";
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
 * real owner most needs to hear that a password was set on it.
 */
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
    if (emailConfigured() && isDeliverableEmail(user.email)) {
      const name = (user.name || "").trim();
      const greeting = name ? `مرحباً ${name}،` : "مرحباً،";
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
    }
  } catch (error) {
    console.warn("[password-notice] email failed", (error as Error)?.message);
  }

  return result;
}
