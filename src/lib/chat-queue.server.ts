import {
  listOpenThreads,
  listUnfinishedOrderIds,
  findThreadByIdOrOrder,
  getThread,
  saveThread,
  appendMessage,
  getMessages,
  getAdminAvailabilityStatus,
} from "./db.server";
import { d1All } from "./d1.server";
import { chatRealtime } from "./chat-realtime.server";
import { applyAdminReply } from "./chat-thread-state";
import type { Thread, ChatMessage } from "./types";

/** Message bodies are untyped JSON; keep only a real string for the preview. */
function previewText(message: ChatMessage): string | undefined {
  const text = message.body?.["text"];
  return typeof text === "string" ? text : undefined;
}

/**
 * Determines whether a thread is a pure automated AI assistant chat
 * that should be hidden from the admin inbox.
 */
export function isPureAutomatedThread(t: Thread): boolean {
  // If it's linked to an order, it's NOT pure automated
  if (t.orderId) return false;

  // If human support was explicitly requested
  if (t.humanRequested || t.needsAdmin) return false;

  // If admin manually paused AI or took over
  if (t.aiPaused) return false;

  // If the mode is anything that requires admin attention
  if (
    t.mode === "ADMIN_ACTIVE" ||
    t.mode === "ADMIN_ONLY" ||
    t.mode === "ORDER_PREPARATION" ||
    t.mode === "WAITING_FOR_ADMIN" ||
    t.mode === "ESCALATED"
  ) {
    return false;
  }

  // If chatType is GENERAL_SUPPORT or DELIVERY or ORDER_SUPPORT
  if (
    t.chatType === "GENERAL_SUPPORT" ||
    t.chatType === "DELIVERY" ||
    t.chatType === "ORDER_SUPPORT"
  ) {
    return false;
  }

  // Pure automated support: chatType is AUTOMATED_SUPPORT or mode is AI_ACTIVE without admin flags
  return t.chatType === "AUTOMATED_SUPPORT" || t.mode === "AI_ACTIVE" || (!t.chatType && !t.mode);
}

/**
 * Returns true if the thread should be visible in the Admin Inbox.
 */
export function isAdminThread(t: Thread): boolean {
  return !isPureAutomatedThread(t);
}

export interface QueueMetrics {
  isQueueEligible: boolean;
  position: number;
  aheadCount: number;
  estimatedMinutesMin: number;
  estimatedMinutesMax: number;
  estimatedMinutesText: string;
  status: "active" | "queued" | "snoozed" | "serving_now" | "not_queued";
  adminStatus: "available" | "busy" | "offline";
  workingHoursText?: string;
  deliveryStage?:
    | "in_queue"
    | "preparing_now"
    | "awaiting_login_proof"
    | "proof_received"
    | "awaiting_otp"
    | "otp_sent"
    | "completed"
    | "general_active";
  stageLabel?: string;
  accountSentAt?: string | null;
  proofReceivedAt?: string | null;
  otpSentAt?: string | null;
  lastCustomerActivityAt?: string | null;
  lastAdminActivityAt?: string | null;
  activeDeliveryItemId?: string | null;
  activeOrderItemId?: string | null;
  proofUrl?: string | null;
}

// Throttle processInactivityAndQueue so it doesn't run concurrently
let isProcessing = false;
let lastProcessedTime = 0;

/**
 * Scans open threads and enforces real server-side lifecycle rules:
 * 1. Suppresses ALL inactivity postponement and warnings whenever:
 *    - Account credentials have been sent and waiting for user login proof (awaiting_login_proof)
 *    - Login proof has been uploaded and waiting for admin OTP (proof_received)
 *    - Admin is actively working on the order or thread (WAITING_FOR_ADMIN, ORDER_PREPARATION)
 * 2. Does NOT spam multiple 5m/7m/9m warning messages into the chat.
 * 3. Gracefully closes non-order general support tickets only if inactive for >15 minutes in WAITING_FOR_USER mode.
 */
