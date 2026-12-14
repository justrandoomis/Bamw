/**
 * @vitest-environment jsdom
 *
 * «مشترياتي ← ألعابي» on screen.
 *
 *  - a signed-out visitor is asked to sign in and comes back to /library;
 *  - a member with nothing bought is sent to the shop;
 *  - a member's games are drawn as cards, narrowed by the search box and the
 *    filter chips;
 *  - the account data is not on the page until the member asks for it, and
 *    then comes from the purchase-account call for that one line.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PurchaseItem } from "@/lib/purchases";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: PropsWithChildren<{ to: string }>) => <a href={to}>{children}</a>,
  useNavigate: () => vi.fn(),
}));

let auth: { user: { id: string } | null; isLoading: boolean } = { user: null, isLoading: false };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));

const myPurchases = vi.fn();
const purchaseAccount = vi.fn();
vi.mock("@/lib/api", () => ({
  api: {
    myPurchases: (cursor: string | null) => myPurchases(cursor),
    purchaseAccount: (orderId: string, itemId: string) => purchaseAccount(orderId, itemId),
    orders: vi.fn(async () => ({ orders: [] })),
    revealPassword: vi.fn(),
  },
}));

const { default: PurchasesView } = await import("./PurchasesView");

function item(over: Partial<PurchaseItem>): PurchaseItem {
  return {
    key: "o1:i1",
    orderId: "o1",
    orderCode: "BN-5001",
    orderItemId: "i1",
    productId: "p1",
    title: "زيلدا",
    kind: "account",
    digital: true,
    quantity: 1,
    unitPrice: 30000,
    currency: "IQD",
    orderTotal: 30000,
    orderedAt: "2026-11-02T10:00:00.000Z",
    orderStatus: "completed",
    paymentStatus: "paid",
    cashOnDelivery: false,
    delivery: "delivered",
    deliveredCount: 1,
    expectedCount: 1,
    hasAccountData: true,
    isGift: false,
    productPath: "product",
    ...over,
  };
}

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PurchasesView tab="games" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  myPurchases.mockReset();
  purchaseAccount.mockReset();
  sessionStorage.clear();
});
afterEach(cleanup);

describe("the games tab", () => {
  it("asks a signed-out visitor to sign in, and remembers to bring them back here", () => {
    auth = { user: null, isLoading: false };
    const { container } = renderView();
    expect(container.querySelector("[data-purchases-signed-out]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "تسجيل الدخول" }));
    expect(sessionStorage.getItem("bananto:after-sign-in")).toBe("/library");
    expect(myPurchases).not.toHaveBeenCalled();
  });

  it("sends a member with nothing bought to the shop", async () => {
    auth = { user: { id: "usr_me" }, isLoading: false };
    myPurchases.mockResolvedValue({ items: [], nextCursor: null });
    const { container } = renderView();
    await waitFor(() => expect(container.querySelector("[data-purchases-empty]")).not.toBeNull());
    expect(screen.getByText("ابدأ التسوق").closest("a")?.getAttribute("href")).toBe("/");
  });

  it("shows skeletons while the first page loads", () => {
    auth = { user: { id: "usr_me" }, isLoading: false };
    myPurchases.mockReturnValue(new Promise(() => {}));
    const { container } = renderView();
    expect(container.querySelector("[data-purchase-skeleton]")).not.toBeNull();
  });

  it("draws the games, and narrows them by search and filter", async () => {
    auth = { user: { id: "usr_me" }, isLoading: false };
    myPurchases.mockResolvedValue({
      items: [
        item({}),
        item({
          key: "o2:i2",
          orderId: "o2",
          orderCode: "BN-5002",
          title: "يد تحكم",
          kind: "accessory",
          digital: false,
          delivery: "shipping",
          hasAccountData: false,
          orderedAt: "2026-11-05T10:00:00.000Z",
        }),
      ],
      nextCursor: null,
    });
    const { container } = renderView();
    await waitFor(() => expect(container.querySelectorAll("[data-purchase-card]")).toHaveLength(2));

    const search = screen.getByPlaceholderText("ابحث باسم اللعبة أو رقم الطلب");
    fireEvent.change(search, { target: { value: "5002" } });
    expect(container.querySelectorAll("[data-purchase-card]")).toHaveLength(1);
    expect(screen.getByText("يد تحكم")).toBeTruthy();

    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "بانتظار التسليم" }));
    const cards = container.querySelectorAll("[data-purchase-card]");
    expect(cards).toHaveLength(1);
    expect(within(cards[0] as HTMLElement).getByText("قيد الشحن")).toBeTruthy();
  });

  it("fetches the account data for one line only when asked", async () => {
    auth = { user: { id: "usr_me" }, isLoading: false };
    myPurchases.mockResolvedValue({ items: [item({})], nextCursor: null });
    purchaseAccount.mockResolvedValue({
      cards: [
        {
          id: "m1",
          sentAt: "2026-11-02T10:00:00.000Z",
          accountUser: "zelda@example.com",
          password: "pw-123456",
        },
      ],
    });
    renderView();
    const button = await screen.findByRole("button", { name: "بيانات الحساب" });
    expect(purchaseAccount).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByText("zelda@example.com");
    expect(purchaseAccount).toHaveBeenCalledWith("o1", "i1");
    // The password is masked until the member reveals it.
    expect(screen.queryByText("pw-123456")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "إظهار" }));
    expect(screen.getByText("pw-123456")).toBeTruthy();
  });

  it("offers older purchases when there is another page", async () => {
    auth = { user: { id: "usr_me" }, isLoading: false };
    myPurchases
      .mockResolvedValueOnce({ items: [item({})], nextCursor: "c1" })
      .mockResolvedValueOnce({
        items: [item({ key: "o9:i9", orderId: "o9", title: "قديمة" })],
        nextCursor: null,
      });
    const { container } = renderView();
    fireEvent.click(await screen.findByRole("button", { name: "عرض المشتريات الأقدم" }));
    await waitFor(() => expect(container.querySelectorAll("[data-purchase-card]")).toHaveLength(2));
    expect(myPurchases).toHaveBeenLastCalledWith("c1");
    expect(screen.queryByRole("button", { name: "عرض المشتريات الأقدم" })).toBeNull();
  });
});
