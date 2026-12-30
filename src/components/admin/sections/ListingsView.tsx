import React, { useEffect, useState } from "react";
import {
  Eye,
  EyeOff,
  FileArchive,
  FileSpreadsheet,
  ImageOff,
  Image as ImageIcon,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import AdminProductEditor from "@/components/AdminProductEditor";
import AdminZipImportModal from "@/components/admin/AdminZipImportModal";
import CatalogueImportModal from "@/components/admin/CatalogueImportModal";
import { AdminMediaRepairModal } from "@/components/admin/AdminMediaRepairModal";
import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  IconButton,
  Money,
  OverflowMenu,
  SelectInput,
  StatusBadge,
  Toolbar,
  formatCount,
  useConfirm,
  useCreateIntent,
  type DataSort,
  type MenuAction,
} from "@/components/admin/kit";
import { useTranslation } from "@/i18n";
import {
  type ProductsQuery,
  showsBareListingBadge,
  showsPerformanceWarning,
} from "@/lib/adminProductsLoad";
import { productsTableState } from "@/lib/adminProductsTableState";
import { notifyCatalogChanged } from "@/lib/catalog-cache";
import { sortProducts, type ProductSort } from "@/lib/productSort";
import { readProductSort, toggleProductSort, writeProductSort } from "@/lib/productSort.browser";
import { resolveCategoryType } from "@/lib/productSection";
import { isProductHidden, isProductPriced } from "@/lib/purchasable";
import { safeStringify } from "@/utils/safeJson";

import { ProductThumb } from "../catalog/parts";
import { reportMediaWarnings } from "./mediaWarnings";

/** Filter chips. Each one is a flag the products endpoint answers over the whole catalogue. */
type FlagId = "unpriced" | "bare" | "hidden";

/** The sort menu. `field:direction`, the same pair the endpoint and the headers use. */
const SORT_OPTIONS: { id: string; label: string }[] = [
  { id: "order:desc", label: "ترتيب المتجر" },
  { id: "updated:desc", label: "آخر تعديل" },
  { id: "updated:asc", label: "الأقدم تعديلاً" },
  { id: "price:desc", label: "الأعلى سعراً" },
  { id: "price:asc", label: "الأقل سعراً" },
  { id: "name:asc", label: "الاسم (أ–ي)" },
  { id: "name:desc", label: "الاسم (ي–أ)" },
];

const sortId = (sort: ProductSort) => `${sort.field}:${sort.direction}`;

const categoryIdOf = (product: any): string =>
  typeof product?.category === "string"
    ? product.category
    : typeof product?.categoryId === "string"
      ? product.categoryId
      : product?.category?.id || "";

const titleOf = (product: any): string =>
  typeof product?.title === "string" && product.title
    ? product.title
    : typeof product?.titleEn === "string" && product.titleEn
      ? product.titleEn
      : String(product?.id || "");

/*
  The Arabic name, when the title is not already it. On this catalogue
  `title` holds the English name for an imported game, so a list read in
  English to an admin who searches in Arabic; the projection carries
  `titleAr`, and showing it means the row says what was matched.
*/
const arabicNameOf = (product: any): string => {
  const ar = typeof product?.titleAr === "string" ? product.titleAr.trim() : "";
  return ar && ar !== titleOf(product) ? ar : "";
};

/** One state per row, by meaning: hidden beats unpriced beats live. */
function rowState(product: any): { label: string; tone: "neutral" | "danger" | "success" } {
  if (isProductHidden(product)) return { label: "مخفي", tone: "neutral" };
  if (!isProductPriced(product)) return { label: "بلا سعر", tone: "danger" };
  return { label: "ظاهر", tone: "success" };
}

/** The smaller facts that put a row in a filter: bare listing, performance, duplicate. */
function rowFlags(product: any): string[] {
  const flags: string[] = [];
  if (showsBareListingBadge(product)) flags.push("بانتظار التفاصيل");
  if (showsPerformanceWarning(product)) flags.push("ينقصه الأداء");
  if (product?.isDuplicate) flags.push("مكرر");
  return flags;
}

