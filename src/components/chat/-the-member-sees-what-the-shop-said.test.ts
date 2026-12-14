/**
 * The rules the customer chat leans on, checked without a browser.
 *
 * Each block is one fault the chat audit found: a reply lost while the live
 * stream was down, a chip that asked for a person and went round in a circle,
 * an order card that called every order «مدفوع من المحفظة», a history badge
 * that counted conversations rather than unread ones, a sign-in proof
 * forgotten on reload.
 */
import { describe, expect, it } from "vitest";

import { getSmartCustomerSuggestions } from "@/lib/support/contextual-suggestions";
import {
  appendUnique,
  asksForPerson,
  botChips,
  bubbleTextDir,
  cardBubbles,
  isOfflineNotice,
  mergeNewestPage,
  newestCursor,
  paymentSummary,
  proofAlreadySent,
  threadIsAhead,
  uniqueById,
  unreadThreadCount,
  type DisplayMessage,
} from "./chatMessages";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 14, 10, minute)).toISOString();
const bubble = (id: string, minute: number, extra: Partial<DisplayMessage> = {}): DisplayMessage => ({
  id,
  sender: "ai",
  text: id,
  createdAt: at(minute),
  status: "sent",
  ...extra,
});

describe("a dropped live stream misses nothing", () => {
  it("puts a reply sent while the stream was down where its time says", () => {
    const shown = [bubble("m1", 1), bubble("m2", 2)];
    const page = [bubble("m1", 1), bubble("m2", 2), bubble("m3", 3, { senderRole: "admin" })];
    expect(mergeNewestPage(shown, page).map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
  });

  it("replaces the member's own pending bubble with the stored copy instead of doubling it", () => {
    const shown = [
      bubble("m1", 1),
      bubble("client-1", 2, { sender: "user", clientMessageId: "client-1", status: "sending" }),
    ];
    const page = [
      bubble("m1", 1),
      bubble("msg_9", 2, { sender: "user", clientMessageId: "client-1" }),
      bubble("m3", 3),
    ];
    const merged = mergeNewestPage(shown, page);
    expect(merged.map((m) => m.id)).toEqual(["m1", "msg_9", "m3"]);
    expect(merged[1]!.status).toBe("sent");
  });

  it("keeps the older pages the member scrolled up to load, and a failed message awaiting retry", () => {
    const shown = [
      bubble("old", 0),
      bubble("m1", 1),
      bubble("c-x", 5, { sender: "user", clientMessageId: "c-x", status: "failed" }),
    ];
    const merged = mergeNewestPage(shown, [bubble("m1", 1), bubble("m2", 2)]);
    expect(merged.map((m) => m.id)).toEqual(["old", "m1", "m2", "c-x"]);
  });

  it("changes nothing, and says so by returning the same list, when nothing is new", () => {
    const shown = [bubble("m1", 1)];
    expect(mergeNewestPage(shown, [bubble("m1", 1)])).toBe(shown);
  });

  it("knows from the polled thread list that a message is missing, at no extra cost", () => {
    const shown = [bubble("m1", 1)];
    expect(threadIsAhead(at(3), shown)).toBe(true);
    expect(threadIsAhead(at(1), shown)).toBe(false);
    expect(threadIsAhead(undefined, shown)).toBe(false);
  });

  it("asks the server to continue after the newest message it stored, not after a local one", () => {
    const shown = [
      bubble("m1", 1),
      bubble("m2", 2),
      bubble("m2-card-0", 2),
      bubble("c-1", 4, { sender: "user", status: "sending" }),
      bubble("c-2", 5, { sender: "user", status: "failed" }),
      bubble("123-offline", 6, { localOnly: true }),
    ];
    expect(newestCursor(shown)).toBe(`${at(2)},m2`);
    expect(newestCursor([])).toBeNull();
  });

  it("keeps one bubble when an idempotent retry is answered with a message already shown", () => {
    const list = [bubble("m1", 1), bubble("msg_9", 2), bubble("msg_9", 2)];
    expect(uniqueById(list).map((m) => m.id)).toEqual(["m1", "msg_9"]);
    const clean = [bubble("m1", 1)];
    expect(uniqueById(clean)).toBe(clean);
  });

  it("does not show a reply twice when both the stream and the response bring it", () => {
    const once = appendUnique([bubble("m1", 1)], bubble("m2", 2));
    expect(appendUnique(once, bubble("m2", 2))).toBe(once);
  });
});

describe("a chip that asks for a person always reaches one", () => {
  const everyChip = new Set<string>();
  for (const chatType of ["AUTOMATED_SUPPORT", "GENERAL_SUPPORT", "ORDER_SUPPORT"]) {
    for (const lastMessageText of ["", "كلمة المرور", "شراء", "تحويل رصيد", "كود", "بيانات الحساب"]) {
      for (const lastSenderRole of ["admin", "assistant"] as const) {
        for (const paymentStatus of ["paid", "unpaid"]) {
          getSmartCustomerSuggestions({
            chatType,
            lastMessageText,
            lastSenderRole,
            paymentStatus,
            ...(chatType === "ORDER_SUPPORT" ? { orderId: "ord_1" } : {}),
          }).forEach((chip) => everyChip.add(chip));
        }
      }
    }
  }

  it("recognises every person chip the suggestions offer, in every spelling", () => {
    const personChips = [...everyChip].filter((chip) => chip.startsWith("👤"));
    expect(personChips.length).toBeGreaterThanOrEqual(3);
    for (const chip of personChips) expect(asksForPerson(chip), chip).toBe(true);
    expect(asksForPerson("👤 التحدث مع موظف")).toBe(true);
  });

  it("does not mistake an ordinary chip, or a long message, for a request", () => {
    for (const chip of [...everyChip].filter((c) => !c.startsWith("👤")))
      expect(asksForPerson(chip), chip).toBe(false);
    expect(
      asksForPerson("أرسلت لكم صورة الإيصال قبل ساعة ولم يرد المشرف حتى الآن، هل وصلت الصورة؟"),
    ).toBe(false);
  });

  it("shows the assistant's own chips, with a way to a person when it hands over", () => {
    expect(botChips({ suggestions: ["أ", "ب"] })).toEqual(["أ", "ب"]);
    const handover = botChips({ suggestions: ["أ"], escalate: true });
    expect(handover.some(asksForPerson)).toBe(true);
    expect(botChips({ suggestions: ["👤 التحدث مع الإدارة"], escalate: true })).toHaveLength(1);
  });

  it("knows the offline notice in both of the shapes the server and the page write", () => {
    expect(isOfflineNotice({ offlineNotice: { workingHoursText: "9–23" } })).toBe(true);
    expect(isOfflineNotice({ isOfflineNotice: true })).toBe(true);
    expect(isOfflineNotice({ text: "hi" })).toBe(false);
  });
});

describe("a signed-in member sees the cards the assistant sends", () => {
  it("turns product and picture cards into bubbles with stable ids", () => {
    const cards = cardBubbles("msg_1", {
      cards: [
        { kind: "product", id: "p1", name: "Zelda", text: "متوفرة", image: "/z.png" },
        { kind: "image", url: "/guide.png", text: "الخطوات" },
        { kind: "order", code: "BN-1", text: "طلبك" },
      ],
    });
    expect(cards.map((c) => [c.id, c.type])).toEqual([
      ["msg_1-card-0", "product"],
      ["msg_1-card-1", "image"],
    ]);
    expect(cards[0]!.payload).toMatchObject({ id: "p1", name: "Zelda" });
  });
});

describe("the order card says what was really paid", () => {
  it("never calls an unpaid cash-on-delivery order paid from the wallet", () => {
    const pay = paymentSummary({ paymentMethod: "cash_on_delivery", paymentStatus: "unpaid" });
    expect(pay.isPaid).toBe(false);
    expect(pay.method).toBe("الدفع عند الاستلام");
    expect(pay.status).not.toContain("مدفوع من المحفظة");
  });

  it("says a transfer under review is under review", () => {
    expect(paymentSummary({ paymentStatus: "review" }).status).toBe("الدفع قيد المراجعة");
  });

  it("reads an order from before the choice existed as a wallet order, as the type documents", () => {
    expect(paymentSummary({ paymentStatus: "paid" })).toMatchObject({
      method: "محفظة بنانا",
      status: "مدفوع من المحفظة",
      isPaid: true,
    });
  });

  it("claims nothing when there is no order to read", () => {
    expect(paymentSummary(null)).toMatchObject({ method: null, status: null, isPaid: false });
  });
});

describe("the history badge counts unread conversations", () => {
  const threads = [
    { id: "a", lastMessageAt: at(5), userLastReadAt: at(5) },
    { id: "b", lastMessageAt: at(9), userLastReadAt: at(5) },
    { id: "c", lastMessageAt: at(9) },
    { id: "d", lastMessageAt: at(9), userLastReadAt: at(1) },
  ];

  it("not all of them, and not the one being read", () => {
    expect(unreadThreadCount(threads)).toBe(3);
    expect(unreadThreadCount(threads, "d")).toBe(2);
    expect(unreadThreadCount([threads[0]!])).toBe(0);
  });
});

describe("a sign-in proof already sent is remembered after a reload", () => {
  it("from the delivery stage of the account in hand", () => {
    expect(
      proofAlreadySent({
        deliveryItemId: "di_1",
        itemId: "it_1",
        metrics: { deliveryStage: "proof_received", activeDeliveryItemId: "di_1" },
        messages: [],
      }),
    ).toBe(true);
    expect(
      proofAlreadySent({
        deliveryItemId: "di_2",
        metrics: { deliveryStage: "proof_received", activeDeliveryItemId: "di_1" },
        messages: [],
      }),
    ).toBe(false);
  });

  it("from the proof message the upload leaves in the thread", () => {
    const proof = bubble("p", 1, {
      sender: "user",
      kind: "login_proof",
      payload: { deliveryItemId: "di_3", itemId: "it_3" },
    });
    expect(proofAlreadySent({ deliveryItemId: "di_3", messages: [proof] })).toBe(true);
    expect(proofAlreadySent({ deliveryItemId: "di_4", messages: [proof] })).toBe(false);
  });
});

describe("a pure-Latin message is not laid out right to left", () => {
  it("so an email keeps its dot at the end it was typed", () => {
    expect(bubbleTextDir("name@example.com", true)).toBe("ltr");
    expect(bubbleTextDir("Mario Kart World اشتغل عندي", true)).toBe("rtl");
  });
});
