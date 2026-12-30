import {
  BarChart2,
  Bell,
  Bitcoin,
  BookOpen,
  Coins,
  FileUp,
  Folder,
  GalleryHorizontal,
  Gift,
  HelpCircle,
  Image as ImageIcon,
  Images,
  LayoutDashboard,
  Layers,
  LifeBuoy,
  MessageSquare,
  MessageSquareText,
  Music,
  Package,
  PercentCircle,
  PieChart,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Tag,
  Ticket,
  Trophy,
  Truck,
  Users,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";

/**
 * Where everything in the admin lives, grouped by the job it is for.
 *
 * 2026-12 regrouping: «اليوم» holds every queue a person clears (orders,
 * chats, game and product requests, disc trades); the two screens that were
 * both called «العروض…» are «تخفيضات المناسبات» (dated sales) and «عرض 3+1»
 * (the free-game rule); the help pages have a group of their own. Ids did not
 * change — `?tab=` links keep working.
 *
 * The old sidebar was one long list in the order things were built — the
 * catalogue between the music and the reviews, the money under a collapsed
 * group, the banana economy beside the user list — so finding a screen meant
 * reading the whole list. These groups follow a working day instead: what is
 * waiting now, the catalogue, the shop's offers, the bananas, the money, the
 * members, the help pages, and the machinery.
 *
 * Every `id` is a section the dashboard already renders; nothing here invents
 * a screen. An item with `href` is a page of its own.
 */

export type AdminBadge = "orders" | "chats" | "gameRequests" | "learnedAnswers";

export interface AdminNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Other words an admin might type for this screen. */
  keywords?: string;
  /** A live count shown beside the label. */
  badge?: AdminBadge;
  /** A separate page rather than a section of the dashboard. */
  href?: string;
}

