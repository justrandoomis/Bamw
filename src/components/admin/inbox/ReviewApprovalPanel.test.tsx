/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatMessage, Thread } from "@/lib/types";
import { ActiveConversation } from "./ActiveConversation";

const { request, info, success } = vi.hoisted(() => ({
  request: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
}));
vi.mock("@/lib/api", () => ({
  api: {
    fetch: request,
    replySuggestions: vi.fn(async () => ({ suggestions: [] })),
    sendTyping: vi.fn(async () => undefined),
  },
  uploadFileWithProgress: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { info, success, error: vi.fn() } }));

const thread: Thread = {
  id: "chat-1",
  orderId: "order-1",
  subject: "طلب",
  userId: "customer",
  userName: "أحمد",
  status: "closed",
  chatType: "ORDER_SUPPORT",
  mode: "RESOLVED",
  createdAt: "2026-12-18T10:00:00Z",
  lastMessageAt: "2026-12-18T12:00:00Z",
  hasPendingReview: true,
};

const group = {
  orderId: thread.orderId,
  orderCode: "BN-123",
  groupId: "submission-1",
  comment: "خدمة سريعة للطلب كله",
  instagramUsername: "ahmed.123",
  rating: 4,
  status: "awaiting_admin",
  createdAt: "2026-12-18T12:00:00Z",
  screenshotUrl: "/api/files/delivery.jpg",
  instagramProofUrl: "/api/files/proof.jpg",
  products: [
    { productId: "p1", title: "First game" },
    { productId: "p2", title: "Second game" },
  ],
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { value: vi.fn(), configurable: true });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

function chat() {
  const client = new QueryClient();
  const view = (current: Thread, messages: ChatMessage[]) => (
    <QueryClientProvider client={client}>
      <ActiveConversation
        thread={current}
        messages={messages}
        onSendMessage={vi.fn()}
        onSetThreadMode={vi.fn()}
        onSetThreadStatus={vi.fn()}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view(thread, []));
  return (current: Thread, messages: ChatMessage[] = []) => rerender(view(current, messages));
}

it.each([true, false])(
  "approves the entire order in a closed chat (eligible=%s)",
  async (eligible) => {
    const approved = { ...group, status: "approved" };
    request
      .mockResolvedValueOnce({ groups: [group] })
      .mockResolvedValueOnce({
        group: approved,
        reward: eligible ? { code: "REV-TEST" } : null,
        cooldown: eligible ? null : { nextEligibleAt: "2026-12-25T12:00:00Z" },
      })
      .mockResolvedValue({ groups: [approved] });

    const switchTo = chat();
    const card = within(await screen.findByRole("article", { name: "تقييم الطلب" }));
    expect(request.mock.calls[0][0]).toBe("/api/admin/review-submissions?orderId=order-1");
    expect(card.getByText(group.comment)).toBeTruthy();
    expect(card.getByText("@ahmed.123")).toBeTruthy();
    expect(card.getByText("First game")).toBeTruthy();
    expect(card.getByText("Second game")).toBeTruthy();
    expect(card.getByAltText("مرفق التقييم").getAttribute("src")).toBe(group.screenshotUrl);
    expect(card.getByAltText("تعليق إنستغرام").getAttribute("src")).toBe(group.instagramProofUrl);

    fireEvent.click(card.getByRole("button", { name: "قبول التقييم" }));
    await screen.findByText(/تقييم مقبول/);
    expect(request.mock.calls[1][1].method).toBe("POST");
    expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({
      orderId: thread.orderId,
      groupId: group.groupId,
      action: "approve",
    });
    expect(screen.queryByRole("button", { name: "قبول التقييم" })).toBeNull();
    switchTo({ ...thread, hasPendingReview: false }, [
      {
        id: "decision",
        threadId: thread.id,
        kind: "review_submitted",
        senderRole: "system",
        createdAt: group.createdAt,
        body: {
          type: "review_submitted",
          status: "approved",
          text: "شكراً لتقييمك",
          reward: eligible ? { code: "REV-TEST", expiresAt: "2026-12-25T12:00:00Z" } : null,
        },
      },
    ]);
    expect(Boolean(screen.queryByText("REV-TEST"))).toBe(eligible);
    if (eligible) expect(success).toHaveBeenCalledWith(expect.stringContaining("إصدار الكود"));
    else expect(info).toHaveBeenCalledWith(expect.stringContaining("استلم العميل هديته"));
  },
);

it("requires a decline reason and reloads a corrected submission arriving in chat", async () => {
  const rejectionReason = "أرفق صورة يظهر فيها التعليق";
  const rejected = { ...group, status: "rejected", rejectionReason };
  request
    .mockResolvedValueOnce({ groups: [group] })
    .mockResolvedValueOnce({ group: rejected })
    .mockResolvedValueOnce({ groups: [rejected] })
    .mockResolvedValue({ groups: [{ ...group, groupId: "new", comment: "تقييم مصحح" }] });

  const switchTo = chat();
  fireEvent.click(await screen.findByRole("button", { name: "رفض" }));
  const confirm = screen.getByRole("button", { name: "تأكيد الرفض" }) as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/سبب الرفض/), {
    target: { value: ` ${rejectionReason} ` },
  });
  fireEvent.click(confirm);
  await screen.findByText(/تقييم مرفوض/);
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({
    orderId: thread.orderId,
    groupId: group.groupId,
    action: "reject",
    reason: rejectionReason,
  });
  switchTo(thread, [
    {
      id: "chat-event",
      threadId: thread.id,
      kind: "review_submitted",
      senderRole: "user",
      createdAt: group.createdAt,
      body: { type: "review_submitted", text: "أرسل تقييمًا" },
    },
  ]);
  expect(await screen.findByText("تقييم مصحح")).toBeTruthy();
  expect(screen.getByRole("button", { name: "قبول التقييم" })).toBeTruthy();
});

it("does not expose a submission or draft reason in another order or a support chat", async () => {
  request.mockResolvedValue({ groups: [group] });
  const switchTo = chat();
  fireEvent.click(await screen.findByRole("button", { name: "رفض" }));
  fireEvent.change(screen.getByLabelText(/سبب الرفض/), { target: { value: "خاص بالطلب الأول" } });
  switchTo({ ...thread, id: "chat-2", orderId: "order-2" });
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(screen.queryByText(group.comment)).toBeNull();
  expect(screen.queryByDisplayValue("خاص بالطلب الأول")).toBeNull();
  switchTo({ ...thread, id: "support", chatType: "GENERAL_SUPPORT", orderId: undefined });
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("article", { name: "تقييم الطلب" })).toBeNull();
});