export async function processInactivityAndQueue(): Promise<void> {
  const nowMs = Date.now();
  // Don't run more frequently than once every 5 seconds
  if (isProcessing || nowMs - lastProcessedTime < 5000) return;

  isProcessing = true;
  lastProcessedTime = nowMs;

  try {
    /*
      Scoped in the query, not filtered afterwards.

      This called `listThreads()` and kept the open ones — which reads the
      document of every conversation the shop has ever had, closed ones
      included, and parses each of them in the Worker. Every minute, growing
      with the shop's whole history, to look at two fields.
    */
    const openThreads = await listOpenThreads();

    for (const thread of openThreads) {
      /*
        1. Check Regular Human Support (GENERAL_SUPPORT without Order)

        Not the assistant's own threads. `!thread.orderId` let every bot
        conversation in, and the assistant's reply used to set
        WAITING_FOR_USER — so fifteen minutes after a member's last message
        every one of them was told «تم تحويل المحادثة إلى الدعم الآلي» (it
        already was the assistant) and closed, and the next thing they typed
        was met with silence. A bot thread is ended by its own 24-hour expiry.
      */
      const isGeneralSupport =
        (thread.chatType === "GENERAL_SUPPORT" || !thread.orderId) &&
        thread.chatType !== "AUTOMATED_SUPPORT" &&
        thread.chatType !== "ORDER_SUPPORT" &&
        thread.chatType !== "DELIVERY";

      if (isGeneralSupport && (thread.mode === "WAITING_FOR_USER" || thread.lastAdminMessageAt)) {
        // Only consider inactivity if thread is explicitly WAITING_FOR_USER and not waiting for admin
        if (
          thread.needsAdmin ||
          thread.mode === "WAITING_FOR_ADMIN" ||
          thread.mode === "ADMIN_ACTIVE"
        ) {
          continue;
        }

        const lastActivity =
          thread.lastAdminMessageAt ||
          thread.lastAdminActivityAt ||
          thread.lastMessageAt ||
          thread.createdAt;
        const diffMs = nowMs - new Date(lastActivity).getTime();

        // 15 Minutes Inactivity Rule for general support tickets
        if (diffMs >= 15 * 60 * 1000 && thread.mode !== "AI_ACTIVE") {
          const autoCloseMsg = await appendMessage(thread.id, {
            senderRole: "system",
            kind: "system",
            body: {
              text: "تم تحويل المحادثة إلى الدعم الآلي لعدم وجود نشاط. يمكنك التحدث مع المساعد الآلي أو طلب الدعم البشري في أي وقت.",
            },
          });

          /*
            The mode goes back to the assistant; the *kind* does not.

            This used to rewrite `chatType` to `AUTOMATED_SUPPORT`, which
            retroactively relabelled a conversation somebody had with a person
            as a conversation with the bot — the badge in the member's history
            changed under them, and the record of a human support ticket
            stopped existing as one.

            It matters far more now that bot threads expire after 24 hours and
            are then deleted: a human support conversation relabelled here
            would have been swept away with them. `chatType` is what the
            expiry reads, so it is what must stay true.
          */
          const closed = await saveThread({
            ...thread,
            status: "closed",
            mode: "AI_ACTIVE",
            aiPaused: false,
            needsAdmin: false,
            humanRequested: false,
            lastMessageAt: autoCloseMsg.createdAt,
            lastMessagePreview: previewText(autoCloseMsg),
          });

          await chatRealtime.broadcastThread(closed);
          continue;
        }
      }

      // 2. Check Order Fulfillment Queue (ORDER_SUPPORT or with orderId)
      const isOrderSupport =
        Boolean(thread.orderId) ||
        thread.chatType === "ORDER_SUPPORT" ||
        thread.chatType === "DELIVERY";

      if (isOrderSupport && thread.status === "open") {
        /*
          The cheap checks first. The delivery rows used to be read for every
          open order conversation on every minute's run — 163,000 D1 queries a
          day (2026-12-04) — although only a conversation that is about to be
          snoozed needs them. Same rules, same outcome; the rows are read last.
        */
        if (
          thread.needsAdmin ||
          thread.mode === "WAITING_FOR_ADMIN" ||
          thread.mode === "ORDER_PREPARATION" ||
          thread.mode === "ADMIN_ACTIVE"
        ) {
          continue;
        }

        // Only if the thread is purely in WAITING_FOR_USER for a custom inquiry and completely silent for > 20 minutes:
        const lastAdminTime = thread.lastAdminMessageAt || thread.lastAdminActivityAt;
        if (!lastAdminTime) continue;

        const diffMs = nowMs - new Date(lastAdminTime).getTime();
        const diffMinutes = Math.floor(diffMs / 60000);
        if (diffMinutes < 20 || thread.queueStatus === "snoozed") continue;

        // Check if there are active delivery items in D1
        let deliveryItems: Array<{ status: string; sent_at?: string; proof_received_at?: string }> =
          [];
        if (thread.orderId && (await import("./d1.server").then((m) => m.d1Ready()))) {
          try {
            deliveryItems = await d1All<{
              status: string;
              sent_at?: string;
              proof_received_at?: string;
            }>(
              `SELECT status, sent_at, proof_received_at FROM order_delivery_items WHERE order_id = ? AND archived_at IS NULL`,
              thread.orderId,
            );
          } catch {
            deliveryItems = [];
          }
        }

        const hasSentAwaitingProof = deliveryItems.some((item) => item.status === "sent");
        const hasProofReceived = deliveryItems.some((item) => item.status === "proof_received");
        const hasActiveOtp = deliveryItems.some((item) => item.status === "otp_sent");

        // CRITICAL RULE:
        // NEVER send inactivity warnings or snooze if:
        // - Waiting for customer login proof (awaiting_login_proof)
        // - Waiting for admin OTP (proof_received)
        // - Waiting for admin action (needsAdmin, WAITING_FOR_ADMIN, ORDER_PREPARATION) — checked above
        // - OTP has been sent and testing (otp_sent)
        if (hasSentAwaitingProof || hasProofReceived || hasActiveOtp) {
          continue;
        }

        // Silent for 20+ minutes and not yet snoozed (both checked above).
        {
          const nowIso = new Date().toISOString();
          const snoozeMsg = await appendMessage(thread.id, {
            senderRole: "system",
            kind: "system",
            body: {
              text: "⏸️ تم تأجيل دورك في طابور التجهيز لعدم وجود نشاط. عند عودتك وإرسال أي رسالة، سيتم استئناف خدمتك فوراً.",
            },
          });

          const snoozed = await saveThread({
            ...thread,
            queueStatus: "snoozed",
            queueSnoozedAt: nowIso,
            mode: "WAITING_FOR_USER",
            lastMessageAt: snoozeMsg.createdAt,
            lastMessagePreview: previewText(snoozeMsg),
          });

          await chatRealtime.broadcastThread(snoozed);
        }
      }
    }
  } catch (err) {
    console.error("[processInactivityAndQueue] error:", err);
  } finally {
    isProcessing = false;
  }
}

