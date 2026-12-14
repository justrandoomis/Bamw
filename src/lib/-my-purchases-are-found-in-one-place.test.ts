/**
 * «مشترياتي»: a member finds the game they bought without opening each order.
 *
 * What is held here, without a database:
 *  - every line of an order becomes one item, with the kind, console and
 *    hand-over state the card shows;
 *  - the hand-over state comes from the delivery slots when the order has
 *    them, and from the order document when it predates them;
 *  - the status chip says what the member is waiting for (the payment, the
 *    shop, nothing);
 *  - search finds a title in either language and an order code, through
 *    Arabic spelling differences; the filters split digital, physical and
 *    still-coming;
 *  - the paging cursor survives its round trip and refuses junk;
 *  - every label the screen draws from these tables has its English, Kurdish
 *    and Turkish row.
 */
import { describe, expect, it } from "vitest";

import { translations } from "@/i18n.data";

import {
  decodePurchaseCursor,
  encodePurchaseCursor,
  filterPurchases,
  lineDelivery,
  platformLabel,
  PURCHASE_FILTERS,
  PURCHASE_KIND_LABEL,
  purchaseChip,
  purchaseItemsOf,
  purchaseKindOf,
  type PurchaseItem,
} from "./purchases";
import type { Order, OrderItem } from "./types";

function order(partial: Omit<Partial<Order>, "items"> & { items: Partial<OrderItem>[] }): Order {
  return {
    id: "ord_1",
    code: "BN-1001",
    userId: "usr_me",
    userName: "x",
    total: 30000,
    currency: "IQD",
    status: "processing",
    paymentStatus: "paid",
    needsAddress: false,
    threadId: "thr_1",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    events: [],
    ...partial,
    items: partial.items.map(
      (item, i) =>
        ({
          id: `itm_${i}`,
          productId: `p${i}`,
          title: `لعبة ${i}`,
          kind: "account",
          quantity: 1,
          unitPrice: 10000,
          ...item,
        }) as OrderItem,
    ),
  } as Order;
}

describe("an order's lines become purchased items", () => {
  it("names the kind of every line the shop sells", () => {
    expect(purchaseKindOf("account")).toBe("account");
    expect(purchaseKindOf("game")).toBe("account");
    expect(purchaseKindOf(undefined)).toBe("account");
    expect(purchaseKindOf("digital_code")).toBe("code");
    expect(purchaseKindOf("gift_card")).toBe("code");
    expect(purchaseKindOf("bundle")).toBe("bundle");
    expect(purchaseKindOf("device")).toBe("hardware");
    expect(purchaseKindOf("accessory")).toBe("accessory");
    expect(purchaseKindOf("collectible")).toBe("physical");
    expect(purchaseKindOf("used")).toBe("used");
  });

  it("reads the console the way the shop writes it", () => {
    expect(platformLabel("switch")).toBe("Switch");
    expect(platformLabel("switch2")).toBe("Switch 2");
    expect(platformLabel("Switch 2")).toBe("Switch 2");
    expect(platformLabel("both")).toBe("Switch · Switch 2");
    expect(platformLabel("")).toBeUndefined();
  });

  it("carries the catalogue's English title and console, and the order's own picture first", () => {
    const items = purchaseItemsOf(
      order({
        items: [
          { productId: "p1", title: "زيلدا", image: "https://x/own.jpg" },
          { productId: "p2", title: "ماريو", kind: "hardware" },
        ],
      }),
      [],
      [],
      new Map([
        ["p1", { titleEn: "Zelda", platform: "switch2", image: "https://x/cat.jpg" }],
        ["p2", { image: "https://x/mario.jpg" }],
      ]),
    );
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      key: "ord_1:itm_0",
      title: "زيلدا",
      titleEn: "Zelda",
      platform: "Switch 2",
      image: "https://x/own.jpg",
      digital: true,
    });
    expect(items[1]).toMatchObject({
      kind: "hardware",
      digital: false,
      image: "https://x/mario.jpg",
    });
  });

  it("sends a bundle's «buy again» to the bundle", () => {
    const [item] = purchaseItemsOf(order({ items: [{ kind: "bundle" }] }), [], [], new Map());
    expect(item!.productPath).toBe("bundle");
  });
});