export interface AdminNavGroup {
  id: string;
  label: string;
  items: AdminNavItem[];
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    id: "today",
    label: "اليوم",
    items: [
      { id: "dashboard", label: "الرئيسية", icon: LayoutDashboard, keywords: "لوحة التحكم home" },
      {
        id: "orders",
        label: "الطلبات",
        icon: ShoppingCart,
        badge: "orders",
        keywords: "مبيعات تسليم دفع orders",
      },
      {
        id: "messages",
        label: "المحادثات",
        icon: MessageSquare,
        badge: "chats",
        keywords: "رسائل شات دعم الدعم تقييم التقييمات مراجعات inbox chat reviews",
      },
      {
        id: "learned_answers",
        label: "إجابات البوت",
        icon: MessageSquareText,
        badge: "learnedAnswers",
        keywords: "تعلم البوت المساعد قاعدة المعرفة موافقة اجابات knowledge base bot",
      },
      {
        id: "game_requests",
        label: "طلبات الألعاب",
        icon: Ticket,
        badge: "gameRequests",
        keywords: "طلبات اضافة لعبة طلب منتج غير موجود طلبات المنتجات requests",
      },
      {
        id: "services_disc_trades",
        label: "مقايضة الأقراص",
        icon: RefreshCw,
        keywords: "استبدال trade",
      },
    ],
  },
  {
    id: "catalogue",
    label: "المنتجات",
    items: [
      {
        id: "listings_all",
        label: "كل المنتجات",
        icon: Package,
        keywords: "ألعاب منتجات اسعار products games",
      },
      { id: "categories", label: "الأقسام", icon: Folder, keywords: "تصنيفات categories" },
      { id: "bundles", label: "حزم الحسابات", icon: Layers, keywords: "باقات bundles" },
      {
        id: "missing_square_images",
        label: "ألعاب بلا صورة مربعة",
        icon: ImageIcon,
        keywords: "صور غلاف images ليست مربعة non-square",
      },
      {
        id: "image_migration",
        label: "صور المنتجات",
        icon: Images,
        keywords: "webp صور نظام الصور",
      },
      {
        id: "import",
        label: "استيراد الألعاب",
        icon: FileUp,
        href: "/admin/import",
        keywords: "رفع ملف import بيانات",
      },
    ],
  },
  {
    id: "growth",
    label: "العروض والتسويق",
    items: [
      {
        id: "deals",
        label: "تخفيضات المناسبات",
        icon: Zap,
        keywords:
          "عروض خصم تخفيض الجمعة السوداء black friday cyber monday الكريسماس عيد رمضان 11.11 12.12 flash deal sale",
      },
      {
        id: "promotions",
        /* «3+1» in its own left-to-right run, or Arabic text shows it as «1+3». */
        label: "عرض \u20663+1\u2069",
        icon: PercentCircle,
        keywords: "العروض عرض الرابعة مجانا لعبة مجانية اشتري ثلاثة offer buy 3 get 1",
      },
      { id: "coupons", label: "أكواد الخصم", icon: Tag, keywords: "كوبونات كوبون خصم coupon" },
      { id: "referrals", label: "دعوة صديق", icon: Gift, keywords: "إحالات إحالة referral" },
      { id: "contests", label: "المسابقات", icon: Trophy, keywords: "سحب جوائز انستغرام contest" },
      {
        id: "banners",
        label: "البنرات",
        icon: GalleryHorizontal,
        keywords: "إعلانات بنرات banners",
      },
      { id: "notifications", label: "الإشعارات", icon: Bell, keywords: "تنبيهات notifications" },
    ],
  },
  {
    id: "money",
    label: "المال",
    items: [
      {
        id: "financial_stats",
        label: "الأرباح والتكلفة",
        icon: PieChart,
        keywords: "ارباح تكلفة مالية profit",
      },
      {
        id: "wallet_mgmt",
        label: "المحافظ والشحن",
        icon: Wallet,
        keywords: "محفظة رصيد شحن wallet",
      },
      { id: "binance_mgmt", label: "Binance Pay", icon: Bitcoin, keywords: "بايننس binance usdt" },
      {
        id: "pricing_settings",
        label: "الأسعار والتوصيل",
        icon: Truck,
        keywords: "إعدادات السعر صرف دولار توصيل محافظات",
      },
      {
        id: "services_trade_library",
        label: "أسعار المقايضة",
        icon: BookOpen,
        keywords: "مكتبة أسعار المقايضة استبدال trade library",
      },
    ],
  },
  {
    id: "bananas",
    label: "الموز",
    items: [
      {
        id: "market_settings",
        label: "اقتصاد الموز والروليت",
        icon: Sparkles,
        keywords: "موز سوق روليت تذاكر banana roulette market",
      },
      { id: "banan_codes", label: "أكواد بنانتو", icon: Coins, keywords: "اكواد شحن codes بنانتا" },
    ],
  },
  {
    id: "members",
    label: "الزبائن",
    items: [
      { id: "users", label: "المستخدمون", icon: Users, keywords: "اعضاء حسابات users الأعضاء" },
      {
        id: "used_listings",
        label: "سوق المستعمل",
        icon: Tag,
        keywords: "مستعمل مسترجع اقراص used",
      },
    ],
  },
  {
    id: "help",
    label: "صفحات المساعدة",
    items: [
      { id: "services_faq", label: "الأسئلة الشائعة", icon: HelpCircle, keywords: "faq" },
      { id: "services_policy", label: "السياسات", icon: ShieldCheck, keywords: "سياسة policy" },
      { id: "services_guides", label: "إرشادات الحساب", icon: BookOpen, keywords: "شرح guides" },
      { id: "services_support", label: "الدعم وحلول المشاكل", icon: LifeBuoy, keywords: "إعدادات الدعم التواصل المشاكل الصور support problems" },
    ],
  },
  {
    id: "system",
    label: "النظام",
    items: [
      { id: "stats", label: "الإحصائيات", icon: BarChart2, keywords: "زيارات مشاهدات stats" },
      { id: "store_advisor", label: "مستشار المتجر", icon: Sparkles, keywords: "ذكاء advisor" },
      { id: "music", label: "الموسيقى", icon: Music, keywords: "اغاني music" },
      { id: "settings", label: "الإعدادات", icon: Settings, keywords: "دفع زين كاش رابط منشور التقييم إنستغرام settings" },
    ],
  },
];

/**
 * The phone's bottom bar: four screens an admin opens all day, and «المزيد»
 * for everything else. Ids are nav ids (or "more").
 */
export const BOTTOM_NAV: { id: string; label: string; icon: LucideIcon; badge?: AdminBadge }[] = [
  { id: "dashboard", label: "الرئيسية", icon: LayoutDashboard },
  { id: "orders", label: "الطلبات", icon: ShoppingCart, badge: "orders" },
  { id: "messages", label: "المحادثات", icon: MessageSquare, badge: "chats" },
  { id: "listings_all", label: "المنتجات", icon: Package },
];

/**
 * «إضافة» in the top bar: the things an admin creates most, each opening the
 * screen where it is made. The address carries `new=1` so a rebuilt screen
 * can open its «new» form straight away (see `useCreateIntent`).
 */
