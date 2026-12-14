/**
 * What every banana screen shares: the one read, the formatters and the
 * engine's own vocabulary.
 *
 * The banana screen used to be one 3,200-line file with eight tabs. It is now
 * a hub (`BananaManagementView`) and one file per sub-screen in this folder;
 * the money and banana logic moved with each screen unchanged — the same
 * reads, the same writes, the same payloads.
 */
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";
import {
  POPULARITY_LABELS,
  PRIZE_BUCKETS,
  type PopularityTier,
} from "@/lib/roulette-odds";
import { cn } from "@/lib/utils";

import { formatCount } from "../kit";

export type BananaData = Awaited<ReturnType<typeof adminApi.getBananaData>>;

/**
 * The banana economy, one read for the hub and every sub-screen. Same key and
 * the same fifteen-second refresh as before, so they all share one request.
 */
export function useBananaData() {
  return useQuery({
    queryKey: ["admin_banana_data"],
    queryFn: () => adminApi.getBananaData(),
    refetchInterval: 15000,
  });
}

/** The key every banana write invalidates. */
export const BANANA_KEY = ["admin_banana_data"] as const;

/**
 * Says why a save did not happen.
 *
 * The server refuses a market band it cannot price — a base outside its own
 * floor and ceiling, or a band that rounds to nothing — and its own Arabic
 * message names the field and the number, so it is shown as it came rather
 * than replaced with "failed".
 */
export function showFailure(error: unknown) {
  const message =
    error instanceof Error && error.message ? error.message : "تعذّر الحفظ — حاول مرة أخرى";
  toast.error(message, { duration: 8000 });
}

/** «1,250 موزة» — a banana amount, tabular and isolated like Money. */
export function Bananas({ value, className }: { value: unknown; className?: string }) {
  return (
    <span className={cn("adm-num whitespace-nowrap tabular-nums", className)}>
      {formatCount(value)} موزة
    </span>
  );
}

export const MARKET_FIELDS = [
  { key: "basePrice", label: "السعر الأساسي (د.ع)" },
  { key: "minPrice", label: "أدنى سعر" },
  { key: "maxPrice", label: "أعلى سعر" },
  { key: "commissionPercent", label: "عمولة المتجر %" },
  { key: "volatilityPercent", label: "نسبة التذبذب %" },
  { key: "botCount", label: "عدد عروض البوتات" },
  { key: "botMinQuantity", label: "أقل كمية لعرض البوت" },
  { key: "botMaxQuantity", label: "أكبر كمية لعرض البوت" },
  { key: "minListingQuantity", label: "أقل كمية لعرض المستخدم" },
  { key: "maxListingQuantity", label: "أكبر كمية لعرض المستخدم" },
  { key: "promoRatePerMinute", label: "سعر التمييز/دقيقة" },
] as const;

export type MarketFieldKey = (typeof MARKET_FIELDS)[number]["key"];

export const DEFAULT_MARKET = {
  basePrice: 0.24,
  minPrice: 0.05,
  maxPrice: 5,
  commissionPercent: 2,
  volatilityPercent: 6,
  botsEnabled: true,
  botCount: 6,
  botMinQuantity: 500,
  botMaxQuantity: 25000,
  minListingQuantity: 100,
  maxListingQuantity: 1000000,
  promoRatePerMinute: 2,
  /*
    On, like the server's own default. «تعطيل/تفعيل البيع المباشر عند الحاجة» —
    and an absent field means a shop that has never been asked, not a closed
    one, so a form that defaulted this to false would draw a closed window over
    an open market for as long as the GET is in flight.
  */
  directSellEnabled: true,
};

export function toBotPayload(bot: any) {
  return {
    id: bot.id,
    name: bot.name,
    budgetIqd: bot.budget_iqd ?? 0,
    maxTradeBanana: bot.max_trade_banana ?? null,
    dailyLimitBanana: bot.daily_limit_banana ?? null,
    maxTotalBanana: bot.max_total_banana ?? null,
    minPriceIqd: bot.min_price_iqd ?? null,
    maxPurchasePriceIqd: bot.max_purchase_price_iqd ?? null,
    isActive: Boolean(bot.is_active),
  };
}

/**
 * A chance, as the owner reads it.
 *
 * `toFixed(1)` alone prints `0.0%` for a band that a member can still land on,
 * which reads as "never" — and the rarest band in this catalogue is one game
 * at weight 1 out of a pool of 115,969. A floor of «أقل من 0.1%» says small
 * without saying impossible.
 */
export function pct(chance: number): string {
  const value = Number(chance);
  if (!Number.isFinite(value) || value <= 0) return "0%";
  if (value < 0.001) return "أقل من 0.1%";
  return `${(value * 100).toFixed(1)}%`;
}

/**
 * A percentage, printed exactly as the server sent it.
 *
 * The digits follow the member's own wheel screen (`src/routes/wheel.tsx`) so
 * the owner and the customer read the same number to the same precision — and
 * the small buckets keep three decimals, because `high_premium` at one ticket
 * is 0.010% and `0.0%` would tell the owner it never happens.
 *
 * Nothing here computes anything: «عرض النسبة الفعلية النهائية بعد
 * normalization وليس weights مبهمة» means the screen's only job is to format.
 */
