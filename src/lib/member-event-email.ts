/**
 * The email an essential event sends, and how a member's address is shown back
 * to them.
 *
 * Pure, so the copy and the escaping can be tested without a mail server.
 *
 * Only the events `notification-routing.ts` marks `email: true` come here: a
 * delivery, a cancellation or refund, the guarantee, a top-up. Never a chat
 * message. The body is what the Telegram message says — an order code, an
 * amount, a way back — and never an account or a code: an inbox is forwarded,
 * searched and synced to devices the member does not think of as the shop.
 *
 * Nor anything the member typed, their name included. An address somebody
 * mistyped at sign-up is another person's inbox, and this must not be a way to
 * write to them.
 */
import { escapeEmailHtml } from "@/services/email/resend";

import type { NotificationCopy } from "./notification-copy";

export interface EventEmailInput {
  copy: NotificationCopy;
  /** The site's origin; the button and the settings link are built on it. */
  origin: string;
}

export interface EventEmail {
  subject: string;
  text: string;
  html: string;
}

export function memberEventEmail({ copy, origin }: EventEmailInput): EventEmail {
  const url = `${origin}${copy.path}`;
  const settingsUrl = `${origin}/profile`;
  const subject = copy.code ? `${copy.title} — ${copy.code}` : copy.title;
  const why =
    "نرسل البريد للأمور المهمة فقط: تسليم الطلب أو إلغاؤه، وشحن المحفظة. لا نرسله لرسائل المحادثة.";

  const text = [
    copy.title,
    ...(copy.code ? [`رقم الطلب: ${copy.code}`] : []),
    "",
    ...copy.lines,
    "",
    `${copy.button}: ${url}`,
    "",
    "—",
    why,
    `لإيقافه: ${settingsUrl}`,
  ].join("\n");

  /*
    Inline styles and tables: the HTML mail clients agree on. `dir` is on the
    outer element and repeated on the cells, because some clients strip it from
    <body>.
  */
  const codeRow = copy.code
    ? `<p style="margin:0 0 14px;font-size:13px;color:#8a7a70;">رقم الطلب <strong dir="ltr" style="color:#3b2a24;">${escapeEmailHtml(copy.code)}</strong></p>`
    : "";
  const lines = copy.lines
    .map((line) => `<p style="margin:0 0 8px;">${escapeEmailHtml(line)}</p>`)
    .join("");
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<body style="margin:0;padding:0;background:#f6f1e7;">
<div style="display:none;max-height:0;overflow:hidden;">${escapeEmailHtml(copy.lines[0] ?? copy.title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="rtl" style="background:#f6f1e7;padding:24px 12px;font-family:Tahoma,Arial,sans-serif;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="rtl" style="max-width:480px;background:#ffffff;border-radius:18px;padding:24px;text-align:right;color:#3b2a24;">
<tr><td dir="rtl" style="font-size:15px;line-height:1.7;">
<p style="margin:0 0 14px;font-size:13px;font-weight:bold;color:#b3872b;">بنانا ستور</p>
<p style="margin:0 0 4px;font-size:20px;line-height:1.4;font-weight:bold;">${escapeEmailHtml(copy.title)}</p>
${codeRow}${lines}
<p style="margin:20px 0 24px;text-align:center;"><a href="${escapeEmailHtml(url)}" style="display:inline-block;background:#d5a840;color:#3b2a24;text-decoration:none;font-weight:bold;padding:12px 28px;border-radius:999px;">${escapeEmailHtml(copy.button)}</a></p>
<p style="margin:0;font-size:12px;color:#8a7a70;">${escapeEmailHtml(why)} <a href="${escapeEmailHtml(settingsUrl)}" style="color:#8a7a70;">إيقاف رسائل البريد</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html };
}

/**
 * «m•••@example.com» — enough for a member to recognise their own address on
 * the settings screen, not enough to read it off over their shoulder.
 */
export function maskEmail(email: string): string {
  const value = email.trim();
  const at = value.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${value[0]}•••${value.slice(at)}`;
}
