/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { getAdminThreads } from "@/lib/support.functions";
import { waitsForAdmin } from "./inboxModel";
import { useAdminInboxLists } from "./useAdminInboxLists";

vi.mock("@/lib/api", () => ({
  api: { fetch: vi.fn(async () => ({ orders: [{ id: "one", status: "pending" }] })) },
}));
vi.mock("@/lib/support.functions", () => ({
  getAdminThreads: vi.fn(async () => [{ id: "support", status: "open", needsAdmin: true }]),
}));

const client = new QueryClient();
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("admin navigation and inbox", () => {
  it("shares results and optimistic badge changes with only one polling schedule", async () => {
    vi.useFakeTimers();
    const shell = renderHook(() => useAdminInboxLists("observe"), { wrapper });
    const inbox = renderHook(() => useAdminInboxLists("inbox"), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(getAdminThreads).toHaveBeenCalledTimes(1);
    expect(api.fetch).toHaveBeenCalledTimes(1);
    expect(api.fetch).toHaveBeenCalledWith("/api/orders?all=1&inbox=1", {
      signal: expect.anything(),
    });
    expect(shell.result.current.threads).toBe(inbox.result.current.threads);
    expect(shell.result.current.orders).toBe(inbox.result.current.orders);
    expect(shell.result.current.threads?.filter(waitsForAdmin)).toHaveLength(1);

    await act(async () => {
      client.setQueryData(["admin-threads"], []);
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(shell.result.current.threads).toEqual([]);
    expect(inbox.result.current.threads).toEqual([]);
    // One inbox refresh at 8 s, no second shell request at 15 s.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_100);
    });
    expect(getAdminThreads).toHaveBeenCalledTimes(2);
    expect(api.fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps shell badges current when the inbox is closed", async () => {
    vi.useFakeTimers();
    renderHook(() => useAdminInboxLists("dashboard"), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_100);
    });
    expect(getAdminThreads).toHaveBeenCalledTimes(2);
    expect(api.fetch).toHaveBeenCalledTimes(2);
  });
});
