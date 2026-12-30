import { redactSecrets } from "@/lib/support/sensitive";
import { createFileRoute } from "@tanstack/react-router";

import {
  appendMessage,
  appendMessageOnce,
  getMessageByClientId,
  getPaginatedMessages,
  getRecentMessages,
  searchMessagesInThread,
  getThread,
  getOrder,
  listThreadsByUser,
  saveThread,
  getAdminAvailabilityStatus,
  recordAdminActivity,
  getAdminAvailabilityConfig,
  saveAdminAvailabilityConfig,
  findUserById,
} from "@/lib/db.server";
import { body, guard, json } from "@/lib/http.server";
import { requireUser, requireAdmin } from "@/lib/session.server";
import { buildSupportContext } from "@/lib/support-context.server";
import { suggestAdminReplies } from "@/lib/support/admin-suggestions";
import { supportAnswer } from "@/lib/support/engine";
import { imageAnswer } from "@/lib/support/images";
import { understand } from "@/lib/support/understand.server";
import { chatRealtime } from "@/lib/chat-realtime.server";
import {
  handleCustomerQueueReentry,
  skipQueueCustomer,
  resumeQueueCustomer,
  calculateQueueMetrics,
  recordAdminReply,
} from "@/lib/chat-queue.server";
import {
  applyHandOver,
  clampPreview,
  isAssistantThread,
  isOrderThread,
  MEMBER_MESSAGE_KINDS,
} from "@/lib/chat-thread-state";

