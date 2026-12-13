/**
 * «نسيت كلمة المرور» by a code sent to the account's email.
 *
 * A member who signed up with an email and a password had no way back in
 * without a phone or a membership number. This is the third way, with the same
 * rules as the phone code: six digits kept only as a hash, five minutes, one
 * minute between sends, five tries, used once.
 *
 * Asked for an address, the answer never says whether an account has it. The
 * send answer is the same sentence either way and the email goes out after the
 * response (`sendAfterResponse`), so the time it takes says nothing either;
 * every send limit counts the address whether or not it is registered; and a
 * refused code is refused with one sentence, whatever the reason.
 *
 * Off while `emailConfigured()` is false: the screen asks
 * `GET /api/otp?capabilities=1` and hides the option, and a send is refused.
 */
import { getGlobalStartContext } from "@tanstack/react-start";

import { findUserByEmail, setUserPassword, updateUser } from "@/lib/db.server";
import { json } from "@/lib/http.server";
import { checkEmailResetCode, issueEmailResetCode, OTP_RESEND_MS, OTP_TTL_MS } from "@/lib/otp.server";
import { isPlaceholderEmail } from "@/lib/phone";
import { consumeRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import { establishSession, toPublicUser } from "@/lib/session.server";
import {
  emailConfigured,
  escapeEmailHtml,
  isDeliverableEmail,
  sendEmail,
} from "@/services/email/resend";

/** The one answer to a send, registered address or not. */
export const EMAIL_RESET_NOTICE = "إذا كان البريد مسجلاً سيصلك رمز";

/** The one answer to any refused code — see `checkEmailResetCode` for why only one. */
export const EMAIL_CODE_REFUSED = "الرمز غير صحيح أو انتهت صلاحيته. اطلب رمزاً جديداً إن لزم.";

export const EMAIL_RESET_OFF = "الاستعادة عبر البريد الإلكتروني غير متاحة حالياً.";

export function emailResetAvailable(): boolean {
  return emailConfigured();
}

/** The email itself: Arabic, right to left, the code large, nothing else to read. */
export function passwordResetEmail(code: string): { subject: string; text: string; html: string } {
  const minutes = Math.round(OTP_TTL_MS / 60_000);
  const subject = `رمز استعادة كلمة المرور في بنانا: ${code}`;
  const text = [
    "مرحباً،",
    "",
    "رمز استعادة كلمة المرور في بنانا:",
    "",
    code,
    "",
    `الرمز صالح لمدة ${minutes} دقائق.`,
    "إذا لم تطلب هذا الرمز فتجاهل هذه الرسالة؛ كلمة مرورك لن تتغير.",
    "",
    "بنانا",
  ].join("\n");
  const safe = escapeEmailHtml(code);
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<body style="margin:0;padding:24px;background:#faf6ec;font-family:Tahoma,Arial,sans-serif;color:#2b2416;">
<div dir="rtl" style="max-width:420px;margin:0 auto;background:#ffffff;border-radius:20px;padding:28px;text-align:right;">
<p style="margin:0 0 8px;font-size:18px;font-weight:bold;">بنانا</p>
<p style="margin:0 0 16px;font-size:15px;">رمز استعادة كلمة المرور:</p>
<p dir="ltr" style="margin:0 0 16px;text-align:center;font-size:36px;font-weight:bold;letter-spacing:8px;font-family:Consolas,'Courier New',monospace;">${safe}</p>
<p style="margin:0 0 8px;font-size:14px;">الرمز صالح لمدة ${minutes} دقائق.</p>
<p style="margin:0;font-size:13px;color:#6b6152;">إذا لم تطلب هذا الرمز فتجاهل هذه الرسالة؛ كلمة مرورك لن تتغير.</p>
</div>
</body>
</html>`;
  return { subject, text, html };
}

/**
 * Run `work` after the answer has gone, kept alive by the Worker's `waitUntil`.
 *
 * The same reach into the request context as `keepAlive` in
 * page-seed-store.server.ts, kept here rather than imported so a password
 * reset does not load the page-seed module. Outside a Worker (tests, local
 * Node) it is an ordinary promise.
 */
function sendAfterResponse(work: Promise<unknown>): void {
  const settled = work.catch(() => undefined);
  try {
    const context = getGlobalStartContext() as
      | { ctx?: { waitUntil?: (promise: Promise<unknown>) => void } }
      | undefined;
    context?.ctx?.waitUntil?.(settled);
  } catch {
    // No request context: nothing to extend.
  }
}

/**
 * What one address and one network may ask for, counted before the account is
 * looked up so a registered address and an unknown one spend the same.
 *
 * The cooldown lives here, not only in the stored code: a stored code exists
 * only for a registered address, so «wait 60 seconds» from it would answer the
 * question this route is built not to answer.
 */
async function emailSendAllowance(request: Request, email: string): Promise<Response | undefined> {
  const HOUR = 60 * 60;
  for (const take of [
    () => consumeRateLimit(request, "otp-email-address", 20, HOUR),
    () =>
      consumeRateLimit(request, "otp-email-cooldown", 1, Math.ceil(OTP_RESEND_MS / 1000), email, {
        anyAddress: true,
      }),
    () => consumeRateLimit(request, "otp-email-hour", 5, HOUR, email, { anyAddress: true }),
    () => consumeRateLimit(request, "otp-email-day", 10, 24 * HOUR, email, { anyAddress: true }),
  ]) {
    const result = await take();
    if (!result.allowed) return rateLimitResponse(result.retryAfter);
  }
  return undefined;
}

/**
 * How many codes one address and one network may try. A code allows five
 * tries; this bounds the guessing across the codes an hour of sends can ask
 * for. Counted before the account is looked up, like the send limits, so an
 * unknown address runs out at the same point as a registered one.
 */
async function emailVerifyAllowance(request: Request, email: string): Promise<Response | undefined> {
  const HOUR = 60 * 60;
  for (const take of [
    () => consumeRateLimit(request, "otp-email-verify-address", 30, HOUR),
    () => consumeRateLimit(request, "otp-email-verify", 20, HOUR, email, { anyAddress: true }),
  ]) {
    const result = await take();
    if (!result.allowed) return rateLimitResponse(result.retryAfter);
  }
  return undefined;
}

async function deliverResetCode(to: string, code: string, codeId: string): Promise<boolean> {
  const message = passwordResetEmail(code);
  // Keyed by the stored code, so a retried send cannot email the member twice.
  const result = await sendEmail({ to, ...message, idempotencyKey: `password-reset-${codeId}` });
  // Neither the address nor the code is logged — only that this one failed.
  if (!result.success) console.warn("[otp:email] reset code not delivered", { errorCode: result.errorCode });
  return result.success;
}

export interface EmailResetBody {
  action?: string;
  purpose?: string;
  email?: string;
  code?: string;
  password?: string;
}

/** `POST /api/otp` with `channel: "email"`. */
export async function handleEmailReset(request: Request, data: EmailResetBody): Promise<Response> {
  if (data.purpose !== "reset") {
    return json({ error: "البريد الإلكتروني يُستخدم هنا لاستعادة كلمة المرور فقط" }, { status: 400 });
  }
  const email = String(data.email ?? "").trim().toLowerCase();
  // Our own phone/code placeholders are never written to, whatever is typed.
  if (!isDeliverableEmail(email) || isPlaceholderEmail(email)) {
    return json({ error: "أدخل بريداً إلكترونياً صحيحاً" }, { status: 400 });
  }

  if (data.action === "send") {
    if (!emailConfigured()) {
      return json(
        { error: EMAIL_RESET_OFF, hint: "استخدم رقم الهاتف أو رقم العضوية لاستعادة الحساب." },
        { status: 503 },
      );
    }
    const refused = await emailSendAllowance(request, email);
    if (refused) return refused;

    const account = await findUserByEmail(email);
    if (account && !account.isService) {
      sendAfterResponse(
        issueEmailResetCode(account.id, (code, codeId) => deliverResetCode(email, code, codeId)),
      );
    }
    return json({
      sent: true,
      // Neutral by design: the screen must not claim a message went out.
      delivered: false,
      email,
      notice: EMAIL_RESET_NOTICE,
      retryAfter: Math.ceil(OTP_RESEND_MS / 1000),
      expiresAt: new Date(Date.now() + OTP_TTL_MS).toISOString(),
    });
  }

  const code = String(data.code ?? "").replace(/\D/g, "");
  if (code.length !== 6) return json({ error: "الرمز يجب أن يكون ٦ أرقام" }, { status: 400 });

  // Checked before the code is spent: a password that is too short must not
  // cost the member the code they just typed.
  const password = data.password === undefined ? undefined : String(data.password);
  if (password !== undefined && (password.length < 8 || password.length > 128)) {
    return json({ error: "كلمة المرور يجب أن تكون من ٨ إلى ١٢٨ حرفاً" }, { status: 400 });
  }

  const refused = await emailVerifyAllowance(request, email);
  if (refused) return refused;

  const account = await findUserByEmail(email);
  const accepted =
    account && !account.isService
      ? await checkEmailResetCode(account.id, code, { consume: password !== undefined })
      : false;
  if (!account || !accepted) return json({ error: EMAIL_CODE_REFUSED }, { status: 400 });

  // The code alone only opens the «new password» step; it is spent below.
  if (password === undefined) return json({ verified: true });

  await setUserPassword(account.id, password);
  // The code reached this inbox, which is what confirming an email means.
  const updated =
    (account.emailVerifiedAt
      ? undefined
      : await updateUser(account.id, (user) => ({
          ...user,
          emailVerifiedAt: user.emailVerifiedAt || new Date().toISOString(),
        }))) ??
    (await findUserByEmail(email)) ??
    account;
  /*
    Every other session was signed over the old password hash, so writing the
    new one has already signed out every other device. The member's linked
    channels hear about it, in case the reset was not theirs.
  */
  sendAfterResponse(
    import("@/lib/password-notice.server").then(({ sendPasswordChangedNotice }) =>
      sendPasswordChangedNotice(account.id, { kind: "reset" }),
    ),
  );
  return json(
    { user: toPublicUser(updated) },
    { headers: { "set-cookie": await establishSession(updated.id, request) } },
  );
}
