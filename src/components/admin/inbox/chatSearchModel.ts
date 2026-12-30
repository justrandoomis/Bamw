/**
 * The inbox's search across every chat: what the screen sends, what it calls
 * things, and the admin's recent searches.
 *
 * Recent searches stay in this tab only (sessionStorage) and are wiped on
 * sign-out with the reply drafts (useAuth) — a search is often a customer's
 * email, phone or account name, so it must not outlive the admin's session.
 * The server never keeps a record of what was searched.
 */
import { api } from "@/lib/api";
import type {
  ChatSearchKind,
  ChatSearchRequest,
  ChatSearchResponse,
} from "@/lib/chat-search/types";

export function fetchChatSearch(
  request: ChatSearchRequest,
  signal?: AbortSignal,
): Promise<ChatSearchResponse> {
  return api.fetch<ChatSearchResponse>(
    "/api/admin/chat-search",
    { method: "POST", body: JSON.stringify(request), ...(signal ? { signal } : {}) },
    15_000,
  );
}

export const KIND_FILTERS: { id: ChatSearchKind; label: string }[] = [
  { id: "all", label: "الكل" },
  { id: "credentials", label: "الحسابات والأكواد" },
  { id: "text", label: "النصوص" },
  { id: "media", label: "الصور والإيصالات" },
  { id: "delivery", label: "التسليمات" },
];

export type DateRange = "any" | "7" | "30" | "90" | "custom";

export const DATE_RANGES: { id: DateRange; label: string }[] = [
  { id: "any", label: "كل الوقت" },
  { id: "7", label: "آخر 7 أيام" },
  { id: "30", label: "آخر 30 يوماً" },
  { id: "90", label: "آخر 90 يوماً" },
  { id: "custom", label: "مدة محددة" },
];

/** `YYYY-MM-DD` of a Baghdad day `daysAgo` before today. */
export function baghdadDay(daysAgo = 0, now = Date.now()): string {
  const baghdad = new Date(now + 3 * 3_600_000 - daysAgo * 86_400_000);
  return baghdad.toISOString().slice(0, 10);
}

export function dateFilter(
  range: DateRange,
  custom: { from: string; to: string },
  now = Date.now(),
): { from?: string; to?: string } {
  if (range === "any") return {};
  if (range === "custom") {
    return {
      ...(custom.from ? { from: custom.from } : {}),
      ...(custom.to ? { to: custom.to } : {}),
    };
  }
  return { from: baghdadDay(Number(range) - 1, now) };
}

const MESSAGE_KIND_LABEL: Record<string, string> = {
  text: "رسالة",
  system: "النظام",
  image: "صورة",
  video: "فيديو",
  audio: "رسالة صوتية",
  payment_receipt: "إيصال دفع",
  login_proof: "إثبات دخول",
  item_credentials: "بيانات حساب",
  item_verification_code: "كود تحقق",
  discount_code: "كود خصم",
  review_request: "طلب تقييم",
  review_submitted: "تقييم الطلب",
  instructions: "تعليمات",
  shipping_update: "تحديث الشحن",
};

export function kindLabel(kind: string): string {
  return MESSAGE_KIND_LABEL[kind] ?? "رسالة";
}

const FIELD_LABEL: Record<string, string> = {
  text: "النص",
  caption: "الوصف",
  title: "اللعبة",
  gameName: "اللعبة",
  productTitle: "اللعبة",
  email: "الحساب",
  username: "اسم المستخدم",
  accountUser: "الحساب",
  code: "الكود",
  activationCode: "كود التفعيل",
  cardCode: "كود البطاقة",
  cardType: "نوع البطاقة",
  orderCode: "رقم الطلب",
  notes: "ملاحظات",
  instructions: "التعليمات",
  account: "الحساب",
  game: "اللعبة",
};

export function fieldLabel(field: string): string {
  return FIELD_LABEL[field] ?? "النص";
}

const DELIVERY_STATUS: Record<string, string> = {
  draft: "مسودة",
  needs_mapping: "بحاجة ربط",
  ready: "جاهز للإرسال",
  sent: "أُرسل",
  proof_received: "وصل الإثبات",
  otp_sent: "أُرسل الكود",
  completed: "مكتمل",
};

export function deliveryStatusLabel(status: string): string {
  return DELIVERY_STATUS[status] ?? status;
}

export const SENDER_LABEL: Record<string, string> = {
  user: "العميل",
  admin: "الإدارة",
  assistant: "المساعد",
  system: "النظام",
};

/* ───────────────────────────── recent searches ───────────────────────────── */

const RECENT_KEY = "bn-admin-chat-search-recent";
const RECENT_MAX = 8;

export function readRecentSearches(): string[] {
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(RECENT_KEY) || "[]") as unknown;
    return Array.isArray(raw)
      ? raw
          .filter((x): x is string => typeof x === "string" && x.trim() !== "")
          .slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

function writeRecent(list: string[]) {
  try {
    if (list.length) window.sessionStorage.setItem(RECENT_KEY, JSON.stringify(list));
    else window.sessionStorage.removeItem(RECENT_KEY);
  } catch {
    /* private mode */
  }
}

export function rememberSearch(query: string): string[] {
  const q = query.trim().slice(0, 120);
  if (!q) return readRecentSearches();
  const next = [q, ...readRecentSearches().filter((x) => x !== q)].slice(0, RECENT_MAX);
  writeRecent(next);
  return next;
}

export function forgetSearch(query: string | null): string[] {
  const next = query === null ? [] : readRecentSearches().filter((x) => x !== query);
  writeRecent(next);
  return next;
}

/* ───────────────────────────── opening it from elsewhere ───────────────────────────── */

/** The command palette asks the inbox to open the search (it may not be mounted yet). */
export const OPEN_CHAT_SEARCH_EVENT = "bn-admin:open-chat-search";
const OPEN_FLAG = "bn-admin-open-chat-search";

export function requestChatSearch() {
  try {
    window.sessionStorage.setItem(OPEN_FLAG, "1");
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new CustomEvent(OPEN_CHAT_SEARCH_EVENT));
}

/** True once per request: the inbox takes the flag when it mounts or hears the event. */
export function takeChatSearchRequest(): boolean {
  try {
    if (window.sessionStorage.getItem(OPEN_FLAG) !== "1") return false;
    window.sessionStorage.removeItem(OPEN_FLAG);
    return true;
  } catch {
    return false;
  }
}

/** Splits a snippet into plain and marked pieces for rendering. */
export function snippetPieces(
  text: string,
  marks: ReadonlyArray<readonly [number, number]>,
): Array<{ text: string; mark: boolean }> {
  const pieces: Array<{ text: string; mark: boolean }> = [];
  let at = 0;
  for (const [start, end] of marks) {
    if (start < at || end <= start || start > text.length) continue;
    if (start > at) pieces.push({ text: text.slice(at, start), mark: false });
    pieces.push({ text: text.slice(start, Math.min(end, text.length)), mark: true });
    at = Math.min(end, text.length);
  }
  if (at < text.length) pieces.push({ text: text.slice(at), mark: false });
  return pieces;
}
