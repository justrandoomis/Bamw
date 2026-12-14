/**
 * The orders screen puts one button on every order card: the admin's next
 * step. These are the rules behind it, and behind the tabs and the search,
 * pinned so a later tidy-up cannot quietly change what the owner taps.
 *
 *  - a receipt to check comes before anything else;
 *  - a digital order goes to the chat (the only door that completes it — the
 *    server refuses `completed` for one);
 *  - a physical order walks pending → processing → delivering → completed;
 *  - nothing is offered on a done or cancelled order, and a paid live order
 *    is never offered for deletion (the server refuses it);
 *  - «تنتظرك» counts exactly what the bottom bar's badge counts;
 *  - a phone number is found however it is typed.
 */
import { describe, expect, it } from "vitest";

import type { Order } from "@/lib/types";

import { orderNeedsAction } from "../shell/adminNav";
import { canDelete, matchesSearch, nextAction, orderAmounts, tabCounts } from "./orderModel";

const order = (patch: Partial<Order>): Order =>
  ({
    id: "o1",
    code: "BN-1001",
    userId: "u1",
    userName: "علي حسن",
    items: [
      {
        id: "i1",
        productId: "p1",
        title: "Mario Kart 8",
        kind: "account",
        quantity: 1,
        unitPrice: 45000,
      },
    ],
    total: 45000,
    currency: "IQD",
    status: "pending",
    paymentStatus: "paid",
    needsAddress: false,
    threadId: "t1",
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-01T10:00:00Z",
    events: [],
    ...patch,
  }) as Order;

const oled = {
  id: "i2",
  productId: "p2",
  title: "Switch OLED",
  kind: "hardware",
  quantity: 1,
  unitPrice: 310000,
} as Order["items"][number];

describe("the next step on an order", () => {
  it("asks to confirm a receipt first", () => {
    expect(nextAction(order({ paymentStatus: "review" }))).toMatchObject({
      kind: "payment",
      paymentStatus: "paid",
    });
  });

  it("does not chase a cash-on-delivery order for a receipt", () => {
    const next = nextAction(
      order({ items: [oled], paymentStatus: "unpaid", paymentMethod: "cash_on_delivery" }),
    );
    expect(next).toMatchObject({ kind: "status", status: "processing" });
  });

  it("sends a digital order to the chat", () => {
    expect(nextAction(order({ status: "processing" }))?.kind).toBe("chat");
  });

  it("walks a physical order through its states", () => {
    const physical = (status: Order["status"]) => nextAction(order({ items: [oled], status }));
    expect(physical("pending")).toMatchObject({ status: "processing" });
    expect(physical("processing")).toMatchObject({ status: "delivering" });
    expect(physical("delivering")).toMatchObject({ status: "completed" });
  });

  it("offers nothing on a finished order", () => {
    expect(nextAction(order({ status: "completed" }))).toBeNull();
    expect(nextAction(order({ status: "cancelled" }))).toBeNull();
    expect(nextAction(order({ status: "awaiting_customer_confirmation" }))).toBeNull();
  });

  it("never offers to delete a paid order that is still live", () => {
    expect(canDelete(order({ status: "completed", paymentStatus: "paid" }))).toBe(false);
    expect(canDelete(order({ status: "cancelled", paymentStatus: "paid" }))).toBe(true);
    expect(canDelete(order({ status: "processing", paymentStatus: "unpaid" }))).toBe(false);
  });
});

describe("the tabs and the search", () => {
  it("counts «تنتظرك» as the bottom bar does", () => {
    const list = (["pending", "processing", "delivering", "completed", "cancelled"] as const).map(
      (status, i) => order({ id: `o${i}`, status }),
    );
    expect(tabCounts(list).waiting).toBe(list.filter((o) => orderNeedsAction(o as never)).length);
    expect(tabCounts(list).all).toBe(5);
  });

  it("finds a phone number however it is typed", () => {
    const o = order({
      address: { id: "a", label: "", fullName: "", phone: "07701234567", city: "بغداد" },
    });
    expect(matchesSearch(o, "0770 123 4567")).toBe(true);
    expect(matchesSearch(o, "+964 770 123 4567")).toBe(true);
    expect(matchesSearch(o, "#BN-1001")).toBe(true);
    expect(matchesSearch(o, "0780")).toBe(false);
  });

  it("reads delivery from the total, never below zero", () => {
    expect(orderAmounts(order({ items: [oled], discountAmount: 10000, total: 305000 }))).toEqual({
      goods: 310000,
      discount: 10000,
      delivery: 5000,
      total: 305000,
    });
    expect(orderAmounts(order({ total: 40000 })).delivery).toBe(0);
  });
});
