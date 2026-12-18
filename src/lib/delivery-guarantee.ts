/** One elapsed day from the server-recorded payment. */
export const DELIVERY_GUARANTEE_HOURS = 24;
export const DELIVERY_GUARANTEE_MS = DELIVERY_GUARANTEE_HOURS * 60 * 60 * 1_000;

/** Staff are warned while there is still time to deliver. */
export const GUARANTEE_WARNING_MS = 4 * 60 * 60 * 1_000;

/** How long a late order's choice stays open, also when it arrived late. */
export const GUARANTEE_CLAIM_MS = 7 * 24 * 60 * 60 * 1_000;

export type GuaranteeChoice = "cancel" | "keep";

/** One expected delivery slot, reduced to what the clock reads. */
export interface GuaranteeSlot {
  status: string;
  sentAt?: string | null;
  proofReceivedAt?: string | null;
  otpSentAt?: string | null;
  completedAt?: string | null;
}

export interface GuaranteeClock {
  phase: "running" | "delivered";
  /** When the shop's 24 hours ran out, or `null` if they have not. */
  lateAt: number | null;
  /** When they will run out if nothing changes. `null` after expiry or delivery. */
  deadlineAt: number | null;
  /** What is left of the shop's 24 hours. Never negative. */
  remainingMs: number;
  deliveredAt: number | null;
  /**
   * Closed by an admin as delivered outside the tool: the slots carry the time
   * of the click, not of the delivery, so they cannot prove it was late.
   */
  closedByHand: boolean;
}

const time = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const finishedSlot = (slot: GuaranteeSlot) =>
  slot.status === "otp_sent" || slot.status === "completed";

export function guaranteeClock(input: {
  paidAt: string;
  slots: readonly GuaranteeSlot[];
  now: number;
}): GuaranteeClock {
  const { slots, now } = input;
  const paidAt = time(input.paidAt) ?? now;

  const isDelivered = slots.length > 0 && slots.every(finishedSlot);
  const deliveredAt = isDelivered
    ? Math.max(...slots.map((slot) => time(slot.otpSentAt) ?? time(slot.completedAt) ?? paidAt))
    : null;
  const closedByHand = isDelivered && slots.some((slot) => time(slot.otpSentAt) === null);
  const end = Math.max(paidAt, deliveredAt ?? now);

  const deadline = paidAt + DELIVERY_GUARANTEE_MS;
  const remainingMs = Math.max(0, deadline - end);
  // Delivery exactly at the deadline meets the promise. An open order at that instant is late.
  const late = deliveredAt === null ? now >= deadline : deliveredAt > deadline;
  return {
    phase: isDelivered ? "delivered" : "running",
    lateAt: late ? deadline : null,
    deadlineAt: isDelivered || late ? null : deadline,
    remainingMs,
    deliveredAt,
    closedByHand,
  };
}

/** What a member's screen is told. Nothing here is staff-only. */
export interface GuaranteeView {
  state: "running" | "late" | "refunded_cancelled" | "refunded_kept";
  /** Milliseconds left at `serverNow`, so the phone's own clock is not trusted. */
  remainingMs: number;
  deadlineAt: string | null;
  serverNow: string;
  /** Local receipt timestamp, used only to age cached durations. */
  receivedAt?: number;
  /** What the choice gives back, in dinars. */
  amountIqd: number;
  /** Open only while `state` is `late`. */
  choices: GuaranteeChoice[];
  claimUntil: string | null;
}

/** An order still moving: the customer can call it off. */
export function isGuaranteeCancellable(status: string): boolean {
  return status === "pending" || status === "processing" || status === "delivering";
}

/** The moment the promise was broken, or `null` if it was not. */
export function guaranteeLateAt(
  clock: GuaranteeClock,
  recordedLateAt?: string | null,
): number | null {
  return time(recordedLateAt) ?? (clock.closedByHand ? null : clock.lateAt);
}

export function guaranteeView(input: {
  status: string;
  amountIqd: number;
  clock: GuaranteeClock;
  /** Set once the server saw the order go late; it never goes back to on time. */
  recordedLateAt?: string | null;
  decided?: { choice: GuaranteeChoice; refundedIqd: number } | null;
  now: number;
}): GuaranteeView | null {
  const { status, amountIqd, clock, decided, now } = input;
  const base = {
    remainingMs: clock.remainingMs,
    deadlineAt: clock.deadlineAt === null ? null : new Date(clock.deadlineAt).toISOString(),
    serverNow: new Date(now).toISOString(),
    amountIqd,
    choices: [] as GuaranteeChoice[],
    claimUntil: null,
  };
  if (decided) {
    return {
      ...base,
      state: decided.choice === "cancel" ? "refunded_cancelled" : "refunded_kept",
      amountIqd: decided.refundedIqd,
    };
  }
  if (status === "cancelled") return null;
  const lateAt = guaranteeLateAt(clock, input.recordedLateAt);
  if (lateAt !== null) {
    const claimUntil = Math.max(lateAt, clock.deliveredAt ?? now) + GUARANTEE_CLAIM_MS;
    if (now > claimUntil) return null;
    return {
      ...base,
      state: "late",
      remainingMs: 0,
      deadlineAt: null,
      choices:
        isGuaranteeCancellable(status) && clock.deliveredAt === null
          ? ["cancel", "keep"]
          : ["keep"],
      claimUntil: clock.deliveredAt === null ? null : new Date(claimUntil).toISOString(),
    };
  }
  /* Delivered in time, or closed by hand: the promise was kept. */
  if (clock.phase === "delivered" || !isGuaranteeCancellable(status)) return null;
  return { ...base, state: clock.phase };
}
