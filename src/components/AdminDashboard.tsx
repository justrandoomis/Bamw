import React, { useState, useEffect } from "react";
import {
  createProductsRequestGate,
  loadAdminProducts,
  productsRequestKey,
  LOAD_ATTEMPTS,
  type ProductsQuery,
} from "@/lib/adminProductsLoad";
import { productSortQuery, readProductSort } from "@/lib/productSort.browser";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AccountBundle } from "@/lib/types";
import { AdminShell } from "./admin/shell/AdminShell";
import { orderNeedsAction, threadWaitsForAdmin } from "./admin/shell/adminNav";
import AdminHome from "./admin/AdminHome";
import PromotionsManager from "./admin/PromotionsManager";
import DealsManager from "./admin/DealsManager";
import ServicesManager from "./admin/ServicesManager";
import ServicesDiscTradesAdminView from "./admin/services/DiscTradesAdminView";
import TradePriceManager from "./admin/TradePriceManager";
import ReviewsManager from "./admin/ReviewsManager";
import MissingSquareImagesView from "./admin/MissingSquareImagesView";
import BundlesManager from "./admin/BundlesManager";
import { BananaManagementView } from "./admin/BananaManagementView";
import CouponsManager from "./admin/CouponsManager";
import ReferralsManager from "./admin/ReferralsManager";
import ContestsManager from "./admin/contests/ContestsManager";
import UsedListingsManager from "./admin/UsedListingsManager";
import { StoreAdvisorSection } from "./admin/StoreAdvisorSection";
import AdminInboxView from "./admin/inbox/AdminInboxView";
import OrdersManagerView from "./admin/OrdersManagerView";
import { ImageMigrationPanel } from "./admin/ImageMigrationPanel";
import { AdminErrorBoundary } from "./admin/AdminErrorBoundary";
import { safeStringify } from "../utils/safeJson";
import { lazyWithRetry } from "@/lib/lazyRetry";
import { DbErrorBanner } from "./admin/sections/DbErrorBanner";
import type { NewGameRequest, ProblemSolution } from "./admin/sections/types";
import { pushAdminUrl, useAdminPopState } from "./admin/kit/useBackToClose";
import { usePendingLearnedCount } from "./admin/learned/learnedApi";

/*
  Every screen that used to be written inline in this file lives in
  `admin/sections/`, one file each, and loads when it is first opened.
*/
const ListingsView = lazyWithRetry(() =>
  import("./admin/sections/ListingsView").then((m) => ({ default: m.ListingsView })),
);
const StatsView = lazyWithRetry(() =>
  import("./admin/sections/StatsView").then((m) => ({ default: m.StatsView })),
);
const SettingsView = lazyWithRetry(() =>
  import("./admin/sections/SettingsView").then((m) => ({ default: m.SettingsView })),
);
const BannersView = lazyWithRetry(() =>
  import("./admin/sections/BannersView").then((m) => ({ default: m.BannersView })),
);
const MusicView = lazyWithRetry(() =>
  import("./admin/sections/MusicView").then((m) => ({ default: m.MusicView })),
);
const NotificationsView = lazyWithRetry(() =>
  import("./admin/sections/NotificationsView").then((m) => ({ default: m.NotificationsView })),
);
const CategoriesView = lazyWithRetry(() =>
  import("./admin/sections/CategoriesView").then((m) => ({ default: m.CategoriesView })),
);
const GameRequestsView = lazyWithRetry(() =>
  import("./admin/sections/GameRequestsView").then((m) => ({ default: m.GameRequestsView })),
);
const UsersManagementView = lazyWithRetry(() =>
  import("./admin/sections/UsersManagementView").then((m) => ({ default: m.UsersManagementView })),
);
const FinancialStatsView = lazyWithRetry(() =>
  import("./admin/sections/FinancialStatsView").then((m) => ({ default: m.FinancialStatsView })),
);
const PricingSettingsView = lazyWithRetry(() =>
  import("./admin/sections/PricingSettingsView").then((m) => ({ default: m.PricingSettingsView })),
);
const WalletManagementView = lazyWithRetry(() =>
  import("./admin/sections/WalletManagementView").then((m) => ({
    default: m.WalletManagementView,
  })),
);
const BananCodesView = lazyWithRetry(() =>
  import("./admin/sections/BananCodesView").then((m) => ({ default: m.BananCodesView })),
);
const LearnedAnswersView = lazyWithRetry(() => import("./admin/learned/LearnedAnswersView"));
const BinanceManagementView = lazyWithRetry(() =>
  import("./admin/sections/BinanceManagementView").then((m) => ({
    default: m.BinanceManagementView,
  })),
);