export function percentText(percent: number): string {
  const value = Number(percent);
  if (!Number.isFinite(value)) return "—";
  if (value >= 1) return `${value.toFixed(1)}%`;
  return `${value.toFixed(value >= 0.1 ? 2 : 3)}%`;
}

/** How many rows of the catalogue the classification list draws at once. */
export const ROULETTE_ROWS = 60;
/** How deep the search itself goes — the cap above is on drawing, not on finding. */
export const ROULETTE_SEARCH_LIMIT = 500;

/** The three tiers, in the order the owner reads them: least famous first. */
export const POPULARITY_ORDER: readonly PopularityTier[] = ["low", "medium", "high"];

/**
 * The two price bands, named once.
 *
 * A bucket key is `${tier}_${band}`, so the column headers are split out of the
 * engine's own key rather than written again underneath it.
 */
const BAND_LABELS: Record<string, string> = { cheap: "سعر منخفض", premium: "سعر أعلى" };

export const BUCKET_COLUMNS = PRIZE_BUCKETS.map((key) => {
  const [tier, band] = String(key).split("_");
  return {
    key,
    tier: POPULARITY_LABELS[tier as PopularityTier] ?? tier,
    band: BAND_LABELS[band ?? ""] ?? band ?? "",
  };
});

/**
 * Why a product is not in the prize pool, as the admin should read it.
 *
 * The reasons are `buildPool`'s own strings. An unknown one is printed raw
 * rather than swallowed: a reason the shop starts skipping games for is exactly
 * what this panel exists to surface, and a missing translation must not hide it.
 */
export const SKIP_REASONS: Record<string, string> = {
  excluded: "مستبعدة يدوياً من الروليت",
  hidden: "مخفية في المتجر",
  not_a_game: "ليست لعبة (أجهزة، اكسسوارات، بطاقات، مستعمل)",
  bare_listing: "عرض بلا حساب يمكن تسليمه",
  no_price: "بلا سعر",
  no_id: "بلا معرّف",
};

/**
 * Kinds the prize pool refuses outright, so the classification list does not
 * offer rows that can never become a prize whatever tier they are given.
 *
 * The server decides — `isPrizeEligible` is the authority and it is the one
 * that runs. This only keeps a screen for classifying GAMES from filling up
 * with hardware.
 */
export const NON_GAME_KINDS = [
  "hardware",
  "device",
  "accessory",
  "amiibo",
  "collectible",
  "gift_card",
  "used",
];

/** The name an Iraqi admin is looking for, with the English one as a fallback. */
export function gameName(product: Record<string, unknown>): string {
  for (const key of ["titleAr", "title", "titleEn", "english_name"]) {
    const value = product[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return String(product["id"] ?? "");
}

/** The price the pool buckets a game by — `accountPrice` first, as the server reads it. */
export function gamePrice(product: Record<string, unknown>): number {
  for (const key of ["accountPrice", "price"]) {
    const raw = product[key];
    const value = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? ""));
    if (Number.isFinite(value) && value > 0) return value;
  }
  return 0;
}

/**
 * Column headings for the audit tables, where there is a good Arabic word.
 *
 * The prize query is a `SELECT *`, so its columns are whatever that table
 * holds today and the heading falls back to the column name. An audit screen
 * that hid a column it had no translation for would be hiding evidence.
 */
export const AUDIT_COLUMNS: Record<string, string> = {
  id: "المعرّف",
  user_id: "المستخدم",
  spin_id: "الدورة",
  prize_id: "الجائزة",
  order_id: "الطلب",
  request_id: "مرجع الطلب",
  reference_id: "المرجع",
  product_id: "اللعبة",
  product_title: "اسم اللعبة",
  product_price: "سعر اللعبة",
  tickets: "التذاكر",
  bucket: "الفئة",
  status: "الحالة",
  delta: "التغيير",
  reason: "السبب",
  quantity: "الكمية",
  price_per_banana: "سعر الموزة",
  proceeds_iqd: "المبلغ (د.ع)",
  created_at: "التاريخ",
  settled_at: "وقت التسوية",
  won_at: "وقت الفوز",
};

/** The reward catalogue's four kinds. */
export const REWARD_CATEGORIES = [
  { id: "vouchers", label: "قسائم خصم", option: "قسائم وكوبونات المتجر" },
  { id: "digital", label: "بطاقات رقمية", option: "بطاقات وشحن ألعاب" },
  { id: "physical", label: "هدايا حقيقية", option: "هدايا واكسسوارات حقيقية" },
  { id: "perks", label: "مزايا الحساب", option: "مزايا وعضويات الحساب" },
] as const;

export const rewardCategoryLabel = (category: unknown) =>
  REWARD_CATEGORIES.find((c) => c.id === category)?.label ?? "ميزة حساب";

/** A redemption's status, by meaning (ADMIN_DESIGN §6). */
export const REDEMPTION_STATUS: Record<
  string,
  { label: string; tone: "success" | "warning" | "info" | "neutral" }
> = {
  processing: { label: "قيد المعالجة", tone: "warning" },
  delivered: { label: "تم التسليم للشحن", tone: "info" },
  completed: { label: "مكتمل", tone: "success" },
  cancelled: { label: "ملغي", tone: "neutral" },
};

export const redemptionStatus = (status: unknown) =>
  REDEMPTION_STATUS[String(status ?? "")] ?? REDEMPTION_STATUS["cancelled"]!;
