import { env } from "@/lib/env.server";
import type { WhatsAppSendResult } from "./types";

/**
 * otpiq.com — one-time codes over WhatsApp.
 *
 * https://docs.otpiq.com/api-reference/messaging/post
 *
 * We make and check the code ourselves (otp.server); otpiq only delivers it,
 * in its own approved message. `provider: "whatsapp"` means WhatsApp only:
 * the screen tells the member to look in WhatsApp, so an SMS would be missed.
 *
 * Never returned or logged: the key, the code, or the provider's own text.
 */
export const OTPIQ_SEND_ENDPOINT = "https://api.otpiq.com/api/sms";
const OTPIQ_TIMEOUT_MS = 15_000;

const SEND_FAILED = "تعذر إرسال رمز التحقق عبر واتساب حالياً.";

function apiKey(): string {
  return (env("OTPIQ_API_KEY") ?? "").trim();
}

export function otpiqConfigured(): boolean {
  return apiKey().length > 0;
}

export async function sendOtpiqCode(phone: string, code: string): Promise<WhatsAppSendResult> {
  const key = apiKey();
  if (!key) return { success: false, errorCode: "OTPIQ_NOT_CONFIGURED", error: SEND_FAILED };

  // Digits only, country code first: 9647701234567.
  const phoneNumber = phone.replace(/\D/g, "");
  if (!/^[0-9]{10,15}$/.test(phoneNumber)) {
    return { success: false, errorCode: "INVALID_PHONE", error: "رقم الهاتف غير صالح" };
  }

  let response: Response;
  try {
    response = await fetch(OTPIQ_SEND_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        phoneNumber,
        smsType: "verification",
        verificationCode: code,
        provider: "whatsapp",
      }),
      signal: AbortSignal.timeout(OTPIQ_TIMEOUT_MS),
    });
  } catch {
    return { success: false, errorCode: "OTPIQ_UNREACHABLE", error: SEND_FAILED };
  }

  const answer = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const status = response.status;
  if (response.ok) {
    return {
      success: true,
      status,
      ...(typeof answer["smsId"] === "string" ? { messageId: answer["smsId"] } : {}),
    };
  }

  // Each of these needs something different from the owner, so each is named.
  const refused = (errorCode: string, error = SEND_FAILED): WhatsAppSendResult => ({
    success: false,
    status,
    errorCode,
    error,
  });
  if (status === 401 || status === 403) return refused("OTPIQ_AUTH_FAILED");
  if (status === 429) {
    return refused("OTPIQ_RATE_LIMITED", "طلبت رموزاً كثيرة لهذا الرقم. انتظر بضع دقائق ثم حاول.");
  }
  if ("requiredCredit" in answer) return refused("OTPIQ_NO_CREDIT");
  if ("spendingThreshold" in answer) return refused("OTPIQ_SPENDING_LIMIT");
  if (/trial mode/i.test(String(answer["error"] ?? ""))) return refused("OTPIQ_TRIAL_MODE");
  return refused("OTPIQ_SEND_FAILED");
}