const defaultCategories: any[] = [];
const defaultOrders: any[] = [];
const defaultMessages: any[] = [];

/**
 * Rows per request.
 *
 * The endpoint's own default. Asking for more moves work back into the request
 * that used to time out, and the table shows one page at a time regardless.
 */
const ADMIN_PAGE_SIZE = 50;

export default function AdminDashboard() {
  const [activeSidebar, setActiveSidebar] = useState("dashboard");
  const [selectedChatThreadId, setSelectedChatThreadId] = useState<string | null>(null);
  /** The order a chat asked to open («فتح الطلب»), handed to the orders screen. */
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const navigate = useNavigate();

  // Read URL query parameters on mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      const threadParam = params.get("thread");
      if (tabParam) {
        setActiveSidebar(tabParam);
      }
      if (threadParam) {
        setSelectedChatThreadId(threadParam);
      }
    }
  }, []);

  /*
    The section is in the address, so a refresh, a bookmark or a link pasted
    to another admin opens the same screen. Moving to another screen pushes a
    history entry (the phone's back button returns to the previous screen
    instead of leaving the admin); a change within the same screen replaces.
  */
  const openSection = React.useCallback((tab: string) => {
    setActiveSidebar(tab);
    if (tab !== "orders") setSelectedOrderId(null);
    if (typeof window === "undefined") return;
    const tabNow = new URLSearchParams(window.location.search).get("tab") || "dashboard";
    const url = new URL(window.location.href);
    if (tab === "dashboard") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    if (tab !== "messages") url.searchParams.delete("thread");
    // `new=1` belongs to the screen the «إضافة» menu opened, not to the next one.
    url.searchParams.delete("new");
    if (url.href !== window.location.href) {
      if (tabNow !== tab) pushAdminUrl(url);
      else window.history.replaceState(window.history.state, "", url);
    }
    document.getElementById("admin-main")?.scrollTo({ top: 0 });
  }, []);

  /* «Back» to an earlier admin screen: the address says which. */
  useAdminPopState(() => {
    const params = new URLSearchParams(window.location.search);
    setActiveSidebar(params.get("tab") || "dashboard");
    const thread = params.get("thread");
    if (thread) setSelectedChatThreadId(thread);
    document.getElementById("admin-main")?.scrollTo({ top: 0 });
  });

  const [isLoaded, setIsLoaded] = useState(false);
  const [productLoadStatus, setProductLoadStatus] = useState<
    "loading" | "loaded_with_data" | "loaded_empty" | "failed"
  >("loading");
  const [d1ProductCount, setD1ProductCount] = useState<number | null>(null);
  /*
    How many products the catalogue holds, as opposed to how many the current
    filter matched. `d1ProductCount` is the match count — right for the pager,
    wrong for a line that calls itself «منتج مسجل في D1».
  */
  const [catalogueProductCount, setCatalogueProductCount] = useState<number | null>(null);

  const [products, setProducts] = useState<any[]>([]);
  const [bundles, setBundles] = useState<AccountBundle[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [banners, setBanners] = useState<any[]>([]);
  const [musicList, setMusicList] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [visits, setVisits] = useState<number>(0);
  const [views, setViews] = useState<number>(0);
  const [gameRequests, setGameRequests] = useState<NewGameRequest[]>([]);
  const [discTrades, setDiscTrades] = useState<any[]>([]);
  const [problemSolutions, setProblemSolutions] = useState<ProblemSolution[]>([]);

  // Real database queries for orders and messages to ensure accurate statistics
  const { data: dbOrdersData } = useQuery({
    queryKey: ["admin_db_orders"],
    queryFn: async () => {
      const res = await fetch("/api/orders?all=true", { credentials: "include" });
      if (!res.ok) return { orders: [] };
      return (await res.json()) as { orders?: any[] };
    },
    staleTime: 10_000,
    refetchInterval: 15_000,
  });

  const { data: dbThreadsData } = useQuery({
    queryKey: ["admin_db_threads"],
    queryFn: async () => {
      const res = await fetch("/api/chat?surface=admin", { credentials: "include" });
      if (!res.ok) return { threads: [] };
      return (await res.json()) as { threads?: any[] };
    },
    staleTime: 10_000,
    refetchInterval: 15_000,
  });

  const effectiveOrders = React.useMemo(() => {
    if (
      dbOrdersData?.orders &&
      Array.isArray(dbOrdersData.orders) &&
      dbOrdersData.orders.length > 0
    ) {
      return dbOrdersData.orders;
    }
    return orders;
  }, [dbOrdersData?.orders, orders]);

  const effectiveMessages = React.useMemo(() => {
    if (
      dbThreadsData?.threads &&
      Array.isArray(dbThreadsData.threads) &&
      dbThreadsData.threads.length > 0
    ) {
      return dbThreadsData.threads;
    }
    return messages;
  }, [dbThreadsData?.threads, messages]);

  // true only after a SUCCESSFUL read; a failed read must never trigger writes
  const canWrite = React.useRef(false);
  // skip the first write per key (it would just echo the loaded snapshot back)
  const hydrated = React.useRef<Record<string, boolean>>({});
  const loadedSnapshots = React.useRef<Record<string, string>>({});
  const [dbError, setDbError] = useState("");
  /** What the server actually said, so a report can be matched to one log line. */
  const [dbErrorDetail, setDbErrorDetail] = useState("");
  /*
    The products endpoint reports separately from the store endpoint, because
    they fail separately: the store banner is about saving, this one is about
    the table, and collapsing them is what let a store outage present itself as
    an empty catalogue.
  */
  const [productsErrorDetail, setProductsErrorDetail] = useState("");
  /*
    The catalogue is paginated server-side now, so the table holds one page and
    the endpoint holds the total. Fifty is the endpoint's own default; asking
    for more only moves work back into the request that used to time out.
  */
  const [productPage, setProductPage] = useState({ page: 1, limit: 50, hasMore: false });
  /** A refresh in progress over rows that are still on screen. */
  const [isRefreshingProducts, setIsRefreshingProducts] = useState(false);
  /** Filter-chip counts over the whole catalogue, from the endpoint. */
  const [productFacets, setProductFacets] = useState({
    hidden: 0,
    unpriced: 0,
    performanceRequired: 0,
    bareListing: 0,
  });
  const [isReloading, setIsReloading] = useState(false);

  /**
   * One endpoint, one verdict.
   *
   * The admin table used to fail as a pair. `/api/admin/store` and
   * `/api/admin/products` shared a single `AbortController` and a single 45s
   * timeout, and the loader ended with one opaque throw —
   * `Store HTTP err, Products HTTP err` — whenever *either* half came back
   * wrong. Three separate failures wore that one message:
   *
   *  - store failed, products succeeded → the table had its rows and still
   *    showed the red "protection mode" banner, because the throw came after
   *    the rows were already in state;
   *  - store hung → `Promise.allSettled` held the products response for up to
   *    45 seconds, which is the spinner that looked like it never ended;
   *  - either fetch rejected → the rejection reason was dropped on the floor
   *    and replaced by the word `err`, so nothing said *what* had gone wrong.
   *
   * Each endpoint now carries its own controller, timeout, bounded retry and
   * reported state, and every attempt logs the path, the HTTP status, the
   * server's own error body and the elapsed time.
   */
  const fetchAdminJson = React.useCallback(
    async <T,>(
      path: string,
      signal: AbortSignal,
      timeoutMs = 20000,
    ): Promise<{ ok: boolean; data: T | null; detail: string }> => {
      const startedAt = Date.now();
      const controller = new AbortController();
      const onOuterAbort = () => controller.abort();
      signal.addEventListener("abort", onOuterAbort);
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const describe = (what: string) => `${path} — ${what} — ${Date.now() - startedAt}ms`;

      try {
        const res = await fetch(path, { credentials: "include", signal: controller.signal });
        if (!res.ok) {
          /*
            The body is where the server names the binding that failed and the
            reference to match it to a log line, so it goes in front of the
            admin rather than into a swallowed console call.
          */
          const body = (await res.text().catch(() => "")).trim().slice(0, 300);
          const detail = describe(`HTTP ${res.status}${body ? ` — ${body}` : ""}`);
          console.error("[admin:load]", detail);
          return { ok: false, data: null, detail };
        }
        const data = (await res.json()) as T;
        const detail = describe(`HTTP ${res.status}`);
        console.info("[admin:load]", detail);
        return { ok: true, data, detail };
      } catch (err) {
        const outerAbort = signal.aborted;
        const timedOut = !outerAbort && err instanceof Error && err.name === "AbortError";
        const detail = describe(
          timedOut
            ? `انتهت المهلة بعد ${timeoutMs}ms`
            : err instanceof Error
              ? `${err.name}: ${err.message}`
              : "fetch failed",
        );
        // An unmount is not a failure; anything else is worth a log line.
        if (!outerAbort) console.error("[admin:load]", detail);
        return { ok: false, data: null, detail };
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", onOuterAbort);
      }
    },
    [],
  );

  /** A wait that ends early when the page is left, so nothing lingers past unmount. */
  const backoff = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    });

  /** Hydrates the store metadata (categories, orders, banners…) around the table. */
  const applyStore = React.useCallback((data: any) => {
    for (const key of [
      "products",
      "bundles",
      "banners",
      "categories",
      "orders",
      "messages",
      "musicList",
      "notifications",
      "gameRequests",
      "discTrades",
      "problemSolutions",
    ]) {
      hydrated.current[key] = true;
      if (data[key] !== undefined) {
        loadedSnapshots.current[key] = safeStringify(data[key]);
      }
    }

    const cleanArray = <T,>(arr: unknown): T[] =>
      (Array.isArray(arr) ? arr : []).filter((x) => x && typeof x === "object") as T[];

    if (Array.isArray(data.bundles)) setBundles(cleanArray(data.bundles));
    if (Array.isArray(data.banners)) setBanners(cleanArray(data.banners));
    if (Array.isArray(data.categories))
      setCategories(
        cleanArray<any>(data.categories).map((c) => ({
          ...c,
          id: String(c.id || ""),
          title: String(c.title || c.name || ""),
        })),
      );
    if (Array.isArray(data.orders)) setOrders(cleanArray(data.orders));
    if (Array.isArray(data.messages)) setMessages(cleanArray(data.messages));
    if (Array.isArray(data.musicList)) setMusicList(cleanArray(data.musicList));
    if (Array.isArray(data.notifications)) setNotifications(cleanArray(data.notifications));
    if (Array.isArray(data.gameRequests)) setGameRequests(cleanArray(data.gameRequests));
    if (Array.isArray(data.discTrades)) setDiscTrades(cleanArray(data.discTrades));
    if (Array.isArray(data.problemSolutions))
      setProblemSolutions(cleanArray(data.problemSolutions));

    if (typeof data.visits === "number") setVisits(data.visits);
    if (typeof data.views === "number") setViews(data.views);
  }, []);

  /**
   * Loads the product table, and settles on exactly one of three states:
   * loaded with rows, a catalogue the server confirms is empty, or an error
   * carrying the failing path and status next to a Retry button. The retry
   * policy lives in `loadAdminProducts`, which is bounded — so there is no
   * fourth state where the spinner just keeps turning.
   */
  /*
    One request per distinct question. A sort change used to be able to fire
    from the click handler and again from an effect watching the sort state,
    and the two answers raced — the slower one landing last and putting the
    table back in the previous order. The gate collapses simultaneous
    duplicates by key and keeps nothing after they settle, so Retry still
    really re-asks.
  */
  const requestGate = React.useRef(createProductsRequestGate()).current;

  const loadProducts = React.useCallback(
    async (signal: AbortSignal, request?: ProductsQuery): Promise<boolean> => {
      const sort = request?.sort ?? readProductSort();
      const page = Math.max(1, request?.page ?? 1);
      const search = (request?.search ?? "").trim();
      /*
        Filters travel with the request. Applying them in the browser would
        filter the fifty rows this page happens to hold, so "المخفية" would
        mean "hidden on this page" — and the counts beside the chips would mean
        even less. Both come from the endpoint, over the whole catalogue.
      */
      const filters = [
        request?.hidden ? "hidden" : "",
        request?.unpriced ? "unpriced" : "",
        request?.performance ? "performance" : "",
        request?.bare ? "bare" : "",
        request?.category ?? "",
      ]
        .filter(Boolean)
        .join(",");

      const key = productsRequestKey({
        page,
        limit: ADMIN_PAGE_SIZE,
        sort: sort.field,
        dir: sort.direction,
        search: `${search}#${filters}`,
      });

      const params = new URLSearchParams(productSortQuery(sort));
      params.set("page", String(page));
      params.set("limit", String(ADMIN_PAGE_SIZE));
      if (search) params.set("search", search);
      if (request?.hidden) params.set("hidden", "1");
      if (request?.unpriced) params.set("unpriced", "1");
      if (request?.performance) params.set("performance", "1");
      if (request?.bare) params.set("bare", "1");
      if (request?.category) params.set("category", request.category);

      /*
        The table is not cleared first. A refresh that empties the rows and then
        refills them flashes an empty catalogue on every sort click, and if the
        refresh fails the admin is left looking at zero products that do exist.
        Rows are replaced only after a response has been validated.
      */
      setIsRefreshingProducts(true);
      const outcome = await requestGate
        .run(key, () =>
          loadAdminProducts({
            fetchJson: (path, sig) => fetchAdminJson<unknown>(path, sig),
            path: `/api/admin/products?${params.toString()}`,
            signal,
            delay: (ms) => backoff(ms, signal),
          }),
        )
        .finally(() => setIsRefreshingProducts(false));

      if (outcome.state === "aborted") return true;

      if (outcome.state === "loaded") {
        setProducts(outcome.products as any);
        setD1ProductCount(outcome.d1Count);
        setCatalogueProductCount(outcome.catalogueTotal ?? null);
        setProductPage({ page: outcome.page, limit: outcome.limit, hasMore: outcome.hasMore });
        if (outcome.facets) setProductFacets(outcome.facets);
        setProductLoadStatus("loaded_with_data");
        setProductsErrorDetail("");
        return true;
      }

      if (outcome.state === "empty") {
        setProducts([]);
        setD1ProductCount(outcome.d1Count);
        setCatalogueProductCount(outcome.catalogueTotal ?? null);
        setProductPage({ page: outcome.page, limit: outcome.limit, hasMore: outcome.hasMore });
        if (outcome.facets) setProductFacets(outcome.facets);
        setProductLoadStatus("loaded_empty");
        setProductsErrorDetail("");
        return true;
      }

      setProductsErrorDetail(outcome.detail);
      // Rows already on screen stay on screen; only a table that never loaded
      // switches to the error state.
      setProductLoadStatus((prev) =>
        prev === "loaded_with_data" || prev === "loaded_empty" ? prev : "failed",
      );
      return false;
    },
    [fetchAdminJson, requestGate],
  );

  /**
   * Loads store metadata. Failing here disables saving — writing a store key
   * from a page that never read one would publish whatever the empty local
   * state happens to hold — but it deliberately says nothing about the product
   * table, which has its own endpoint and its own verdict.
   */
  const loadStoreMeta = React.useCallback(
    async (signal: AbortSignal): Promise<boolean> => {
      let lastDetail = "";
      for (let attempt = 0; attempt < LOAD_ATTEMPTS; attempt++) {
        if (signal.aborted) return true;
        const result = await fetchAdminJson<any>("/api/admin/store", signal);
        if (signal.aborted) return true;

        if (result.ok && result.data && typeof result.data === "object") {
          applyStore(result.data);
          canWrite.current = true;
          setDbError("");
          setDbErrorDetail("");
          return true;
        }
        lastDetail = result.ok ? `${result.detail} — استجابة غير صالحة` : result.detail;
        if (attempt < LOAD_ATTEMPTS - 1) await backoff(1000 * 2 ** attempt, signal);
      }

      if (signal.aborted) return true;
      setDbError(
        "تعذر قراءة إعدادات المتجر — الحفظ متوقف مؤقتاً. قائمة المنتجات تُحمَّل بشكل مستقل.",
      );
      setDbErrorDetail(lastDetail);
      return false;
    },
    [applyStore, fetchAdminJson],
  );

  /*
    Started together, reported apart.

    Both halves write their own state the moment they resolve, so the product
    table paints as soon as its own response arrives — a slow or failing store
    read can no longer hold it back, and can no longer take it down. Awaiting
    both only decides what the Retry button reports.
  */
  const loadFromDb = React.useCallback(
    async (signal: AbortSignal): Promise<boolean> => {
      const [productsOk, storeOk] = await Promise.all([
        loadProducts(signal),
        loadStoreMeta(signal),
      ]);
      if (!signal.aborted) setIsLoaded(true);
      return productsOk && storeOk;
    },
    [loadProducts, loadStoreMeta],
  );

  /*
    The products view asks for a page, an order or a filter; this runs it.

    Each call aborts the one before it, so an answer that arrives late — a slow
    first sort landing after a fast second one — cannot write its rows over the
    newer result. That is the other half of "one authoritative request": the
    gate stops duplicates, this stops stale winners.
  */
  const productsQueryController = React.useRef<AbortController | null>(null);
  const runProductsQuery = React.useCallback(
    (query: ProductsQuery) => {
      productsQueryController.current?.abort();
      const controller = new AbortController();
      productsQueryController.current = controller;
      void loadProducts(controller.signal, query);
    },
    [loadProducts],
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadFromDb(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadFromDb]);

  const retryDbLoad = React.useCallback(async () => {
    setIsReloading(true);
    setProductLoadStatus((prev) => (prev === "failed" ? "loading" : prev));
    try {
      const controller = new AbortController();
      const ok = await loadFromDb(controller.signal);
      if (ok) {
        toast.success("تم الاتصال بقاعدة البيانات بنجاح — الحفظ مفعّل");
      } else {
        toast.error("تعذر استرجاع كامل البيانات، يرجى المحاولة بعد لحظات");
      }
    } finally {
      setIsReloading(false);
    }
  }, [loadFromDb]);

  const saveToDb = React.useCallback(async (key: string, value: any) => {
    if (!canWrite.current) return;
    const serialized = safeStringify(value);
    if (!hydrated.current[key]) {
      hydrated.current[key] = true;
      loadedSnapshots.current[key] = serialized;
      return;
    }
    // Skip saving if data did not actually change from the loaded snapshot
    if (loadedSnapshots.current[key] === serialized) {
      return;
    }
    loadedSnapshots.current[key] = serialized;

    try {
      const res = await fetch("/api/data", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: safeStringify({ [key]: value }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        console.warn(`فشل حفظ (${key}):`, text.slice(0, 100));
        return;
      }
      setDbError("");
      console.log(`Saved ${key} to DB`);
    } catch (e) {
      console.error(`Save ${key} network error:`, e);
    }
  }, []);

  React.useEffect(() => {
    void saveToDb("categories", categories);
  }, [categories, isLoaded, saveToDb]);
  React.useEffect(() => {
    void saveToDb("bundles", bundles);
  }, [bundles, isLoaded, saveToDb]);
  React.useEffect(() => {
    void saveToDb("orders", orders);
  }, [orders, isLoaded, saveToDb]);
  React.useEffect(() => {
    void saveToDb("messages", messages);
  }, [messages, isLoaded, saveToDb]);
  React.useEffect(() => {
    void saveToDb("banners", banners);
  }, [banners, isLoaded, saveToDb]);
  React.useEffect(() => {
    void saveToDb("musicList", musicList);
  }, [musicList, isLoaded, saveToDb]);
  React.useEffect(() => {
    void saveToDb("notifications", notifications);
  }, [notifications, isLoaded, saveToDb]);
  React.useEffect(() => {
    void saveToDb("gameRequests", gameRequests);
  }, [gameRequests, isLoaded, saveToDb]);
  React.useEffect(() => {
    void saveToDb("discTrades", discTrades);
  }, [discTrades, isLoaded, saveToDb]);
  React.useEffect(() => {
    void saveToDb("problemSolutions", problemSolutions);
  }, [problemSolutions, isLoaded, saveToDb]);

  const renderHome = () => (
    <AdminHome
      changeTab={openSection}
      orders={effectiveOrders}
      threads={effectiveMessages}
      gameRequests={gameRequests as unknown as Record<string, unknown>[]}
      products={products}
      categories={categories}
      catalogue={{
        total: catalogueProductCount,
        hidden: productFacets.hidden,
        unpriced: productFacets.unpriced,
      }}
      visits={visits}
      views={views}
    />
  );

  const renderContent = () => {
    switch (activeSidebar) {
      case "dashboard":
        return renderHome();
      case "promotions":
        return <PromotionsManager />;
      case "deals":
        return <DealsManager />;
      case "store_advisor":
        return (
          <StoreAdvisorSection
            standalone
            orders={effectiveOrders}
            messages={effectiveMessages}
            products={products}
            categories={categories}
            changeTab={openSection}
          />
        );
      case "categories":
        return <CategoriesView categories={categories} setCategories={setCategories} />;
      case "products":
      case "listings":
      case "listings_all":
      case activeSidebar.startsWith("listings_") ? activeSidebar : "": {
        const selectedCategoryId =
          activeSidebar === "listings_all" ||
          activeSidebar === "listings" ||
          activeSidebar === "products"
            ? null
            : activeSidebar.replace("listings_", "");
        return (
          <ListingsView
            products={products || []}
            setProducts={setProducts}
            categories={categories}
            initialCategoryId={selectedCategoryId}
            loadStatus={productLoadStatus}
            d1ProductCount={d1ProductCount}
            catalogueProductCount={catalogueProductCount}
            onRetry={retryDbLoad}
            isReloading={isReloading}
            loadError={dbError}
            loadErrorDetail={productsErrorDetail}
            onQuery={runProductsQuery}
            pageInfo={productPage}
            facets={productFacets}
            isRefreshing={isRefreshingProducts}
            changeTab={openSection}
          />
        );
      }
      case "bundles":
        return (
          <BundlesManager
            bundles={bundles}
            products={products}
            onSaveBundles={(newBundles) => {
              setBundles(newBundles);
              void saveToDb("bundles", newBundles);
            }}
          />
        );
      case "banners":
        return <BannersView banners={banners} setBanners={setBanners} products={products} />;
      case "music":
        return <MusicView musicList={musicList} setMusicList={setMusicList} />;
      case "notifications":
        return (
          <NotificationsView notifications={notifications} setNotifications={setNotifications} />
        );
      case "missing_square_images":
        return <MissingSquareImagesView />;
      case "reviews":
        return <ReviewsManager />;

      case "game_requests":
        return <GameRequestsView gameRequests={gameRequests} setGameRequests={setGameRequests} />;

      case "trade_prices":
        return <TradePriceManager />;
      case activeSidebar.startsWith("services_") ? activeSidebar : "":
        return <ServicesManager activeSubMenu={activeSidebar} />;
      case "disc_trades_admin":
        /*
          There used to be a second, inline trade screen here whose status
          dropdown only mutated React state — nothing it did reached the server.
          Both sidebar entries now render the one real view, which persists
          through the API and drives the status from the primary action.
        */
        return <ServicesDiscTradesAdminView />;
      case "messages":
        return (
          <AdminInboxView
            initialThreadId={selectedChatThreadId}
            onNavigateToOrder={(orderId) => {
              openSection("orders");
              setSelectedOrderId(orderId || null);
            }}
          />
        );
      case "learned_answers":
        return (
          <LearnedAnswersView
            onOpenThread={(threadId) => {
              setSelectedChatThreadId(threadId);
              openSection("messages");
            }}
          />
        );
      case "orders":
        return (
          <OrdersManagerView
            initialOrderId={selectedOrderId}
            onNavigateToChat={(threadId) => {
              setSelectedChatThreadId(threadId);
              openSection("messages");
            }}
          />
        );
      case "market_settings":
        return <BananaManagementView />;
      case "financial_stats":
        return <FinancialStatsView products={products} orders={effectiveOrders} />;
      case "pricing_settings":
        return <PricingSettingsView />;
      case "wallet_mgmt":
        return <WalletManagementView />;
      case "coupons":
        return <CouponsManager />;
      case "referrals":
        return <ReferralsManager />;
      case "contests":
        return <ContestsManager />;
      case "used_listings":
        return <UsedListingsManager />;
      case "binance_mgmt":
        return <BinanceManagementView />;
      case "banan_codes":
        return <BananCodesView />;
      case "users":
        return <UsersManagementView />;
      case "import":
        void navigate({ to: "/admin/import" });
        return null;

      case "image_migration":
        return <ImageMigrationPanel />;

      case "stats":
        return (
          <StatsView
            orders={effectiveOrders}
            products={products}
            categories={categories}
            visits={visits}
            views={views}
            changeTab={openSection}
          />
        );
      case "settings":
        return <SettingsView />;
      default:
        return renderHome();
    }
  };

  const learnedPending = usePendingLearnedCount();
  const badges = {
    orders: effectiveOrders.filter(orderNeedsAction).length,
    chats: effectiveMessages.filter(threadWaitsForAdmin).length,
    gameRequests: gameRequests.filter((request) => request?.status === "pending").length,
    learnedAnswers: learnedPending,
  };
  const navCategories = (Array.isArray(categories) ? categories : [])
    .filter((category: any) => category && category.id)
    .map((category: any) => ({
      id: String(category.id),
      title: String(category.title || category.name || ""),
    }));

  return (
    <AdminShell
      active={activeSidebar}
      onNavigate={openSection}
      badges={badges}
      categories={navCategories}
      fullBleed={activeSidebar === "messages"}
      banner={
        dbError ? (
          <DbErrorBanner
            message={dbError}
            detail={dbErrorDetail}
            isRetrying={isReloading}
            onRetry={retryDbLoad}
            className=""
          />
        ) : null
      }
    >
      <AdminErrorBoundary
        sectionName={activeSidebar === "messages" ? "صندوق الدعم والمحادثات" : activeSidebar}
      >
        <React.Suspense fallback={<SectionFallback />}>{renderContent()}</React.Suspense>
      </AdminErrorBoundary>
    </AdminShell>
  );
}

/** What a section shows while its file is still on the way. */
function SectionFallback() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="جارٍ التحميل">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
      <div className="h-24 w-full animate-pulse rounded-lg bg-muted" />
      <div className="h-24 w-full animate-pulse rounded-lg bg-muted" />
    </div>
  );
}
