import React, { useState, useEffect } from "react";
import { lastModifiedAt, sortProducts, type ProductSort } from "@/lib/productSort";
import {
  type ProductsQuery,
  showsBareListingBadge,
  showsPerformanceWarning,
} from "@/lib/adminProductsLoad";
import { readProductSort, toggleProductSort, writeProductSort } from "@/lib/productSort.browser";
import { useTranslation } from "@/i18n";
import {
  Search,
  Package,
  Plus,
  Edit,
  Trash2,
  Image as ImageIcon,
  RefreshCw,
  FileArchive,
  FileSpreadsheet,
} from "lucide-react";
import { toast } from "sonner";
import AdminProductEditor from "@/components/AdminProductEditor";
import AdminZipImportModal from "@/components/admin/AdminZipImportModal";
import CatalogueImportModal from "@/components/admin/CatalogueImportModal";
import { AdminMediaRepairModal } from "@/components/admin/AdminMediaRepairModal";
import { notifyCatalogChanged } from "@/lib/catalog-cache";
import { resolveCategoryType } from "@/lib/productSection";
import { safeStringify } from "@/utils/safeJson";
import { isProductPriced, isProductHidden } from "@/lib/purchasable";
import { productsTableState } from "@/lib/adminProductsTableState";
import { reportMediaWarnings } from "./mediaWarnings";
import { SortHeader } from "./shared";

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
}) {
  const { t } = useTranslation();
  const [searchTerm, setSearchTerm] = useState("");
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [isOpeningEditor, setIsOpeningEditor] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [onlyUnpriced, setOnlyUnpriced] = useState(false);
  /*
    The chip the owner asked to have replaced.

    «Missing Performance Data» named a handful of Switch 2 records. What the
    table now has to separate is fifteen hundred supplier titles that carry a
    name and a price and nothing else from the games that have actually been
    written up — so that is the chip, and the performance warning stays as the
    per-row badge it always was rather than disappearing with its button.
  */
  const [onlyBareListings, setOnlyBareListings] = useState(false);
  const [onlyHidden, setOnlyHidden] = useState(false);
  /*
    Read from storage, not reset to a default. Changing the search box or a
    filter changes *which* products are listed, never the order they are listed
    in, and an admin working through a price audit must not lose their place
    because they opened a product and came back.
  */
  const [sort, setSortState] = useState<ProductSort>(() => readProductSort());
  const applySort = (field: ProductSort["field"]) => {
    const next = toggleProductSort(sort, field);
    setSortState(next);
    writeProductSort(next);
  };
  const [showZipImport, setShowZipImport] = useState(false);
  const [showCatalogueImport, setShowCatalogueImport] = useState(false);
  const [showMediaRepair, setShowMediaRepair] = useState(false);
  const [productToDelete, setProductToDelete] = useState<any | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  /*
    Counted by the endpoint over the whole catalogue. Counting the loaded rows
    would make "المخفية (0)" mean "none on this page", which reads as a fact
    about the store and is not one.
  */
  const unpricedCount = facets?.unpriced ?? 0;
  const hiddenCount = facets?.hidden ?? 0;
  const isGameProduct = (product: any) => {
    const categoryId =
      typeof product.category === "string"
        ? product.category
        : typeof product.categoryId === "string"
          ? product.categoryId
          : product.category?.id;
    const category = categories.find((item: any) => String(item.id) === String(categoryId));
    return (
      resolveCategoryType(categoryId, category?.title, product.kind, product.schemaId) === "game"
    );
  };
  const bareListingCount = facets?.bareListing ?? 0;
  /* The batch importer belongs to Nintendo Switch Games and nowhere else. */
  const sectionCategory = categories.find((item: any) => item.id === initialCategoryId);
  const isGamesSection =
    Boolean(initialCategoryId) &&
    resolveCategoryType(initialCategoryId || undefined, sectionCategory?.title) === "game";

  const hardwareProducts = (products || []).filter((product: any) => {
    const categoryId =
      typeof product.category === "string"
        ? product.category
        : typeof product.categoryId === "string"
          ? product.categoryId
          : product.category?.id;
    const category = categories.find((item: any) => String(item.id) === String(categoryId));
    return (
      resolveCategoryType(categoryId, category?.title, product.kind, product.schemaId) ===
      "hardware"
    );
  });

  /*
    The search box, the chips, the column headers and the pager all describe one
    question, and the endpoint answers it. Filtering here as well would filter
    the fifty rows this page holds — so "unpriced" would mean "unpriced on page
    one" and a search would miss every product the page does not contain.

    Debounced, because a search box fires per keystroke and each keystroke is a
    different question; the request gate collapses the duplicates a fast typist
    still produces.
  */
  React.useEffect(() => {
    if (!onQuery) return;
    const timer = window.setTimeout(
      () => {
        onQuery({
          page: 1,
          sort,
          search: searchTerm,
          hidden: onlyHidden,
          unpriced: onlyUnpriced,
          bare: onlyBareListings,
          ...(initialCategoryId ? { category: initialCategoryId } : {}),
        });
      },
      searchTerm ? 300 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [onQuery, sort, searchTerm, onlyHidden, onlyUnpriced, onlyBareListings, initialCategoryId]);

  const filteredProducts = (products || []).filter((p: any) => p && typeof p === "object");

  /*
    The same comparator the server used, applied again here.

    Not redundant: this view keeps the catalogue in memory and edits it in place
    — saving a price updates the row without a refetch — so a locally changed
    product has to move to its new position immediately. Sharing one comparator
    is what stops the two orders drifting, which shows up as a row that is in
    the right place right up until you touch it.
  */
  const sortedProducts = sortProducts(filteredProducts, sort);

  /*
    One rule for what the table shows, shared with its tests. Four independent
    `loadStatus === X && products.length === 0` conditions had no guarantee that
    exactly one of them held — which is how a response that set no state left
    every branch false but the spinner.
  */
  const tableState = productsTableState({
    status: loadStatus,
    rowCount: sortedProducts.length,
    isRefreshing,
  });

  /*
    What the current filter matched, and what the catalogue holds.

    A server that has not shipped `catalogueTotal` yet sends nothing, and
    falling back to the match count makes the header say only what it can stand
    behind — the same sentence it always said, rather than a guess at a total.
  */
  const matchCount = d1ProductCount ?? products.length;
  const catalogueCount = catalogueProductCount ?? matchCount;

  // Log product diagnostics to verify D1 single source of truth and active filters
  useEffect(() => {
    console.log("[AdminProductsDiagnostics]", {
      d1ProductCount,
      fetchedCount: products.length,
      filteredCount: filteredProducts.length,
      renderedCount: sortedProducts.length,
      activeFilters: {
        searchTerm: searchTerm || undefined,
        onlyUnpriced,
        onlyBareListings,
        onlyHidden,
        initialCategoryId: initialCategoryId || "all",
      },
      loadStatus,
    });
  }, [
    d1ProductCount,
    products.length,
    filteredProducts.length,
    sortedProducts.length,
    searchTerm,
    onlyUnpriced,
    onlyBareListings,
    onlyHidden,
    initialCategoryId,
    loadStatus,
  ]);

  const resetAllFilters = () => {
    setSearchTerm("");
    setOnlyUnpriced(false);
    setOnlyBareListings(false);
    setOnlyHidden(false);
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
      setProductToDelete(null);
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
    } catch (err: any) {
      console.error("[handleSave:error]", err);
      toast.dismiss("save-product");
      if (!err?.reported) toast.error(err?.message || t("admin.saveFailed"));
      throw err;
    }
  };

  if (isAdding || editingProduct) {
    return (
      <AdminProductEditor
        product={isAdding ? null : editingProduct}
        categories={categories}
        hardwareProducts={hardwareProducts}
        initialCategoryId={initialCategoryId}
        onSave={handleSave}
        onCancel={() => {
          setIsAdding(false);
          setEditingProduct(null);
        }}
      />
    );
  }

  return (
    <div className="animate-in fade-in duration-300">
      <div className="flex justify-between items-center mb-6">
        <div className="flex flex-col">
          <h1 className="text-[22px] font-bold text-[var(--admin-ink)]">
            {initialCategoryId
              ? categories.find((c: any) => c.id === initialCategoryId)?.title ||
                t("admin.products")
              : t("admin.products")}
          </h1>
          <span className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
            {tableState.view === "loading"
              ? "جاري مزامنة المنتجات مع قاعدة البيانات D1..."
              : tableState.view === "error"
                ? /*
                    A failed read knows nothing about how many products exist.
                    "عرض 0 من أصل 0" beside an error reads as "the store is
                    empty", which is a claim about the catalogue that the
                    failure gives no grounds for.
                  */
                  "تعذّر قراءة عدد المنتجات — لم تكتمل القراءة من D1"
                : /*
                    Two different numbers, and the header was showing one under
                    the other's name.

                    `d1ProductCount` is how many rows the *current filter*
                    matched. Labelled «منتج مسجل في D1» it read as the size of
                    the catalogue, so picking a category or typing a search
                    quietly restated how many products the shop has — «عرض 12
                    من أصل 12 منتج مسجل في D1» on a shop holding a hundred and
                    forty. The catalogue total is now its own number, and the
                    match count is named as a match count when it differs.
                  */
                  matchCount === catalogueCount
                  ? `عرض ${sortedProducts.length} من أصل ${catalogueCount} منتج مسجل في D1`
                  : `عرض ${sortedProducts.length} من أصل ${matchCount} مطابقة — ${catalogueCount} منتج مسجل في D1`}
            {/* A refresh runs *over* the rows — the table is never blanked. */}
            {tableState.isRefreshing ? (
              <RefreshCw className="w-3 h-3 animate-spin text-primary" aria-label="جاري التحديث" />
            ) : null}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {/* Nintendo Switch Games only — every other section keeps its own flow. */}
          {isGamesSection && (
            <>
              <button
                onClick={() => setShowMediaRepair(true)}
                className="rounded-full border border-border px-3.5 py-2 text-sm font-bold text-foreground flex items-center gap-2 transition-colors hover:bg-muted"
                title="فحص وتحميل صور الألعاب الخارجية إلى التخزين السحابي الدائم"
              >
                <ImageIcon className="w-4 h-4 text-primary" />
                فحص وإصلاح الصور
              </button>
              <button
                onClick={() => setShowZipImport(true)}
                className="rounded-full border border-border px-4 py-2 text-sm font-bold text-foreground flex items-center gap-2 transition-colors hover:bg-muted"
              >
                <FileArchive className="w-4 h-4" />
                استيراد مجموعة ألعاب
              </button>
              {/*
                The price list, as opposed to the ZIP of written-up templates
                beside it. This one publishes a name and a price and nothing
                else; that one imports games somebody has researched.
              */}
              <button
                onClick={() => setShowCatalogueImport(true)}
                className="rounded-full border border-border px-4 py-2 text-sm font-bold text-foreground flex items-center gap-2 transition-colors hover:bg-muted"
                title="استيراد قائمة الأسعار: اسم اللعبة وسعرها فقط، تُنشر فوراً وتُكمَّل حقولها لاحقاً"
              >
                <FileSpreadsheet className="w-4 h-4" />
                استيراد قائمة الأسعار
              </button>
            </>
          )}
          <button
            onClick={() => setIsAdding(true)}
            className="bg-[var(--admin-ink)] text-white px-4 py-2 rounded-full text-sm font-bold flex items-center gap-2 hover:bg-black transition-colors border-2 border-transparent focus:border-white focus:ring-2 focus:ring-[var(--admin-ink)]"
          >
            <Plus className="w-4 h-4" />
            {t("admin.addProduct")}
          </button>
        </div>
      </div>

      <div className="border border-border rounded-lg overflow-hidden bg-card shadow-sm">
        <div className="p-3 border-b border-border flex flex-wrap justify-between items-center gap-2 bg-card">
          <div className="relative w-full max-w-sm">
            <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder={t("admin.searchProducts")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-card border border-border rounded-md py-1.5 pr-9 pl-3 text-[14px] focus:outline-none focus:border-black transition-colors"
            />
          </div>
          <button
            onClick={() => setOnlyUnpriced((v) => !v)}
            className={`whitespace-nowrap rounded-md border px-3 py-1.5 text-[12px] font-bold transition-colors ${onlyUnpriced ? "border-[var(--brand-red-dark)] bg-[var(--bad-bg)] text-[var(--brand-red-dark)]" : "border-border text-muted-foreground hover:border-black"}`}
          >
            {t("admin.unpriced")} ({unpricedCount})
          </button>
          <button
            onClick={() => setOnlyBareListings((value) => !value)}
            title="ألعاب منشورة باسمها وسعرها فقط — بانتظار الصور والوصف وبقية الحقول"
            className={`whitespace-nowrap rounded-md border px-3 py-1.5 text-[12px] font-bold transition-colors ${onlyBareListings ? "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300" : "border-border text-muted-foreground hover:border-black"}`}
          >
            بانتظار التفاصيل ({bareListingCount})
          </button>
          <button
            onClick={() => setOnlyHidden((value) => !value)}
            className={`whitespace-nowrap rounded-md border px-3 py-1.5 text-[12px] font-bold transition-colors ${onlyHidden ? "border-slate-500 bg-slate-500/10 text-slate-700 dark:text-slate-300" : "border-border text-muted-foreground hover:border-black"}`}
          >
            المخفية ({hiddenCount})
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-muted text-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-4 py-3">
                  <SortHeader
                    label={t("admin.products")}
                    field="name"
                    sort={sort}
                    onSort={applySort}
                  />
                </th>
                <th className="px-4 py-3">
                  <SortHeader
                    label={t("admin.price")}
                    field="price"
                    sort={sort}
                    onSort={applySort}
                  />
                </th>
                <th className="px-4 py-3">{t("admin.categories")}</th>
                <th className="px-4 py-3">{t("admin.stock")}</th>
                <th className="px-4 py-3">المبيعات</th>
                <th className="px-4 py-3">
                  <SortHeader label="آخر تعديل" field="updated" sort={sort} onSort={applySort} />
                </th>
                <th className="px-4 py-3">{t("common.status")}</th>
                <th className="px-4 py-3">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-[14px]">
              {tableState.view === "loading" && (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <RefreshCw className="w-6 h-6 animate-spin text-primary" />
                      <p className="text-sm font-medium text-foreground">
                        جاري تحميل قائمة المنتجات من قاعدة البيانات D1...
                      </p>
                      <p className="text-xs text-muted-foreground">
                        يتم التحقق من المصدر الفعلي لقاعدة البيانات
                      </p>
                    </div>
                  </td>
                </tr>
              )}

              {tableState.view === "error" && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center">
                    <div className="max-w-md mx-auto rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-center">
                      <p className="text-sm font-bold text-destructive mb-1">
                        فشل تحميل قائمة المنتجات من قاعدة البيانات
                      </p>
                      <p className="text-xs text-muted-foreground mb-3">
                        {loadErrorDetail ||
                          loadError ||
                          "تعذر الاتصال بقاعدة البيانات D1 أو استرجاع سجلات المنتجات."}
                      </p>
                      {onRetry && (
                        <button
                          onClick={onRetry}
                          disabled={isReloading}
                          className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-destructive text-destructive-foreground text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${isReloading ? "animate-spin" : ""}`}
                          />
                          إعادة المحاولة الآن
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}

              {tableState.view === "empty" && (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <Package className="w-8 h-8 text-muted-foreground/50" />
                      <p className="text-sm font-medium text-foreground">
                        لا توجد منتجات مضافة حتى الآن في قاعدة البيانات D1
                      </p>
                      <button
                        onClick={() => setIsAdding(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--admin-ink)] text-white text-xs font-bold hover:bg-black transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        إضافة أول منتج
                      </button>
                    </div>
                  </td>
                </tr>
              )}

              {products.length > 0 && sortedProducts.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <p className="text-sm font-medium text-foreground">
                        لا توجد منتجات تطابق الفلاتر المحددة
                      </p>
                      <p className="text-xs text-muted-foreground">
                        إجمالي المنتجات المتاحة في قاعدة البيانات: {products.length} منتج
                      </p>
                      <button
                        onClick={resetAllFilters}
                        className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-muted/60 text-xs font-bold hover:bg-muted text-foreground transition-colors"
                      >
                        إلغاء تفعيل الفلاتر
                      </button>
                    </div>
                  </td>
                </tr>
              )}

              {sortedProducts.map((p: any) => {
                const safeTitle =
                  typeof p.title === "string"
                    ? p.title
                    : typeof p.titleEn === "string"
                      ? p.titleEn
                      : String(p.id || "");
                /*
                  The Arabic name, when the title above is not already it.

                  On this catalogue `title` holds the English name for an
                  imported game, so a table of a hundred and forty products
                  read entirely in English to an admin who searches in Arabic.
                  The projection carries `titleAr` now; showing it means the
                  row says what was matched.
                */
                const arabicName =
                  typeof p.titleAr === "string" &&
                  p.titleAr.trim() &&
                  p.titleAr.trim() !== safeTitle
                    ? p.titleAr.trim()
                    : "";
                const catId =
                  typeof p.category === "string"
                    ? p.category
                    : typeof p.categoryId === "string"
                      ? p.categoryId
                      : p.category?.id || "";
                const catTitle =
                  categories.find((c: any) => String(c.id) === String(catId))?.title ||
                  t("category.uncategorized");
                const safeStock = p.isInfiniteStock
                  ? t("admin.infiniteStock")
                  : String(p.stock ?? "0");
                const safeSales = String(p.sales ?? "0");
                const safeStatus = String(p.status ?? "نشط");
                const editedAt = lastModifiedAt(p);
                const lastEdited =
                  editedAt === null ? null : new Date(editedAt).toISOString().slice(0, 10);
                return (
                  <tr
                    key={String(p.id || Math.random())}
                    className="hover:bg-muted transition-colors"
                  >
                    <td className="px-4 py-3 font-medium text-[var(--admin-ink)]">
                      {safeTitle}
                      {arabicName ? (
                        <span className="ms-2 text-[12px] font-normal text-muted-foreground">
                          {arabicName}
                        </span>
                      ) : null}
                      {!isProductPriced(p) && (
                        <span className="ms-2 inline-block rounded-md bg-[var(--bad-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--brand-red-dark)]">
                          مخفي — بحاجة سعر/تكلفة
                        </span>
                      )}
                      {showsPerformanceWarning(p) && (
                        <span className="ms-2 inline-block rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                          Performance review required
                        </span>
                      )}
                      {/*
                        The chip's row-level twin. The performance chip became
                        this one, and a filter with no badge means a row gives
                        no reason for being in the list it is in.
                      */}
                      {showsBareListingBadge(p) && (
                        <span className="ms-2 inline-block rounded-md bg-sky-500/10 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                          بانتظار التفاصيل
                        </span>
                      )}
                      {isProductHidden(p) && (
                        <span className="ms-2 inline-block rounded-md bg-slate-500/10 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          مخفي
                        </span>
                      )}
                      {p.isDuplicate && (
                        <span className="ms-2 inline-block rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                          مكرر
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground" dir="ltr">
                      {(Number(p.price) || 0).toLocaleString()} د.ع
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{catTitle}</td>
                    <td className="px-4 py-3 text-foreground" dir="ltr">
                      {safeStock}
                    </td>
                    <td className="px-4 py-3 text-foreground">{safeSales}</td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap" dir="ltr">
                      {/* A sortable column an admin cannot read is half a feature. */}
                      {lastEdited ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[12px] font-medium ${safeStatus === "نشط" ? "bg-[var(--ok-bg)] text-[var(--ok-ink)]" : "bg-[var(--bad-bg)] text-[var(--brand-red-dark)]"}`}
                      >
                        {safeStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-3">
                        <button
                          type="button"
                          onClick={() => void openProductForEdit(p)}
                          disabled={isOpeningEditor !== null}
                          aria-busy={isOpeningEditor === String(p.id)}
                          title={
                            isOpeningEditor === String(p.id)
                              ? "جاري تحميل المنتج الكامل..."
                              : t("admin.editProduct" as any) || "تعديل"
                          }
                          className="text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40"
                        >
                          <Edit
                            className={`w-4 h-4 ${isOpeningEditor === String(p.id) ? "animate-pulse" : ""}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => setProductToDelete(p)}
                          className="text-muted-foreground hover:text-[var(--brand-red-dark)] transition-colors p-1 rounded hover:bg-destructive/10"
                          title={t("admin.deleteProduct" as any) || "حذف"}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/*
          The catalogue is paginated server-side, so a page that does not say so
          would simply hide every product past the fiftieth. Rendered only when
          there is more than one page — a pager over a single page is noise.
        */}
        {pageInfo && (pageInfo.hasMore || pageInfo.page > 1) ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-[13px]">
            <span className="text-muted-foreground">
              صفحة <b dir="ltr">{pageInfo.page}</b> — عرض{" "}
              <b dir="ltr">
                {(pageInfo.page - 1) * pageInfo.limit + 1}–
                {(pageInfo.page - 1) * pageInfo.limit + products.length}
              </b>{" "}
              من <b dir="ltr">{d1ProductCount ?? products.length}</b>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pageInfo.page <= 1 || isRefreshing}
                onClick={() =>
                  onQuery?.({
                    page: pageInfo.page - 1,
                    sort,
                    search: searchTerm,
                    hidden: onlyHidden,
                    unpriced: onlyUnpriced,
                    bare: onlyBareListings,
                    ...(initialCategoryId ? { category: initialCategoryId } : {}),
                  })
                }
                className="rounded-lg border border-border px-3 py-1.5 font-bold transition-colors hover:bg-muted disabled:opacity-40"
              >
                السابق
              </button>
              <button
                type="button"
                disabled={!pageInfo.hasMore || isRefreshing}
                onClick={() =>
                  onQuery?.({
                    page: pageInfo.page + 1,
                    sort,
                    search: searchTerm,
                    hidden: onlyHidden,
                    unpriced: onlyUnpriced,
                    bare: onlyBareListings,
                    ...(initialCategoryId ? { category: initialCategoryId } : {}),
                  })
                }
                className="rounded-lg border border-border px-3 py-1.5 font-bold transition-colors hover:bg-muted disabled:opacity-40"
              >
                التالي
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {productToDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className="bg-card border border-border rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150"
            dir="rtl"
          >
            <div className="flex items-center gap-3 text-destructive">
              <div className="p-2.5 rounded-full bg-destructive/10">
                <Trash2 className="w-6 h-6 text-destructive" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">تأكيد حذف المنتج</h3>
                <p className="text-xs text-muted-foreground">
                  لا يمكن التراجع عن هذه العملية بعد التأكيد
                </p>
              </div>
            </div>

            <div className="bg-muted/40 p-3 rounded-lg border border-border/60 text-sm">
              <p className="font-semibold text-foreground">
                {productToDelete.title || productToDelete.titleEn || productToDelete.id}
              </p>
              {productToDelete.id && (
                <p className="text-xs text-muted-foreground mt-0.5" dir="ltr">
                  ID: {productToDelete.id}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setProductToDelete(null)}
                className="px-4 py-2 rounded-lg text-sm font-medium border border-border hover:bg-muted text-foreground transition-colors disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => handleDelete(productToDelete.id)}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-destructive hover:bg-destructive/90 text-destructive-foreground transition-colors flex items-center gap-2 disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>جاري الحذف...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>تأكيد الحذف</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {showZipImport && (
        <AdminZipImportModal
          categoryId={initialCategoryId || "cat_nintendo"}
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
            once, and the table is a server-paginated projection — merging that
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
    </div>
  );
}
