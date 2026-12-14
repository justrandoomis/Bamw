import React, { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import NintendoCover from "@/components/NintendoCover";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { AccountBundle, BundleAccountKind, BundleAccountOption, Product } from "@/lib/types";
import { adminApi, fileToDataUrl } from "@/lib/api";
import {
  bundleAccountLabel,
  bundleAccountOptions,
  getBundleGames,
  sumBundleGamePrices,
  UNPRICED_GAME_VALUE,
} from "@/lib/bundles";
import { isProductHidden, isVisibleToPublic } from "@/lib/purchasable";
import { buildProductIndex, searchProducts } from "@/lib/search/products";
import { extractBundleGames, type BundleGameMatch } from "@/lib/bundleGameExtraction";
import { cn } from "@/lib/utils";

import {
  AdminPage,
  Button,
  Checkbox,
  DataList,
  EmptyState,
  Field,
  FormSection,
  IconButton,
  Money,
  OverflowMenu,
  SelectInput,
  Sheet,
  StatusBadge,
  Switch,
  TextArea,
  TextInput,
  Toolbar,
  formatCount,
  formatMoney,
  useConfirm,
  type MenuAction,
} from "./kit";
import { Notice, ProductThumb } from "./catalog/parts";

/** How many picker rows are rendered at once. */
const PICKER_ROWS = 60;
/*
  How many hits the search may return, which is deliberately larger.

  The count printed under the box is the number of matches, so it must be the
  real one: searching at the render cap would print "60 نتيجة" for a query that
  matched a hundred, which is a cap wearing a count's clothes.
*/
const PICKER_SEARCH_LIMIT = 500;

const ACCOUNT_TYPE_LABEL: Record<string, string> = {
  primary: "رئيسي",
  secondary: "فرعي",
  full: "كامل",
  offline: "أوفلاين",
  online: "أونلاين",
};

interface BundlesManagerProps {
  bundles: AccountBundle[];
  products: Product[];
  onSaveBundles: (updated: AccountBundle[]) => void;
}

export default function BundlesManager({
  bundles = [],
  products = [],
  onSaveBundles,
}: BundlesManagerProps) {
  const { confirm, dialog } = useConfirm();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [editingBundle, setEditingBundle] = useState<AccountBundle | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [gameSearch, setGameSearch] = useState("");
  /*
    The last read of the description: what each line resolved to, and what it
    did not. Kept on screen after the button runs so the admin can see the
    reasoning rather than just the result.
  */
  const [matches, setMatches] = useState<BundleGameMatch[] | null>(null);
  const [savingPlaceholders, setSavingPlaceholders] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Filtered bundle list
  const filteredBundles = useMemo(() => {
    if (!search.trim()) return bundles;
    const q = search.toLowerCase().trim();
    return bundles.filter(
      (b) =>
        (b.title || "").toLowerCase().includes(q) ||
        (b.titleEn || "").toLowerCase().includes(q) ||
        (b.description || "").toLowerCase().includes(q),
    );
  }, [bundles, search]);

  /*
    The whole catalogue, not the page the products table happens to be on.

    `products` is what AdminDashboard holds, and that is one page of fifty rows
    from `/api/admin/products` (AdminDashboard.tsx:192, :520-560). The shop has
    around 150 products, so two thirds of them were never in this component at
    all — which is why a game that had just been imported could not be found
    here, and why a bundle already containing such a game showed it as
    «لعبة #id» with no name.

    Fetched once, cached by React Query. `products` is still used as the first
    paint so the picker is never empty while this is in flight.
  */
  const {
    data: catalogueStore,
    isPending: catalogueLoading,
    isError: catalogueFailed,
  } = useQuery({
    queryKey: ["admin", "bundle-catalogue"],
    queryFn: ({ signal }) => adminApi.catalogue(signal),
    /*
      Re-read every time this tab is opened. The admin who opens it has usually
      just imported the games they came here to bundle, and a cached list is
      the same "the game I added is not here" with a different cause.
      `staleTime` still spares the keystrokes in between.
    */
    refetchOnMount: "always",
    staleTime: 60_000,
  });

  const catalogue: Product[] = useMemo(() => {
    const loaded = (catalogueStore?.products ?? []) as Product[];
    return loaded.length > 0 ? loaded : products;
  }, [catalogueStore?.products, products]);

  /*
    Everything that can go in a bundle — including what is hidden.

    A hidden product is not an ineligible one: the games an admin is building a
    bundle out of are frequently the ones just imported, and the importer saves
    them hidden on purpose. Excluding them hid exactly the products this picker
    exists to find. They are shown, and labelled, so the choice is informed
    rather than made for the admin.
  */
  const pickerGames = useMemo(
    () =>
      catalogue.filter(
        (p) => p.kind !== "hardware" && p.kind !== "accessory" && p.kind !== "device",
      ),
    [catalogue],
  );

  /* Built once per catalogue; folding 150 products on every keystroke stutters. */
  const pickerIndex = useMemo(
    () => buildProductIndex(pickerGames as unknown as Record<string, unknown>[]),
    [pickerGames],
  );

  const selectedIds = useMemo(
    () => new Set((editingBundle?.gameIds ?? []).map((id) => String(id))),
    [editingBundle?.gameIds],
  );

  /*
    What the admin sees in the list.

    With an empty box the games already in the bundle come first: a picker that
    buries what you have chosen is one you cannot review.

    While a search is running they do NOT come first, and getting that wrong
    reproduced the original complaint on top of the fix. Pinning the whole
    selection unconditionally meant that in a bundle of a dozen games, typing a
    name put twelve non-matching rows above the one match — row thirteen of a
    two-column box that shows about ten. The admin sees no match, does not
    scroll, and reports «البحث لا يجد اللعبة» again, correctly.

    So a search shows its matches first, selected or not — the row already
    carries a tick when it is chosen — and the chosen games that do NOT match
    go underneath. The chip row above is the always-available way to unselect,
    so nothing is lost by ordering honestly.
  */
  const { matchCount, filteredPickerGames } = useMemo(() => {
    const chosen = pickerGames.filter((p) => selectedIds.has(String(p.id)));
    const query = gameSearch.trim();

    if (!query) {
      const rest = pickerGames.filter((p) => !selectedIds.has(String(p.id)));
      return { matchCount: pickerGames.length, filteredPickerGames: [...chosen, ...rest] };
    }

    /*
      The engine's own hits, before anything is removed. This is the number
      printed as « — N نتيجة» and the one the empty state is decided on:
      counting matches *after* dropping the ones already chosen told the admin
      «لا توجد لعبة تطابق «زيلدا»» while the Zelda row sat pinned above it, on
      the same screen. That is the picker calling a game it is displaying
      unfindable.
    */
    const hits = searchProducts(pickerIndex, query, { limit: PICKER_SEARCH_LIMIT }).map(
      (row) => row.product as unknown as Product,
    );
    const hitIds = new Set(hits.map((p) => String(p.id)));
    const chosenAndUnmatched = chosen.filter((p) => !hitIds.has(String(p.id)));
    return { matchCount: hits.length, filteredPickerGames: [...hits, ...chosenAndUnmatched] };
  }, [pickerGames, pickerIndex, gameSearch, selectedIds]);

  /*
    Games in this bundle that a customer will not see inside it.

    The picker deliberately offers hidden products — the importer creates every
    game hidden, so they are exactly what an admin comes here for. But the
    public catalogue filters hidden products out, and a bundle's contents are
    resolved by intersecting its `gameIds` with that already-filtered array
    (src/lib/bundles.ts). So a hidden game is saved into the bundle, shows in
    this editor, and is simply absent from the bundle on the storefront.

    Nothing here changes that — visibility is the owner's decision and this
    must not touch it. It says it out loud instead, next to the choice.
  */
  const hiddenInBundle = useMemo(
    () => catalogue.filter((p) => selectedIds.has(String(p.id)) && !isVisibleToPublic(p)),
    [catalogue, selectedIds],
  );

  /*
    Rows are capped, the search is not.

    The search reads the whole catalogue and the chosen games are always at the
    front, so nothing the admin has picked can fall off the end. This cap only
    stops a hundred and forty cover images being requested at once, and the
    line under the box says both the true number of matches and when only some
    of them are drawn — the old cap of thirty was applied to the *search* and
    said nothing, which is how a game could be in the shop and unfindable here.
  */
  const visiblePickerGames = filteredPickerGames.slice(0, PICKER_ROWS);

  /*
    The strike-through price, recomputed from the selection.

    This used to live inside `toggleGameSelection`, so it only ran when a row
    was ticked by hand: the description-extraction button replaced the whole
    selection and left the old figure, and creating placeholders on save added
    games the total never heard about. It is a function now, and every path
    that changes `gameIds` calls it.

    It also used to be abandoned entirely when a selected game could not be
    resolved — the guard was there because summing over a fifty-row page made
    the figure wrong. `sumBundleGamePrices` counts by id and values a game the
    shop has not priced at five thousand, so there is nothing left to abandon
    over and the number is a real sum of every game in the bundle.
  */
  const originalPriceFor = (ids: (string | number)[]): number =>
    sumBundleGamePrices({ gameIds: ids } as AccountBundle, catalogue as unknown as Product[]);

  const ACCOUNT_KINDS: BundleAccountKind[] = ["primary", "secondary", "full", "offline", "online"];

  /** Adds one buyable account type to the bundle being edited. */
  const addAccountOption = (kind: BundleAccountKind) => {
    if (!editingBundle) return;
    const existing = editingBundle.accountOptions ?? [];
    if (existing.some((option) => option.kind === kind)) {
      toast.error("هذا النوع مضاف بالفعل");
      return;
    }
    const option: BundleAccountOption = {
      id: `opt_${kind}_${existing.length + 1}`,
      kind,
      extraPrice: 0,
    };
    setEditingBundle({ ...editingBundle, accountOptions: [...existing, option] });
  };

  const updateAccountOption = (id: string, patch: Partial<BundleAccountOption>) => {
    if (!editingBundle) return;
    setEditingBundle({
      ...editingBundle,
      accountOptions: (editingBundle.accountOptions ?? []).map((option) =>
        option.id === id ? { ...option, ...patch } : option,
      ),
    });
  };

  const removeAccountOption = (id: string) => {
    if (!editingBundle) return;
    setEditingBundle({
      ...editingBundle,
      accountOptions: (editingBundle.accountOptions ?? []).filter((option) => option.id !== id),
    });
  };

  const handleStartCreate = () => {
    setEditingBundle({
      id: `bnd_${Date.now()}`,
      title: "",
      titleEn: "",
      description: "",
      price: 35000,
      originalPrice: 50000,
      image: "",
      gameIds: [],
      accountType: "primary",
      stock: 20,
      isActive: true,
      badge: "بندل جديد ✨",
      features: [
        "ألعاب كاملة بحساب رسمي واحد",
        "تفعيل رئيسي للعب بحسابك الخاص",
        "تحميل مباشر من Nintendo eShop",
        "تسليم فوري ومضمون مدى الحياة",
      ],
      deliveryTime: "فوري وتلقائي في محادثة الطلب",
    });
    setIsCreating(true);
    setGameSearch("");
    setMatches(null);
  };

  const handleStartEdit = (bundle: AccountBundle) => {
    setEditingBundle(JSON.parse(JSON.stringify(bundle)));
    setIsCreating(false);
    setGameSearch("");
    setMatches(null);
  };

  const handleDelete = async (id: string): Promise<boolean> => {
    const bundle = bundles.find((b) => b.id === id);
    const ok = await confirm({
      title: bundle?.title ? `حذف «${bundle.title}»؟` : "حذف الحزمة؟",
      description: "تختفي من المتجر. الألعاب نفسها لا تُحذف. لا يمكن التراجع.",
      confirmLabel: "حذف",
    });
    if (!ok) return false;
    const next = bundles.filter((b) => b.id !== id);
    onSaveBundles(next);
    toast.success("حُذفت الحزمة");
    return true;
  };

  const handleToggleActive = (bundle: AccountBundle) => {
    const next = bundles.map((b) =>
      b.id === bundle.id ? { ...b, isActive: b.isActive === false ? true : false } : b,
    );
    onSaveBundles(next);
    toast.success(`تم ${bundle.isActive === false ? "تفعيل" : "تعطيل"} البندل`);
  };

  const handleDuplicate = (bundle: AccountBundle) => {
    const clone: AccountBundle = {
      ...JSON.parse(JSON.stringify(bundle)),
      id: `bnd_${Date.now()}`,
      title: `${bundle.title} (نسخة)`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const next = [clone, ...bundles];
    onSaveBundles(next);
    toast.success("تم تكرار البندل بنجاح");
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBundle) return;

    if (!String(editingBundle.title || "").trim()) {
      toast.error("يرجى إدخال عنوان البندل");
      return;
    }

    const pending = (matches ?? []).filter((m) => m.status === "missing");

    if ((!editingBundle.gameIds || editingBundle.gameIds.length === 0) && pending.length === 0) {
      toast.error("يرجى اختيار لعبة واحدة على الأقل في البندل");
      return;
    }

    /*
      Games the description names and the shop does not carry.

      They become real rows now — hidden, unpriced, in the Nintendo Switch
      games section, carrying nothing but the name — so the bundle can point at
      something and the admin has somewhere to finish the record later. This
      happens on save and never while typing: a row in the catalogue is not
      something to create on a keystroke.

      A name that fails to create does not fail the save. The bundle keeps the
      games that did resolve, and the admin is told which ones to add by hand,
      rather than losing the whole edit to one bad row.
    */
    const createdIds: string[] = [];
    const createdPending: { id: string; name: string }[] = [];
    if (pending.length > 0) {
      setSavingPlaceholders(true);
      const failed: string[] = [];
      for (const item of pending) {
        try {
          const res = await adminApi.createPlaceholderGame(item.line);
          const id = res?.product?.id ?? res?.id;
          if (id) {
            createdIds.push(String(id));
            createdPending.push({ id: String(id), name: item.line });
          } else failed.push(item.line);
        } catch {
          failed.push(item.line);
        }
      }
      setSavingPlaceholders(false);
      if (failed.length > 0) {
        toast.error(`تعذّر إنشاء ${failed.length} لعبة: ${failed.slice(0, 3).join("، ")}`);
      }
      if (createdIds.length > 0) {
        toast.success(`أُنشئت ${createdIds.length} لعبة مخفية بالاسم فقط — أكمل بياناتها لاحقاً`);
      }
    }

    const now = new Date().toISOString();
    const gameIds = [...(editingBundle.gameIds ?? []), ...createdIds];
    const updatedItem: AccountBundle = {
      ...editingBundle,
      gameIds,
      /*
        Kept so the bundle page has a name to print for a row that is still
        hidden. Entries whose product has since been published resolve through
        the catalogue instead, so the list only ever shrinks.
      */
      pendingGames: [...(editingBundle.pendingGames ?? []), ...createdPending],
      price: Number(editingBundle.price) || 0,
      /*
        Recomputed one last time, with the placeholders just created counted in.

        They are added to `gameIds` on this line and their catalogue rows carry
        no price, so without this the games the admin has only named would be
        the ones the strike-through total ignored — the exact case the five
        thousand figure exists for. The admin's own number still wins if the
        sum comes back empty, which only happens for a bundle with no games.
      */
      originalPrice: originalPriceFor(gameIds) || Number(editingBundle.originalPrice) || 0,
      stock: Number(editingBundle.stock) || 0,
      updatedAt: now,
      createdAt: editingBundle.createdAt || now,
    };

    let next: AccountBundle[];
    if (isCreating) {
      next = [updatedItem, ...bundles];
    } else {
      next = bundles.map((b) => (b.id === updatedItem.id ? updatedItem : b));
    }

    onSaveBundles(next);
    toast.success(isCreating ? "تم إنشاء البندل بنجاح!" : "تم حفظ تعديلات البندل!");
    setEditingBundle(null);
    setIsCreating(false);
  };

  const toggleGameSelection = (gameId: string | number) => {
    if (!editingBundle) return;
    const currentIds = editingBundle.gameIds || [];
    const exists = currentIds.some((id) => String(id) === String(gameId));
    let nextIds: (string | number)[];
    if (exists) {
      nextIds = currentIds.filter((id) => String(id) !== String(gameId));
    } else {
      nextIds = [...currentIds, gameId];
    }

    /*
      The "sum of the individual prices", which is the number the customer sees
      struck through. Summed over the whole catalogue by `originalPriceFor`,
      and a game the shop has not priced yet counts as five thousand rather
      than as nothing.
    */
    const totalOriginal = originalPriceFor(nextIds);

    setEditingBundle({
      ...editingBundle,
      gameIds: nextIds,
      originalPrice: totalOriginal > 0 ? totalOriginal : editingBundle.originalPrice,
    });
  };

  /**
   * Read the games out of the description the admin already wrote.
   *
   * The list was always there — «1. Mario Kart 8 Deluxe», «2. Xenoblade
   * Chronicles 2» — and the admin then searched the catalogue for each title
   * by hand. This makes the selection say what the description says.
   *
   * It replaces the selection rather than adding to it, because the
   * description is what the customer is being sold; a stale tick left over
   * from an earlier draft is a game in the bundle that the description does
   * not promise. Every row stays tickable afterwards, so a wrong reading is
   * one click to fix.
   */
  const pullGamesFromDescription = () => {
    if (!editingBundle) return;
    const text = String(editingBundle.descriptionEn || editingBundle.description || "");
    if (!text.trim()) {
      toast.error("اكتب وصف البندل أولاً — الألعاب تُقرأ منه");
      return;
    }

    const found = extractBundleGames(text, pickerGames as unknown as Record<string, unknown>[]);
    if (found.length === 0) {
      toast.error("لم أجد أسطر ألعاب في الوصف");
      return;
    }

    setMatches(found);
    const ids = found
      .filter((m) => m.product)
      .map((m) => String((m.product as Record<string, unknown>)["id"]));
    /*
      The strike-through price follows the selection here too. It did not: this
      button replaces the whole selection, and the total was only recomputed
      when a row was ticked by hand — so pulling six games from the description
      left the figure from whatever was selected before.
    */
    const totalOriginal = originalPriceFor(ids);
    setEditingBundle({
      ...editingBundle,
      gameIds: ids,
      originalPrice: totalOriginal > 0 ? totalOriginal : editingBundle.originalPrice,
    });

    const missing = found.filter((m) => m.status === "missing").length;
    toast.success(
      missing === 0
        ? `تم اختيار ${ids.length} لعبة من الوصف`
        : `تم اختيار ${ids.length} لعبة — و${missing} غير متوفرة ستُنشأ مخفية عند الحفظ`,
    );
  };

  /**
   * Uploads the picture and stores its address, not the picture.
   *
   * This used to put the `data:` URI straight on the bundle — so a four
   * megabyte photo became a five and a half megabyte string inside
   * `store:bundles`, read and re-parsed by every request that touches the
   * store. Two of them took `/api/admin/store` over the Worker's CPU limit and
   * the endpoint started answering 503.
   *
   * The server refuses an oversized inline image now regardless (see
   * `offloadInlineMedia`), but doing it here means the admin gets a URL in the
   * field, sees the upload succeed or fail on its own, and never posts
   * megabytes of base64 through the save.
   */
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingBundle) return;
    setUploadingImage(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      const response = await fetch("/api/admin/assets", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl, folder: "Images/Pages/" }),
      });
      // The status first: a 413 answered as HTML must not be read as JSON.
      const raw = await response.text().catch(() => "");
      let payload: { url?: string; error?: string } | null = null;
      try {
        payload = raw ? JSON.parse(raw) : null;
      } catch {
        payload = null;
      }
      if (!response.ok || !payload?.url) {
        toast.error(
          payload?.error === "file_too_large"
            ? "الصورة كبيرة جداً — الحد ١٥ ميغابايت."
            : payload?.error === "unsupported_media_type"
              ? "صيغة غير مدعومة — استخدم JPG أو PNG أو WebP."
              : `فشل رفع الصورة (HTTP ${response.status})`,
        );
        return;
      }
      setEditingBundle({ ...editingBundle, image: payload.url });
      toast.success("تم رفع الصورة بنجاح");
    } catch {
      toast.error("فشل رفع الصورة");
    } finally {
      setUploadingImage(false);
    }
  };

  /* On/off for several bundles at once, from the selection bar. Saved the same way the row toggle is. */
  const setActive = (ids: string[], active: boolean) => {
    const pick = new Set(ids);
    onSaveBundles(bundles.map((b) => (pick.has(b.id) ? { ...b, isActive: active } : b)));
    toast.success(active ? "فُعّلت الحزم المحددة" : "أُوقفت الحزم المحددة");
    setSelected(new Set());
  };

  const deleteMany = async (ids: string[]) => {
    const ok = await confirm({
      title: `حذف ${formatCount(ids.length)} حزم؟`,
      description: "تختفي من المتجر. الألعاب نفسها لا تُحذف. لا يمكن التراجع.",
      confirmLabel: "حذف",
    });
    if (!ok) return;
    const drop = new Set(ids);
    onSaveBundles(bundles.filter((b) => !drop.has(b.id)));
    toast.success("حُذفت الحزم");
    setSelected(new Set());
  };

  const closeEditor = () => {
    if (savingPlaceholders) return;
    setEditingBundle(null);
    setIsCreating(false);
  };

  const rowActions = (bundle: AccountBundle): MenuAction[] => [
    { label: "تعديل", icon: Pencil, onSelect: () => handleStartEdit(bundle) },
    {
      label: bundle.isActive === false ? "تفعيل" : "إيقاف",
      icon: bundle.isActive === false ? Eye : EyeOff,
      onSelect: () => handleToggleActive(bundle),
    },
    { label: "نسخ الحزمة", icon: Copy, onSelect: () => handleDuplicate(bundle) },
    {
      label: "حذف",
      icon: Trash2,
      danger: true,
      separated: true,
      onSelect: () => void handleDelete(bundle.id),
    },
  ];

  const rows = (filteredBundles || []).filter((bundle) => bundle && typeof bundle === "object");
  const gameCountOf = (bundle: AccountBundle, games: Product[]) =>
    games.length || (Array.isArray(bundle.gameIds) ? bundle.gameIds.length : 0);
  const accountLabel = (bundle: AccountBundle) =>
    ACCOUNT_TYPE_LABEL[String(bundle.accountType || "primary")] ?? "رئيسي";

  return (
    <AdminPage
      title="حزم الحسابات"
      count={formatCount(bundles.length)}
      subtitle="عدة ألعاب على حساب نينتندو واحد بسعر واحد."
      primaryAction={{ label: "حزمة جديدة", icon: Plus, onClick: handleStartCreate }}
      toolbar={
        bundles.length > 0 ? (
          <Toolbar search={{ value: search, onChange: setSearch, placeholder: "ابحث في الحزم" }} />
        ) : undefined
      }
    >
      <DataList<AccountBundle>
        label="حزم الحسابات"
        rows={rows}
        rowKey={(b) => b.id}
        onRowClick={handleStartEdit}
        activeKey={editingBundle && !isCreating ? editingBundle.id : null}
        selection={{
          selected,
          onChange: setSelected,
          actions: (ids) => (
            <>
              <Button size="sm" icon={Eye} onClick={() => setActive(ids, true)}>
                تفعيل
              </Button>
              <Button size="sm" icon={EyeOff} onClick={() => setActive(ids, false)}>
                إيقاف
              </Button>
              <Button
                size="sm"
                variant="dangerQuiet"
                icon={Trash2}
                onClick={() => void deleteMany(ids)}
              >
                حذف
              </Button>
            </>
          ),
        }}
        empty={
          search.trim() ? undefined : (
            <EmptyState
              icon={Layers}
              title="لا حزم بعد"
              description="اجمع عدة ألعاب في حساب واحد وبِعها بسعر واحد."
              action={
                <Button icon={Plus} onClick={handleStartCreate}>
                  حزمة جديدة
                </Button>
              }
            />
          )
        }
        columns={[
          {
            key: "title",
            header: "الحزمة",
            cell: (bundle) => {
              /*
                The same catalogue the editor picks from. Read against the
                fifty-row page, a bundle under-reported itself.
              */
              const games = getBundleGames(bundle, catalogue);
              return (
                <span className="flex min-w-0 max-w-[30rem] items-center gap-3">
                  <ProductThumb src={bundle.image || games[0]?.image} />
                  <span className="min-w-0">
                    <span className="block truncate text-right font-semibold" dir="auto">
                      {bundle.title}
                    </span>
                    <span
                      className="block truncate text-right text-[12.5px] text-muted-foreground"
                      dir="auto"
                    >
                      {games.map((g) => g.title).join(" · ") || "لا ألعاب محددة"}
                    </span>
                  </span>
                </span>
              );
            },
          },
          {
            key: "games",
            header: "الألعاب",
            numeric: true,
            width: "w-[80px]",
            cell: (bundle) => formatCount(gameCountOf(bundle, getBundleGames(bundle, catalogue))),
          },
          {
            key: "account",
            header: "الحساب",
            hideBelow: "lg",
            width: "w-[110px]",
            cell: (bundle) => {
              const options = bundleAccountOptions(bundle);
              return options.length > 1
                ? `${formatCount(options.length)} خيارات`
                : accountLabel(bundle);
            },
          },
          {
            key: "stock",
            header: "المخزون",
            numeric: true,
            hideBelow: "lg",
            width: "w-[80px]",
            cell: (bundle) => (bundle.isInfiniteStock ? "∞" : formatCount(bundle.stock ?? 0)),
          },
          {
            key: "price",
            header: "السعر",
            numeric: true,
            width: "w-[130px]",
            cell: (bundle) => (
              <span className="flex flex-col items-end">
                <Money value={bundle.price} />
                {bundle.originalPrice && bundle.originalPrice > bundle.price ? (
                  <span className="text-[12px] text-muted-foreground line-through">
                    {formatMoney(bundle.originalPrice)}
                  </span>
                ) : null}
              </span>
            ),
          },
          {
            key: "state",
            header: "الحالة",
            width: "w-[90px]",
            cell: (bundle) =>
              bundle.isActive === false ? (
                <StatusBadge tone="neutral">موقوفة</StatusBadge>
              ) : (
                <StatusBadge tone="success">مفعّلة</StatusBadge>
              ),
          },
          {
            key: "actions",
            header: <span className="sr-only">إجراءات</span>,
            width: "w-[60px]",
            align: "end",
            cell: (bundle) => (
              <span
                className="flex justify-end"
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => event.stopPropagation()}
              >
                <OverflowMenu actions={rowActions(bundle)} label={`خيارات ${bundle.title}`} />
              </span>
            ),
          },
        ]}
        card={(bundle) => {
          const games = getBundleGames(bundle, catalogue);
          return {
            leading: <ProductThumb src={bundle.image || games[0]?.image} />,
            title: (
              <span className="block truncate text-right" dir="auto">
                {bundle.title}
              </span>
            ),
            subtitle: (
              <span className="block truncate text-right" dir="auto">
                {games.map((g) => g.title).join(" · ") || "لا ألعاب محددة"}
              </span>
            ),
            meta: [
              `${formatCount(gameCountOf(bundle, games))} ألعاب`,
              accountLabel(bundle),
              bundle.isInfiniteStock ? "مخزون ∞" : `مخزون ${formatCount(bundle.stock ?? 0)}`,
            ].join(" · "),
            trailing: <Money value={bundle.price} />,
            badge:
              bundle.isActive === false ? (
                <StatusBadge tone="neutral">موقوفة</StatusBadge>
              ) : (
                <StatusBadge tone="success">مفعّلة</StatusBadge>
              ),
          };
        }}
      />

      <Sheet
        open={editingBundle !== null}
        onOpenChange={(open) => (open ? null : closeEditor())}
        title={
          isCreating ? "حزمة جديدة" : editingBundle?.titleEn || editingBundle?.title || "الحزمة"
        }
        description={
          isCreating
            ? "اختر الألعاب وحدّد السعر."
            : "التعديلات تُحفظ عند الضغط على «حفظ التعديلات»."
        }
        size="xl"
        dismissible={!savingPlaceholders}
        footer={
          <>
            <Button variant="ghost" onClick={closeEditor} disabled={savingPlaceholders}>
              إلغاء
            </Button>
            {!isCreating && editingBundle ? (
              <OverflowMenu
                label="خيارات الحزمة"
                align="start"
                actions={[
                  {
                    label: "نسخ الحزمة",
                    icon: Copy,
                    onSelect: () => {
                      const source = bundles.find((b) => b.id === editingBundle.id);
                      if (source) handleDuplicate(source);
                      closeEditor();
                    },
                  },
                  {
                    label: "حذف الحزمة",
                    icon: Trash2,
                    danger: true,
                    separated: true,
                    onSelect: () => {
                      const id = editingBundle.id;
                      void handleDelete(id).then((deleted) => {
                        if (deleted) closeEditor();
                      });
                    },
                  },
                ]}
              />
            ) : null}
            <Button
              variant="primary"
              block
              type="submit"
              form="bundle-form"
              loading={savingPlaceholders}
            >
              {savingPlaceholders
                ? "جارٍ إنشاء الألعاب الناقصة…"
                : isCreating
                  ? "إنشاء الحزمة"
                  : "حفظ التعديلات"}
            </Button>
          </>
        }
      >
        {editingBundle ? (
          <form id="bundle-form" onSubmit={handleSaveForm} className="space-y-8">
            <FormSection title="الأساسيات">
              <Field label="اسم الحزمة (بالإنجليزية)" required>
                <TextInput
                  required
                  dir="ltr"
                  value={editingBundle.titleEn || editingBundle.title || ""}
                  onChange={(e) =>
                    setEditingBundle({
                      ...editingBundle,
                      titleEn: e.target.value,
                      title: e.target.value,
                    })
                  }
                  placeholder="Mario Complete Bundle (3 Games)"
                />
              </Field>
              <Field
                label="الوصف (بالإنجليزية)"
                hint="سطر لكل لعبة — زر الجلب تحت يختارها لك من الكتالوج."
              >
                <TextArea
                  rows={4}
                  dir="ltr"
                  value={editingBundle.descriptionEn || editingBundle.description || ""}
                  onChange={(e) =>
                    setEditingBundle({
                      ...editingBundle,
                      descriptionEn: e.target.value,
                      description: e.target.value,
                    })
                  }
                  placeholder={"1. Mario Kart 8 Deluxe\n2. Splatoon 3"}
                />
              </Field>
            </FormSection>

            <FormSection
              title={`الألعاب (${formatCount(editingBundle.gameIds?.length || 0)})`}
              description={
                editingBundle.originalPrice
                  ? `مجموع أسعارها منفردة: ${formatMoney(editingBundle.originalPrice)}`
                  : "اختر ألعاب الحزمة."
              }
            >
              {/* The list is already written above. This reads it. */}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" icon={Layers} onClick={pullGamesFromDescription}>
                  جلب الألعاب من الوصف
                </Button>
                {matches ? (
                  <Button type="button" variant="ghost" onClick={() => setMatches(null)}>
                    إخفاء النتيجة
                  </Button>
                ) : null}
              </div>

              {matches ? (
                <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border">
                  {matches.map((m, i) => (
                    <li
                      key={`${m.line}-${i}`}
                      className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-[13.5px]"
                    >
                      <span className="min-w-0 truncate font-semibold" dir="auto">
                        {m.line}
                      </span>
                      {m.product ? (
                        <span className="inline-flex min-w-0 shrink items-center gap-1 text-[var(--adm-success-ink)]">
                          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate" dir="ltr">
                            {String(
                              (m.product as Record<string, unknown>)["titleEn"] ??
                                (m.product as Record<string, unknown>)["title"] ??
                                "",
                            )}
                          </span>
                        </span>
                      ) : (
                        /*
                          It says what will happen. The admin is choosing to
                          create a row in the catalogue, so they are told
                          before they press save, not after.
                        */
                        <StatusBadge tone="danger">غير متوفرة — ستُنشأ مخفية</StatusBadge>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}

              {/*
                A hidden game is saved into the bundle and then absent from it
                on the storefront. The admin decides what is hidden; this only
                refuses to let that happen silently.
              */}
              {hiddenInBundle.length > 0 ? (
                <Notice tone="warning">
                  {hiddenInBundle.length} من الألعاب المختارة مخفية — ستُحفظ داخل الحزمة لكن الزبون
                  لن يراها في محتوياتها حتى تُظهرها:{" "}
                  {hiddenInBundle
                    .map((p) => p.titleEn || p.title || String(p.id))
                    .slice(0, 4)
                    .join("، ")}
                  {hiddenInBundle.length > 4 ? " …" : ""}
                </Notice>
              ) : null}

              {/* The chosen games, each one tap from being removed. */}
              {editingBundle.gameIds && editingBundle.gameIds.length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label="الألعاب المختارة">
                  {editingBundle.gameIds.map((gameId) => {
                    const game = catalogue.find((p) => String(p.id) === String(gameId));
                    const name = game?.title || `لعبة #${gameId}`;
                    return (
                      <li
                        key={gameId}
                        data-testid="chosen-game"
                        className="inline-flex h-9 max-w-full items-center gap-1 rounded-full border border-border bg-[var(--adm-selected)] pe-1 ps-3 text-[13.5px] font-semibold"
                      >
                        <span className="min-w-0 truncate" dir="auto">
                          {name}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleGameSelection(gameId)}
                          aria-label={`إزالة ${name}`}
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-[var(--adm-hover)] hover:text-foreground"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}

              <div className="relative">
                <Search
                  className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <TextInput
                  type="search"
                  value={gameSearch}
                  onChange={(e) => setGameSearch(e.target.value)}
                  placeholder="ابحث بالاسم العربي أو الإنجليزي — زيلدا، zelda…"
                  aria-label="ابحث عن لعبة"
                  className="ps-9"
                />
              </div>

              {/*
                What is actually being searched. An admin who could not find a
                game had no way to tell whether it was missing from the shop or
                merely missing from this list. When the catalogue does not
                arrive this falls back to the page it was handed, and says so.
              */}
              <p
                className={cn(
                  "text-[12.5px]",
                  catalogueFailed
                    ? "font-bold text-[var(--adm-warning-ink)]"
                    : "text-muted-foreground",
                )}
              >
                {catalogueFailed
                  ? `تعذّر تحميل كامل الكتالوج — يُعرض ${pickerGames.length} منتجًا فقط من الصفحة المحمَّلة`
                  : catalogueLoading
                    ? "جارٍ تحميل كامل الكتالوج..."
                    : `البحث في ${pickerGames.length} منتجًا من كامل الكتالوج، بما فيها المخفية`}
                {gameSearch.trim() ? ` — ${matchCount} نتيجة` : ""}
                {filteredPickerGames.length > visiblePickerGames.length
                  ? ` (يُعرض أول ${visiblePickerGames.length}؛ اكتب للتضييق)`
                  : ""}
              </p>

              {/* The whole catalogue: the scrollbar stays, so the list never reads as "that is all". */}
              <ul
                className="max-h-80 divide-y divide-border overflow-y-auto rounded-xl border border-border"
                aria-label="الألعاب"
              >
                {visiblePickerGames.map((game) => {
                  const isSelected = editingBundle.gameIds?.some(
                    (id) => String(id) === String(game.id),
                  );
                  const ar = (game as { titleAr?: string }).titleAr;
                  return (
                    <li key={game.id}>
                      <button
                        type="button"
                        data-testid="picker-row"
                        data-id={String(game.id)}
                        aria-pressed={Boolean(isSelected)}
                        onClick={() => toggleGameSelection(game.id)}
                        className={cn(
                          "flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-start transition-colors hover:bg-[var(--adm-hover)]",
                          isSelected && "bg-[var(--adm-selected)]",
                        )}
                      >
                        <span
                          className={cn(
                            "grid h-5 w-5 shrink-0 place-items-center rounded-md border",
                            isSelected
                              ? "border-foreground bg-foreground text-background"
                              : "border-[color-mix(in_oklab,var(--foreground)_35%,transparent)]",
                          )}
                          aria-hidden="true"
                        >
                          {isSelected ? <Check className="h-3.5 w-3.5" /> : null}
                        </span>
                        <span className="h-10 w-8 shrink-0 overflow-hidden rounded-md bg-muted">
                          <NintendoCover
                            product={game as unknown as Record<string, unknown>}
                            usage="listing-card"
                            ratio={null}
                            alt=""
                            className="h-full w-full"
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className="block truncate text-right text-[14px] font-semibold text-foreground"
                            dir="auto"
                          >
                            {game.titleEn || game.title}
                          </span>
                          <span className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                            {/* The name the admin searched by, when it is not the one above. */}
                            {ar && ar !== (game.titleEn || game.title) ? (
                              <span className="min-w-0 truncate">{ar}</span>
                            ) : null}
                            <span className="adm-num shrink-0">
                              {game.price ? formatMoney(game.price) : "بلا سعر"}
                            </span>
                            {/* Shown, not hidden from the admin — but never as a surprise. */}
                            {isProductHidden(game) ? (
                              <StatusBadge tone="neutral" className="h-5 px-2 text-[11px]">
                                مخفي
                              </StatusBadge>
                            ) : null}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}

                {/*
                  Decided on the engine's raw hits. Counting matches after
                  removing the ones already chosen made the picker announce
                  «لا توجد لعبة تطابق X» about a game it was displaying.
                */}
                {gameSearch.trim() && matchCount === 0 && !catalogueLoading ? (
                  <li className="px-4 py-6 text-center text-[13.5px] text-muted-foreground">
                    لا توجد لعبة تطابق «{gameSearch.trim()}»
                  </li>
                ) : null}
              </ul>
            </FormSection>

            <FormSection title="السعر والمخزون">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="سعر الحزمة" required>
                  <TextInput
                    type="number"
                    required
                    min={0}
                    dir="ltr"
                    inputMode="numeric"
                    end="د.ع"
                    value={editingBundle.price}
                    onChange={(e) =>
                      setEditingBundle({ ...editingBundle, price: Number(e.target.value) })
                    }
                  />
                </Field>
                {/*
                  It fills itself from the selection, and stays typeable: an
                  admin who wants a different struck-through number can type
                  one, and it survives until the selection changes again.
                */}
                <Field
                  label="السعر قبل الخصم"
                  hint={`يُحسب من مجموع الألعاب المختارة. اللعبة بلا سعر تُحتسب ${formatMoney(UNPRICED_GAME_VALUE)}.`}
                >
                  <TextInput
                    type="number"
                    min={0}
                    dir="ltr"
                    inputMode="numeric"
                    end="د.ع"
                    value={editingBundle.originalPrice || ""}
                    onChange={(e) =>
                      setEditingBundle({ ...editingBundle, originalPrice: Number(e.target.value) })
                    }
                  />
                </Field>
                <Field label="الكمية في المخزون">
                  <TextInput
                    type="number"
                    min={0}
                    dir="ltr"
                    inputMode="numeric"
                    disabled={editingBundle.isInfiniteStock === true}
                    value={editingBundle.stock ?? 20}
                    onChange={(e) =>
                      setEditingBundle({ ...editingBundle, stock: Number(e.target.value) })
                    }
                  />
                </Field>
                {/* The number stays as the admin left it, so turning this off restores it. */}
                <label className="flex min-h-11 cursor-pointer items-center gap-1 self-end text-[14px] font-semibold">
                  <Checkbox
                    checked={editingBundle.isInfiniteStock === true}
                    onChange={(checked) =>
                      setEditingBundle({ ...editingBundle, isInfiniteStock: checked })
                    }
                    label="مخزون لا نهائي"
                  />
                  مخزون لا نهائي ∞
                </label>
              </div>
            </FormSection>

            <FormSection
              title="نوع الحساب"
              description="ما يشتريه الزبون: حساب رئيسي، فرعي، أوفلاين…"
            >
              <Field
                label="النوع الأساسي"
                hint={
                  (editingBundle.accountOptions?.length ?? 0) > 0
                    ? "الخيارات أدناه هي المعروضة للزبون — هذا النوع للشارة فقط."
                    : "أضف خيارات أدناه إذا كانت الحزمة تُباع بأكثر من نوع حساب."
                }
              >
                <SelectInput
                  value={editingBundle.accountType || "primary"}
                  onChange={(e) =>
                    setEditingBundle({ ...editingBundle, accountType: e.target.value as any })
                  }
                >
                  <option value="primary">حساب رئيسي (Primary)</option>
                  <option value="secondary">حساب فرعي (Secondary)</option>
                  <option value="full">حساب كامل (Full Account)</option>
                  <option value="offline">حساب أوفلاين (Offline)</option>
                  <option value="online">حساب أونلاين (Online)</option>
                </SelectInput>
              </Field>

              {/*
                Several ways to buy one bundle. The number typed here is what
                the customer pays on top of the bundle price, and the till
                reads it off this record by id — nothing a browser sends can
                price an option.
              */}
              {(editingBundle.accountOptions ?? []).length > 0 ? (
                <ul className="space-y-2" aria-label="خيارات الحساب">
                  {(editingBundle.accountOptions ?? []).map((option) => (
                    <li
                      key={option.id}
                      className="grid grid-cols-[1fr_auto] items-end gap-2 rounded-xl border border-border p-3 sm:grid-cols-[1fr_160px_auto]"
                    >
                      <Field label="الخيار">
                        <SelectInput
                          value={option.kind}
                          onChange={(e) =>
                            updateAccountOption(option.id, {
                              kind: e.target.value as BundleAccountKind,
                            })
                          }
                        >
                          {ACCOUNT_KINDS.map((kind) => (
                            <option key={kind} value={kind}>
                              {bundleAccountLabel({ id: kind, kind })}
                            </option>
                          ))}
                        </SelectInput>
                      </Field>
                      <IconButton
                        icon={Trash2}
                        label="حذف الخيار"
                        onClick={() => removeAccountOption(option.id)}
                        className="sm:order-last"
                      />
                      <Field
                        label="زيادة على السعر"
                        hint={`المجموع ${formatMoney((Number(editingBundle.price) || 0) + (Number(option.extraPrice) || 0))}`}
                        className="col-span-2 sm:col-span-1"
                      >
                        <TextInput
                          type="number"
                          min={0}
                          dir="ltr"
                          inputMode="numeric"
                          end="د.ع"
                          value={option.extraPrice ?? 0}
                          onChange={(e) =>
                            updateAccountOption(option.id, {
                              extraPrice: Number(e.target.value) || 0,
                            })
                          }
                        />
                      </Field>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="flex flex-wrap gap-2">
                {ACCOUNT_KINDS.filter(
                  (kind) => !(editingBundle.accountOptions ?? []).some((o) => o.kind === kind),
                ).map((kind) => (
                  <Button
                    key={kind}
                    type="button"
                    size="sm"
                    icon={Plus}
                    onClick={() => addAccountOption(kind)}
                  >
                    {bundleAccountLabel({ id: kind, kind })}
                  </Button>
                ))}
              </div>
            </FormSection>

            <FormSection title="العرض في المتجر">
              <Field label="مفعّلة" inline hint="الحزمة الموقوفة لا تظهر للزبائن.">
                <Switch
                  checked={editingBundle.isActive !== false}
                  onChange={(on) => setEditingBundle({ ...editingBundle, isActive: on })}
                />
              </Field>
              <Field label="شارة" hint="كلمتان على صورة الحزمة: «الأكثر مبيعاً»، «توفير 40%».">
                <TextInput
                  value={editingBundle.badge || ""}
                  onChange={(e) => setEditingBundle({ ...editingBundle, badge: e.target.value })}
                />
              </Field>
              <Field label="صورة الحزمة" hint="رابط صورة، أو ارفع صورة من جهازك.">
                <div className="flex items-center gap-2">
                  <ProductThumb src={editingBundle.image} size={48} />
                  <TextInput
                    dir="ltr"
                    value={editingBundle.image || ""}
                    onChange={(e) => setEditingBundle({ ...editingBundle, image: e.target.value })}
                    placeholder="https://…"
                  />
                  <label
                    className={cn(
                      "inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-[14px] font-bold hover:bg-[var(--adm-hover)] lg:h-10",
                      uploadingImage && "pointer-events-none opacity-55",
                    )}
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    {uploadingImage ? "جارٍ الرفع…" : "رفع"}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingImage}
                      onChange={handleImageUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </Field>
            </FormSection>
          </form>
        ) : null}
      </Sheet>

      {dialog}
    </AdminPage>
  );
}
