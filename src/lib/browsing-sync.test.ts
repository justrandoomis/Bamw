import { afterEach, expect, it, vi } from "vitest";
import { getSessionId, trackBrowsing } from "./activity.functions";
import { syncBrowsing } from "./browsing-sync";
import { recordView, viewHistoryForSupport } from "./view-history";

vi.mock("./activity.functions", () => ({
  getSessionId: vi.fn(() => "sid_test"),
  trackBrowsing: vi.fn(),
}));

const route = { path: "/", metadata: { referrer: "https://www.instagram.com/" } };

function browser(userAgent: string) {
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    navigator: { userAgent },
    location: { pathname: "/product/42" },
    localStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  "Mozilla/5.0 (Linux; Android 13; wv) Chrome/159 Mobile Safari/537.36 Instagram 350.0 Android",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Instagram 350.0",
  "Mobile [FBAN/Instagram;FBAV/350]",
])("keeps route and product history requests off the network in %s", async (ua) => {
  browser(ua);
  await syncBrowsing(route);
  recordView(42, "Game");
  expect(viewHistoryForSupport()).toEqual([{ productId: "42", title: "Game" }]);
  expect(getSessionId).not.toHaveBeenCalled();
  expect(trackBrowsing).not.toHaveBeenCalled();
});

it("still syncs external browsers arriving from Instagram", async () => {
  browser("Mozilla/5.0 (Linux; Android 13; wv) Chrome/159 Mobile Safari/537.36");
  await syncBrowsing(route);
  recordView(42, "Game");
  expect(trackBrowsing).toHaveBeenCalledTimes(2);
  expect(trackBrowsing).toHaveBeenCalledWith({ data: { ...route, sessionId: "sid_test" } });
  expect(trackBrowsing).toHaveBeenCalledWith({
    data: {
      path: "/product/42",
      entityType: "product",
      entityId: "42",
      metadata: { title: "Game" },
      sessionId: "sid_test",
    },
  });
});

it("does not retry or propagate a rejected analytics request", async () => {
  browser("Mobile Safari");
  vi.mocked(trackBrowsing).mockRejectedValueOnce(new Error("challenge"));
  await expect(syncBrowsing(route)).resolves.toBeUndefined();
  expect(trackBrowsing).toHaveBeenCalledTimes(1);
});
