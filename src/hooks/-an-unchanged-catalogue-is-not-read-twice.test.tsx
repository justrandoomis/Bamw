/**
 * @vitest-environment jsdom
 *
 * An unchanged catalogue is not parsed again.
 *
 * Every revalidation of `/api/data?slim=1` — a page mounted after fifteen
 * seconds, a return to the tab — used to read and parse the whole catalogue
 * (3–4 MB) on the main thread, even when the server had answered 304 and the
 * browser handed back the cached body. On a phone that was a long task landing
 * just as a tapped page mounted. The ETag says when the body is the same; the
 * hook now hands back the object it already holds instead of reading it.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStoreData } from "@/hooks/useStoreData";
import { clearCatalogSnapshot, readCatalogSnapshot } from "@/lib/catalog-cache";

const HEADERS = {
  "content-type": "application/json",
  "cache-control": "public, max-age=0, s-maxage=5, must-revalidate",
  "x-catalog-version": "11",
};

function answer(etag: string, title: string) {
  const response = new Response(
    JSON.stringify({ products: [{ id: "p1", title, price: 25000 }], categories: [] }),
    { status: 200, headers: { ...HEADERS, etag } },
  );
  const json = vi.spyOn(response, "json");
  return { response, json };
}

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { Wrapper, client };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("revalidating the catalogue", () => {
  it("keeps the same object, unread, when the ETag has not moved", async () => {
    const first = answer('"same-1"', "لعبة");
    const second = answer('"same-1"', "لعبة");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(first.response)
      .mockResolvedValueOnce(second.response);
    vi.stubGlobal("fetch", fetchMock);

    const { Wrapper, client } = wrapper();
    const { result } = renderHook(() => useStoreData(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.data?.products?.length).toBe(1));
    const held = result.current.data;

    await act(async () => {
      await client.refetchQueries({ queryKey: ["store"] });
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(first.json).toHaveBeenCalledTimes(1);
    expect(second.json).not.toHaveBeenCalled();
    expect(client.getQueryData(["store"])).toBe(held);
    expect(client.getQueryState(["store"])?.dataUpdateCount).toBe(2);
  });

  it("reads the new catalogue when the ETag has moved", async () => {
    const first = answer('"before-2"', "قديم");
    const second = answer('"after-2"', "جديد");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(first.response).mockResolvedValueOnce(second.response),
    );

    const { Wrapper, client } = wrapper();
    const { result } = renderHook(() => useStoreData(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.data?.products?.[0]?.title).toBe("قديم"));

    await act(async () => {
      await client.refetchQueries({ queryKey: ["store"] });
    });

    expect(second.json).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.data?.products?.[0]?.title).toBe("جديد"));
  });

  it("does not walk the raw response again after merging a price change", async () => {
    const first = answer('"price-1"', "لعبة");
    const changed = answer('"price-2"', "لعبة");
    const repeat = answer('"price-2"', "لعبة");
    const readPrice = vi.fn(() => 31000);
    changed.json.mockResolvedValue({
      products: [
        {
          id: "p1",
          title: "لعبة",
          get price() {
            return readPrice();
          },
        },
      ],
      categories: [],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn()
        .mockResolvedValueOnce(first.response)
        .mockResolvedValueOnce(changed.response)
        .mockResolvedValueOnce(repeat.response),
    );
    const idle: (() => void)[] = [];
    vi.stubGlobal("requestIdleCallback", (write: () => void) => idle.push(write));

    const { Wrapper, client } = wrapper();
    const { result } = renderHook(() => useStoreData(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.data?.products?.[0]?.price).toBe(25000));
    await act(async () => {
      await client.refetchQueries({ queryKey: ["store"] });
    });
    expect(readPrice).toHaveBeenCalled();
    const held = client.getQueryData(["store"]);
    expect(held).toMatchObject({ products: [{ price: 31000 }] });
    readPrice.mockClear();
    await act(async () => {
      await client.refetchQueries({ queryKey: ["store"] });
    });
    expect(repeat.json).not.toHaveBeenCalled();
    expect(readPrice).not.toHaveBeenCalled();
    expect(client.getQueryData(["store"])).toBe(held);
    expect(idle).toHaveLength(1);
    idle[0]!();
    expect(readCatalogSnapshot()).toMatchObject({ products: [{ price: 31000 }] });
  });

  it("does not recreate a cleared snapshot when the idle callback runs", async () => {
    const first = answer('"cleared"', "لعبة");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(first.response));
    const idle: (() => void)[] = [];
    vi.stubGlobal("requestIdleCallback", (write: () => void) => idle.push(write));

    const { Wrapper } = wrapper();
    const { result } = renderHook(() => useStoreData(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    clearCatalogSnapshot();
    expect(idle).toHaveLength(1);
    idle[0]!();
    expect(readCatalogSnapshot()).toBeUndefined();
  });
});
