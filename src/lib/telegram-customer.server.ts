import { isDigitalOrderKind } from "./delivery-kinds";
import { escapeHtml, telegramMiniAppDeepLink } from "./telegram.server";
import type { Order } from "./types";

const iqd = (amount: number) => `${amount.toLocaleString("en-US")} د.ع`;

export function customerOptions(
  button: string,
  url: string,
  code?: string,
  extra?: { text: string; url: string },
) {
  return {
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: {
      inline_keyboard: [
        [
          { text: button, url, style: "primary" },
          ...(code && code.length <= 256
            ? [{ text: "نسخ رقم الطلب", copy_text: { text: code } }]
            : []),
        ],
        ...(extra ? [[extra]] : []),
      ],
    },
  };
}

export function orderNumber(code: string) {
  return code ? `رقم الطلب  <code>${escapeHtml(code)}</code>` : "";
}

// Use only public labels from the purchase. Never forward arbitrary item metadata,
// a delivery address, the buyer's phone or an account from the order thread.
function label(value: unknown) {
  if (typeof value !== "string") return "";
  const text = value.replace(/\s+/g, " ").trim();
  const chars = Array.from(text);
  return escapeHtml(chars.length > 64 ? chars.slice(0, 63).join("") + "…" : text);
}

type Receipt = Pick<
  Order,
  "id" | "code" | "items" | "paymentMethod" | "paymentStatus" | "total" | "discountAmount"
>;

export function customerReceipt(order: Receipt, deliveryFee: number) {
  const cash = order.paymentMethod === "cash_on_delivery" && order.paymentStatus !== "paid";
  const digital = order.items.some((item) => isDigitalOrderKind(item.kind));
  const shipping = order.items.some((item) => !isDigitalOrderKind(item.kind));
  const products = order.items.slice(0, 3).map((item) => {
    const title = label(item.title) || "منتج";
    const option = label(item.meta?.optionName) || label(item.edition);
    return `• ${title}${option && option !== title ? " · " + option : ""}${item.quantity > 1 ? " × " + item.quantity : ""}`;
  });
  const paid = order.paymentStatus === "paid";
  const payment = paid
    ? order.paymentMethod === "wallet"
      ? "مدفوع من المحفظة"
      : "تم الدفع"
    : cash
      ? "الدفع عند الاستلام"
      : "بانتظار الدفع";
  const next = cash
    ? "ادفع المبلغ للمندوب عند استلام طلبك."
    : !paid
      ? "افتح محادثة الطلب للاطّلاع على تعليمات الدفع."
      : digital && shipping
        ? "تابع تسليم مشترياتك الرقمية وشحن المنتجات في محادثة الطلب."
        : shipping
          ? "تابع تجهيز الشحنة وتحديثات التوصيل في محادثة الطلب."
          : "ستجد مشترياتك الرقمية في محادثة الطلب عند تجهيزها.";

  const text = [
    "✅ <b>استلمنا طلبك</b>",
    orderNumber(order.code),
    "",
    ...products,
    ...(order.items.length > products.length
      ? [`وبقية المنتجات في تفاصيل الطلب (${order.items.length - products.length})`]
      : []),
    "",
    ...(order.discountAmount && order.discountAmount > 0
      ? [`الخصم  ${iqd(order.discountAmount)}`]
      : []),
    ...(shipping && deliveryFee > 0 ? [`التوصيل  ${iqd(deliveryFee)}`] : []),
    `الإجمالي  <b>${iqd(order.total)}</b>`,
    payment,
    "",
    next,
  ].join("\n");
  return {
    text,
    options: customerOptions(
      "متابعة الطلب",
      telegramMiniAppDeepLink(`order_${order.id}`),
      order.code,
    ),
  };
}