/**
 * The state a customer's message puts an order or human conversation in.
 *
 * Pure, so the rules below can be pinned without a database:
 *
 *  - **A closed conversation opens again.** It used to be flagged
 *    `needsAdmin` and WAITING_FOR_ADMIN while its status stayed "closed" — and
 *    every admin list skips a closed thread, so the customer who wrote back
 *    after «تم الإغلاق» waited for an answer nobody could see was owed.
 *  - **The place in the queue is kept.** `queueEnteredAt` was reset on every
 *    message, so a customer who asked "any news?" went to the back of the
 *    line each time they asked. It is set when the customer *enters* the
 *    queue: first time, back from a snooze, or reopening a closed thread.
 */
export function customerReentryState(thread: Thread, nowIso: string): Thread {
  const wasSnoozed = thread.queueStatus === "snoozed";
  const wasClosed = thread.status === "closed";
  const entersQueue = wasSnoozed || wasClosed || !thread.queueEnteredAt;
  return {
    ...thread,
    status: "open",
    queueStatus: "queued",
    ...(entersQueue ? { queueEnteredAt: nowIso } : {}),
    inactivityReminders: [], // Reset reminders
    mode: thread.orderId ? "ORDER_PREPARATION" : "WAITING_FOR_ADMIN",
    needsAdmin: true,
    aiPaused: true,
  };
}

/**
 * Handle a customer sending a message in an order or human conversation:
 * waiting for the shop again, reopened if it was closed, back in the queue
 * after a snooze.
 */