import type {
  MessageKind,
  ThreadMode,
  ChatType,
  AdminAvailabilityConfig,
  AdminAvailabilityStatus,
  Thread,
  Order,
} from "@/lib/types";
import { randomId } from "@/lib/crypto.server";
import { consumeRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import {
  redactMessageForMember,
  redactSenderForMember,
  redactTyperForMember,
  STAFF_TEAM_NAME,
} from "@/lib/redaction";
import { canAccessThread } from "@/lib/thread-access";
import {
  isConversationVoiceUrl,
  isOwnUploadUrl,
  isOwnVoiceUrl,
  isVideoUploadUrl,
} from "@/lib/uploads";

/** Modes where the automated assistant must stay silent (read-only). */
const SILENT_MODES: ThreadMode[] = [
  "ADMIN_ONLY",
  "ORDER_PREPARATION",
  "ADMIN_ACTIVE",
  "ESCALATED",
  "WAITING_FOR_ADMIN",
];

const CHAT_TYPES: ChatType[] = [
  "GENERAL_SUPPORT",
  "AUTOMATED_SUPPORT",
  "ORDER_SUPPORT",
  "DELIVERY",
];
/** What a member may open by themselves. An order thread only for their own order. */
const MEMBER_CHAT_TYPES: ChatType[] = ["AUTOMATED_SUPPORT", "GENERAL_SUPPORT", "ORDER_SUPPORT"];

const UNAVAILABLE = {
  error: "unavailable",
  message: "تعذر تحميل المحادثات الآن، حاول مرة أخرى بعد قليل",
};

/** A failed status read must not promise a live agent or prevent opening chat. */
async function readAvailability(): Promise<
  AdminAvailabilityStatus | { isAvailable: false; workingHoursText: string }
> {
  try {
    return await getAdminAvailabilityStatus();
  } catch (availErr) {
    console.warn("[chat:GET:availability_failed]", availErr);
    return { isAvailable: false, workingHoursText: "" };
  }
}

/*
  Rate limits, one per kind of action.

  There was one bucket — 90 per ten minutes — for everything a member's chat
  posts: every typing ping, every presence heartbeat, every read receipt, and
  the messages themselves. A member typing a long message spent the budget on
  "is typing…" and was then refused the send. Each also cost a D1 write.

  Typing and presence are now counted in the isolate's memory: they are
  ephemeral, they live in the Durable Object, and a per-isolate cap is enough
  to stop a flood. Everything that writes to D1 keeps a D1 counter of its own,
  sends keyed on the member across addresses so switching networks does not
  reset it.
*/
const ephemeralHits = new Map<string, { count: number; resetAt: number }>();

function allowEphemeral(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  if (ephemeralHits.size > 5000) {
    for (const [k, v] of ephemeralHits) if (v.resetAt <= now) ephemeralHits.delete(k);
    if (ephemeralHits.size > 5000) ephemeralHits.clear();
  }
  const hit = ephemeralHits.get(key);
  if (!hit || hit.resetAt <= now) {
    ephemeralHits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  hit.count += 1;
  return hit.count <= limit;
}

type PostAction = string | undefined;

/** The limit for one POST, or null when it is allowed. Members only. */
async function chatPostLimit(
  request: Request,
  userId: string,
  action: PostAction,
  create: boolean,
): Promise<Response | null> {
  switch (action) {
    case "typing":
    case "presence":
      return allowEphemeral(`live:${userId}`, 120, 60_000) ? null : rateLimitResponse(30);
    case "search":
    case "get_admin_availability":
      return allowEphemeral(`read:${userId}`, 30, 60_000) ? null : rateLimitResponse(30);
    case "mark_read": {
      const t = await consumeRateLimit(request, "chat-read", 120, 10 * 60, userId, {
        anyAddress: true,
      });
      return t.allowed ? null : rateLimitResponse(t.retryAfter);
    }
    case "open_ticket":
    case "request_human": {
      const t = await consumeRateLimit(request, "chat-human", 10, 10 * 60, userId, {
        anyAddress: true,
      });
      return t.allowed ? null : rateLimitResponse(t.retryAfter);
    }
    default: {
      if (create) {
        const t = await consumeRateLimit(request, "chat-create", 30, 60 * 60, userId, {
          anyAddress: true,
        });
        return t.allowed ? null : rateLimitResponse(t.retryAfter);
      }
      const t = await consumeRateLimit(request, "chat-send", 60, 10 * 60, userId, {
        anyAddress: true,
      });
      return t.allowed ? null : rateLimitResponse(t.retryAfter);
    }
  }
}

/*
  Who owns a thread, remembered in the isolate for the typing and presence
  pings. Ownership never changes, and reading the whole thread document from
  D1 on every "is typing…" was the most frequent read the chat made.
*/
const threadOwners = new Map<string, { userId: string; at: number }>();

async function threadOwner(threadId: string): Promise<string | undefined> {
  const hit = threadOwners.get(threadId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.userId;
  const thread = await getThread(threadId);
  if (!thread) return undefined;
  if (threadOwners.size > 2000) threadOwners.clear();
  threadOwners.set(threadId, { userId: thread.userId, at: Date.now() });
  return thread.userId;
}

/**
 * Tell the admins a member is waiting for a person.
 *
 * Through the outbox, like every other admin notification: this used to be a
 * `void` promise with no `waitUntil`, which a Worker may drop the moment the
 * response is sent, and nothing retried it. Keyed on the thread and on the
 * moment it was handed over (`escalatedAt`, stamped once per hand-over), so a
 * retried delivery or a member tapping the button again is one card, while a
 * later request in the same thread is its own.
 *
 * Sent as a customer-message card, which the consumer already dispatches and
 * which an admin can answer by replying to it in Telegram.
 */
async function notifyHumanRequest(
  thread: Thread,
  user: { id: string; name?: string; phone?: string; username?: string },
  customerText?: string,
): Promise<void> {
  // Telegram checks the full customer message for sensitive content before shortening it.
  const payload = {
    thread: {
      id: thread.id,
      subject: thread.subject,
      ...(thread.orderId ? { orderId: thread.orderId } : {}),
      ...(thread.chatType ? { chatType: thread.chatType } : {}),
    },
    message: {
      text: `🙋 طلب التحدث مع الإدارة${customerText ? `\n${customerText}` : ""}`,
      senderRole: "user" as const,
    },
    user: { id: user.id, name: user.name, phone: user.phone, username: user.username },
  };
  const stamp = thread.escalatedAt || thread.createdAt;
  try {
    const { enqueueNotification } = await import("@/lib/notification-outbox.server");
    await enqueueNotification(
      {
        type: "telegram_admin_customer_message",
        payload,
        dedupeKey: `human_request:${thread.id}:${stamp}`,
      },
      async () => {
        const { notifyAdminCustomerMessage } = await import("@/lib/telegram-notifications.server");
        return notifyAdminCustomerMessage(payload);
      },
    );
  } catch (err) {
    console.error("[chat:human_support_notify_failed]", err);
  }
}

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const user = await requireUser(request);
          const url = new URL(request.url);
          const threadId =
            url.searchParams.get("threadId") || url.searchParams.get("conversationId") || undefined;
          const orderId =
            url.searchParams.get("orderId") || url.searchParams.get("initialOrderId") || undefined;
          const streamParam = url.searchParams.get("stream");
          const actionParam = url.searchParams.get("action");
          const surfaceParam =
            url.searchParams.get("surface") === "admin" && user.isAdmin ? "admin" : "store";

          if (!threadId && !orderId) {
            // Store chat is always personal: even an admin only sees their own
            // threads here. All-customer inbox lives in the admin dashboard.
            // The member's last conversation can only resume after this read.
            const availability = readAvailability();
            let filtered: Thread[] = [];
            try {
              filtered = await listThreadsByUser(user.id);
            } catch (listErr) {
              /*
                A 503, not an empty list. Answering `[]` told the member they
                had no conversations at all — and the screen offered to start a
                new one — when the database had merely failed to answer.
              */
              console.error(
                `[chat:GET:listThreadsByUser_failed] user_id=${user.id} HTTP_status=503 D1_error=${listErr instanceof Error ? listErr.message : String(listErr)} endpoint=/api/chat`,
                listErr,
              );
              return json(UNAVAILABLE, { status: 503 });
            }
            let adminAvailabilityConfig: any = undefined;
            if (user.isAdmin) {
              try {
                adminAvailabilityConfig = await getAdminAvailabilityConfig();
              } catch (configErr) {
                console.warn("[chat:GET:adminAvailabilityConfig_failed]", configErr);
              }
            }

            return json({
              threads: filtered,
              adminAvailability: await availability,
              ...(adminAvailabilityConfig ? { adminAvailabilityConfig } : {}),
            });
          }

          // Robust conversation resolution by threadId and/or orderId
          let thread: Thread | undefined = undefined;
          let linkedOrder: Order | undefined = undefined;

          // 1. Direct thread lookup
          if (threadId) {
            try {
              thread = await getThread(threadId);
            } catch (tErr) {
              console.warn(
                `[chat:GET:getThread_error] conversation_id=${threadId} user_id=${user.id} D1_error=${tErr instanceof Error ? tErr.message : String(tErr)} endpoint=/api/chat`,
                tErr,
              );
            }
          }

          // 2. Order lookup (if orderId is provided OR if threadId might be an order code/ID)
          const targetOrderId = !thread ? orderId || threadId : undefined;
          if (targetOrderId) {
            try {
              linkedOrder = await getOrder(targetOrderId);
              if (linkedOrder && !thread && linkedOrder.threadId) {
                thread = await getThread(linkedOrder.threadId);
              }
            } catch (oErr) {
              console.warn(
                `[chat:GET:getOrder_error] order_id=${targetOrderId} user_id=${user.id} D1_error=${oErr instanceof Error ? oErr.message : String(oErr)} endpoint=/api/chat`,
                oErr,
              );
            }
          }

          // An existing conversation owns its order relation. Staff and the
          // thread owner already have access without a second document read.
          if (thread?.orderId && !user.isAdmin && thread.userId !== user.id && !linkedOrder) {
            try {
              linkedOrder = await getOrder(thread.orderId);
            } catch (orderFetchErr) {
              console.warn("[chat:GET:fetchLinkedOrder_failed]", orderFetchErr);
            }
          }

          // 4. Auto-healing: If an order exists for the user but its support thread row was missing
          if (!thread && linkedOrder && (linkedOrder.userId === user.id || user.isAdmin)) {
            const newThreadId = linkedOrder.threadId || `thr_${linkedOrder.id}`;
            const now = new Date().toISOString();
            thread = {
              id: newThreadId,
              userId: linkedOrder.userId,
              userName: linkedOrder.userName || user.name,
              orderId: linkedOrder.id,
              chatType: "ORDER_SUPPORT",
              subject: `طلب ${linkedOrder.code}`,
              status: "open",
              mode: "ADMIN_ACTIVE",
              lastMessageAt: linkedOrder.createdAt || now,
              createdAt: linkedOrder.createdAt || now,
            };
            try {
              await saveThread(thread);
            } catch (saveErr) {
              console.warn("[chat:GET:auto_heal_thread_failed]", saveErr);
            }
          }

          // 5. Access control verification:
          // Must be owner of thread OR owner of linked order OR admin
          const isThreadOwner = thread ? thread.userId === user.id : false;
          const isOrderOwner = linkedOrder ? linkedOrder.userId === user.id : false;
          const hasAccess =
            user.isAdmin ||
            isThreadOwner ||
            isOrderOwner ||
            (thread
              ? canAccessThread({
                  viewerId: user.id,
                  isAdmin: Boolean(user.isAdmin),
                  threadUserId: thread.userId,
                  surface: surfaceParam,
                })
              : false);

          if (!thread || !hasAccess) {
            console.warn(
              `[chat:GET:not_found] conversation_id=${threadId || "none"} order_id=${orderId || linkedOrder?.id || "none"} user_id=${user.id} is_admin=${Boolean(user.isAdmin)} HTTP_status=404 endpoint=/api/chat`,
            );
            return json(
              {
                error: "not_found",
                message: "المحادثة غير موجودة أو لا تملك صلاحية الوصول إليها",
              },
              { status: 404 },
            );
          }

          if (actionParam === "queue") {
            return json({
              queueMetrics: isOrderThread(thread)
                ? await calculateQueueMetrics(thread.orderId || thread.id)
                : null,
            });
          }

          // Both chat screens already send a presence heartbeat and connect
          // to the live stream. Their first page should only need messages.
          const pageOnly = url.searchParams.get("pageOnly") === "1";
          if (!pageOnly) {
            try {
              await chatRealtime.recordPresence(thread.id, user.id);
            } catch (pErr) {
              console.warn("[chat:GET:recordPresence_failed]", pErr);
            }
          }

          // Handle Search Query
          if (actionParam === "search") {
            const q = url.searchParams.get("q") || "";
            try {
              const results = await searchMessagesInThread(thread.id, q, 30);
              // A member's search shows staff hits as the team, like the messages.
              return json({
                results: user.isAdmin ? results : results.map(redactSenderForMember),
              });
            } catch (sErr) {
              console.error(
                `[chat:GET:search_failed] conversation_id=${thread.id} user_id=${user.id}`,
                sErr,
              );
              return json({ results: [] });
            }
          }

          // Handle Server-Sent Events (SSE) Stream
          const viewer = user.isAdmin ? "admin" : "member";
          if (streamParam === "1" || request.headers.get("accept")?.includes("text/event-stream")) {
            const streamResponse = await chatRealtime.getStreamResponse(thread.id, request, viewer);
            if (streamResponse) {
              return streamResponse;
            }

            const currentThreadId = thread.id;
            const encoder = new TextEncoder();
            const stream = new ReadableStream({
              start(controller) {
                // Send initial greeting event
                controller.enqueue(
                  encoder.encode(
                    `event: connected\ndata: ${JSON.stringify({ threadId: currentThreadId, time: new Date().toISOString() })}\n\n`,
                  ),
                );

                const unsubscribe = chatRealtime.subscribe(
                  currentThreadId,
                  (event) => {
                    try {
                      controller.enqueue(
                        encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`),
                      );
                    } catch {
                      // Stream closed
                    }
                  },
                  viewer,
                );

                const pingInterval = setInterval(() => {
                  try {
                    controller.enqueue(
                      encoder.encode(
                        `event: ping\ndata: ${JSON.stringify({ time: Date.now() })}\n\n`,
                      ),
                    );
                  } catch {
                    clearInterval(pingInterval);
                  }
                }, 15000);

                request.signal.addEventListener("abort", () => {
                  clearInterval(pingInterval);
                  unsubscribe();
                  try {
                    controller.close();
                  } catch {
                    // ignore
                  }
                });
              },
            });

            return new Response(stream, {
              headers: {
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache, no-transform",
                Connection: "keep-alive",
              },
            });
          }

          /*
            Paginated messages (default limit: 20).

            `after=<createdAt>,<id>` (or a `nextCursor`-style cursor) returns
            what arrived after that message, oldest first, at most `limit` —
            for a screen catching up after its stream dropped. `hasMore` then
            means the gap is bigger than one page: reload the newest page.
          */
          const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 20, 1), 50);
          const before = url.searchParams.get("before") || undefined;
          const around = url.searchParams.get("around") || undefined;
          const after = url.searchParams.get("after") || undefined;

          let paginated: {
            messages: any[];
            hasMore: boolean;
            nextCursor: string | null;
            totalCount: number;
          };
          try {
            paginated = await getPaginatedMessages(thread.id, {
              limit, before, around, after, includeTotal: !pageOnly,
            });
          } catch (d1Err: any) {
            /*
              A 503, and no fallback. The fallback read the whole conversation
              with no LIMIT — on the very request that had just failed, at the
              moment the database was struggling — and when that failed too it
              answered 200 with no messages, which the screen showed as an
              empty conversation.
            */
            console.error(
              `[chat:GET:messages_failed] conversation_id=${thread.id} order_id=${thread.orderId || "none"} user_id=${user.id} HTTP_status=503 D1_error=${d1Err?.message || String(d1Err)} endpoint=/api/chat`,
              d1Err,
            );
            return json(UNAVAILABLE, { status: 503 });
          }

          const visible = user.isAdmin
            ? paginated.messages
            : paginated.messages.map(redactMessageForMember);

          if (pageOnly) {
            return json({
              thread,
              messages: visible,
              hasMore: paginated.hasMore,
              nextCursor: paginated.nextCursor,
              totalCount: paginated.totalCount,
            });
          }

          const availability = await readAvailability();
          let typers: any[] = [];
          try {
            typers = (await chatRealtime.getActiveTypers(thread.id))
              .filter((t) => t.userId !== user.id)
              .map((t) => (user.isAdmin ? t : redactTyperForMember(t)));
          } catch (typerErr) {
            console.warn("[chat:GET:typers_failed]", typerErr);
          }

          let isOtherOnline = false;
          try {
            isOtherOnline = user.isAdmin
              ? await chatRealtime.isUserOnline(thread.id, thread.userId)
              : availability.isAvailable;
          } catch (onlineErr) {
            console.warn("[chat:GET:isUserOnline_failed]", onlineErr);
          }

          /*
            Only an order conversation has a queue place. This read every open
            thread and every unfinished order on each load of every
            conversation, the assistant's included, to answer "not queued".
            Nor on a catch-up read, which asks only for new messages.
          */
          let queueMetrics: any = null;
          if (isOrderThread(thread) && !after) {
            try {
              queueMetrics = await calculateQueueMetrics(thread.orderId || thread.id);
            } catch (qErr) {
              console.warn("[chat:calculateQueueMetrics_failed]", qErr);
            }
          }

          let adminAvailabilityConfig: any = undefined;
          if (user.isAdmin && !after) {
            try {
              adminAvailabilityConfig = await getAdminAvailabilityConfig();
            } catch (configErr) {
              console.warn("[chat:GET:adminAvailabilityConfig_failed]", configErr);
            }
          }

          return json({
            thread,
            messages: visible,
            hasMore: paginated.hasMore,
            nextCursor: paginated.nextCursor,
            totalCount: paginated.totalCount,
            adminAvailability: availability,
            queueMetrics,
            typers,
            isOnline: isOtherOnline,
            ...(adminAvailabilityConfig ? { adminAvailabilityConfig } : {}),
          });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const user = await requireUser(request);
          const data = await body<{
            action?:
              | "request_human"
              | "open_ticket"
              | "get_admin_availability"
              | "admin_activity"
              | "set_admin_availability"
              | "create_thread"
              | "typing"
              | "presence"
              | "mark_read"
              | "search"
              | "skip_queue"
              | "resume_queue"
              | "queue_reminder"
              | "reply_suggestions";
            threadId?: string;
            chatType?: ChatType;
            kind?: MessageKind;
            text?: string;
            imageUrl?: string;
            /** A voice note uploaded to `/api/upload`, and how long it runs. */
            audioUrl?: string;
            durationMs?: number;
            close?: boolean;
            create?: boolean;
            subject?: string;
            orderId?: string;
            isTyping?: boolean;
            clientMessageId?: string;
            q?: string;
            surface?: "store" | "admin";
            body?: any;
            /** admin availability config */
            adminAvailabilityConfig?: Partial<AdminAvailabilityConfig>;
            /** admin controls */
            mode?: ThreadMode;
            aiPaused?: boolean;
            /** client context signals */
            pageContext?: { path?: string; productId?: string; productTitle?: string };
            viewHistory?: { productId: string; title: string }[];
          }>(request);
          if (!user.isAdmin) {
            const limited = await chatPostLimit(
              request,
              user.id,
              data.action,
              Boolean(data.create && !data.threadId),
            );
            if (limited) return limited;
          }
          const surface = data.surface === "admin" && user.isAdmin ? "admin" : "store";

          // Ephemeral typing: the Durable Object's memory, never a D1 write.
          if (data.action === "typing" && data.threadId) {
            const owner = await threadOwner(data.threadId);
            if (
              !owner ||
              !canAccessThread({
                viewerId: user.id,
                isAdmin: Boolean(user.isAdmin),
                threadUserId: owner,
                surface,
              })
            ) {
              return json({ error: "not_found" }, { status: 404 });
            }
            await chatRealtime.setTyping(
              data.threadId,
              {
                id: user.id,
                // The typing event goes to the member as it is: staff type as the team.
                name: user.isAdmin ? STAFF_TEAM_NAME : user.name,
                role: user.isAdmin ? "admin" : "user",
              },
              Boolean(data.isTyping),
            );
            return json({ success: true });
          }

          // Ephemeral presence heartbeat
          if (data.action === "presence" && data.threadId) {
            const owner = await threadOwner(data.threadId);
            if (
              !owner ||
              !canAccessThread({
                viewerId: user.id,
                isAdmin: Boolean(user.isAdmin),
                threadUserId: owner,
                surface,
              })
            ) {
              return json({ error: "not_found" }, { status: 404 });
            }
            await chatRealtime.recordPresence(data.threadId, user.id);
            return json({ success: true });
          }

          // Search messages
          if (data.action === "search" && data.threadId && data.q) {
            const thread = await getThread(data.threadId);
            if (
              !thread ||
              !canAccessThread({
                viewerId: user.id,
                isAdmin: Boolean(user.isAdmin),
                threadUserId: thread.userId,
                surface,
              })
            ) {
              return json({ error: "not_found" }, { status: 404 });
            }
            const results = await searchMessagesInThread(data.threadId, data.q, 30);
            return json({
              results: user.isAdmin ? results : results.map(redactSenderForMember),
            });
          }

          // Mark thread as read
          if (data.action === "mark_read" && data.threadId) {
            const thread = await getThread(data.threadId);
            if (
              !thread ||
              !canAccessThread({
                viewerId: user.id,
                isAdmin: Boolean(user.isAdmin),
                threadUserId: thread.userId,
                surface,
              })
            ) {
              return json({ error: "not_found" }, { status: 404 });
            }
            const now = new Date().toISOString();
            const readerRole = surface === "admin" ? "admin" : "user";

            if (readerRole === "admin") {
              thread.adminLastReadAt = now;
              thread.needsAdmin = false;
            } else {
              thread.userLastReadAt = now;
            }
            await saveThread(thread);
            await chatRealtime.broadcast(data.threadId, {
              type: "read.update",
              payload: {
                threadId: thread.id,
                readerRole,
                readerUserId: user.id,
                lastReadAt: now,
              },
            });
            return json({ success: true });
          }

          // Availability queries / updates
          if (data.action === "admin_activity") {
            await requireAdmin(request);
            await recordAdminActivity();
            return json({ success: true });
          }

          if (data.action === "get_admin_availability") {
            const availability = await getAdminAvailabilityStatus();
            return json({
              availability,
              config: user.isAdmin ? await getAdminAvailabilityConfig() : undefined,
            });
          }

          if (data.action === "set_admin_availability") {
            await requireAdmin(request);
            if (!data.adminAvailabilityConfig) {
              return json({ error: "missing_config" }, { status: 400 });
            }
            const updatedConfig = await saveAdminAvailabilityConfig(data.adminAvailabilityConfig);
            const availability = await getAdminAvailabilityStatus();
            return json({ success: true, config: updatedConfig, availability });
          }

          // Queue Actions: Skip, Resume, Reminder
          if (data.action === "skip_queue" && data.threadId) {
            await requireAdmin(request);
            const updated = await skipQueueCustomer(data.threadId);
            return json({ success: true, thread: updated });
          }

          if (data.action === "resume_queue" && data.threadId) {
            await requireAdmin(request);
            const updated = await resumeQueueCustomer(data.threadId);
            return json({ success: true, thread: updated });
          }

          // Ranked reply suggestions for the staff member answering a thread.
          if (data.action === "reply_suggestions" && data.threadId) {
            const admin = await requireAdmin(request);
            const targetThread = await getThread(data.threadId);
            if (!targetThread) return json({ error: "not_found" }, { status: 404 });

            // The recent conversation, not all of it: suggestions answer what was just said.
            const history = await getRecentMessages(data.threadId, 60);
            const owner = await findUserById(targetThread.userId);
            if (!owner) return json({ error: "not_found" }, { status: 404 });

            // The same sanitised context the automated assistant runs on, so a
            // suggestion can never contain anything the customer may not see.
            const suggestionCtx = await buildSupportContext({
              user: owner,
              thread: targetThread,
            });
            const suggestions = suggestAdminReplies({
              messages: history.map((message) => ({
                senderRole: message.senderRole,
                kind: message.kind,
                text: typeof message.body?.["text"] === "string" ? message.body["text"] : "",
                createdAt: message.createdAt,
              })),
              ctx: suggestionCtx,
            });
            return json({ suggestions, actor: admin.id });
          }

          if (data.action === "queue_reminder" && data.threadId) {
            await requireAdmin(request);
            const targetThread = await getThread(data.threadId);
            if (!targetThread) return json({ error: "not_found" }, { status: 404 });

            const reminderText =
              data.text?.trim() ||
              "⏳ تنبيه من المشرف: نرجو الرد لتأكيد البيانات وإكمال تسليم طلبك في أسرع وقت.";

            const msg = await appendMessage(data.threadId, {
              senderRole: "admin",
              senderName: user.name || "المشرف",
              kind: "text",
              body: { text: reminderText },
            });

            // A nudge, not an answer: see `applyAdminReply`.
            await recordAdminReply(targetThread, msg, { reminder: true });

            return json({ success: true, message: msg });
          }

          // User requesting human support from automated support
          if (data.action === "request_human" || data.action === "open_ticket") {
            const availability = await getAdminAvailabilityStatus();
            // A ticket is asynchronous. Only a live hand-off requires an agent online.
            if (!availability.isAvailable && data.action === "request_human") {
              return json({
                success: false,
                isAvailable: false,
                offlineMessage: availability.offlineMessage,
                workingHoursText: availability.workingHoursText,
                currentBaghdadTime: availability.currentBaghdadTime,
              });
            }

            // Admin is available: Reuse any existing active human GENERAL_SUPPORT thread for this user (prevent duplicate tickets)
            const userThreads = await listThreadsByUser(user.id);
            let humanThread = userThreads.find(
              (t) =>
                (t.chatType === "GENERAL_SUPPORT" || (t.chatType as string) === "SUPPORT") &&
                t.status === "open" &&
                !t.orderId,
            );

            const now = new Date().toISOString();
            /* Only a new hand-over is announced; a second tap on the button is not. */
            let announce = false;
            if (!humanThread) {
              humanThread = await saveThread({
                id: randomId("thr"),
                userId: user.id,
                userName: user.name,
                subject: "محادثة الدعم مع الإدارة",
                chatType: "GENERAL_SUPPORT",
                status: "open",
                mode: "WAITING_FOR_ADMIN",
                aiPaused: true,
                needsAdmin: true,
                humanRequested: true,
                escalatedAt: now,
                lastMessageAt: now,
                createdAt: now,
              });
              announce = true;
              await appendMessage(humanThread.id, {
                senderRole: "system",
                kind: "system",
                body: {
                  text: data.action === "open_ticket"
                    ? availability.isAvailable
                      ? "فتحت تذكرة مع الإدارة. اكتب تفاصيل سؤالك هنا ليتابعها المشرف."
                      : "استلمنا تذكرتك. اكتب التفاصيل هنا وسيرد المشرف خلال ساعات العمل."
                    : "تم إنشاء طلب محادثة مع الإدارة. تم وضع المحادثة بانتظار استلام أحد المشرفين.",
                },
              });
            } else if (
              data.action !== "open_ticket" ||
              (humanThread.mode !== "WAITING_FOR_ADMIN" && humanThread.mode !== "ADMIN_ACTIVE")
            ) {
              // Idempotency: only append notification if not already in waiting/active state
              const needsStateUpdate =
                humanThread.mode !== "WAITING_FOR_ADMIN" && humanThread.mode !== "ADMIN_ACTIVE";

              humanThread = await saveThread({
                ...humanThread,
                /*
                  The kind changes with the escalation, not just the mode.

                  `chatType` is what the expiry reads and what the badge in the
                  member's history shows. A conversation handed to a person
                  that stayed `AUTOMATED_SUPPORT` would keep saying "مساعد آلي"
                  and would be swept away by the 24-hour rule with the rest of
                  the bot's threads.
                */
                chatType: "GENERAL_SUPPORT",
                mode: humanThread.mode === "ADMIN_ACTIVE" ? "ADMIN_ACTIVE" : "WAITING_FOR_ADMIN",
                aiPaused: true,
                needsAdmin: true,
                humanRequested: true,
                ...(needsStateUpdate ? { escalatedAt: now } : {}),
                lastMessageAt: now,
              });

              if (needsStateUpdate) {
                announce = true;
                await appendMessage(humanThread.id, {
                  senderRole: "system",
                  kind: "system",
                  body: {
                    text: "طلب العميل التحدث مع الإدارة. تم وضع المحادثة بانتظار استلام المشرف.",
                  },
                });
              }
            }

            /*
              Tell the admins. This is the point of the escalation. Awaited,
              through the outbox — which never throws — so a Telegram outage
              still cannot turn a customer's request for help into an error.
            */
            if (announce && !user.isService) {
              // The button supplies no message. The thread preview may be a staff reply.
              await notifyHumanRequest(humanThread, user);
            }

            return json({
              success: true,
              isAvailable: availability.isAvailable,
              targetThreadId: humanThread.id,
              thread: humanThread,
            });
          }

          if (data.text && data.text.length > 4000) {
            return json({ error: "message_too_long" }, { status: 413 });
          }
          if (data.imageUrl && !isOwnUploadUrl(data.imageUrl, user.id)) {
            return json({ error: "invalid_image" }, { status: 400 });
          }

          // Open a new thread
          if (data.create && !data.threadId) {
            const now = new Date().toISOString();
            const requestedType: ChatType =
              data.chatType || (data.orderId ? "ORDER_SUPPORT" : "GENERAL_SUPPORT");
            /*
              A member opens the assistant, a support ticket, or their own
              order's conversation — nothing else. `chatType` and `orderId`
              used to be stored exactly as sent, so a member could open a
              thread "about" anybody's order, and the admin's order tools in
              that thread (the OTP box among them) then posted into it.
            */
            if (
              !CHAT_TYPES.includes(requestedType) ||
              (!user.isAdmin && !MEMBER_CHAT_TYPES.includes(requestedType))
            ) {
              return json({ error: "invalid_chat_type" }, { status: 400 });
            }

            let order: Order | undefined;
            if (data.orderId) {
              order = await getOrder(String(data.orderId));
              if (!order || (!user.isAdmin && order.userId !== user.id)) {
                return json(
                  { error: "not_found", message: "الطلب غير موجود أو لا تملك صلاحية الوصول إليه" },
                  { status: 404 },
                );
              }
              /*
                An order has one conversation. Asking to open one for an order
                that already has it returns that one, rather than a second
                thread the delivery tools would never post into.
              */
              const ownThreadId = order.threadId || `thr_${order.id}`;
              const existing = await getThread(ownThreadId);
              if (existing) {
                const recent = await getRecentMessages(existing.id, 20);
                return json({
                  thread: existing,
                  messages: user.isAdmin ? recent : recent.map(redactMessageForMember),
                  existing: true,
                });
              }
            } else if (
              !user.isAdmin &&
              (requestedType === "ORDER_SUPPORT" || requestedType === "DELIVERY")
            ) {
              return json({ error: "order_required" }, { status: 400 });
            }

            const isOrder = Boolean(order) || isOrderThread({ chatType: requestedType });
            const chatType: ChatType = order
              ? requestedType === "DELIVERY"
                ? "DELIVERY"
                : "ORDER_SUPPORT"
              : requestedType;
            const isAuto = chatType === "AUTOMATED_SUPPORT";

            const availability = await getAdminAvailabilityStatus();
            let initialMode: ThreadMode = "ADMIN_ONLY";
            let aiPaused = true;
            let needsAdmin = false;

            if (isAuto) {
              initialMode = "AI_ACTIVE";
              aiPaused = false;
              needsAdmin = false;
            } else if (isOrder) {
              initialMode = "ORDER_PREPARATION";
              aiPaused = true;
              needsAdmin = false;
            } else {
              // GENERAL_SUPPORT
              if (availability.isAvailable) {
                initialMode = "WAITING_FOR_ADMIN";
                aiPaused = true;
                needsAdmin = true;
              } else {
                initialMode = "ADMIN_ONLY";
                aiPaused = true;
                needsAdmin = false;
              }
            }

            const created = await saveThread({
              id: order ? order.threadId || `thr_${order.id}` : randomId("thr"),
              // The order's owner, even when an admin opens it.
              userId: order ? order.userId : user.id,
              userName: order ? order.userName || user.name : user.name,
              ...(order ? { orderId: order.id } : {}),
              subject:
                data.subject?.trim().slice(0, 120) ||
                (order ? `طلب ${order.code}` : isAuto ? "الدعم الآلي" : "محادثة الدعم"),
              chatType,
              status: "open",
              mode: initialMode,
              aiPaused,
              needsAdmin,
              lastMessageAt: now,
              createdAt: now,
            });

            if (isAuto) {
              // Clean automated support without database pollution
            } else if (!isOrder && !availability.isAvailable) {
              await appendMessage(created.id, {
                senderRole: "system",
                kind: "system",
                body: {
                  text: availability.offlineMessage,
                  offlineNotice: {
                    workingHoursText: availability.workingHoursText,
                    currentBaghdadTime: availability.currentBaghdadTime,
                  },
                },
              });
            } else {
              await appendMessage(created.id, {
                senderRole: "system",
                kind: "system",
                body: {
                  text: isOrder
                    ? "تم فتح محادثة تجهيز الطلب مع الإدارة."
                    : "تم فتح محادثة الدعم مع الإدارة.",
                },
              });
            }

            const opened = await getRecentMessages(created.id, 20);
            return json({
              thread: created,
              messages: user.isAdmin ? opened : opened.map(redactMessageForMember),
            });
          }

          const thread = data.threadId ? await getThread(data.threadId) : undefined;
          if (!thread) {
            console.error(
              `[chat:error:thread_not_found] threadId=${data.threadId} senderId=${user.id} isAdmin=${Boolean(user.isAdmin)}`,
            );
            return json(
              {
                error: "not_found",
                message: "المحادثة غير موجودة أو تم حذفها",
                conversation_id: data.threadId,
                sender_id: user.id,
                status: 404,
              },
              { status: 404 },
            );
          }

          let linkedOrder: Order | undefined = undefined;
          if (thread.orderId) {
            try {
              linkedOrder = await getOrder(thread.orderId);
            } catch (err) {
              console.warn("[chat:POST:fetchLinkedOrder_failed]", err);
            }
          }
          const isThreadOwner = thread.userId === user.id;
          const isOrderOwner = linkedOrder ? linkedOrder.userId === user.id : false;
          const hasPostAccess =
            user.isAdmin ||
            isThreadOwner ||
            isOrderOwner ||
            canAccessThread({
              viewerId: user.id,
              isAdmin: Boolean(user.isAdmin),
              threadUserId: thread.userId,
              surface,
            });

          if (!hasPostAccess) {
            console.error(
              `[chat:POST:access_denied] conversation_id=${data.threadId} order_id=${thread.orderId || "none"} sender_id=${user.id} thread_owner=${thread.userId} is_admin=${Boolean(user.isAdmin)} HTTP_status=403 endpoint=/api/chat`,
            );
            return json(
              {
                error: "forbidden",
                message: "ليس لديك صلاحية الوصول لهذه المحادثة",
                conversation_id: data.threadId,
                sender_id: user.id,
                status: 403,
              },
              { status: 403 },
            );
          }

          let current = thread;

          if (
            user.isAdmin &&
            (data.close !== undefined || data.mode || data.aiPaused !== undefined || data.chatType)
          ) {
            current = await saveThread({
              ...current,
              ...(data.close !== undefined ? { status: data.close ? "closed" : "open" } : {}),
              ...(data.mode ? { mode: data.mode } : {}),
              ...(data.aiPaused !== undefined ? { aiPaused: data.aiPaused } : {}),
              ...(data.chatType && CHAT_TYPES.includes(data.chatType)
                ? { chatType: data.chatType }
                : {}),
            });
            // The member's screen hears that it was closed, reopened or handed over.
            await chatRealtime.broadcastThread(current);
          }

          /*
            A member sends text, a picture or clip, or a voice note — and the
            server builds the body. `data.body` and `data.kind` were stored as
            sent, so a member could post a message in any of the shop's own
            shapes (a delivered account, a payment card, a «completed» notice)
            and put any URL in it past the own-upload check that guards
            `imageUrl`. Those stay for staff, whose tools send them.
          */
          const memberBody = user.isAdmin ? data.body : undefined;
          const memberKind = user.isAdmin ? data.kind : undefined;

          if (!data.text && !data.imageUrl && !data.audioUrl && !memberBody && !memberKind) {
            return json({ success: true, thread: current });
          }

          /*
            A voice note: the member's own recording, or one an admin recorded
            into this very conversation. Anything else is refused — the URL is
            played to the other side.
          */
          const audioUrl = typeof data.audioUrl === "string" ? data.audioUrl.trim() : "";
          if (
            audioUrl &&
            !(user.isAdmin
              ? isConversationVoiceUrl(audioUrl, current.id) || isOwnVoiceUrl(audioUrl, user.id)
              : isOwnVoiceUrl(audioUrl, user.id))
          ) {
            return json({ error: "invalid_audio" }, { status: 400 });
          }
          const durationMs = Math.max(
            0,
            Math.min(60 * 60 * 1000, Math.round(Number(data.durationMs) || 0)),
          );

          // Credentials and OTP are state transitions, not ordinary chat
          // messages. Requiring the dedicated D1 action prevents a message
          // body (or stale React state) from bypassing delivery_item_id.
          if (
            user.isAdmin &&
            (data.kind === "item_credentials" || data.kind === "item_verification_code")
          ) {
            return json(
              {
                error: "delivery_action_required",
                message: "استخدم أداة التسليم المرتبطة بـ delivery_item_id لإرسال الحساب أو OTP",
              },
              { status: 409 },
            );
          }

          // Reset user typing on send
          await chatRealtime.setTyping(
            current.id,
            {
              id: user.id,
              // The typing event goes to the member as it is: staff type as the team.
              name: user.isAdmin ? STAFF_TEAM_NAME : user.name,
              role: user.isAdmin ? "admin" : "user",
            },
            false,
          );

          /*
            Who is speaking. An admin answering in the inbox is the shop, and
            so is an admin writing into somebody else's conversation from the
            store chat — that used to be stored as the customer's own words.
          */
          const senderRole =
            user.isAdmin && (data.surface === "admin" || current.userId !== user.id)
              ? "admin"
              : user.isService
                ? "system"
                : "user";

          const kind: MessageKind = audioUrl
            ? "audio"
            : data.imageUrl
              ? isVideoUploadUrl(data.imageUrl)
                ? "video"
                : (memberKind ?? "image")
              : (memberKind ?? "text");
          if (!user.isAdmin && !(MEMBER_MESSAGE_KINDS as readonly string[]).includes(kind)) {
            return json({ error: "invalid_kind" }, { status: 400 });
          }

          let appended;
          try {
            appended = await appendMessageOnce(current.id, {
              senderRole,
              senderName: user.name,
              kind,
              clientMessageId: data.clientMessageId,
              body: audioUrl
                ? { audioUrl, ...(durationMs ? { durationMs } : {}) }
                : memberBody ||
                  (data.imageUrl
                    ? { imageUrl: data.imageUrl, ...(data.text ? { text: data.text } : {}) }
                    : { text: data.text }),
            });
          } catch (appendErr: any) {
            /*
              Logged, not echoed: the database's own error text names tables,
              columns and constraints, and the member has no use for it.
            */
            console.error(
              `[chat:POST:appendMessage_failed] conversation_id=${current.id} sender_id=${user.id} client_message_id=${data.clientMessageId} HTTP_status=500 D1_error=`,
              appendErr?.message || appendErr,
            );
            return json(
              {
                error: "message_append_failed",
                message: "فشل إرسال الرسالة لقاعدة البيانات، يرجى إعادة المحاولة",
                conversation_id: current.id,
                client_message_id: data.clientMessageId,
                status: 500,
              },
              { status: 500 },
            );
          }
          const message = appended.message;

          /*
            A retry of a message already stored: answer with what the first
            attempt produced and do nothing else. Running on would put the
            customer at the back of the queue again, announce the message to
            the admins again, and have the assistant answer it twice.
          */
          if (appended.duplicate) {
            const earlierReply =
              senderRole === "admin" || !data.clientMessageId
                ? undefined
                : await getMessageByClientId(current.id, `assistant:${data.clientMessageId}`);
            return json({
              message,
              assistant: earlierReply
                ? user.isAdmin
                  ? earlierReply
                  : redactMessageForMember(earlierReply)
                : null,
              clientMessageId: data.clientMessageId,
              duplicate: true,
            });
          }

          // Update thread lastMessageAt
          current.lastMessageAt = message.createdAt;
          current.lastMessagePreview = clampPreview(
            audioUrl ? "🎤 رسالة صوتية" : memberBody?.title || data.text || "مرفق",
          );
          if (senderRole !== "admin") {
            current.userLastReadAt = message.createdAt;
          }

          // An admin reply always takes the conversation over and opens the thread if closed
          if (senderRole === "admin") {
            /*
              `recordAdminReply` is the one place a reply from the shop changes
              the thread — the same rule for the inbox, Telegram and reminders:
              open, ADMIN_ACTIVE, needsAdmin and humanRequested cleared, and a
              bot thread becomes a human one so the customer's answer reaches a
              person rather than a silenced assistant.

              The member has already been told: `appendMessage` hands every
              admin-authored message to the member-notify dispatcher.
            */
            await recordAdminReply(current, message, {
              preview: current.lastMessagePreview,
            });

            return json({
              message,
              clientMessageId: data.clientMessageId,
            });
          }

          // STRICT SERVER-SIDE RULE:
          // ORDER / DELIVERY / ACCOUNT DELIVERY / CARD CODE / PAYMENT -> HUMAN/ORDER ONLY. AI NEVER PARTICIPATES.
          // GENERAL_SUPPORT -> Human support only (AI never participates in general support threads).
          // AI ONLY PARTICIPATES IN AUTOMATED_SUPPORT THREADS nobody has handed to a person.
          const isAutomatedThread = isAssistantThread(current);
          if (!isAutomatedThread && current.chatType === "AUTOMATED_SUPPORT" && !current.orderId) {
            /*
              A bot thread an admin took over (or one the assistant handed
              over) before hand-over changed the kind. It is a person's
              conversation: the customer's message is saved, queued and
              announced like any other, instead of falling into the silent
              return below.
            */
            current = { ...current, chatType: "GENERAL_SUPPORT" };
          }

          /*
            An attachment always reaches a person.

            The admin was told about a customer's message only when the thread
            was an order or a human-support one. The paperclip lives in the
            assistant thread too — it is where a member with no open
            conversation lands — and an image sent there notified nobody at
            all. A screenshot of an error or a photo of a receipt is not
            something an assistant can settle, so an attachment is announced
            whatever thread it arrives in, while the queue re-entry and
            availability handling below stay where they belong.
          */
          const hasAttachment = Boolean(data.imageUrl || audioUrl);

          if (!isAutomatedThread || hasAttachment) {
            /*
              Through the outbox, keyed on the message's own id, so a retried
              queue delivery announces it once.
            */
            try {
              const messagePayload = {
                thread: current,
                message: {
                  text: data.text || (audioUrl ? "🎤 رسالة صوتية" : undefined),
                  imageUrl: data.imageUrl,
                  senderRole,
                },
                user: { id: user.id, name: user.name, phone: user.phone, username: user.username },
              };
              const { enqueueNotification } = await import("@/lib/notification-outbox.server");
              await enqueueNotification(
                {
                  type: "telegram_admin_customer_message",
                  payload: messagePayload,
                  dedupeKey: `chat_message:${message.id}`,
                },
                async () => {
                  const { notifyAdminCustomerMessage } =
                    await import("@/lib/telegram-notifications.server");
                  return notifyAdminCustomerMessage(messagePayload);
                },
              );
            } catch (err) {
              console.warn("[chat:notify_admin_failed]", err);
            }
          }

          if (!isAutomatedThread) {
            // Customer is sending message in order or human support thread
            current.lastUserMessageAt = message.createdAt;
            const beforeReentry = current;
            current = await handleCustomerQueueReentry(current);
            // Nothing to queue (an unrecognised kind): still record what was said.
            if (current === beforeReentry) current = await saveThread(current);

            // Check availability to notify user if sending to offline admin
            const availability = await getAdminAvailabilityStatus();
            if (current.chatType === "GENERAL_SUPPORT" && !availability.isAvailable) {
              // Append system offline reminder if needed — the last three messages, not all of them.
              const recent = await getRecentMessages(current.id, 3);
              const lastWasOffline = recent.some(
                (m) =>
                  m.body &&
                  (m.body["offlineNotice"] ||
                    (typeof m.body["text"] === "string" &&
                      m.body["text"].includes("فريق الدعم غير متاح"))),
              );
              if (!lastWasOffline) {
                await appendMessage(current.id, {
                  senderRole: "system",
                  kind: "system",
                  body: {
                    text: availability.offlineMessage,
                    offlineNotice: {
                      workingHoursText: availability.workingHoursText,
                      currentBaghdadTime: availability.currentBaghdadTime,
                    },
                  },
                });
              }
            }
            /*
              No second save for an available admin: `handleCustomerQueueReentry`
              has already put the thread in WAITING_FOR_ADMIN with needsAdmin.
            */
            return json({ message, assistant: null, clientMessageId: data.clientMessageId });
          }

          /*
            The assistant's own conversation.

            Written into after it was closed — by an admin, or by the old
            fifteen-minute rule that closed every bot thread — it opens again
            and is answered. It used to stay closed, and the route returned
            without a word and without even saving the message as the last
            thing said.
          */
          current.lastUserMessageAt = message.createdAt;
          if (current.status === "closed" || current.mode === "RESOLVED") {
            current = { ...current, status: "open", mode: "AI_ACTIVE" };
          }
          const mode: ThreadMode = current.mode ?? "AI_ACTIVE";
          if (SILENT_MODES.includes(mode) || (!data.text?.trim() && !data.imageUrl)) {
            await saveThread(current);
            return json({ message, assistant: null, clientMessageId: data.clientMessageId });
          }

          // Automated support: sanitised context only for FAQ and general assistance
          const [recentHistory, teamStatus] = await Promise.all([
            getRecentMessages(current.id, 60),
            /دوام|يفتح الدعم|working hours|opening hours/i.test(data.text ?? "")
              ? getAdminAvailabilityStatus().catch(() => undefined) : undefined,
          ]);
          const context = await buildSupportContext({
            history: recentHistory,
            user,
            thread: current,
            ...(data.pageContext ? { pageContext: data.pageContext } : {}),
            ...(data.viewHistory ? { viewHistory: data.viewHistory } : {}),
          });

          if (teamStatus) context.team = {available: teamStatus.isAvailable, hours: teamStatus.workingHoursText};
          let reply;
          if (data.imageUrl) {
            const imageCount = recentHistory.filter(
              (item) => item.senderRole === "user" && Boolean(item.body["imageUrl"]),
            ).length;
            reply = imageAnswer(
              { imageCount, ...(data.text?.trim() ? { caption: data.text } : {}) },
              context,
            );
          } else {
            const past = recentHistory
              .filter(item => item.id !== message.id)
              .filter((item) => item.senderRole === "user" || item.senderRole === "assistant")
              .slice(-8)
              .map((item) => ({
                role: item.senderRole === "user" ? ("user" as const) : ("assistant" as const),
                text: redactSecrets(String(item.body["text"] ?? "").slice(0, 2000)),
              }))
              .filter((item) => item.text);
            context.recent = past;
            const hint = await understand(data.text!, context, past);
            reply = supportAnswer(data.text!, context, hint);
          }

          const assistant = await appendMessage(current.id, {
            senderRole: "assistant",
            senderName: "الدعم الآلي",
            kind: "text",
            // Keyed on the member's message, so a retried send finds this reply.
            ...(data.clientMessageId
              ? { clientMessageId: `assistant:${data.clientMessageId}` }
              : {}),
            body: {
              text: reply.text,
              cards: reply.cards,
              suggestions: reply.suggestions,
              escalate: reply.escalate,
              support: { memory: reply.memory, trace: reply.trace },
            },
          });

          current.lastMessageAt = assistant.createdAt;
          current.lastMessagePreview = clampPreview(reply.text);

          /*
            «سأحوّلك للإدارة» — and now that is true.

            The reply's `escalate` was stored in its body and read by nothing,
            so every promise to fetch a person reached no person. When an admin
            is on duty it does what the member's own «تحدث مع الإدارة» does:
            waiting for an admin, the assistant silent from here, the admins
            told (once — an attachment already announced is not announced
            twice). Off duty it does what that button does off duty: no queue,
            and the member is told when the team is back, rather than left
            waiting on a promise.
          */
          let handedOver = false;
          if (reply.escalate) {
            const availability = teamStatus ?? await getAdminAvailabilityStatus();
            if (availability.isAvailable) {
              current = applyHandOver(current, assistant.createdAt);
              handedOver = true;
            } else {
              current = { ...current, mode: "AI_ACTIVE" };
              await appendMessage(current.id, {
                senderRole: "system",
                kind: "system",
                body: {
                  text: availability.offlineMessage,
                  offlineNotice: {
                    workingHoursText: availability.workingHoursText,
                    currentBaghdadTime: availability.currentBaghdadTime,
                  },
                },
              });
            }
          } else {
            /*
              The assistant's turn ends AI_ACTIVE, not WAITING_FOR_USER: that
              mode is what the fifteen-minute rule closes, and it is the shop
              waiting for a customer, not a bot waiting to be asked.
            */
            current = { ...current, mode: "AI_ACTIVE" };
          }

          current = await saveThread(current);
          if (handedOver) {
            if (!hasAttachment && senderRole === "user") {
              await notifyHumanRequest(current, user, data.text);
            }
            await chatRealtime.broadcastThread(current);
          }

          return json({
            message,
            assistant: user.isAdmin ? assistant : redactMessageForMember(assistant),
            clientMessageId: data.clientMessageId,
            ...(handedOver ? { thread: current } : {}),
          });
        }),
    },
  },
});
