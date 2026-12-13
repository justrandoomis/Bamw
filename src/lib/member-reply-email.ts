/**
 * The email a member gets when support replies, and how their address is shown back to them.
 *
 * Pure, so the copy and the escaping can be tested without a mail server.
 *
 * What it carries is the same one line Telegram gets — `memberMessagePreview`
 * — and never the message itself when that is a delivered account or a code:
 * an inbox is forwarded, searched and synced to devices the member does not
 * think of as the shop. The button sends them to the chat to read it.
 */
import { escapeEmailHtml } from "@/services/email/resend";

export interface SupportReplyEmailInput {
  /** The member's display name; a greeting without one is still a greeting. */
  name?: string | undefined;
  /** `memberMessagePreview` of the reply. */
  preview: string;
  /** Absolute URL of the conversation. */
  chatUrl: string;
  /** Absolute URL of the notification settings, so every email says how to stop them. */
  settingsUrl: string;
}

export interface SupportReplyEmail {
  subject: string;
  text: string;
  html: string;
}

export const SUPPORT_REPLY_EMAIL_SUBJECT = "رد جديد من الدعم — بنانتو";

export function supportReplyEmail(input: SupportReplyEmailInput): SupportReplyEmail {
  const name = (input.name ?? "").trim().slice(0, 60);
  const greeting = name ? `مرحباً ${name}،` : "مرحباً،";
  const preview = input.preview.trim().slice(0, 500) || "وصلتك رسالة جديدة.";

  const text = [
    greeting,
    "",
    "رد جديد من الدعم:",
    preview,
    "",
    `افتح المحادثة: ${input.chatUrl}`,
    "",
    "—",
    `وصلك هذا البريد لأنك راسلت دعم بنانتو. لإيقافه: ${input.settingsUrl}`,
  ].join("\n");

  /*
    Inline styles and a single table: the HTML mail clients agree on. `dir`
    is on the outer element and repeated on the cell, because some clients
    strip it from <body>.
  */
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<body style="margin:0;padding:0;background:#f6f1e7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="rtl" style="background:#f6f1e7;padding:24px 12px;font-family:Tahoma,Arial,sans-serif;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="rtl" style="max-width:480px;background:#ffffff;border-radius:18px;padding:24px;text-align:right;color:#3b2a24;">
<tr><td dir="rtl" style="font-size:15px;line-height:1.7;">
<p style="margin:0 0 12px;">${escapeEmailHtml(greeting)}</p>
<p style="margin:0 0 6px;font-size:18px;font-weight:bold;">رد جديد من الدعم</p>
<p style="margin:0 0 20px;padding:12px 14px;background:#f6f1e7;border-radius:12px;">${escapeEmailHtml(preview)}</p>
<p style="margin:0 0 24px;text-align:center;"><a href="${escapeEmailHtml(input.chatUrl)}" style="display:inline-block;background:#d5a840;color:#3b2a24;text-decoration:none;font-weight:bold;padding:12px 28px;border-radius:999px;">فتح المحادثة</a></p>
<p style="margin:0;font-size:12px;color:#8a7a70;">وصلك هذا البريد لأنك راسلت دعم بنانتو. <a href="${escapeEmailHtml(input.settingsUrl)}" style="color:#8a7a70;">إيقاف رسائل البريد</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject: SUPPORT_REPLY_EMAIL_SUBJECT, text, html };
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
