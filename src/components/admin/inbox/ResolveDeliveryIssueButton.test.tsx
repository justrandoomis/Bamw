// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import type { Order } from "@/lib/types";
import { ResolveDeliveryIssueButton } from "./ResolveDeliveryIssueButton";

vi.mock("@/lib/api", () => ({ api: { adminOrderAction: vi.fn() } }));

afterEach(cleanup);

it("resolves only the reviewed report, without completing the order or switching chats", async () => {
  const client = new QueryClient();
  const order = {
    id: "order-1",
    code: "BN-100001",
    status: "delivery_issue",
    deliveryIssueOpenedAt: "2026-09-20T12:15:00.000Z",
  } as Order;
  const other = { id: "order-2" };
  client.setQueryData(["admin-orders"], [order, other]);
  const updated: Order = {
    ...order,
    status: "awaiting_customer_confirmation",
    deliveryIssueOpenedAt: undefined,
  };
  vi.mocked(api.adminOrderAction).mockResolvedValue({ order: updated });
  render(
    <QueryClientProvider client={client}>
      <ResolveDeliveryIssueButton order={order} threadId="thread-1" />
    </QueryClientProvider>,
  );

  const open = screen.getByRole("button", { name: "حل بلاغ التسليم" });
  fireEvent.click(open);
  expect(screen.getByRole("alertdialog").textContent).toContain(order.code);
  fireEvent.click(screen.getByRole("button", { name: "تراجع" }));
  expect(api.adminOrderAction).not.toHaveBeenCalled();

  fireEvent.click(open);
  fireEvent.click(screen.getByRole("button", { name: "تأكيد حل البلاغ" }));
  await waitFor(() => expect(client.getQueryData(["admin-orders"])).toEqual([updated, other]));
  expect(api.adminOrderAction).toHaveBeenCalledTimes(1);
  expect(api.adminOrderAction).toHaveBeenCalledWith({
    action: "resolve_delivery_issue",
    orderId: order.id,
    threadId: "thread-1",
    issueOpenedAt: order.deliveryIssueOpenedAt,
  });
  client.clear();
});
