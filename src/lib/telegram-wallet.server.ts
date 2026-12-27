import { telegramMiniAppDeepLink, telegramPublicOrigin } from "./telegram.server";

/** A Mini App deep link carries a signed launch in both groups and private chats. */
export function buildRechargeReviewKeyboard(
  requestId: string,
  hasEshopCode = false,
  expectedIqd?: number,
) {
  const review = {
    text: hasEshopCode ? "📋 نسخ الكود في التطبيق" : "🔍 مراجعة في التطبيق",
    url: telegramMiniAppDeepLink(`wallet_${requestId}`),
  };
  const quote = expectedIqd == null ? "" : `:${expectedIqd}`;
  return {
    inline_keyboard: [
      hasEshopCode
        ? [{ text: "🎟 عرض كود eShop", callback_data: `rq:code:${requestId}` }, review]
        : [review],
      [
        { text: "✅ موافقة فورية", callback_data: `rq:ok:${requestId}${quote}` },
        { text: "❌ رفض", callback_data: `rq:no:${requestId}` },
      ],
      [{ text: "🌐 فتح لوحة الإدارة", url: `${telegramPublicOrigin()}/admin` }],
    ],
  };
}
