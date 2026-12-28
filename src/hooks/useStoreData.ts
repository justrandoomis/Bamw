import { replaceEqualDeep, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  catalogSnapshotClears,
  clearCatalogSnapshot,
  readCatalogSnapshot,
  rememberCatalogVersion,
  seenCatalogVersion,
  writeCatalogSnapshot,
} from "@/lib/catalog-cache";
import { useClientReady } from "@/lib/hydration";

export type StoreData = {
  products?: any[];
  categories?: any[];
  banners?: any[];
  bundles?: any[];
  settings?: Record<string, any>;
  [key: string]: any;
};

/**
 * First-paint snapshot.
 *
 * Now version-stamped (see src/lib/catalog-cache.ts): a snapshot older than the
 * newest catalogue version this browser has seen is refused, so a product the
 * admin just deleted cannot flash back for a frame before the network answers.
 */
function getCachedStoreData(): StoreData | undefined {
  const snapshot = readCatalogSnapshot<StoreData>();
  if (snapshot && Array.isArray(snapshot.products) && snapshot.products.length > 0) {
    return snapshot;
  }
  return undefined;
}

// A burst of refreshes should schedule one write, for the latest public answer.
let pendingSnapshot: { data: StoreData; version: number; clears: number } | null = null;

function saveCachedStoreData(data: StoreData, version: number) {
  if (!Array.isArray(data.products) || !data.products.length || version < seenCatalogVersion()) {
    return;
  }
  const scheduled = pendingSnapshot !== null;
  pendingSnapshot = { data, version, clears: catalogSnapshotClears() };
  if (scheduled) return;

  if (typeof window !== "undefined" && "requestIdleCallback" in window) {
    window.requestIdleCallback(flushSnapshot, { timeout: 3000 });
  } else {
    setTimeout(flushSnapshot, 0);
  }
}

function flushSnapshot() {
  const snapshot = pendingSnapshot;
  pendingSnapshot = null;
  // A sign-out, mutation or newer revision in another tab can precede idle time.
  if (
    !snapshot ||
    snapshot.clears !== catalogSnapshotClears() ||
    snapshot.version < seenCatalogVersion()
  ) {
    return;
  }
  const { data, version } = snapshot;
  const compact: StoreData = {
    products: data.products,
    categories: Array.isArray(data.categories) ? data.categories : [],
    banners: Array.isArray(data.banners) ? data.banners : [],
    bundles: Array.isArray(data.bundles) ? data.bundles : [],
    settings: data.settings && typeof data.settings === "object" ? data.settings : {},
  };
  writeCatalogSnapshot(compact, version);
}

/**
 * May this answer be kept on the device?
 *
 * `/api/data` answers admins and shoppers at the same URL, and the two
 * payloads are not the same document. The admin one skips `publicStore`, so it
 * carries hidden products, raw `options` and `types` rows with their `cost`
 * and supplier fields, and unredacted settings — none of which `redactPrivateKeys`
 * has been near. The snapshot written below then kept all of it in
 * `localStorage`, where it outlived the session that fetched it.
 *
 * The server already marks those responses `private, no-store`, and the
 * service worker already honours that (see the `mayStore` check in
 * `public/sw.js`). This is the same rule in the one place that was still
 * ignoring it, rather than a second opinion about who is an admin.
 */
function mayKeepOnDevice(response: Response): boolean {
  const directive = response.headers.get("cache-control") || "";
  return !/no-store|private/i.test(directive);
}

// In-flight fetch deduplicator
let inFlightFetch: Promise<StoreData> | null = null;

/*
  The last catalogue this page parsed, and the ETag it was served under.

  Every revalidation — a route mount after fifteen seconds, a return to the
  tab — re-read the whole catalogue (about 3–4 MB for 2,183 products) even
  when the server, or the browser's own HTTP cache, answered 304: `fetch`
  hands a revalidated response back as a 200 with the cached body, and
  `res.json()` parsed it again on the main thread. Then React Query walked
  the new tree against the old one to discover nothing had changed, and
  `saveCachedStoreData` serialised it all into `localStorage` once more.
  Measured on a desktop: ~9 ms to parse, ~20 ms to compare, ~9 ms to
  serialise — several times that on the phones this shop sells to, and
  landing right as a tapped page was mounting.

  The ETag is built from everything the body depends on (catalogue revision,
  payload shape, viewer role, deals, build), so an identical ETag means the
  identical catalogue. Handing back the very object already in the cache makes
  the comparison free and leaves every memo keyed on it intact.
*/
let lastParsed: { etag: string; data: StoreData; clears: number } | null = null;

