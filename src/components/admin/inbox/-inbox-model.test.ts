/**
 * What the admin's inbox list shows, in what order, and what a ready reply
 * says once it is filled in.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Order, Thread } from "@/lib/types";
import { threadWaitsForAdmin } from "../shell/adminNav";
import {
  buildOrderLookup,
  countFilters,
  fillReplyTemplate,
  filterThreads,
  formatWait,
  isUnreadForAdmin,
  matchesSearch,
  nextWaitingThreadId,
  stepThread,
  waitingSince,
} from "./inboxModel";

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

const thread = (over: Partial<Thread> & { id: string }): Thread => ({
  userId: `usr_${over.id}`,
  userName: "عميل",
  subject: "محادثة الدعم",
  status: "open",
  chatType: "GENERAL_SUPPORT",
  mode: "ADMIN_ACTIVE",
  lastMessageAt: at(1),
  createdAt: at(120),
  ...over,
});

const order = (over: Partial<Order> & { id: string }): Order =>
  ({
    code: over.id.toUpperCase(),
    userId: "usr_x",
    userName: "عميل",
    items: [],
    total: 0,
    currency: "IQD",
    status: "processing",
    paymentStatus: "paid",
    needsAddress: false,
    threadId: "",
    createdAt: at(60),
    ...over,
  }) as Order;

describe("«بانتظاري» is the shell's waiting rule, longest wait first", () => {
  const threads = [
    thread({ id: "a", mode: "WAITING_FOR_ADMIN", lastUserMessageAt: at(3) }),
    thread({ id: "b", needsAdmin: true, lastUserMessageAt: at(30) }),
    thread({ id: "c", mode: "ADMIN_ACTIVE" }),
    thread({ id: "d", mode: "WAITING_FOR_ADMIN", status: "closed" }),
    thread({ id: "e", mode: "ESCALATED", escalatedAt: at(12), lastUserMessageAt: at(2) }),
  ];
  const lookup = buildOrderLookup([]);

  it("lists exactly what threadWaitsForAdmin says waits", () => {
    const ids = filterThreads(threads, lookup, "waiting_me").map((t) => t.id);
    const expected = threads.filter((t) => threadWaitsForAdmin(t as never)).map((t) => t.id);
    expect(ids.sort()).toEqual(expected.sort());
    expect(countFilters(threads, lookup).waiting_me).toBe(expected.length);
  });

  it("puts whoever has waited longest at the top", () => {
    expect(filterThreads(threads, lookup, "waiting_me").map((t) => t.id)).toEqual(["b", "e", "a"]);
  });

  it("surfaces a review in the usual inbox without returning the order to delivery", () => {
    const completed = order({ id: "ord-1", status: "completed" });
    const closed = thread({
      id: "chat-1",
      orderId: completed.id,
      chatType: "ORDER_SUPPORT",
      status: "closed",
      mode: "RESOLVED",
      hasPendingReview: true,
    });
    const orders = buildOrderLookup([completed]);
    expect(filterThreads([closed], orders, "waiting_me", "تقييم")).toEqual([closed]);
    expect(countFilters([closed], orders)).toMatchObject({ waiting_me: 1, order_queue: 0 });
    expect(threadWaitsForAdmin({ ...closed, hasPendingReview: false })).toBe(false);
  });

  it("counts from the request for a person, not the customer's latest line", () => {
    // Asked 12 minutes ago, wrote again 2 minutes ago: waiting 12 minutes.
    const e = threads.find((t) => t.id === "e")!;
    expect(Math.round((Date.now() - waitingSince(e)) / 60_000)).toBe(12);
    // But not from before the shop last answered.
    const answered = { ...e, lastAdminMessageAt: at(5) };
    expect(Math.round((Date.now() - waitingSince(answered)) / 60_000)).toBe(2);
  });

  it("keeps the open conversation in its tab after it stops waiting", () => {
    const replied = threads.map((t) =>
      t.id === "b" ? { ...t, needsAdmin: false, mode: "ADMIN_ACTIVE" as const } : t,
    );
    expect(filterThreads(replied, lookup, "waiting_me").map((t) => t.id)).not.toContain("b");
    expect(filterThreads(replied, lookup, "waiting_me", "", "b").map((t) => t.id)).toContain("b");
  });

  it("«الكل» is every conversation not closed, «مغلقة» the rest", () => {
    expect(filterThreads(threads, lookup, "open_all").map((t) => t.id)).not.toContain("d");
    expect(filterThreads(threads, lookup, "closed_tickets").map((t) => t.id)).toEqual(["d"]);
  });

  it("moves on to the longest-waiting conversation other than this one", () => {
    expect(nextWaitingThreadId(threads, lookup, "b")).toBe("e");
    expect(nextWaitingThreadId([threads[2]!], lookup, null)).toBeNull();
  });
});

describe("an answered escalation stops waiting", () => {
  it("is still waiting while the request for a person stands", () => {
    // Why the admin reply now clears `humanRequested` on the server.
    const asked = thread({ id: "h", humanRequested: true, mode: "ADMIN_ACTIVE" });
    expect(threadWaitsForAdmin(asked as never)).toBe(true);
    expect(threadWaitsForAdmin({ ...asked, humanRequested: false } as never)).toBe(false);
  });

  it("is cleared by the admin's reply, wherever it is sent from", () => {
    /*
      Every reply path — the inbox, Telegram — goes through one rule,
      `applyAdminReply`, via `recordAdminReply`. (The second path this used to
      pin was the dead `sendMessage` server function, now removed.)
    */
    const state = readFileSync(resolve(process.cwd(), "src/lib/chat-thread-state.ts"), "utf8");
    const reply = state.slice(state.indexOf("export function applyAdminReply"));
    expect(reply).toContain("needsAdmin: false,");
    expect(reply).toContain("humanRequested: false,");
    const chat = readFileSync(resolve(process.cwd(), "src/routes/api/chat.ts"), "utf8");
    expect(chat).toContain("await recordAdminReply(current, message");
    const telegram = readFileSync(
      resolve(process.cwd(), "src/lib/telegram-support-reply.server.ts"),
      "utf8",
    );
    expect(telegram).toContain("await recordAdminReply(thread, message)");
  });
});

