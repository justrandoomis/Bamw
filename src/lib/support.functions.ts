import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  appendMessage,
  getThread,
  saveThread,
  listAdminInboxThreads,
  listThreadsByUser,
} from "./db.server";
import { requireAdmin, requireAppAuth, authed } from "./auth.middleware";
import { ChatMessage, Thread, ThreadMode } from "./types";
import {
  isAdminThread,
  recordAdminReply,
  skipQueueCustomer,
  resumeQueueCustomer,
} from "./chat-queue.server";
import { chatRealtime } from "./chat-realtime.server";
import { redactMessageForMember } from "./redaction";

export const getMyThreads = createServerFn({ method: "GET" })
  .middleware([requireAppAuth])
  .handler(async ({ context }) => {
    const userId = authed(context).userId;
    if (!userId) return [] as Thread[];
    const threads = await listThreadsByUser(userId);
    return threads || [];
  });

/*
  The admin inbox's list, polled every eight seconds while the inbox is open.

  It used to run the inactivity sweep first — the minute cron runs that, and
  two sweeps at once posted the same «تم تأجيل دورك» twice — and then read every
  conversation the shop had ever had. Now: the open ones and a month of closed
  ones (`listAdminInboxThreads`), without the fields the list never shows.
*/
export const getAdminThreads = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async () => {
    const { pendingReviewThreads } = await import("./order-review-chat.server");
    const [recent, pending] = await Promise.all([
      listAdminInboxThreads(),
      pendingReviewThreads().catch((error) => {
        console.warn("[admin:pending_reviews_failed]", error);
        return [];
      }),
    ]);
    const byId = new Map(recent.map((thread) => [thread.id, thread]));
    for (const thread of pending) {
      byId.set(thread.id, { ...(byId.get(thread.id) ?? thread), hasPendingReview: true });
    }
    const all = [...byId.values()];
    // Exclude purely automated AI assistant threads. Only show admin / order / human requests.
    const adminVisible = (all || []).filter(isAdminThread);

    return adminVisible.map(({ inactivityReminders: _reminders, ...t }) => ({
      ...t,
      userName: t.userName || "عميل بدون اسم",
      subject: t.subject || (t.chatType === "AUTOMATED_SUPPORT" ? "الدعم الآلي" : "محادثة الدعم"),
      lastMessagePreview: t.lastMessagePreview || "لا توجد رسائل",
    })) as Thread[];
  });

export const skipQueueThread = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(z.object({ threadId: z.string() }))
  .handler(async ({ data }) => {
    return await skipQueueCustomer(data.threadId);
  });

export const resumeQueueThread = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(z.object({ threadId: z.string() }))
  .handler(async ({ data }) => {
    return await resumeQueueCustomer(data.threadId);
  });

export const sendQueueReminder = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(
    z.object({
      threadId: z.string(),
      text: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const thread = await getThread(data.threadId);
    if (!thread) throw new Error("Thread not found");

    const reminderText =
      data.text?.trim() ||
      "⏳ تنبيه من المشرف: نرجو الرد لتأكيد البيانات وإكمال تسليم طلبك في أسرع وقت.";

    const msg = await appendMessage(data.threadId, {
      senderRole: "admin",
      senderName: "المشرف",
      kind: "text",
      body: { text: reminderText },
    });

    // A nudge, not an answer: the customer's unread message stays waiting (`applyAdminReply`).
    await recordAdminReply(thread, msg, { reminder: true });

    // `body` is Record<string, unknown>, which the server-fn serializer rejects.
    // Same widening the paginated reader below already uses.
    return { success: true, message: { ...msg, body: (msg.body || {}) as Record<string, any> } };
  });

export const getThreadMessages = createServerFn({ method: "GET" })
  .middleware([requireAppAuth])
  .validator(
    z.object({
      threadId: z.string(),
      before: z.string().optional(),
      /** `<createdAt>,<id>` of the last message held: what arrived since, oldest first. */
      after: z.string().optional(),
      limit: z.number().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { threadId, before, after, limit } = data;
    const { user, userId } = context;
    if (!userId) throw new Error("Unauthorized");

    const thread = await getThread(threadId);
    if (!thread) {
      return { messages: [] as ChatMessage[], hasMore: false, nextCursor: null };
    }

    const isAdmin = Boolean(user?.isAdmin);
    if (!isAdmin && thread.userId !== userId) {
      throw new Error("Forbidden: Access denied to this conversation");
    }

    const { getPaginatedMessages } = await import("./db.server");
    const result = await getPaginatedMessages(threadId, {
      ...(after ? { after } : { before }),
      limit: limit || 10,
      includeTotal: false,
    });

    /*
      A member reads the member's copy. This server function never redacted,
      so any member calling it got the assistant's reasoning trace that the
      HTTP route strips.
    */
    const visible = isAdmin ? result.messages : result.messages.map(redactMessageForMember);

    return {
      messages: visible.map((m) => ({
        ...m,
        id: String(m.id),
        body: (m.body || {}) as Record<string, any>,
      })),
      hasMore: result.hasMore,
      nextCursor: result.nextCursor,
    };
  });

export const markThreadAsRead = createServerFn({ method: "POST" })
  .middleware([requireAppAuth])
  .validator(z.object({ threadId: z.string() }))
  .handler(async ({ data, context }) => {
    const { threadId } = data;
    const { user, userId } = context;
    if (!userId) throw new Error("Unauthorized");

    const thread = await getThread(threadId);
    if (!thread) return { success: false, error: "Thread not found" };

    const isAdmin = Boolean(user?.isAdmin);
    if (!isAdmin && thread.userId !== userId) {
      throw new Error("Forbidden");
    }

    const now = new Date().toISOString();
    if (isAdmin) {
      thread.adminLastReadAt = now;
      thread.needsAdmin = false;
    } else {
      thread.userLastReadAt = now;
    }
    await saveThread(thread);
    /*
      The member's screen shows «تمت القراءة» from this event. The inbox marks
      a conversation read through this function, not the route — and this
      never broadcast, so the member never saw the admin had read them.
    */
    await chatRealtime.broadcast(threadId, {
      type: "read.update",
      payload: {
        threadId,
        readerRole: isAdmin ? "admin" : "user",
        readerUserId: userId,
        lastReadAt: now,
      },
    });
    return { success: true, thread };
  });

export const setThreadStatus = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(
    z.object({
      threadId: z.string(),
      status: z.enum(["open", "closed"]),
    }),
  )
  .handler(async ({ data }) => {
    const thread = await getThread(data.threadId);
    if (!thread) throw new Error("Thread not found");

    thread.status = data.status;
    if (data.status === "closed") {
      thread.mode = "RESOLVED";
      thread.needsAdmin = false;
    }
    await saveThread(thread);
    await chatRealtime.broadcastThread(thread);
    return thread;
  });

/*
  There was a `sendMessage` server function here, with no caller since the
  inbox moved to `POST /api/chat` (`api.sendMessage`). It was still a public
  endpoint, and it wrote whatever `kind` and `body` it was given — a member
  could post a message in any of the shop's own shapes into their thread,
  bypassing every check the route makes. Removed rather than fixed: one way
  in is one set of rules.
*/

export const setThreadMode = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator(
    z.object({
      threadId: z.string(),
      mode: z.string(),
    }),
  )
  .handler(async ({ data }) => {
    const thread = await getThread(data.threadId);
    if (!thread) throw new Error("Thread not found");

    thread.mode = data.mode as ThreadMode;
    await saveThread(thread);
    return thread;
  });