// React Query merges the first response with the device snapshot and preserves
// unchanged products on edits. Remember that merged object for the ETag hit:
// returning the original JSON makes every refresh compare the entire tree again.
function shareStoreData(previous: unknown, next: unknown): StoreData {
  const shared = replaceEqualDeep(previous, next as StoreData);
  if (lastParsed && lastParsed.data === next) lastParsed.data = shared;
  if (pendingSnapshot && pendingSnapshot.data === next) pendingSnapshot.data = shared;
  return shared;
}

async function fetchStoreData(): Promise<StoreData> {
  if (inFlightFetch) return inFlightFetch;

  const fetchPromise = (async () => {
    const startTime = Date.now();
    const reqId = `req_${Math.random().toString(36).slice(2, 7)}`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8500);

      /*
        On a product page the catalogue is for the rows further down; the page
        itself draws from /api/product. Asked for at low priority there, the
        3–4 MB no longer takes the line from the product's own picture.

        The same on a category page whose first screen the server drew
        (`data-server-shelf`, see the category route): the cards and their
        pictures are already on it, and they go first.
      */
      const canWait =
        typeof window !== "undefined" &&
        (window.location.pathname.startsWith("/product/") ||
          // Messages, purchases and balances have their own critical requests.
          /^\/(chat|orders|library|wallet)(?:\/|$)/.test(window.location.pathname) ||
          document.querySelector("[data-server-shelf]") !== null);
      const res = await fetch("/api/data?slim=1", {
        credentials: "include",
        signal: controller.signal,
        ...(canWait ? ({ priority: "low" } as RequestInit) : {}),
      });
      clearTimeout(timeoutId);

      const elapsed = Date.now() - startTime;
      if (elapsed > 2000) {
        console.warn(`[SLOW_REQUEST] /api/data duration=${elapsed}ms reqId=${reqId}`);
      }

      if (!res.ok) {
        throw new Error(`failed_to_load_store_${res.status}`);
      }

      // The catalogue version the server served this payload at. Recorded before
      // anything is cached, so a later snapshot can be judged against it.
      const catalogVersion = Number(res.headers.get("x-catalog-version") || 0) || 0;
      rememberCatalogVersion(catalogVersion);

      const etag = res.headers.get("etag") || "";
      if (etag && lastParsed && lastParsed.etag === etag) {
        // The same catalogue we already hold: do not read the body at all.
        void res.body?.cancel().catch(() => undefined);
        if (mayKeepOnDevice(res) && lastParsed.clears !== catalogSnapshotClears()) {
          // The device snapshot was dropped since (sign-out): put it back.
          saveCachedStoreData(lastParsed.data, catalogVersion);
          lastParsed = { ...lastParsed, clears: catalogSnapshotClears() };
        }
        return lastParsed.data;
      }

      const json = (await res.json()) as StoreData;
      if (json && Array.isArray(json.products) && json.products.length > 0) {
        console.log(
          `[HOME_REFRESH_SUCCESS] reqId=${reqId} duration=${elapsed}ms count=${json.products.length} catalog=${catalogVersion}`,
        );
        lastParsed = etag ? { etag, data: json, clears: catalogSnapshotClears() } : null;
        if (mayKeepOnDevice(res)) {
          saveCachedStoreData(json, catalogVersion);
        } else {
          /*
            Not merely "don't write one" — drop whatever is already there. An
            admin who signed in before this shipped has a snapshot of the
            unredacted catalogue sitting in their browser, and a fix that only
            stops new writes leaves it there for as long as the version stamp
            keeps it valid.
          */
          clearCatalogSnapshot();
        }
        return json;
      } else {
        // If the server returned an empty products payload unexpectedly, fallback to cached snapshot
        const cached = getCachedStoreData();
        if (cached && Array.isArray(cached.products) && cached.products.length > 0) {
          console.warn(
            `[HOME_REFRESH_EMPTY_FALLBACK] Server returned empty payload, retaining local cache.`,
          );
          return cached;
        }
        return json || { products: [], categories: [], banners: [], bundles: [] };
      }
    } catch (err: any) {
      console.warn(`[HOME_REFRESH_FAILED] reqId=${reqId} error=${err?.message}`);
      const cached = getCachedStoreData();
      if (cached && Array.isArray(cached.products) && cached.products.length > 0) {
        console.log("[HOME_CACHE_HIT] Network/DB unavailable, seamlessly serving local cache.");
        return cached;
      }
      throw err;
    }
  })();

  inFlightFetch = fetchPromise;
  // The deduplication bookkeeping is its own promise chain, and a rejected
  // fetch would surface there as an unhandled rejection as well as at the
  // caller. Now that a failed load is retried twice, that is three console
  // errors per outage on top of the one the caller already reports.
  void fetchPromise
    .catch(() => undefined)
    .finally(() => {
      inFlightFetch = null;
    });

  return fetchPromise;
}

