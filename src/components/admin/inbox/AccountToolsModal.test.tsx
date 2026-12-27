/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Order } from "@/lib/types";
import { AccountToolsModal } from "./AccountToolsModal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const gameOrder = {
  id: "order-1",
  status: "processing",
  paymentStatus: "paid",
  items: [{ id: "line", productId: 23, title: "Game", kind: "game", quantity: 1 }],
} as Order;
const title = {
  id: "line",
  productId: "23",
  productTitle: "Game",
  supplierNameZhCn: "游戏",
};

function draftResponse(orderId = gameOrder.id, username = "saved-account") {
  return Response.json({
    state: {
      orderId,
      orderItems: [{ ...title, selection: {}, quantity: 1 }],
      deliveryItems: [
        {
          id: "slot",
          orderItemId: title.id,
          productTitle: title.productTitle,
          slotNumber: 1,
          kind: "game",
          status: "ready",
          username,
          password: "test-only",
        },
      ],
      progress: { total: 1, prepared: 1, delivered: 0 },
    },
  });
}

it("copies before the drafts arrive, keeps pasted text and waits for the order before saving", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    let finish!: (response: Response) => void;
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ orderId: gameOrder.id, items: [title] }))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    vi.stubGlobal("fetch", request);
    const tool = (open: boolean) => (
      <AccountToolsModal
        isOpen={open}
        order={gameOrder}
        onClose={vi.fn()}
        onCompleteOrderManually={vi.fn()}
      />
    );
    const { rerender } = render(tool(false));
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toContain("deliveryPreview=1&orderId=order-1");
    rerender(tool(true));
    expect(JSON.parse(String(request.mock.calls[1][1]?.body)).action).toBe("begin_preparation");
    const paste = screen.getByRole("textbox", { name: "اللصق السريع" });
    fireEvent.change(paste, { target: { value: "pending paste" } });
    const save = screen.getByRole("button", { name: "استخراج وحفظ" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.queryByText("إكمال يدوي")).toBeNull();
    fireEvent.click(await screen.findByText("Game"));
    expect(writeText).toHaveBeenCalledWith("游戏");
    expect(await screen.findByText("✓ تم النسخ")).toBeTruthy();
    expect(document.body.textContent).not.toContain("游戏");

    await act(async () => finish(draftResponse()));
    expect(screen.getByDisplayValue("pending paste")).toBe(paste);
    expect(screen.getByDisplayValue("saved-account")).toBeTruthy();
    expect(save.disabled).toBe(false);
    expect(screen.getByText("✓ تم النسخ")).toBeTruthy();
    fireEvent.click(screen.getAllByText("Game")[1]);
    expect(writeText).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getAllByText("✓ تم النسخ")).toHaveLength(2));
    expect(request).toHaveBeenCalledTimes(2);

    rerender(tool(false));
    request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    rerender(tool(true));
    expect(screen.queryByDisplayValue("saved-account")).toBeNull();
    expect(screen.queryByText("إرسال الحساب المحدد")).toBeNull();
    expect(screen.getByText("Game")).toBeTruthy();
    await act(async () => finish(draftResponse(gameOrder.id, "updated-account")));
    expect(screen.getByDisplayValue("updated-account")).toBeTruthy();
  } finally {
    if (original) Object.defineProperty(navigator, "clipboard", original);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("isolates orders and waits for the opening POST before processing a live refresh", async () => {
  let finish!: (response: Response) => void;
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ orderId: gameOrder.id, items: [title] }))
    .mockResolvedValueOnce(draftResponse())
    .mockRejectedValueOnce(new Error("preview unavailable"))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(draftResponse("other", "newest"));
  vi.stubGlobal("fetch", request);
  const tool = (id: string, key = 0) => (
    <AccountToolsModal
      isOpen
      order={{ ...gameOrder, id }}
      deliveryRefreshKey={key}
      onClose={vi.fn()}
    />
  );
  const { rerender } = render(tool(gameOrder.id));
  await screen.findByDisplayValue("saved-account");
  fireEvent.change(screen.getByLabelText("اللصق السريع"), { target: { value: "private" } });
  rerender(tool("other"));
  expect(screen.queryByDisplayValue("private")).toBeNull();
  expect(screen.queryByDisplayValue("saved-account")).toBeNull();
  expect(screen.queryByText("Game")).toBeNull();
  rerender(tool("other", 1));
  expect(request).toHaveBeenCalledTimes(4);
  expect(request.mock.calls[3][1]?.signal?.aborted).toBe(false);
  await act(async () => finish(draftResponse("other", "new")));
  expect(await screen.findByDisplayValue("newest")).toBeTruthy();
  expect(request.mock.calls[4][0]).toContain("delivery=1&orderId=other");
});

it("keeps Quick Paste above the keyboard while the phone chat moves and refreshes", async () => {
  const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
  vi.stubGlobal("visualViewport", viewport);
  const request = vi.fn(async () =>
    Response.json({
      success: true,
      state: {
        orderId: "test",
        orderItems: [],
        deliveryItems: [],
        progress: { total: 1, prepared: 0, delivered: 0 },
      },
    }),
  );
  vi.stubGlobal("fetch", request);
  const order = { id: "test", items: [], status: "processing" } as unknown as Order;
  const chat = (key: number) => (
    <div style={{ transform: "translateY(124px)", overflow: "hidden" }}>
      <AccountToolsModal isOpen order={order} deliveryRefreshKey={key} onClose={vi.fn()} />
    </div>
  );
  const { container, rerender } = render(chat(0));
  const input = await screen.findByRole("textbox", { name: "اللصق السريع" });
  const dialog = screen.getByRole("dialog");
  expect(container.contains(dialog)).toBe(false);
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "synthetic paste" } });
  vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 124, 375, 294));
  vi.spyOn(input, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 350, 320, 100));
  act(() => {
    viewport.height = 294;
    viewport.offsetTop = 124;
    viewport.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("scroll"));
  });
  await waitFor(() => expect(dialog.parentElement?.style.height).toBe("294px"));
  expect(dialog.parentElement?.style.transform).toBe("translateY(124px)");
  expect(dialog.scrollTop).toBe(40);
  rerender(chat(1));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(document.activeElement).toBe(input);
  expect(screen.getByDisplayValue("synthetic paste")).toBe(input);
  expect(dialog.scrollTop).toBe(40);
});
