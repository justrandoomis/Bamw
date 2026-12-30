import { telegramMiniAppDeepLink, telegramPublicOrigin } from "./telegram.server";

/** A Mini App deep link carries a signed launch in both groups and private chats. */
export function buildRechargeReviewKeyboard(
  requestId: string,
  hasEshopCode = false,
  expectedIqd?: number,
) {
  const review = {
    text: hasEshopCode ? "مراجعة البطاقة" : "مراجعة الطلب",
    url: telegramMiniAppDeepLink(`wallet_${requestId}`),
    style: "primary",
  };
  const dashboard = {
    text: "إدارة المحفظة",
    url: `${telegramPublicOrigin()}/admin?tab=wallet_mgmt`,
  };

  // Never shorten a financial callback or strip its price lock to fit.
  // If a legacy id is too long, leave the authenticated review links usable.
  const quote = expectedIqd == null ? "" : `:${expectedIqd}`;
  const approve = `rq:ok:${requestId}${quote}`;
  const canAct =
    /^[A-Za-z0-9_-]+$/.test(requestId) &&
    approve.length <= 64 &&
    (!hasEshopCode || `rq:code:${requestId}`.length <= 64);

  return {
    inline_keyboard: [
      [review, dashboard],
      ...(canAct && hasEshopCode
        ? [[{ text: "عرض كود eShop لي فقط", callback_data: `rq:code:${requestId}` }]]
        : []),
      ...(canAct
        ? [
            [
              { text: "موافقة فورية", callback_data: approve, style: "success" },
              { text: "رفض الطلب", callback_data: `rq:no:${requestId}`, style: "danger" },
            ],
          ]
        : []),
    ],
  };
}
