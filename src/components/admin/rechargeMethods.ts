/**
 * How a member paid for a wallet top-up, in the words the admin uses. Shared
 * by the dashboard's review queue and the Telegram review screen.
 */
export const METHOD_LABEL: Record<string, string> = {
  zain_cash: "زين كاش",
  rafidain: "ماستركارد الرافدين",
  crypto: "عملات رقمية",
  eshop_card: "بطاقة Nintendo",
  banan_code: "كود بنانتو",
};

export const methodLabel = (method: unknown) =>
  METHOD_LABEL[String(method ?? "")] ?? String(method ?? "—");
