/**
 * WhatsApp delivery.
 *
 * One-time codes go through otpiq (env.OTPIQ_API_KEY). Until that key is set
 * they keep going through WaSenderAPI (env.WASENDER_API_KEY), which also
 * carries every other WhatsApp message: otpiq is for codes only.
 */

import { getWaSenderProvider, maskPhoneForLog } from "@/services/whatsapp/wasender";
import { otpiqConfigured, sendOtpiqCode } from "@/services/whatsapp/otpiq";
import type { WhatsAppSendResult, WaSenderConfigStatus } from "@/services/whatsapp/types";

export { maskPhoneForLog };
export type { WhatsAppSendResult as WhatsappResult };

/**
 * The standard OTP verification message template in Arabic.
 */
export function otpMessage(code: string): string {
  return `رمز التحقق الخاص بك هو: ${code}

ينتهي الرمز خلال 5 دقائق.
لا تشارك هذا الرمز مع أي شخص.`;
}

/**
 * Sends a 6-digit OTP code to a phone number over WhatsApp.
 */
export async function sendWhatsappOtp(phone: string, code: string): Promise<WhatsAppSendResult> {
  if (otpiqConfigured()) return sendOtpiqCode(phone, code);
  const provider = getWaSenderProvider();
  const text = otpMessage(code);
  return provider.sendMessage(phone, text);
}

/**
 * Sends a general WhatsApp message via WaSenderAPI.
 */
export async function sendWhatsappMessage(
  phone: string,
  message: string,
): Promise<WhatsAppSendResult> {
  const provider = getWaSenderProvider();
  return provider.sendMessage(phone, message);
}

/**
 * Can a code be sent over WhatsApp, and by whom? Never exposes secret keys.
 */
export function getWhatsappConfigStatus(): WaSenderConfigStatus {
  if (otpiqConfigured()) {
    return { configured: true, sessionApiKeyPresent: true, provider: "otpiq" };
  }
  const provider = getWaSenderProvider();
  return provider.getConfigStatus();
}
