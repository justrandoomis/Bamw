/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useStoreData } from "./useStoreData";

const client = new QueryClient();
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  history.replaceState({}, "", "/");
});

it.each(["/chat", "/orders", "/library", "/wallet", "/"])(
  "keeps catalogue revalidation and prioritizes the main request on %s",
  async (path) => {
    history.replaceState({}, "", path);
    const fetchData = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ products: [] }),
    );
    vi.stubGlobal("fetch", fetchData);
    const { result } = renderHook(useStoreData, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchData).toHaveBeenCalledOnce();
    const [url, options] = fetchData.mock.calls[0]!;
    expect(url).toBe("/api/data?slim=1&shopper=1");
    expect(options?.credentials).toBe("include");
    expect(options?.priority).toBe(path === "/" ? undefined : "low");
  },
);
