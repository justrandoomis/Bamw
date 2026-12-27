import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import type { Order, Thread } from "@/lib/types";
import { firstMessagePage, prepareOrderChat } from "./firstMessagePage";

vi.mock("@/lib/api", () => ({ api: { threadMessages: vi.fn() } }));

const viewer = { id: "buyer", isAdmin: false };
const order = { id: "ord", userId: viewer.id, threadId: "thr" } as Order;
const result = {
  thread: { id: "thr" } as Thread,
  messages: [],
  nextCursor: null,
  hasMore: false,
  totalCount: -1,
};

describe("opening order chat", () => {
  const client = new QueryClient();
  afterEach(() => {
    client.clear();
    vi.resetAllMocks();
  });

  it("shares a single bounded request between a tap and the lazy-loaded chat", async () => {
    client.setQueryData(["me"], { user: viewer });
    vi.mocked(api.threadMessages).mockResolvedValue(result);
    prepareOrderChat(client, order);
    const first = firstMessagePage(viewer, order.threadId, order.id);
    expect(await client.fetchQuery(first)).toEqual(result);
    expect(api.threadMessages).toHaveBeenCalledTimes(1);
    expect(api.threadMessages).toHaveBeenCalledWith("thr", {
      orderId: "ord",
      pageOnly: true,
      limit: 20,
      signal: expect.anything(),
    });
    expect(client.getQueryData(first.queryKey)).toEqual(result);
    expect(
      client.getQueryData(firstMessagePage({ ...viewer, id: "other" }, "thr", "ord").queryKey),
    ).toBeUndefined();
    expect(
      client.getQueryData(firstMessagePage({ ...viewer, isAdmin: true }, "thr", "ord").queryKey),
    ).toBeUndefined();
    expect(client.getQueryData(firstMessagePage(viewer, "other", "ord").queryKey)).toBeUndefined();
  });

  it("does not prefetch another member's order or create a missing thread on focus", () => {
    prepareOrderChat(client, order);
    client.setQueryData(["me"], { user: viewer });
    prepareOrderChat(client, { ...order, userId: "other" });
    prepareOrderChat(client, { ...order, threadId: "" });
    expect(api.threadMessages).not.toHaveBeenCalled();
  });

  it("forwards cancellation on navigation and leaves no partial page", async () => {
    vi.mocked(api.threadMessages).mockImplementation(() => new Promise(() => {}));
    const first = firstMessagePage(viewer, "thr");
    const request = client.prefetchQuery(first);
    const signal = vi.mocked(api.threadMessages).mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(false);
    await client.cancelQueries({ queryKey: first.queryKey, exact: true });
    await request;
    expect(signal?.aborted).toBe(true);
    expect(client.getQueryData(first.queryKey)).toBeUndefined();
  });
});