export const QUICK_CREATE: { tab: string; label: string; icon: LucideIcon; href?: string }[] = [
  { tab: "listings_all", label: "منتج", icon: Package },
  { tab: "coupons", label: "كود خصم", icon: Tag },
  { tab: "deals", label: "تخفيض مناسبة", icon: Zap },
  { tab: "banners", label: "بنر", icon: GalleryHorizontal },
  { tab: "notifications", label: "إشعار", icon: Bell },
  { tab: "contests", label: "مسابقة", icon: Trophy },
  { tab: "import", label: "استيراد ألعاب", icon: FileUp, href: "/admin/import" },
];

const ALL_ITEMS = ADMIN_NAV.flatMap((group) => group.items.map((item) => ({ group, item })));

/**
 * Ids the dashboard still renders that are not in the menu, and the entry
 * that names them: two older spellings of the trade screens.
 */
const LEGACY_IDS: Record<string, string> = {
  services_requests: "game_requests",
  disc_trades_admin: "services_disc_trades",
  trade_prices: "services_trade_library",
};

/**
 * The section a tab id belongs to — `listings_<category>` is still the
 * products screen, and the three old spellings of it land there too.
 */
export function navEntryFor(tab: string): { group: AdminNavGroup; item: AdminNavItem } | null {
  const id =
    tab === "products" || tab === "listings" || tab.startsWith("listings_")
      ? "listings_all"
      : (LEGACY_IDS[tab] ?? tab);
  return ALL_ITEMS.find((entry) => entry.item.id === id) ?? null;
}

/**
 * Arabic as it is typed, folded: hamza forms to their letter, the final
 * ya and ta marbuta to their common shapes, diacritics and tatweel dropped,
 * Latin lowercased. «أكواد» finds «اكواد» and «إحالة» finds «احاله».
 */
export function foldArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ً-ْٰـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

export interface PaletteEntry {
  key: string;
  tab: string;
  label: string;
  group: string;
  icon: LucideIcon;
  href?: string;
  haystack: string;
}

export const CHAT_SEARCH_ENTRY = "messages:search";

/** Every destination the search can reach, including each product category. */
export function paletteEntries(categories: { id: string; title: string }[]): PaletteEntry[] {
  const entries: PaletteEntry[] = ALL_ITEMS.map(({ group, item }) => ({
    key: item.id,
    tab: item.id,
    label: item.label,
    group: group.label,
    icon: item.icon,
    ...(item.href ? { href: item.href } : {}),
    haystack: foldArabic(`${item.label} ${group.label} ${item.keywords ?? ""}`),
  }));
  // Not a screen: opens the inbox's search across every chat (handled in AdminShell).
  entries.push({
    key: CHAT_SEARCH_ENTRY,
    tab: "messages",
    label: "بحث في كل المحادثات",
    group: "المحادثات",
    icon: MessageSquare,
    haystack: foldArabic("بحث في كل المحادثات رسائل حساب بريد ايميل هاتف رقم طلب كود search chats"),
  });
  for (const category of categories) {
    if (!category?.id) continue;
    entries.push({
      key: `listings_${category.id}`,
      tab: `listings_${category.id}`,
      label: `المنتجات › ${category.title || "قسم"}`,
      group: "المنتجات",
      icon: Package,
      haystack: foldArabic(`منتجات ${category.title} قسم`),
    });
  }
  return entries;
}

/** Entries matching every word typed, the ones whose label starts with it first. */
export function searchPalette(entries: PaletteEntry[], query: string): PaletteEntry[] {
  const words = foldArabic(query).split(" ").filter(Boolean);
  if (!words.length)
    return entries.filter(
      (entry) => !entry.key.startsWith("listings_") || entry.key === "listings_all",
    );
  const matches = entries.filter((entry) => words.every((word) => entry.haystack.includes(word)));
  const first = words[0]!;
  return matches.sort(
    (a, b) =>
      Number(!foldArabic(a.label).startsWith(first)) -
      Number(!foldArabic(b.label).startsWith(first)),
  );
}

/** Threads a person has to answer: handed over, asked for, or waiting on the shop. */
export function threadWaitsForAdmin(thread: Record<string, unknown> | null | undefined): boolean {
  // A completed order can still have a review to moderate in its closed chat.
  if (thread?.["hasPendingReview"] === true) return true;
  if (!thread || thread["status"] === "closed") return false;
  if (thread["needsAdmin"] === true || thread["humanRequested"] === true) return true;
  return thread["mode"] === "WAITING_FOR_ADMIN" || thread["mode"] === "ESCALATED";
}

/** Orders that still need the shop to do something. */
export function orderNeedsAction(order: Record<string, unknown> | null | undefined): boolean {
  const status = String(order?.["status"] ?? "");
  return status === "pending" || status === "processing";
}