/**
 * Single cached read of /api/data for every storefront screen.
 * Employs true Stale-While-Revalidate with localStorage persistence:
 * - Immediately mounts with local cached data if available (0ms delay)
 * - Retains previous data across background revalidations (no flash/empty state)
 * - Validates in background with an 8.5s timeout & automatic fallback
 * - Deduplicates concurrent calls
 */
/*
  Not during hydration.

  The server renders without the device's snapshot, so a first client render
  that already had it drew different HTML (shelves where the server sent
  skeletons) and React threw the server's page away and rendered the whole tree
  again on the phone — the slowest possible start, and only for returning
  visitors, the ones with a snapshot. The snapshot is now handed over in the
  commit right after hydration instead: still before the network answers.
*/
let hydrated = false;

export function useStoreData() {
  const queryClient = useQueryClient();
  /*
    …and not for a part of the page that hydrates after that commit either.

    The route's own component is loaded on its own and hydrates after the
    root has committed — by which time the effect below has already handed
    the snapshot over. A product or category page that the server drew from
    its own record then hydrated against the device's catalogue instead, drew
    something else (the «more like this» rows, a longer shelf), and React threw
    the server's page away. While a component is hydrating it sees what the
    server saw: no catalogue yet. It is re-rendered with it straight after.
  */
  const clientReady = useClientReady();
  useEffect(() => {
    if (hydrated) return;
    hydrated = true;
    if (queryClient.getQueryData(["store"]) !== undefined) return;
    const snapshot = getCachedStoreData();
    if (snapshot) queryClient.setQueryData(["store"], snapshot, { updatedAt: 0 });
  }, [queryClient]);
  const query = useQuery<StoreData>({
    queryKey: ["store"],
    queryFn: fetchStoreData,
    structuralSharing: shareStoreData,
    initialData: () => (hydrated ? getCachedStoreData() : undefined),
    /*
      The snapshot from the device is for first paint and nothing else, so it
      is stale the moment it is handed over. Without this, `staleTime` below
      would make a restored snapshot count as fresh and the mount would issue
      no request at all — which would leave an admin's cached catalogue sitting
      on the device for the length of the window, and a shopper looking at
      whatever the last visit left behind.
    */
    initialDataUpdatedAt: 0,
    placeholderData: (previousData) => previousData,
    /*
      Fifteen seconds, which is a deliberate trade and not a rounding.

      With `staleTime: 0` every component that mounts this hook — the root, the
      home view, a product page — fired its own revalidation, and returning to
      the tab fired another. That is a five-megabyte catalogue read per mount
      on a cold isolate, for a payload that had not changed.

      What it costs: the server is not itself stale for long. `getStore` holds
      a snapshot for sixty seconds but re-checks `store_rev` whenever the
      250 ms grace has passed, so an admin's price edit reaches the server's
      answer in about a quarter of a second. This moves the *client's* worst
      case from that to fifteen seconds, and only on listing cards — the
      product page has its own query, and checkout re-prices from the
      catalogue on the server, so nobody is ever charged a figure this window
      let them see.

      Focus still revalidates, so coming back to the tab is immediate.
    */
    staleTime: 15_000,
    gcTime: 24 * 60 * 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    /*
      A single retry 1.5s later was one attempt short of the fault this hook
      actually meets: the catalogue read is heavy, and when an isolate has no
      warm snapshot the first request can exceed the 8.5s bound above. That
      request keeps running on the server and leaves the snapshot warm, so the
      attempt after it usually returns immediately — but only if there is one.
      Three attempts, spaced 1s then 2s, cover a transient D1 failure and the
      503 the server now sends while it cannot read the catalogue, and still
      settle in well under fifteen seconds before the retry button appears.
    */
    retry: (failureCount) => failureCount < 2,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 4000),
  });
  if (clientReady || query.data === undefined) return query;
  // What the server rendered with: nothing yet, and on its way.
  return {
    ...query,
    data: undefined,
    status: "pending",
    isPending: true,
    isSuccess: false,
    isLoading: true,
  } as unknown as typeof query;
}