describe("where a line is in its hand-over", () => {
  const base = order({ items: [{ quantity: 2 }] });
  const item = base.items[0]!;

  it("counts the delivery slots handed over", () => {
    const rows = [
      { deliveryItemId: "d1", orderItemId: item.id, status: "sent" },
      { deliveryItemId: "d2", orderItemId: item.id, status: "ready" },
    ];
    expect(lineDelivery(base, item, rows, [])).toMatchObject({
      delivery: "partial",
      delivered: 1,
      expected: 2,
      hasAccountData: true,
    });
    rows[1]!.status = "otp_sent";
    expect(lineDelivery(base, item, rows, []).delivery).toBe("delivered");
  });

  it("is waiting while nothing is handed over, and has no account data", () => {
    const rows = [{ deliveryItemId: "d1", orderItemId: item.id, status: "draft" }];
    expect(lineDelivery(base, item, rows, [])).toMatchObject({
      delivery: "waiting",
      hasAccountData: false,
    });
  });

  it("shows a problem the member reported on that slot or on the whole order", () => {
    const rows = [{ deliveryItemId: "d1", orderItemId: item.id, status: "sent" }];
    expect(lineDelivery(base, item, rows, [{ deliveryItemId: "d1" }]).delivery).toBe("problem");
    expect(lineDelivery(base, item, rows, [{ deliveryItemId: null }]).delivery).toBe("problem");
    expect(lineDelivery(base, item, rows, [{ deliveryItemId: "other" }]).delivery).toBe("partial");
  });

  it("reads an order from before the delivery table from the order itself", () => {
    expect(lineDelivery(base, { ...item, credsSentAt: "2025-01-01" }, [], [])).toMatchObject({
      delivery: "delivered",
      hasAccountData: true,
    });
    expect(lineDelivery({ ...base, status: "completed" }, item, [], []).delivery).toBe("delivered");
    expect(lineDelivery(base, item, [], []).delivery).toBe("waiting");
  });

  it("follows a shipped item to the door", () => {
    const box = { ...item, kind: "hardware" as const };
    expect(lineDelivery(base, box, [], []).delivery).toBe("waiting");
    expect(lineDelivery(base, { ...box, shippedAt: "x" }, [], []).delivery).toBe("shipping");
    expect(lineDelivery({ ...base, status: "completed" }, box, [], [])).toMatchObject({
      delivery: "delivered",
      hasAccountData: false,
    });
  });
});

function sample(over: Partial<PurchaseItem>): PurchaseItem {
  return {
    key: "o:i",
    orderId: "o",
    orderCode: "BN-1",
    orderItemId: "i",
    productId: "p",
    title: "لعبة",
    kind: "account",
    digital: true,
    quantity: 1,
    unitPrice: 1,
    currency: "IQD",
    orderTotal: 1,
    orderedAt: "2026-01-01T00:00:00.000Z",
    orderStatus: "processing",
    paymentStatus: "paid",
    cashOnDelivery: false,
    delivery: "waiting",
    deliveredCount: 0,
    expectedCount: 1,
    hasAccountData: false,
    isGift: false,
    productPath: "product",
    ...over,
  };
}