describe("the order queue", () => {
  const lookup = buildOrderLookup([
    order({ id: "o1" }),
    order({ id: "o2" }),
    order({ id: "o3" }),
    order({ id: "o4", status: "completed" }),
  ]);
  const queue = [
    thread({ id: "q1", orderId: "o1", chatType: "ORDER_SUPPORT", queueEnteredAt: at(5) }),
    thread({
      id: "q2",
      orderId: "o2",
      chatType: "ORDER_SUPPORT",
      queueEnteredAt: at(50),
      queueStatus: "snoozed",
    }),
    thread({ id: "q3", orderId: "o3", chatType: "ORDER_SUPPORT", queueEnteredAt: at(20) }),
    thread({ id: "q4", orderId: "o4", chatType: "ORDER_SUPPORT", queueEnteredAt: at(90) }),
  ];

  it("is first in, first out, with snoozed customers last and finished orders out", () => {
    expect(filterThreads(queue, lookup, "order_queue").map((t) => t.id)).toEqual([
      "q3",
      "q1",
      "q2",
    ]);
  });
});

describe("search", () => {
  const o = order({
    id: "bn123",
    code: "BN-4821",
    address: {
      id: "ad",
      label: "",
      fullName: "أحمد علي",
      phone: "+964 770 123 4567",
      city: "بغداد",
    },
  });
  const t = thread({
    id: "s",
    userName: "أحمد",
    orderId: "bn123",
    lastMessagePreview: "وين الكود؟",
  });

  it("folds Arabic spelling, finds the order code and the last message", () => {
    expect(matchesSearch(t, o, "احمد")).toBe(true);
    expect(matchesSearch(t, o, "bn-4821")).toBe(true);
    expect(matchesSearch(t, o, "الكود")).toBe(true);
    expect(matchesSearch(t, o, "زيد")).toBe(false);
  });

  it("finds a phone however it is typed", () => {
    expect(matchesSearch(t, o, "07701234567")).toBe(true);
    expect(matchesSearch(t, o, "٠٧٧٠١٢٣")).toBe(true);
    expect(matchesSearch(t, o, "0780")).toBe(false);
  });
});

describe("small pieces", () => {
  it("knows an unread customer message", () => {
    expect(isUnreadForAdmin(thread({ id: "u", lastUserMessageAt: at(1) }))).toBe(true);
    expect(
      isUnreadForAdmin(thread({ id: "u", lastUserMessageAt: at(5), adminLastReadAt: at(1) })),
    ).toBe(false);
    expect(isUnreadForAdmin(thread({ id: "u" }))).toBe(false);
  });

  it("writes a wait short enough for a phone row", () => {
    expect(formatWait(20_000)).toBe("الآن");
    expect(formatWait(7 * 60_000)).toBe("7 د");
    expect(formatWait(80 * 60_000)).toBe("1 س 20 د");
    expect(formatWait(50 * 3_600_000)).toBe("2 يوم");
  });

  it("steps through the list without falling off either end", () => {
    const list = [thread({ id: "1" }), thread({ id: "2" }), thread({ id: "3" })];
    expect(stepThread(list, "2", 1)).toBe("3");
    expect(stepThread(list, "3", 1)).toBe("3");
    expect(stepThread(list, "1", -1)).toBe("1");
    expect(stepThread(list, null, 1)).toBe("1");
    expect(stepThread([], null, 1)).toBeNull();
  });
});

describe("ready replies fill themselves in", () => {
  it("uses the first name and the order code", () => {
    expect(
      fillReplyTemplate("أهلاً {الاسم}، طلبك {رقم_الطلب} جاهز", {
        name: "أحمد علي",
        orderCode: "BN-1",
      }),
    ).toBe("أهلاً أحمد، طلبك BN-1 جاهز");
  });

  it("drops a placeholder with nothing to put in it, cleanly", () => {
    expect(fillReplyTemplate("أهلاً {الاسم}، طلبك {رقم_الطلب} جاهز", {})).toBe("أهلاً، طلبك جاهز");
    // The server's stand-in name is not a name.
    expect(fillReplyTemplate("أهلاً {الاسم}!", { name: "عميل بدون اسم" })).toBe("أهلاً!");
  });

  it("keeps the lines of a multi-line reply", () => {
    expect(fillReplyTemplate("سطر {الاسم}\nسطر ثانٍ", { name: "زيد" })).toBe("سطر زيد\nسطر ثانٍ");
  });
});