export function ListingsView({
  products,
  setProducts,
  categories,
  initialCategoryId,
  loadStatus = "loaded_with_data",
  d1ProductCount,
  catalogueProductCount,
  onRetry,
  isReloading,
  loadError,
  loadErrorDetail,
  onQuery,
  pageInfo,
  facets,
  isRefreshing,
  changeTab,
}: {
  products: any[];
  setProducts: any;
  categories: any[];
  initialCategoryId?: string | null;
  loadStatus?: "loading" | "loaded_with_data" | "loaded_empty" | "failed";
  d1ProductCount?: number | null;
  /** Rows in the catalogue, ignoring the filter. Absent on an older response. */
  catalogueProductCount?: number | null;
  onRetry?: () => void;
  isReloading?: boolean;
  loadError?: string;
  loadErrorDetail?: string;
  /** Asks the server for a different page, order or filter. */
  onQuery?: (query: ProductsQuery) => void;
  pageInfo?: { page: number; limit: number; hasMore: boolean };
  facets?: {
    hidden: number;
    unpriced: number;
    performanceRequired: number;
    bareListing: number;
  };
  isRefreshing?: boolean;
  /** Opens another admin screen (the square-picture queue). */
  changeTab?: (tab: string) => void;
}) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [searchTerm, setSearchTerm] = useState("");
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [isOpeningEditor, setIsOpeningEditor] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  /*
    The chips. «بانتظار التفاصيل» replaced the old performance chip at the
    owner's request: what the list has to separate is the supplier titles that
    are still a name and a price from the games that have been written up. The
    performance warning stays as a row flag.
  */
  const [flags, setFlags] = useState<FlagId[]>([]);
  const onlyUnpriced = flags.includes("unpriced");
  const onlyBareListings = flags.includes("bare");
  const onlyHidden = flags.includes("hidden");
  /*
    The section comes from the menu (`listings_<id>`); the category select can
    narrow «كل المنتجات» further. A choice made here belongs to the section it
    was made in, so moving to another section from the menu starts clean.
  */
  const [categoryPick, setCategoryPick] = useState<{ from: string; value: string } | null>(null);
  const sectionKey = initialCategoryId || "";
  const categoryId = categoryPick?.from === sectionKey ? categoryPick.value : sectionKey;
  /*
    Read from storage, not reset to a default. Changing the search box or a
    filter changes *which* products are listed, never the order they are listed
    in, and an admin working through a price audit must not lose their place
    because they opened a product and came back.
  */
  const [sort, setSortState] = useState<ProductSort>(() => readProductSort());
  const setSort = (next: ProductSort) => {
    setSortState(next);
    writeProductSort(next);
  };
  const applySort = (field: ProductSort["field"]) => setSort(toggleProductSort(sort, field));
  const [showZipImport, setShowZipImport] = useState(false);
  const [showCatalogueImport, setShowCatalogueImport] = useState(false);
  const [showMediaRepair, setShowMediaRepair] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Ids with a visibility change on the way, so their buttons wait. */
  const [toggling, setToggling] = useState<Set<string>>(new Set());

  const [requestTitle, setRequestTitle] = useState("");
  useCreateIntent(() => {
    const url = new URL(window.location.href);
    const title = url.searchParams.get("requestTitle")?.trim().slice(0, 120) || "";
    setRequestTitle(title);
    if (url.searchParams.has("requestTitle")) {
      url.searchParams.delete("requestTitle");
      window.history.replaceState(window.history.state, "", url);
    }
    setIsAdding(true);
  }, ["listings_all", "listings", "products"]);

  /*
    Counted by the endpoint over the whole catalogue. Counting the loaded rows
    would make «مخفي 0» mean "none on this page", which reads as a fact about
    the store and is not one.
  */
  const unpricedCount = facets?.unpriced ?? 0;
  const hiddenCount = facets?.hidden ?? 0;
  const bareListingCount = facets?.bareListing ?? 0;

  const categoryTitle = (id: string) =>
    categories.find((c: any) => String(c.id) === String(id))?.title || "";

  /* The batch importers belong to the games sections and nowhere else. */
  const isGamesSection =
    Boolean(categoryId) &&
    resolveCategoryType(categoryId || undefined, categoryTitle(categoryId)) === "game";

  const hardwareProducts = (products || []).filter((product: any) => {
    const id = categoryIdOf(product);
    return (
      resolveCategoryType(id, categoryTitle(id), product.kind, product.schemaId) === "hardware"
    );
  });

  /*
    The search box, the chips, the category, the sort and the pager all
    describe one question, and the endpoint answers it. Filtering here as well
    would filter the fifty rows this page holds — so "unpriced" would mean
    "unpriced on page one" and a search would miss every product the page does
    not contain.
  */
  const queryFor = (page: number): ProductsQuery => ({
    page,
    sort,
    search: searchTerm,
    hidden: onlyHidden,
    unpriced: onlyUnpriced,
    bare: onlyBareListings,
    ...(categoryId ? { category: categoryId } : {}),
  });

  /* Debounced: a search box fires per keystroke and each keystroke is a different question. */
  useEffect(() => {
    if (!onQuery) return;
    const timer = window.setTimeout(
      () =>
        onQuery({
          page: 1,
          sort,
          search: searchTerm,
          hidden: onlyHidden,
          unpriced: onlyUnpriced,
          bare: onlyBareListings,
          ...(categoryId ? { category: categoryId } : {}),
        }),
      searchTerm ? 300 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [onQuery, sort, searchTerm, onlyHidden, onlyUnpriced, onlyBareListings, categoryId]);

  /* A new question is a new list; a choice made on the old one does not carry over. */
  useEffect(() => {
    setSelected(new Set());
  }, [searchTerm, onlyHidden, onlyUnpriced, onlyBareListings, categoryId]);

  const filteredProducts = (products || []).filter((p: any) => p && typeof p === "object");

  /*
    The same comparator the server used, applied again here. This view edits
    rows in place — saving a price or hiding a product updates the row without
    a refetch — so a changed product has to move to its new position at once.
  */
  const sortedProducts = sortProducts(filteredProducts, sort);

  /* One rule for what the list shows, shared with its tests. */
  const tableState = productsTableState({
    status: loadStatus,
    rowCount: sortedProducts.length,
    isRefreshing,
  });

  /*
    What the current filter matched, and what the catalogue holds. A server
    that has not shipped `catalogueTotal` yet sends nothing, and falling back
    to the match count says only what it can stand behind.
  */
  const matchCount = d1ProductCount ?? products.length;
  const catalogueCount = catalogueProductCount ?? matchCount;
  const filtered = flags.length > 0 || Boolean(searchTerm.trim()) || categoryId !== sectionKey;

  useEffect(() => {
    console.log("[AdminProductsDiagnostics]", {
      d1ProductCount,
      fetchedCount: products.length,
      renderedCount: sortedProducts.length,
      activeFilters: {
        searchTerm: searchTerm || undefined,
        onlyUnpriced,
        onlyBareListings,
        onlyHidden,
        category: categoryId || "all",
      },
      loadStatus,
    });
  }, [
    d1ProductCount,
    products.length,
    sortedProducts.length,
    searchTerm,
    onlyUnpriced,
    onlyBareListings,
    onlyHidden,
    categoryId,
    loadStatus,
  ]);

  const resetAllFilters = () => {
    setSearchTerm("");
    setFlags([]);
    setCategoryPick(null);
  };

  const handleDelete = async (id: string) => {
    if (!id) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/admin/products?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || t("admin.deleteFailed") || "Delete failed");
      }
      /*
        The server has verified the product is gone from every representation
        before returning. Drop the catalogue snapshot and the service worker's
        data cache so the storefront cannot paint it again from a stale copy —
        targeted, so cached images are untouched.
      */
      notifyCatalogChanged(data?.catalogVersion);
      setProducts((prev: any[]) => prev.filter((p: any) => String(p.id) !== String(id)));
      toast.success(t("admin.deleted") || "تم الحذف بنجاح");
    } catch (err: any) {
      console.error("[DeleteProductError]", err);
      toast.error(err.message || t("admin.deleteFailed"));
    } finally {
      setIsDeleting(false);
    }
  };

  /*
    The row the table holds is a `product_index` projection — id, title, price,
    a single image. It is display data. Opening the editor on it meant the form
    initialised every field the projection lacks to "" or [], and `handleSave`
    diffed the result against that same thin row, so those empty defaults came
    back as deliberate changes and the server wrote them over the real product.

    The editor is therefore never handed a listing row. It gets the stored
    document, fetched by id, or it does not open.
  */
  const openProductForEdit = React.useCallback(async (row: any) => {
    const id = row?.id === undefined || row?.id === null ? "" : String(row.id).trim();
    if (!id) {
      toast.error("لا يمكن فتح منتج بدون معرّف");
      return;
    }
    setIsOpeningEditor(id);
    try {
      const res = await fetch(`/api/admin/products?id=${encodeURIComponent(id)}`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data.product) {
        toast.error(
          data?.error || `تعذر تحميل المنتج الكامل (HTTP ${res.status}) — لم يتم فتح المحرر`,
          { duration: 8000 },
        );
        return;
      }
      setEditingProduct(data.product);
    } catch (err: any) {
      toast.error(`تعذر تحميل المنتج: ${err?.message || "خطأ في الشبكة"}`, { duration: 8000 });
    } finally {
      setIsOpeningEditor(null);
    }
  }, []);

  /*
    The publication floor refused a hidden→visible save: the product cannot yet
    answer "what is this and what does it cost". The refusal names the gaps.
    Publishing anyway stays possible — deliberate, one click, and recorded
    server-side — instead of a dead end the admin can only escape by re-hiding.
  */
  const offerPublishOverride = (result: any, productData: any) => {
    const missing = Array.isArray(result?.missing) ? result.missing.join("، ") : "";
    toast.error(`لا يمكن نشر المنتج قبل إكمال: ${missing || "الحقول الأساسية"}`, {
      id: "save-product",
      duration: 15000,
      description: "أكمل الحقول الناقصة، أو انشر رغم النقص وسيُسجَّل ذلك.",
      action: {
        label: "نشر على أي حال",
        onClick: () => {
          void handleSave({ ...productData, publishOverride: true });
        },
      },
    });
  };

  const handleSave = async (productData: any) => {
    try {
      if (!isAdding && editingProduct) {
        const dirtyFields: any = { id: editingProduct.id };
        let hasChanges = false;
        for (const key in productData) {
          if (JSON.stringify(productData[key]) !== JSON.stringify(editingProduct[key])) {
            dirtyFields[key] = productData[key];
            hasChanges = true;
          }
        }

        if (!hasChanges) {
          toast.success("لم يتم إجراء أي تعديلات", { id: "save-product" });
          setEditingProduct(null);
          setIsAdding(false);
          setRequestTitle("");
          return;
        }

        toast.loading("جاري الحفظ...", { id: "save-product" });
        const res = await fetch("/api/admin/products", {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: safeStringify(dirtyFields),
        });
        const result = await res.json().catch(() => null);
        if (!res.ok || !result?.success) {
          const errorMsg = result?.error || `HTTP ${res.status}: Failed to update product`;
          if (result?.code === "PRODUCT_NOT_PUBLISHABLE" && productData?.publishOverride !== true) {
            offerPublishOverride(result, productData);
          } else {
            toast.error(errorMsg, { id: "save-product", duration: 8000 });
          }
          throw Object.assign(new Error(errorMsg), { reported: true });
        }

        const savedProduct = result.product || { ...editingProduct, ...dirtyFields };
        notifyCatalogChanged(result?.catalogVersion);
        setProducts((prev: any[]) => {
          const index = prev.findIndex((p: any) => String(p.id) === String(savedProduct.id));
          if (index >= 0) {
            const next = [...prev];
            next[index] = savedProduct;
            return next;
          }
          return [savedProduct, ...prev];
        });
        toast.success("تم تحديث المنتج بنجاح", { id: "save-product" });
        setEditingProduct(null);
        setIsAdding(false);
        setRequestTitle("");
        return;
      }

      const payloadString = safeStringify(productData);

      // If the payload is larger than 50KB, use staged/chunked save
      if (payloadString.length > 50 * 1024) {
        toast.loading("يتم الآن تجهيز الحفظ المجزأ...", { id: "save-product" });

        // 1. Start session
        const startRes = await fetch("/api/admin/products/save/start", {
          method: "POST",
          credentials: "include",
        });
        const startData = await startRes.json();
        if (!startData.save_session_id) throw new Error("Failed to start staged save session");
        const sessionId = startData.save_session_id;

        // 2. Split payload into logical chunks
        const coreKeys = [
          "id",
          "title",
          "titleEn",
          "description",
          "descriptionEn",
          "price",
          "cost",
          "stock",
          "categoryId",
          "category",
          "status",
          "isActive",
          "kind",
          "schemaId",
        ];
        const coreData: any = {};
        const imagesData: any = {};
        const contentData: any = {};
        const variantsData: any = {};
        const performanceData: any = {};
        const metadataData: any = {};

        for (const [key, value] of Object.entries(productData)) {
          if (coreKeys.includes(key)) {
            coreData[key] = value;
          } else if (key.toLowerCase().includes("image") || key === "gallery" || key === "banner") {
            imagesData[key] = value;
          } else if (key === "options" || key === "types" || key === "variants") {
            variantsData[key] = value;
          } else if (
            key.startsWith("perf_") ||
            key.includes("performance") ||
            key === "devicePerformance"
          ) {
            performanceData[key] = value;
          } else if (
            key === "content" ||
            key.includes("description") ||
            key === "specs" ||
            key === "details"
          ) {
            contentData[key] = value;
          } else {
            metadataData[key] = value;
          }
        }

        const chunks = [
          { part: "core", data: coreData },
          { part: "images", data: imagesData },
          { part: "variants", data: variantsData },
          { part: "performance", data: performanceData },
          { part: "content", data: contentData },
          { part: "metadata", data: metadataData },
        ];

        // 3. Upload chunks
        let i = 1;
        for (const chunk of chunks) {
          if (Object.keys(chunk.data).length === 0) continue;
          toast.loading(`يتم حفظ الجزء ${i} من ${chunks.length} (${chunk.part})...`, {
            id: "save-product",
          });
          const chunkRes = await fetch("/api/admin/products/save/chunk", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              save_session_id: sessionId,
              part: chunk.part,
              data: chunk.data,
            }),
          });
          if (!chunkRes.ok) throw new Error(`Failed to save chunk ${chunk.part}`);
          i++;
        }

        // 4. Finalize
        toast.loading("يتم الآن إتمام الحفظ وبناء المنتج...", { id: "save-product" });
        const finalRes = await fetch("/api/admin/products/save/finalize", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ save_session_id: sessionId }),
        });

        const result = await finalRes.json().catch(() => null);
        if (!finalRes.ok || !result?.success) {
          const errorMsg = result?.error || `HTTP ${finalRes.status}: Finalize failed`;
          if (result?.code === "PRODUCT_NOT_PUBLISHABLE" && productData?.publishOverride !== true) {
            offerPublishOverride(result, productData);
            throw Object.assign(new Error(errorMsg), { reported: true });
          }
          throw new Error(errorMsg);
        }

        toast.success(t("admin.saved") || "تم الحفظ بنجاح", { id: "save-product" });
        reportMediaWarnings(result?.mediaWarnings);
        notifyCatalogChanged(result?.catalogVersion);

        // Update local state
        setProducts((prev: any[]) => {
          const idx = prev.findIndex((p: any) => String(p.id) === String(productData.id));
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = { ...next[idx], ...productData };
            return next;
          }
          return [productData, ...prev];
        });

        setEditingProduct(null);
        return;
      }

      toast.loading("جاري الحفظ...", { id: "save-product" });
      const res = await fetch("/api/admin/products", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: payloadString,
      });

      const result = await res.json().catch(() => null);

      if (!res.ok || !result?.success) {
        const errorMsg =
          result?.error || `HTTP ${res.status}: Failed to save product - ${JSON.stringify(result)}`;
        console.error(`[SaveProductError] code=${result?.code} ref=${result?.ref}`, result);

        /*
          A refused duplicate names the product already holding the identity, so
          say which one and offer to open it. The server only reports a product
          that is still in the catalogue — a row left behind by an old deletion
          is released rather than reported — but if the id is one this list does
          not have, say that plainly instead of pointing at nothing.
        */
        if (result?.code === "PRODUCT_ALREADY_EXISTS") {
          const existing = products.find(
            (p: any) => String(p.id) === String(result?.existingProductId || ""),
          );
          if (existing) {
            toast.error(`منتج بنفس الاسم موجود بالفعل: ${existing.title}`, {
              id: "save-product",
              duration: 10000,
              action: {
                label: "فتح المنتج الموجود",
                onClick: () => {
                  setIsAdding(false);
                  setRequestTitle("");
                  void openProductForEdit(existing);
                },
              },
            });
          } else {
            toast.error(
              "تم رفض الحفظ بسبب تعارض اسم لم يعد له منتج في القائمة. أعد المحاولة — سيُحرَّر السجل القديم تلقائياً.",
              { id: "save-product", duration: 10000 },
            );
          }
        } else {
          toast.error(errorMsg, { id: "save-product", duration: 8000 });
        }
        // Already reported above; the outer catch must not toast it twice.
        throw Object.assign(new Error(errorMsg), { reported: true });
      }

      const savedProduct = result.product || productData;
      notifyCatalogChanged(result?.catalogVersion);

      // Update local state with the exact server-returned product without duplication
      setProducts((prev: any[]) => {
        const index = prev.findIndex((p: any) => String(p.id) === String(savedProduct.id));
        if (index >= 0) {
          const next = [...prev];
          next[index] = savedProduct;
          return next;
        } else {
          return [savedProduct, ...prev];
        }
      });

      toast.success("تم حفظ المنتج بنجاح", { id: "save-product" });
      setEditingProduct(null);
      setIsAdding(false);
      setRequestTitle("");
    } catch (err: any) {
      console.error("[handleSave:error]", err);
      toast.dismiss("save-product");
      if (!err?.reported) toast.error(err?.message || t("admin.saveFailed"));
      throw err;
    }
  };

  /*
    Hide or show from the list. The same PATCH the editor's visibility switch
    makes — `{ id, isHidden }` — so the server's publication floor judges it:
    a product that cannot be published yet is refused, and the refusal names
    what is missing and offers the recorded override, as the editor does.
  */
  const patchVisibility = async (
    id: string,
    hide: boolean,
    publishOverride = false,
  ): Promise<{ ok: true } | { ok: false; notPublishable?: string[]; error: string }> => {
    const res = await fetch("/api/admin/products", {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: safeStringify({ id, isHidden: hide, ...(publishOverride ? { publishOverride } : {}) }),
    }).catch(() => null);
    const result = res ? await res.json().catch(() => null) : null;
    if (!res || !res.ok || !result?.success) {
      if (result?.code === "PRODUCT_NOT_PUBLISHABLE") {
        return {
          ok: false,
          notPublishable: Array.isArray(result?.missing) ? result.missing : [],
          error: result?.error || "لا يمكن نشر المنتج بعد",
        };
      }
      return { ok: false, error: result?.error || `HTTP ${res?.status ?? 0}` };
    }
    notifyCatalogChanged(result?.catalogVersion);
    const saved = result.product;
    setProducts((prev: any[]) =>
      prev.map((p: any) =>
        String(p.id) === String(id)
          ? {
              ...p,
              ...(saved && typeof saved === "object" ? { status: saved.status } : {}),
              isHidden: hide,
            }
          : p,
      ),
    );
    return { ok: true };
  };

  const setVisibility = async (ids: string[], hide: boolean, publishOverride = false) => {
    if (!ids.length) return;
    setToggling((current) => new Set([...current, ...ids]));
    const refused: { id: string; missing: string[] }[] = [];
    const failed: string[] = [];
    let done = 0;
    for (const id of ids) {
      const outcome = await patchVisibility(id, hide, publishOverride);
      if (outcome.ok) done += 1;
      else if (outcome.notPublishable) refused.push({ id, missing: outcome.notPublishable });
      else failed.push(outcome.error);
    }
    setToggling((current) => {
      const next = new Set(current);
      ids.forEach((id) => next.delete(id));
      return next;
    });

    if (done > 0) {
      toast.success(
        ids.length === 1
          ? hide
            ? "أُخفي المنتج"
            : "ظهر المنتج في المتجر"
          : `${hide ? "أُخفي" : "أُظهر"} ${formatCount(done)} من ${formatCount(ids.length)}`,
      );
    }
    if (refused.length > 0) {
      const missing = [...new Set(refused.flatMap((r) => r.missing))].join("، ");
      toast.error(
        refused.length === 1
          ? `لا يمكن إظهار المنتج قبل إكمال: ${missing || "الحقول الأساسية"}`
          : `${formatCount(refused.length)} منتج ينقصها: ${missing || "الحقول الأساسية"}`,
        {
          duration: 15000,
          description: "أكمل الحقول الناقصة، أو أظهرها رغم النقص وسيُسجَّل ذلك.",
          action: {
            label: "إظهار رغم النقص",
            onClick: () =>
              void setVisibility(
                refused.map((r) => r.id),
                false,
                true,
              ),
          },
        },
      );
    }
    if (failed.length > 0) {
      toast.error(`تعذّر تغيير ${formatCount(failed.length)}: ${failed[0]}`, { duration: 8000 });
    }
  };

  const askDelete = async (rows: any[]) => {
    if (!rows.length) return;
    const one = rows.length === 1 ? rows[0] : null;
    const ok = await confirm({
      title: one ? "حذف المنتج؟" : `حذف ${formatCount(rows.length)} منتج؟`,
      description: one
        ? `«${titleOf(one)}» سيُحذف من المتجر. لا يمكن التراجع.`
        : "ستُحذف كلها من المتجر. لا يمكن التراجع.",
      confirmLabel: "حذف",
    });
    if (!ok) return;
    for (const row of rows) await handleDelete(String(row.id));
    setSelected(new Set());
  };

  if (isAdding || editingProduct) {
    return (
      <AdminProductEditor
        product={isAdding ? null : editingProduct}
        initialRequestTitle={isAdding ? requestTitle : ""}
        categories={categories}
        hardwareProducts={hardwareProducts}
        initialCategoryId={categoryId || initialCategoryId}
        onSave={handleSave}
        onCancel={() => {
          setIsAdding(false);
          setRequestTitle("");
          setEditingProduct(null);
        }}
      />
    );
  }

  const rowById = new Map(sortedProducts.map((p: any) => [String(p.id), p]));
  const pageCount =
    pageInfo && d1ProductCount
      ? Math.max(1, Math.ceil(d1ProductCount / pageInfo.limit))
      : undefined;
  const firstShown = pageInfo ? (pageInfo.page - 1) * pageInfo.limit + 1 : 1;
  const lastShown = firstShown + sortedProducts.length - 1;

  const rowActions = (p: any): MenuAction[] => {
    const hidden = isProductHidden(p);
    const id = String(p.id);
    return [
      { label: "تعديل", icon: Pencil, onSelect: () => void openProductForEdit(p) },
      {
        label: hidden ? "إظهار في المتجر" : "إخفاء من المتجر",
        icon: hidden ? Eye : EyeOff,
        disabled: toggling.has(id),
        onSelect: () => void setVisibility([id], !hidden),
      },
      {
        label: "حذف",
        icon: Trash2,
        danger: true,
        separated: true,
        disabled: isDeleting,
        onSelect: () => void askDelete([p]),
      },
    ];
  };

  const secondaryActions: MenuAction[] = [
    ...(isGamesSection
      ? [
          {
            label: "استيراد قائمة الأسعار (CSV)",
            icon: FileSpreadsheet,
            onSelect: () => setShowCatalogueImport(true),
          },
          {
            label: "استيراد مجموعة ألعاب (ZIP)",
            icon: FileArchive,
            onSelect: () => setShowZipImport(true),
          },
          {
            label: "فحص صور الألعاب وتخزينها",
            icon: ImageIcon,
            onSelect: () => setShowMediaRepair(true),
          },
        ]
      : []),
    ...(changeTab
      ? [
          {
            label: "ألعاب بلا صورة مربعة",
            icon: ImageOff,
            separated: isGamesSection,
            onSelect: () => changeTab("missing_square_images"),
          },
        ]
      : []),
    ...(onRetry
      ? [
          {
            label: "تحديث القائمة",
            icon: RefreshCw,
            disabled: isReloading,
            onSelect: () => onRetry(),
          },
        ]
      : []),
  ];

  const dataSort: DataSort = { key: sort.field, direction: sort.direction };
  const sortOptions = SORT_OPTIONS.some((o) => o.id === sortId(sort))
    ? SORT_OPTIONS
    : [...SORT_OPTIONS, { id: sortId(sort), label: "ترتيب مخصص" }];

  const summary = tableState.view === "loading" ? "جارٍ تحميل المنتجات…" : null;

  let body: React.ReactNode;
  if (tableState.view === "error") {
    body = (
      <div className="rounded-xl border border-border bg-card">
        <EmptyState
          icon={RefreshCw}
          title="تعذّر تحميل المنتجات"
          description={
            loadErrorDetail ||
            loadError ||
            "لم تصل قائمة المنتجات من قاعدة البيانات. حاول مرة أخرى."
          }
          action={
            onRetry ? (
              <Button icon={RefreshCw} loading={isReloading} onClick={onRetry}>
                إعادة المحاولة
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  } else {
    body = (
      <DataList<any>
        label="المنتجات"
        rows={tableState.view === "loading" ? [] : sortedProducts}
        rowKey={(p) => String(p.id)}
        loading={tableState.view === "loading" || tableState.isRefreshing}
        skeletonRows={8}
        onRowClick={(p) => {
          if (isOpeningEditor === null) void openProductForEdit(p);
        }}
        activeKey={isOpeningEditor}
        sort={dataSort}
        onSortChange={(key) => applySort(key as ProductSort["field"])}
        selection={{
          selected,
          onChange: setSelected,
          actions: (ids) => {
            const rows = ids.map((id) => rowById.get(id) ?? { id });
            const busy = ids.some((id) => toggling.has(id));
            return (
              <>
                <Button
                  size="sm"
                  icon={EyeOff}
                  disabled={busy}
                  onClick={() => void setVisibility(ids, true)}
                >
                  إخفاء
                </Button>
                <Button
                  size="sm"
                  icon={Eye}
                  disabled={busy}
                  onClick={() => void setVisibility(ids, false)}
                >
                  إظهار
                </Button>
                <Button
                  size="sm"
                  variant="dangerQuiet"
                  icon={Trash2}
                  disabled={isDeleting}
                  onClick={() => void askDelete(rows)}
                >
                  حذف
                </Button>
              </>
            );
          },
        }}
        pagination={
          pageInfo && (pageInfo.hasMore || pageInfo.page > 1)
            ? {
                page: pageInfo.page,
                pageCount,
                hasMore: pageInfo.hasMore,
                onPageChange: (page) => onQuery?.(queryFor(page)),
              }
            : undefined
        }
        empty={
          tableState.view === "empty" && !filtered ? (
            <EmptyState
              icon={Package}
              title="لا منتجات بعد"
              description="أضف أول منتج ليظهر في المتجر."
              action={
                <Button icon={Plus} onClick={() => setIsAdding(true)}>
                  منتج جديد
                </Button>
              }
            />
          ) : (
            <EmptyState
              compact
              title="لا منتجات تطابق هذا البحث"
              description={`في المتجر ${formatCount(catalogueCount)} منتج.`}
              action={<Button onClick={resetAllFilters}>مسح البحث والتصفية</Button>}
            />
          )
        }
        columns={[
          {
            key: "name",
            header: t("admin.products"),
            sortKey: "name",
            cell: (p) => {
              const ar = arabicNameOf(p);
              const rowFlagList = rowFlags(p);
              return (
                <span className="flex min-w-0 max-w-[26rem] items-center gap-3">
                  <ProductThumb src={p.image} />
                  <span className="min-w-0">
                    <span className="block truncate text-right font-semibold" dir="auto">
                      {titleOf(p)}
                    </span>
                    {ar || rowFlagList.length ? (
                      <span className="block truncate text-[12.5px] text-muted-foreground">
                        {[ar, ...rowFlagList].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                  </span>
                </span>
              );
            },
          },
          {
            key: "price",
            header: "السعر",
            numeric: true,
            sortKey: "price",
            width: "w-[110px]",
            cell: (p) =>
              Number(p.price) > 0 ? (
                <Money value={p.price} />
              ) : (
                <span className="text-muted-foreground">—</span>
              ),
          },
          {
            key: "category",
            header: "القسم",
            hideBelow: "xl",
            width: "w-[140px]",
            cell: (p) => (
              <span className="block truncate text-muted-foreground">
                {categoryTitle(categoryIdOf(p)) || "بلا قسم"}
              </span>
            ),
          },
          {
            key: "stock",
            header: "المخزون",
            numeric: true,
            hideBelow: "lg",
            width: "w-[72px]",
            cell: (p) => (p.isInfiniteStock ? "∞" : formatCount(p.stock ?? 0)),
          },
          {
            key: "sales",
            header: "المبيعات",
            numeric: true,
            hideBelow: "xl",
            width: "w-[72px]",
            cell: (p) => formatCount(p.sales ?? 0),
          },
          {
            key: "state",
            header: "الحالة",
            width: "w-[88px]",
            cell: (p) => {
              const state = rowState(p);
              return <StatusBadge tone={state.tone}>{state.label}</StatusBadge>;
            },
          },
          {
            key: "actions",
            header: <span className="sr-only">إجراءات</span>,
            width: "w-[104px]",
            align: "end",
            cell: (p) => {
              const hidden = isProductHidden(p);
              const id = String(p.id);
              return (
                /* The row opens the editor; these must not. */
                <span
                  className="flex items-center justify-end gap-0.5"
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <IconButton
                    icon={hidden ? Eye : EyeOff}
                    label={hidden ? "إظهار في المتجر" : "إخفاء من المتجر"}
                    disabled={toggling.has(id)}
                    onClick={() => void setVisibility([id], !hidden)}
                  />
                  <OverflowMenu actions={rowActions(p)} label={`خيارات ${titleOf(p)}`} />
                </span>
              );
            },
          },
        ]}
        card={(p) => {
          const state = rowState(p);
          const ar = arabicNameOf(p);
          const stock = p.isInfiniteStock ? "مخزون ∞" : `مخزون ${formatCount(p.stock ?? 0)}`;
          return {
            leading: <ProductThumb src={p.image} />,
            title: (
              <span className="block truncate text-right" dir="auto">
                {titleOf(p)}
              </span>
            ),
            subtitle: ar || undefined,
            meta: [
              stock,
              ...rowFlags(p),
              categoryId ? null : categoryTitle(categoryIdOf(p)) || "بلا قسم",
            ]
              .filter(Boolean)
              .join(" · "),
            trailing: Number(p.price) > 0 ? <Money value={p.price} /> : "—",
            badge: <StatusBadge tone={state.tone}>{state.label}</StatusBadge>,
          };
        }}
      />
    );
  }

  return (
    <AdminPage
      title={categoryTitle(categoryId) || t("admin.products")}
      count={
        tableState.view === "error" || tableState.view === "loading"
          ? undefined
          : formatCount(matchCount)
      }
      subtitle={
        tableState.view === "loading" || tableState.view === "error"
          ? undefined
          : matchCount !== catalogueCount
            ? `مطابقة من ${formatCount(catalogueCount)} منتج في المتجر`
            : "منتج في المتجر"
      }
      primaryAction={{ label: "منتج جديد", icon: Plus, onClick: () => setIsAdding(true) }}
      secondaryActions={secondaryActions}
      width="wide"
      toolbar={
        <Toolbar
          search={{
            value: searchTerm,
            onChange: setSearchTerm,
            placeholder: "ابحث عن منتج",
          }}
          filters={{
            label: "عرض فقط",
            value: flags,
            onChange: (next) => setFlags(next as FlagId[]),
            options: [
              { id: "unpriced", label: "بلا سعر", count: unpricedCount },
              { id: "bare", label: "بانتظار التفاصيل", count: bareListingCount },
              { id: "hidden", label: "مخفي", count: hiddenCount },
            ],
          }}
          extra={
            categories.length > 0 ? (
              <label className="flex items-center gap-2 max-md:flex-col max-md:items-stretch">
                <span className="shrink-0 text-[13px] font-semibold text-muted-foreground max-md:text-[14px] max-md:font-bold max-md:text-foreground">
                  القسم
                </span>
                <SelectInput
                  value={categoryId}
                  onChange={(event) =>
                    setCategoryPick({ from: sectionKey, value: event.target.value })
                  }
                  className="md:min-w-[170px]"
                >
                  <option value="">كل الأقسام</option>
                  {categories
                    .filter((c: any) => c && c.id)
                    .map((c: any) => (
                      <option key={String(c.id)} value={String(c.id)}>
                        {String(c.title || c.name || c.id)}
                      </option>
                    ))}
                </SelectInput>
              </label>
            ) : undefined
          }
          sort={{
            value: sortId(sort),
            onChange: (id) => {
              const [field, direction] = id.split(":") as [
                ProductSort["field"],
                ProductSort["direction"],
              ];
              setSort({ field, direction });
            },
            options: sortOptions,
          }}
          summary={summary}
        />
      }
    >
      {body}

      {dialog}

      {showZipImport && (
        <AdminZipImportModal
          categoryId={categoryId || "cat_nintendo"}
          onClose={() => setShowZipImport(false)}
          onProductSaved={(saved: any) =>
            setProducts((prev: any[]) => {
              const index = prev.findIndex((p: any) => String(p.id) === String(saved.id));
              if (index < 0) return [saved, ...prev];
              const next = [...prev];
              next[index] = saved;
              return next;
            })
          }
        />
      )}

      {showCatalogueImport && (
        <CatalogueImportModal
          onClose={() => setShowCatalogueImport(false)}
          /*
            Reload rather than splice. An import writes hundreds of rows at
            once, and the list is a server-paginated projection — merging that
            many products into the fifty on screen would show a page that is
            neither page one nor the page the pager thinks it is on.
          */
          onImported={() => onRetry?.()}
        />
      )}

      <AdminMediaRepairModal
        isOpen={showMediaRepair}
        onClose={() => setShowMediaRepair(false)}
        onRefreshProducts={onRetry}
      />
    </AdminPage>
  );
}
