import { env } from "@/lib/env.server";

/**
 * Email out of the shop — one sender for every email we send.
 *
 * https://resend.com/docs/api-reference/emails/send-email
 *
 * Off until the owner sets both secrets on the Worker:
 *   RESEND_API_KEY — the Resend key
 *   EMAIL_FROM     — the sender, e.g. `بنانا <no-reply@banan.to>`; its domain must be
 *                    verified in Resend (DNS records on the banan.to zone).
 *
 * While either is missing `emailConfigured()` is false, and every caller must hide
 * or refuse the email path instead of pretending it sent something.
 *
 * Never returned or logged: the key, the recipient's address, or the message body.
 */
export const RESEND_SEND_ENDPOINT = "https://api.resend.com/emails";
const RESEND_TIMEOUT_MS = 15_000;

export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain text is required: it is what most phones show in the preview. */
  text: string;
  html?: string;
  /**
   * Same key twice within 24 h is sent once (Resend's own dedupe). Derive it from
   * the thing being emailed about, never from the clock.
   */
  idempotencyKey?: string;
}

export interface EmailSendResult {
  success: boolean;
  status?: number;
  errorCode?: string;
  messageId?: string;
}

function apiKey(): string {
  return (env("RESEND_API_KEY") ?? "").trim();
}

function sender(): string {
  return (env("EMAIL_FROM") ?? "").trim();
}

export function emailConfigured(): boolean {
  return apiKey().length > 0 && sender().length > 0;
}

/** A real, deliverable address — not one of our phone/code placeholders. */
export function isDeliverableEmail(email: string | null | undefined): email is string {
  const value = String(email ?? "").trim().toLowerCase();
  if (!value || value.length > 254) return false;
  if (value.endsWith(".banana.local")) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

export async function sendEmail(message: EmailMessage): Promise<EmailSendResult> {
  if (!emailConfigured()) return { success: false, errorCode: "EMAIL_NOT_CONFIGURED" };
  if (!isDeliverableEmail(message.to)) return { success: false, errorCode: "INVALID_EMAIL" };

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey()}`,
    "Content-Type": "application/json",
  };
  if (message.idempotencyKey) headers["Idempotency-Key"] = message.idempotencyKey.slice(0, 256);

  let response: Response;
  try {
    response = await fetch(RESEND_SEND_ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: sender(),
        to: [message.to.trim()],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
  } catch {
    return { success: false, errorCode: "EMAIL_UNREACHABLE" };
  }

  const answer = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (response.ok) {
    return {
      success: true,
      status: response.status,
      ...(typeof answer["id"] === "string" ? { messageId: answer["id"] } : {}),
    };
  }
  const errorCode =
    response.status === 401 || response.status === 403
      ? "EMAIL_KEY_REFUSED"
      : response.status === 422
        ? "EMAIL_REJECTED"
        : response.status === 429
          ? "EMAIL_RATE_LIMITED"
          : "EMAIL_SEND_FAILED";
  console.warn("[email:send_failed]", { status: response.status, errorCode });
  return { success: false, status: response.status, errorCode };
}

/** Escape a value for the small HTML bodies we build by hand. */
export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