describe("the status a card shows", () => {
  it("says what the member is waiting for", () => {
    expect(purchaseChip(sample({ delivery: "delivered" })).label).toBe("تم التسليم");
    expect(purchaseChip(sample({ paymentStatus: "unpaid" })).label).toBe("بانتظار الدفع");
    expect(purchaseChip(sample({ paymentStatus: "review" })).label).toBe("الدفع قيد المراجعة");
    expect(purchaseChip(sample({})).label).toBe("قيد التجهيز");
    expect(purchaseChip(sample({ delivery: "shipping" })).label).toBe("قيد الشحن");
    expect(purchaseChip(sample({ delivery: "problem" })).tone).toBe("red");
  });

  it("does not ask a cash-on-delivery member to pay before the courier comes", () => {
    expect(
      purchaseChip(sample({ paymentStatus: "unpaid", cashOnDelivery: true, digital: false })).label,
    ).toBe("قيد التجهيز");
  });

  it("calls a delivered account delivered even while the payment is checked", () => {
    expect(purchaseChip(sample({ delivery: "delivered", paymentStatus: "review" })).label).toBe(
      "تم التسليم",
    );
  });
});

describe("search and filters", () => {
  const items = [
    sample({
      key: "a",
      title: "أسطورة زيلدا",
      titleEn: "The Legend of Zelda",
      orderCode: "BN-7001",
      orderedAt: "2026-03-01",
    }),
    sample({
      key: "b",
      title: "ماريو كارت",
      orderCode: "BN-7002",
      orderedAt: "2026-05-01",
      delivery: "delivered",
    }),
    sample({
      key: "c",
      title: "يد تحكم برو",
      kind: "accessory",
      digital: false,
      orderCode: "BN-7003",
      orderedAt: "2026-04-01",
    }),
  ];
  const keys = (list: PurchaseItem[]) => list.map((item) => item.key);

  it("shows the newest first", () => {
    expect(keys(filterPurchases(items, {}))).toEqual(["b", "c", "a"]);
  });

  it("finds a title in Arabic whatever the alef, and in English", () => {
    expect(keys(filterPurchases(items, { query: "اسطوره" }))).toEqual(["a"]);
    expect(keys(filterPurchases(items, { query: "zelda" }))).toEqual(["a"]);
    expect(keys(filterPurchases(items, { query: "legend zelda" }))).toEqual(["a"]);
  });

  it("finds an order by its code", () => {
    expect(keys(filterPurchases(items, { query: "bn-7002" }))).toEqual(["b"]);
    expect(keys(filterPurchases(items, { query: "7003" }))).toEqual(["c"]);
  });

  it("splits digital, physical and still on its way", () => {
    expect(keys(filterPurchases(items, { filter: "digital" }))).toEqual(["b", "a"]);
    expect(keys(filterPurchases(items, { filter: "physical" }))).toEqual(["c"]);
    expect(keys(filterPurchases(items, { filter: "waiting" }))).toEqual(["c", "a"]);
    expect(keys(filterPurchases(items, { filter: "waiting", query: "زيلدا" }))).toEqual(["a"]);
  });
});

describe("the page cursor", () => {
  it("survives its round trip", () => {
    const cursor = encodePurchaseCursor("2026-11-01T10:00:00.000Z", "ord_abc");
    expect(decodePurchaseCursor(cursor)).toEqual({
      createdAt: "2026-11-01T10:00:00.000Z",
      orderId: "ord_abc",
    });
  });

  it("refuses what it did not write", () => {
    expect(decodePurchaseCursor("")).toBeNull();
    expect(decodePurchaseCursor("no-separator")).toBeNull();
    expect(decodePurchaseCursor("~ord")).toBeNull();
    expect(decodePurchaseCursor("x".repeat(300) + "~a")).toBeNull();
  });
});

describe("the labels drawn from these tables", () => {
  it("each have English, Kurdish and Turkish", () => {
    const chips = [
      "ملغي",
      "توجد مشكلة",
      "تم التسليم",
      "بانتظار الدفع",
      "الدفع قيد المراجعة",
      "الدفع مرفوض",
      "تم تسليم جزء",
      "قيد الشحن",
      "قيد التجهيز",
    ];
    const labels = [
      ...Object.values(PURCHASE_KIND_LABEL),
      ...PURCHASE_FILTERS.map((f) => f.label),
      ...chips,
    ];
    const missing = labels.filter(
      (key) => !translations[key]?.en || !translations[key]?.ku || !translations[key]?.tr,
    );
    expect(missing).toEqual([]);
  });
});
