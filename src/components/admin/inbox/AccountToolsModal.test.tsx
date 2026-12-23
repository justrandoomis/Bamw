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