export async function handleCustomerQueueReentry(thread: Thread): Promise<Thread> {
  const isOrderOrHuman =
    Boolean(thread.orderId) ||
    thread.chatType === "ORDER_SUPPORT" ||
    thread.chatType === "DELIVERY" ||
    thread.chatType === "GENERAL_SUPPORT";

  if (!isOrderOrHuman) return thread;

  const nowIso = new Date().toISOString();
  const wasSnoozed = thread.queueStatus === "snoozed";
  const wasClosed = thread.status === "closed";
  const updated = customerReentryState(thread, nowIso);

  if (wasSnoozed) {
    await appendMessage(thread.id, {
      senderRole: "system",
      kind: "system",
      body: {
        text: "👋 مرحباً بعودتك! تم إدراج طلبك في طابور التجهيز مجدداً، وسيتم خدمتك حال وصول دورك في الطابور.",
      },
    });
  }

  const saved = await saveThread(updated);
  if (wasSnoozed || wasClosed) await chatRealtime.broadcastThread(saved);
  return saved;
}

/**
 * Record that the shop wrote into a conversation, from wherever it wrote.
 *
 * The inbox, a reply typed in Telegram, and the queue's reminder each kept
 * their own version of this, and the Telegram one did nothing at all: the
 * reply reached the customer while the conversation stayed on «بانتظاري»
 * with yesterday's preview. See `applyAdminReply` for what a reply and a
 * reminder each change. Saves and tells both screens.
 */
export async function recordAdminReply(
  thread: Thread,
  message: Pick<ChatMessage, "createdAt" | "kind" | "body">,
  options: { reminder?: boolean; preview?: string } = {},
): Promise<Thread> {
  const saved = await saveThread(applyAdminReply(thread, message, options));
  await chatRealtime.broadcastThread(saved);
  return saved;
}

/**
 * Skip a customer in the queue (move to the end).
 */
export async function skipQueueCustomer(threadId: string): Promise<Thread | null> {
  const thread = await getThread(threadId);
  if (!thread) return null;

  const nowIso = new Date().toISOString();
  await appendMessage(thread.id, {
    senderRole: "system",
    kind: "system",
    body: {
      text: "تم تأجيل دورك في طابور التجهيز من قبل المشرف وسيتم استئنافه لاحقاً.",
    },
  });

  const updated = await saveThread({
    ...thread,
    queueStatus: "snoozed",
    queueSnoozedAt: nowIso,
    queueEnteredAt: nowIso, // Pushed to back
    mode: "WAITING_FOR_USER",
  });

  await chatRealtime.broadcastThread(updated);

  return updated;
}

/**
 * Resume a customer in the queue manually (bring to front/active).
 */
export async function resumeQueueCustomer(threadId: string): Promise<Thread | null> {
  const thread = await getThread(threadId);
  if (!thread) return null;

  // Set entry time to past so they are at the front of FIFO queue
  const oldIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  await appendMessage(thread.id, {
    senderRole: "system",
    kind: "system",
    body: {
      text: "تم استئناف دورك في طابور التجهيز الآن مع المشرف.",
    },
  });

  const updated = await saveThread({
    ...thread,
    queueStatus: "active",
    queueEnteredAt: oldIso,
    inactivityReminders: [],
    mode: thread.orderId ? "ORDER_PREPARATION" : "ADMIN_ACTIVE",
    needsAdmin: true,
    aiPaused: true,
  });

  await chatRealtime.broadcastThread(updated);

  return updated;
}

/**
 * Determines whether a thread is an active digital order requiring preparation and delivery.
 * Excludes human support, automated support, game requests, and general inquiries.
 */
export function isDigitalOrderPreparationThread(t: Thread): boolean {
  if (t.chatType === "GENERAL_SUPPORT" || t.chatType === "AUTOMATED_SUPPORT") return false;
  return Boolean(
    t.orderId ||
    t.chatType === "ORDER_SUPPORT" ||
    t.chatType === "DELIVERY" ||
    t.mode === "ORDER_PREPARATION",
  );
}

/**
 * Real-time queue metrics calculation based on true backend state & D1 records.
 * Strictly calculates queue position, stage, and real timestamps.
 */
