/**
 * When the «turn on notifications» prompt may show, and when it stays away.
 *
 * Read before anything else is loaded or asked of the server: a member who
 * said «لاحقاً» costs nothing, not even a request. One small record per
 * device:
 *
 *   - «لاحقاً» puts a place away for two weeks, and every other place away for
 *     three days — being asked again two screens later is nagging;
 *   - shown and ignored counts too: it stays for the first day, so a member
 *     who comes back to a pending order still finds it, then leaves for the
 *     rest of the two weeks.
 *
 * There is no «done» flag. Whether a channel works is the server's answer, and
 * it changes — a bot blocked in March is worth asking about in April.
 */
export type NudgePlace = "order" | "chat" | "topup" | "profile" | "request";

export const NUDGE_KEY = "banana:notify-nudge";
/** The chat card's key before the places shared one record. Still honoured. */
export const LEGACY_CHAT_KEY = "banana:reply-notify-ask";

const DAY = 24 * 60 * 60 * 1000;
export const ASK_AGAIN_AFTER_DAYS = 14;
export const QUIET_AFTER_LATER_DAYS = 3;

type StorageLike = Pick<Storage, "getItem" | "setItem">;
interface Memory {
  /** «لاحقاً», per place. */
  later?: Partial<Record<NudgePlace, number>>;
  /** First shown, per place, in the current two weeks. */
  shown?: Partial<Record<NudgePlace, number>>;
}

function storage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function read(store: StorageLike | null): Memory {
  try {
    const raw = JSON.parse(store?.getItem(NUDGE_KEY) ?? "null") as unknown;
    return raw && typeof raw === "object" ? (raw as Memory) : {};
  } catch {
    return {};
  }
}

function write(store: StorageLike | null, memory: Memory): void {
  try {
    store?.setItem(NUDGE_KEY, JSON.stringify(memory));
  } catch {
    /* Private mode: it may simply ask again next visit. */
  }
}

function legacyChatDismissedAt(store: StorageLike | null): number {
  try {
    const raw = JSON.parse(store?.getItem(LEGACY_CHAT_KEY) ?? "null") as {
      dismissedAt?: number;
    } | null;
    return Number(raw?.dismissedAt ?? 0) || 0;
  } catch {
    return 0;
  }
}

/** Whether this place may ask now. */
export function nudgeDue(
  place: NudgePlace,
  store: StorageLike | null = storage(),
  now = Date.now(),
): boolean {
  if (!store) return true;
  const { later = {}, shown = {} } = read(store);
  const within = (at: number | undefined, ms: number) => Boolean(at) && now - Number(at) < ms;

  if (within(later[place], ASK_AGAIN_AFTER_DAYS * DAY)) return false;
  if (place === "chat" && within(legacyChatDismissedAt(store), ASK_AGAIN_AFTER_DAYS * DAY)) {
    return false;
  }
  if (Object.values(later).some((at) => within(at, QUIET_AFTER_LATER_DAYS * DAY))) return false;

  const first = shown[place];
  return !(within(first, ASK_AGAIN_AFTER_DAYS * DAY) && !within(first, DAY));
}

/** It is on the screen: start this place's first day, unless it has started. */
export function nudgeShown(
  place: NudgePlace,
  store: StorageLike | null = storage(),
  now = Date.now(),
): void {
  const memory = read(store);
  const first = Number(memory.shown?.[place] ?? 0);
  if (first && now - first < ASK_AGAIN_AFTER_DAYS * DAY) return;
  write(store, { ...memory, shown: { ...memory.shown, [place]: now } });
}

/** «لاحقاً». */
export function nudgeLater(
  place: NudgePlace,
  store: StorageLike | null = storage(),
  now = Date.now(),
): void {
  const memory = read(store);
  write(store, { ...memory, later: { ...memory.later, [place]: now } });
}