export async function calculateQueueMetrics(threadOrOrderId: string): Promise<QueueMetrics> {
  const availability = await getAdminAvailabilityStatus();
  /*
    The queue is made of open threads, and the one being asked about may not be
    one: a closed conversation can still ask for its metrics. So the queue is
    read as the queue, and the subject is looked up by its own id — rather than
    both being found by scanning every thread in the shop, on a customer's
    request rather than on a cron.
  */
  const [openThreads, unfinishedOrderIds] = await Promise.all([
    listOpenThreads(),
    listUnfinishedOrderIds(),
  ]);
  const targetThread =
    openThreads.find((t) => t.id === threadOrOrderId || t.orderId === threadOrOrderId) ??
    (await findThreadByIdOrOrder(threadOrOrderId));

  const orderId =
    targetThread?.orderId ||
    (threadOrOrderId.startsWith("ord_") || threadOrOrderId.length > 10
      ? threadOrOrderId
      : undefined);

  // Read real D1 delivery records for this order if present
  let deliveryRows: Array<{
    id: string;
    order_item_id: string;
    status: string;
    sent_at?: string | null;
    proof_received_at?: string | null;
    proof_url?: string | null;
    otp_sent_at?: string | null;
  }> = [];

  if (orderId && (await import("./d1.server").then((m) => m.d1Ready()))) {
    try {
      deliveryRows = await d1All<{
        id: string;
        order_item_id: string;
        status: string;
        sent_at?: string | null;
        proof_received_at?: string | null;
        proof_url?: string | null;
        otp_sent_at?: string | null;
      }>(
        `SELECT id, order_item_id, status, sent_at, proof_received_at, proof_url, otp_sent_at
         FROM order_delivery_items
         WHERE order_id = ? AND archived_at IS NULL
         ORDER BY id ASC`,
        orderId,
      );
    } catch {
      deliveryRows = [];
    }
  }

  // Active delivery stage resolution
  let deliveryStage: QueueMetrics["deliveryStage"] = undefined;
  let stageLabel: string | undefined = undefined;
  let accountSentAt: string | null = null;
  let proofReceivedAt: string | null = null;
  let otpSentAt: string | null = null;
  let activeDeliveryItemId: string | null = null;
  let activeOrderItemId: string | null = null;
  let proofUrl: string | null = null;

  if (deliveryRows.length > 0) {
    const sentItem = deliveryRows.find((r) => r.status === "sent");
    const proofItem = deliveryRows.find((r) => r.status === "proof_received");
    const otpItem = deliveryRows.find((r) => r.status === "otp_sent");
    const allCompleted = deliveryRows.every((r) => r.status === "completed");

    if (sentItem) {
      deliveryStage = "awaiting_login_proof";
      stageLabel = "بانتظار إثبات تسجيل الدخول";
      activeDeliveryItemId = sentItem.id;
      activeOrderItemId = sentItem.order_item_id;
      accountSentAt = sentItem.sent_at || null;
    } else if (proofItem) {
      deliveryStage = "proof_received";
      stageLabel = "تم استلام الإثبات، بانتظار OTP";
      activeDeliveryItemId = proofItem.id;
      activeOrderItemId = proofItem.order_item_id;
      accountSentAt = proofItem.sent_at || null;
      proofReceivedAt = proofItem.proof_received_at || null;
      proofUrl = proofItem.proof_url || null;
    } else if (otpItem) {
      deliveryStage = "otp_sent";
      stageLabel = "تم إرسال كود OTP";
      activeDeliveryItemId = otpItem.id;
      activeOrderItemId = otpItem.order_item_id;
      accountSentAt = otpItem.sent_at || null;
      proofReceivedAt = otpItem.proof_received_at || null;
      otpSentAt = otpItem.otp_sent_at || null;
      proofUrl = otpItem.proof_url || null;
    } else if (allCompleted) {
      deliveryStage = "completed";
      stageLabel = "مكتمل ومسلّم";
    }
  }

  /*
    The queue is the work still waiting, not the conversations still open.

    A customer was shown «السابع في الطابور» with nobody in front of them. The
    filter below asked only whether a thread carries an order id, and a
    conversation stays open long after its order is delivered — so every order
    the shop had ever completed was still standing in the queue, and the number
    only ever grew.

    So the order's own state decides. A thread whose order is completed,
    cancelled, awaiting the customer's confirmation or sitting in a delivery
    issue is no longer work the admin is about to reach, and it is not counted.
    A thread with no order id at all is left as it was: there is no order to
    ask about, and dropping it would empty the queue of the general-support
    conversations that legitimately belong in it.
  */
  const isWaitingOnAdmin = (t: Thread): boolean =>
    !t.orderId || unfinishedOrderIds.has(String(t.orderId));

  const queueThreads = openThreads.filter((t) => {
    if (isPureAutomatedThread(t)) return false;
    if (t.queueStatus === "snoozed") return false;
    if (!isWaitingOnAdmin(t)) return false;
    return isDigitalOrderPreparationThread(t);
  });

  // Sort FIFO by queueEnteredAt / createdAt
  queueThreads.sort((a, b) => {
    const timeA = new Date(a.queueEnteredAt || a.createdAt).getTime();
    const timeB = new Date(b.queueEnteredAt || b.createdAt).getTime();
    return timeA - timeB;
  });

  const index = queueThreads.findIndex(
    (t) => t.id === threadOrOrderId || t.orderId === threadOrOrderId,
  );

  const adminStatus: "available" | "busy" | "offline" = !availability.isAvailable
    ? "offline"
    : queueThreads.length > 3
      ? "busy"
      : "available";

  const lastCustomerActivityAt =
    targetThread?.lastUserMessageAt ||
    targetThread?.lastUserActivityAt ||
    ((targetThread as any)?.senderRole === "user" ? targetThread?.lastMessageAt : null) ||
    null;

  const lastAdminActivityAt =
    targetThread?.lastAdminMessageAt ||
    targetThread?.lastAdminActivityAt ||
    ((targetThread as any)?.senderRole === "admin" ? targetThread?.lastMessageAt : null) ||
    null;

  if (index === -1) {
    /*
      Not in the queue. Either the conversation is not queue work at all, or —
      and this is the case the old code got wrong — its own order is finished,
      in which case telling the customer they are «الأول في الطابور» is as
      wrong as telling them they are seventh.
    */
    const isEligible = targetThread
      ? isDigitalOrderPreparationThread(targetThread) && isWaitingOnAdmin(targetThread)
      : Boolean(orderId) && unfinishedOrderIds.has(String(orderId));

    return {
      isQueueEligible: isEligible,
      position: isEligible ? 1 : 0,
      aheadCount: 0,
      estimatedMinutesMin: isEligible ? 1 : 0,
      estimatedMinutesMax: isEligible ? 3 : 0,
      estimatedMinutesText: isEligible ? "1 - 3 دقائق" : "غير مدرج بالطابور",
      status: isEligible ? "active" : "not_queued",
      adminStatus,
      workingHoursText: availability.workingHoursText,
      deliveryStage: deliveryStage || (isEligible ? "preparing_now" : "general_active"),
      stageLabel,
      accountSentAt,
      proofReceivedAt,
      otpSentAt,
      lastCustomerActivityAt,
      lastAdminActivityAt,
      activeDeliveryItemId,
      activeOrderItemId,
      proofUrl,
    };
  }

  const position = index + 1;
  const aheadCount = index;
  const isFirst = index === 0;
  const status = isFirst ? "serving_now" : "queued";
  const estimatedMinutesMin = isFirst ? 1 : Math.max(2, aheadCount * 2);
  const estimatedMinutesMax = isFirst ? 3 : Math.max(4, aheadCount * 3 + 2);
  const estimatedMinutesText = isFirst
    ? "دورك الآن"
    : `${estimatedMinutesMin}–${estimatedMinutesMax} دقيقة`;

  return {
    isQueueEligible: true,
    position,
    aheadCount,
    estimatedMinutesMin,
    estimatedMinutesMax,
    estimatedMinutesText,
    status,
    adminStatus,
    workingHoursText: availability.workingHoursText,
    deliveryStage: deliveryStage || (isFirst ? "preparing_now" : "in_queue"),
    stageLabel,
    accountSentAt,
    proofReceivedAt,
    otpSentAt,
    lastCustomerActivityAt,
    lastAdminActivityAt,
    activeDeliveryItemId,
    activeOrderItemId,
    proofUrl,
  };
}
