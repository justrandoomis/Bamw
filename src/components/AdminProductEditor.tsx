import React, { useCallback, useEffect, useRef, useState } from "react";

import { safeStringify } from "../utils/safeJson";
import { cdnImage } from "@/lib/img";
import { measureTrim } from "@/lib/imageTrim.browser";
import { isUsableImageUrl, TRIM_FIELDS } from "@/lib/nintendoImages";
import {
  ArrowRight,
  Copy,
  CreditCard,
  Cpu,
  Download,
  ExternalLink,
  Gamepad2,
  Headphones,
  Layers,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  Button,
  Field,
  IconButton,
  OverflowMenu,
  Panel,
  SaveBar,
  SelectInput,
  StatusBadge,
  Switch,
  TextArea,
  TextInput,
  useBackToClose,
  useConfirm,
  type MenuAction,
} from "@/components/admin/kit";
import { EditorSummary, VisibilityCard } from "./admin/product-editor/EditorSummary";
import {
  Chip,
  EditorTabs,
  Facts,
  MoneyInput,
  Notice,
  TabPanel,
  fmtIqd,
  type EditorTab,
} from "./admin/product-editor/ui";
import { toast } from "sonner";
import { ProductOccasionDeal } from "@/components/deals/ProductOccasionDeal";

import { boxContentsToText } from "@/lib/boxContentsText";
import { stepsToText, toStepList } from "@/lib/stepsText";
import AdminImportModal from "./admin/AdminImportModal";
import ProductImportModal from "./admin/ProductImportModal";
import { useTranslation } from "../i18n";
import { detectSchema } from "../lib/productImport/registry";
import { applySchemaImportToForm } from "../lib/productImport/toProductForm";
import {
  SECTION_CATEGORY_ID,
  resolveCategoryType,
  type CategoryType,
} from "../lib/productSection";
import { schemaForSection } from "../lib/sectionSchema";

export { resolveCategoryType };
export type { CategoryType };
import { cn } from "../lib/utils";
import GlobalPriceTracker from "./GlobalPriceTracker";
import HubFields from "./admin/HubFields";
import { ImageUploadField } from "./admin/ImageUploadField";
import { StepsEditor } from "./admin/StepsEditor";
import {
  applyGameImportToForm,
  buildProductSavePayload,
  createBlankProductForm,
} from "@/lib/gameImportForm";
import {
  COVER_TEXTURE_FETCH_FAILED,
  COVER_TEXTURE_FIELD,
  COVER_TEXTURE_HELPER,
  mirrorCoverTextureSource,
  needsStorageMirror,
} from "@/lib/coverTexture";
import { ProductOptionsEditor } from "./admin/ProductOptionsEditor";
import { GamePerformanceEditor } from "./admin/GamePerformanceEditor";
import { HardwareAdminEditor } from "./admin/HardwareAdminEditor";
import { SchemaAdminEditor } from "./admin/SchemaAdminEditor";
import { useCurrency } from "../context/CurrencyContext";
import { productSupportsSwitch2, validateGameDevicePerformance } from "@/lib/devicePerformance";
import { hiddenToggleState } from "@/lib/purchasable";

export type CategoryDefinition = {
  type: CategoryType;
  labelAr: string;
  labelEn: string;
  icon: any;
  badgeBg: string;
  badgeText: string;
  borderColor: string;
  description: string;
};

// Non-empty tuple type so `CATEGORY_DEFINITIONS[0]` is a safe fallback.
export const CATEGORY_DEFINITIONS: [CategoryDefinition, ...CategoryDefinition[]] = [
  {
    type: "game",
    labelAr: "ألعاب نينتندو سويتش",
    labelEn: "Nintendo Switch Games",
    icon: Gamepad2,
    badgeBg: "bg-red-500/10 dark:bg-red-500/20",
    badgeText: "text-red-600 dark:text-red-400",
    borderColor: "border-red-500/30",
    description: "إضافة وتعديل ألعاب نينتندو مع المنصة، التقييم، الكارتلج والغلاف وتاريخ الإصدار",
  },
  {
    type: "hardware",
    labelAr: "قسم الهاردوير وملحقاتها",
    labelEn: "Hardware & Consoles",
    icon: Cpu,
    badgeBg: "bg-blue-500/10 dark:bg-blue-500/20",
    badgeText: "text-blue-600 dark:text-blue-400",
    borderColor: "border-blue-500/30",
    description: "إضافة وتعديل أجهزة سويتش وملحقات التشغيل، مواصفات الشاشة والبطارية والذاكرة",
  },
  {
    type: "amiibo",
    labelAr: "قسم المجسمات (Amiibo)",
    labelEn: "Amiibo & Collectibles",
    icon: Sparkles,
    badgeBg: "bg-purple-500/10 dark:bg-purple-500/20",
    badgeText: "text-purple-600 dark:text-purple-400",
    borderColor: "border-purple-500/30",
    description: "إضافة وتعديل مجسمات وبطاقات amiibo، بيانات الشخصية، السلسلة ومكافآت الألعاب",
  },
  {
    type: "accessory",
    labelAr: "قسم الإكسسوارات",
    labelEn: "Accessories",
    icon: Headphones,
    badgeBg: "bg-emerald-500/10 dark:bg-emerald-500/20",
    badgeText: "text-emerald-600 dark:text-emerald-400",
    borderColor: "border-emerald-500/30",
    description: "إضافة وتعديل إكسسوارات الحماية والشحن والتخزين وتوافق الأجهزة ومواد الصنع",
  },
  {
    type: "gift_card",
    labelAr: "قسم كروت التعبئة",
    labelEn: "Gift Cards & Top-up",
    icon: CreditCard,
    badgeBg: "bg-amber-500/10 dark:bg-amber-500/20",
    badgeText: "text-amber-600 dark:text-amber-400",
    borderColor: "border-amber-500/30",
    description: "إضافة وتعديل بطاقات نينتندو إي شوب واشتراكات الأونلاين وتحديد الريجون والتسليم",
  },
  {
    type: "used",
    labelAr: "قسم المستعمل",
    labelEn: "Used & Pre-owned",
    icon: RefreshCw,
    badgeBg: "bg-cyan-500/10 dark:bg-cyan-500/20",
    badgeText: "text-cyan-600 dark:text-cyan-400",
    borderColor: "border-cyan-500/30",
    description: "إضافة وتعديل القطع والأشرطة المستخدمة مع درجة النظافة، حالة العلبة والضمان",
  },
  {
    type: "bundle",
    labelAr: "قسم البندل",
    labelEn: "Account Bundles",
    icon: Layers,
    badgeBg: "bg-rose-500/10 dark:bg-rose-500/20",
    badgeText: "text-rose-600 dark:text-rose-400",
    borderColor: "border-rose-500/30",
    description: "إضافة وتعديل حزم وبندلات الحسابات مع تحديد نوع الوصول ونسبة التوفير المشمولة",
  },
];

export default function AdminProductEditor({
  product,
  categories = [],
  onSave,
  onCancel,
  initialCategoryId,
  initialRequestTitle = "",
  hardwareProducts = [],
}: any) {
  const { convertFromIQD, usdIqdRate } = useCurrency();
  const { t } = useTranslation();

  const [formData, setFormData] = useState(() => {
    const generateId = () => "prd_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    if (product) {
      const data = {
        // Hub-only fields fill gaps; the stored product remains authoritative.
        ...(product.rawData || {}),
        ...product,
        id: product.id || generateId(),
        titleEn: product.titleEn || product.title || "",
        titleKu: product.titleKu || "",
        descriptionEn: product.descriptionEn || product.description || "",
        descriptionKu: product.descriptionKu || "",
        youtubeTrailer:
          product.youtubeTrailer || product.trailer_url || product.trailer?.youtubeUrl || "",
        releaseDate: product.releaseDate || product.release_date || "",
        ageRating: product.ageRating || product.age_rating || "",
        metacriticRating:
          product.metacriticRating || product.metacritic_rating || product.metacriticScore || "",
        category: product.category || product.categoryId,
        categoryId: product.category || product.categoryId,
        genres: product.genres || [],
        platform:
          product.platform ||
          product.switch_version ||
          (product.switch2?.isSwitch2Edition ? "switch2" : "switch1"),
        size:
          product.size ||
          (product.file_size_gb
            ? `${product.file_size_gb} GB`
            : product.gameSizeGb
              ? `${product.gameSizeGb} GB`
              : ""),
        numberOfPlayers:
          product.numberOfPlayers || product.number_of_players_text || product.players || "",
        supportedLanguages:
          product.supportedLanguages ||
          product.supported_languages_details ||
          (Array.isArray(product.supportedLanguages)
            ? product.supportedLanguages.join(", ")
            : product.supportedLanguages) ||
          "",
        // Hardware Specific
        hardwareModel: product.hardwareModel || product.model || "",
        colorEdition: product.colorEdition || product.color || "",
        storageCapacity: product.storageCapacity || product.storage || "",
        screenSpecs: product.screenSpecs || product.screen || "",
        batteryLife: product.batteryLife || product.battery || "",
        boxContents: Array.isArray(product.boxContents) ? product.boxContents : [],
        boxContentsText:
          boxContentsToText(product.boxContentsText) ||
          boxContentsToText(product.boxContents) ||
          boxContentsToText(product.includedItems) ||
          "",

        warrantyCondition:
          product.warrantyCondition ||
          [product.warranty, product.warrantyType].filter(Boolean).join(" — ") ||
          "",
        connectivity: product.connectivity || "",
        // Amiibo Specific
        characterName: product.characterName || product.character || "",
        amiiboSeries: product.amiiboSeries || product.series || "",
        figureType: product.figureType || "figure",
        inGameUnlock: product.inGameUnlock || product.unlockRewards || "",
        compatibleGames: product.compatibleGames || "",
        boxCondition: product.boxCondition || "mib",
        releaseWave: product.releaseWave || "",
        rarity: product.rarity || "standard",
        // Accessory Specific
        accessoryType: product.accessoryType || "",
        compatibleDevices: product.compatibleDevices || "",
        brand: product.brand || "Nintendo Official",
        material: product.material || "",
        availableColors: product.availableColors || "",
        keyFeatures: product.keyFeatures || "",
        // Gift Card Specific
        cardValue: product.cardValue || "",
        region: product.region || "US",
        cardType: product.cardType || "eshop",
        deliveryMethod: product.deliveryMethod || "instant_code",
        redemptionGuide:
          stepsToText(product.redemptionSteps) || stepsToText(product.redemptionGuide),
        redemptionSteps: toStepList(product.redemptionSteps ?? product.redemptionGuide),
        validity: product.validity || "no_expiry",
        // Used Specific
        usedType: product.usedType || "cartridge",
        conditionGrade: product.conditionGrade || "like_new",
        packaging: product.packaging || "cib",
        guaranteeStatus: product.guaranteeStatus || "tested_30days",
        conditionNotes: product.conditionNotes || "",
        // Bundle Specific
        accountType: product.accountType || "primary",
        badge: product.badge || "",
        bundleGamesSummary: product.bundleGamesSummary || "",
        // Common Options & Pricing
        options: (product.options || []).map((o: any, idx: number) => ({
          ...o,
          id: o.id && String(o.id).trim() ? String(o.id).trim() : `opt_${Date.now()}_${idx}`,
        })),
        types: (product.types || product.variants || []).map((t: any, idx: number) => ({
          ...t,
          id: t.id && String(t.id).trim() ? String(t.id).trim() : `typ_${Date.now()}_${idx}`,
        })),
        editions: product.editions || [],
        dlcs: product.dlcs || [],
        originalPrice: Number(product.originalPrice) || 0,
        price: Number(product.price) || 0,
        cost: Number(product.cost) || 0,
        stock: Number(product.stock) || 0,
        isInfiniteStock: product.isInfiniteStock === true,
        /*
          Every hidden spelling the storefront honours, or the checkbox lies:
          a product hidden through `is_hidden` or `status: "مخفي"` showed an
          unchecked box, the admin saved "visible", and nothing changed.
          Absent on every product saved before hiding existed — those stay
          visible.
        */
        isHidden: hiddenToggleState(product),
        displayOrder: Number(product.displayOrder) || 0,
        isActive: product.isActive !== false,
        status: product.status || "نشط",
        kind: product.kind || "account",
        // Trade & Store Bonus
        trade_value_iqd: Number(product.trade_value_iqd ?? product.tradePrice ?? 0),
        store_offer_bonus_iqd: Number(product.store_offer_bonus_iqd ?? product.storeBonus ?? 0),
        trade_enabled: product.trade_enabled !== undefined ? Boolean(product.trade_enabled) : true,
        trade_value_locked: Boolean(product.trade_value_locked),
        // Media
        /*
          The front-cover field only ever accepts front-cover sources. It used
          to fall back to `regionBanner`/`bannerImage`, so simply opening and
          saving a product wrote a wide banner into the canonical cover column
          — a data corruption that then propagated to every surface reading it.
        */
        cartridgeImage:
          product.cartridgeImage ||
          product.packagingFrontImage ||
          product.boxImage ||
          product.image ||
          "",
        cartridgeImageTrim: product.cartridgeImageTrim,
        /** Square artwork for compact cards. Never a cover; no cover fallback. */
        nintendoCardImage: product.nintendoCardImage || product.squareGameImage || "",
        /** Print-resolution cover for the 3D sleeve only. */
        coverHiResImage: product.coverHiResImage || "",
        coverImage:
          product.coverImage || product.cardArtwork || product.mainImage || product.image || "",
        bannerImages:
          Array.isArray(product.bannerImages) && product.bannerImages.length > 0
            ? product.bannerImages
            : product.banner
              ? [product.banner]
              : [""],
        gallery: Array.isArray(product.gallery) ? product.gallery : [],
      };
      return data;
    }

    const defaultCat = initialCategoryId || (categories[0] ? categories[0].id : "cat_nintendo");

    const blank = createBlankProductForm(defaultCat);
    if (initialRequestTitle) {
      blank.title = initialRequestTitle;
      blank.titleEn = initialRequestTitle;
    }
    if (!blank.id) blank.id = generateId();
    return blank;
  });

  const [isSaving, setIsSaving] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSchemaImport, setShowSchemaImport] = useState(false);
  /** Set when an imported wrap could not be pulled off its source host. */
  const [coverTextureError, setCoverTextureError] = useState<{ url: string } | null>(null);

  /*
    An imported "3D Texture Source" is a link to somebody else's server, and
    the archives that host printable wraps refuse plain server-side requests.
    Copy the file into our own storage right after the import, through the same
    endpoint the upload button uses, and keep the stored URL in the same field.

    A failure is reported at the field and the link is dropped: a URL the host
    will not serve is not a texture, and storing it produces the empty box this
    replaces. Nothing else about the imported game is affected.
  */
  const adoptCoverTextureSource = useCallback(async (sourceUrl: string) => {
    if (!needsStorageMirror(sourceUrl)) return;
    setCoverTextureError(null);
    const result = await mirrorCoverTextureSource(sourceUrl);
    setFormData((prev: any) => {
      if (prev[COVER_TEXTURE_FIELD] !== sourceUrl) return prev;
      return { ...prev, [COVER_TEXTURE_FIELD]: result.ok ? result.url : sourceUrl };
    });
    if (result.ok) {
      toast.success("تم تنزيل صورة 3D Texture Source وتخزينها");
    } else {
      setCoverTextureError({ url: sourceUrl });
      toast.error(`${COVER_TEXTURE_FETCH_FAILED} (${result.reason})`);
    }
  }, []);

  // Determine current active category
  const selectedCategoryObj = categories.find((c: any) => c.id === formData.category);
  const categoryType = resolveCategoryType(
    formData.category,
    selectedCategoryObj?.title,
    formData.kind,
  );

  const activeCategoryDef =
    CATEGORY_DEFINITIONS.find((def) => def.type === categoryType) || CATEGORY_DEFINITIONS[0];

  const isGameCategory = categoryType === "game";

  /*
    The Device Performance selector needs the hardware catalogue, but the
    dashboard hands over the paginated rows of whichever section is open —
    inside the games section that page holds no hardware at all, so the
    selector claimed no Hardware Product exists. When the passed list is
    empty, ask the endpoint for the hardware section directly.
  */
  const [fetchedHardware, setFetchedHardware] = useState<any[]>([]);
  const passedHardwareCount = hardwareProducts.length;
  useEffect(() => {
    if (categoryType !== "game" || passedHardwareCount > 0) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch("/api/admin/products?category=hardware&limit=100", {
          credentials: "include",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data: any = await res.json().catch(() => null);
        const items = Array.isArray(data?.items)
          ? data.items
          : Array.isArray(data?.products)
            ? data.products
            : [];
        if (!controller.signal.aborted && items.length) setFetchedHardware(items);
      } catch {
        // The selector keeps its "add a hardware product" hint as the fallback.
      }
    })();
    return () => controller.abort();
  }, [categoryType, passedHardwareCount]);
  const availableHardware = passedHardwareCount > 0 ? hardwareProducts : fetchedHardware;

  const activeSchema = schemaForSection(categoryType) || detectSchema(formData);

  /*
    Every section is always offered, even before the store has created its
    category row: picking one must switch the form, so the list is driven by the
    section definitions and only *matched* against the store's categories.
  */
  const sectionOptions = CATEGORY_DEFINITIONS.map((def) => {
    const existing = categories.find(
      (cat: any) => resolveCategoryType(cat.id, cat.title) === def.type,
    );
    let title = existing?.title ?? def.labelAr;
    if (def.type === "game" && (title.includes("الأكثر مبيع") || title.includes("Best Sellers"))) {
      title = def.labelEn;
    }
    return {
      def,
      id: existing?.id ?? SECTION_CATEGORY_ID[def.type],
      title,
    };
  });

  // Instruction fields are edited as an ordered list but stored both ways: the
  // array feeds the details page, the joined text keeps legacy readers working.
  const redemptionSteps = toStepList(formData.redemptionSteps ?? formData.redemptionGuide);
  const setRedemptionSteps = (steps: string[]) =>
    setFormData((prev: any) => ({
      ...prev,
      redemptionSteps: steps,
      redemptionGuide: steps.filter(Boolean).join("\n"),
    }));

  const handleChange = (field: string, value: any) => {
    setFormData((prev: any) => ({ ...prev, [field]: value }));
  };

  const [titleSuggestions, setTitleSuggestions] = useState<any[]>([]);
  const [titleSearching, setTitleSearching] = useState(false);
  const [showTitleDropdown, setShowTitleDropdown] = useState(false);
  const titleSearchTimeoutRef = useRef<any>(null);
  const titleDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (titleDropdownRef.current && !titleDropdownRef.current.contains(e.target as Node)) {
        setShowTitleDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      if (titleSearchTimeoutRef.current) clearTimeout(titleSearchTimeoutRef.current);
    };
  }, []);

  const handleTitleInputChange = (val: string) => {
    handleChange("titleEn", val);
    handleChange("title", val);

    if (titleSearchTimeoutRef.current) {
      clearTimeout(titleSearchTimeoutRef.current);
    }

    const term = val.trim();
    if (term.length < 2) {
      setTitleSuggestions([]);
      setShowTitleDropdown(false);
      return;
    }

    setShowTitleDropdown(true);
    setTitleSearching(true);
    titleSearchTimeoutRef.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/game-catalog?mode=search&q=${encodeURIComponent(term)}&limit=8`,
        );
        const data = await res.json();
        setTitleSuggestions(data.items || []);
      } catch {
        setTitleSuggestions([]);
      } finally {
        setTitleSearching(false);
      }
    }, 220);
  };

  const handleSelectGameSuggestion = (item: any) => {
    const canonicalTitle = item.canonical_name || item.title || "";
    handleChange("titleEn", canonicalTitle);
    handleChange("title", canonicalTitle);
    handleChange("game_id", item.game_id);

    if (item.trade_value_iqd !== undefined && item.trade_value_iqd !== null) {
      handleChange("trade_value_iqd", Number(item.trade_value_iqd) || 0);
    }
    if (item.store_offer_bonus_iqd !== undefined && item.store_offer_bonus_iqd !== null) {
      handleChange("store_offer_bonus_iqd", Number(item.store_offer_bonus_iqd) || 0);
    }
    if (item.trade_enabled !== undefined) {
      handleChange("trade_enabled", Boolean(item.trade_enabled));
    }
    if (item.trade_value_locked !== undefined) {
      handleChange("trade_value_locked", Boolean(item.trade_value_locked));
    }

    setShowTitleDropdown(false);
    toast.success(`تم ربط اللعبة "${canonicalTitle}" واعتماد أسعار المقايضة الرسمية`);
  };

  const handleCanonicalUnlink = useCallback(() => {
    setFormData((prev: any) => ({ ...prev, game_id: "" }));
    toast.info("تم إلغاء الربط بالفهرس الرسمي");
  }, []);

  /** Persists trade pricing to the canonical catalog (shared across products). */
  const saveCanonicalPricing = async (data: any) => {
    if (!data.game_id) return;
    try {
      const res = await fetch("/api/game-catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_price",
          game_id: data.game_id,
          trade_value_iqd: Number(data.trade_value_iqd) || 0,
          store_offer_bonus_iqd: Number(data.store_offer_bonus_iqd) || 0,
          trade_value_locked: Boolean(data.trade_value_locked),
          trade_enabled: data.trade_enabled !== false,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success("تم تحديث سعر المقايضة في الفهرس الرسمي");
    } catch {
      toast.error("تعذر حفظ سعر المقايضة في الفهرس الرسمي");
    }
  };

  const handleCategorySwitch = (catId: string) => {
    const catObj = categories.find((c: any) => c.id === catId);
    const newType = resolveCategoryType(catId, catObj?.title, formData.kind);

    let defaultKind = "account";
    if (newType === "hardware") defaultKind = "hardware";
    if (newType === "amiibo") defaultKind = "collectible";
    if (newType === "accessory") defaultKind = "accessory";
    if (newType === "gift_card") defaultKind = "digital_code";
    if (newType === "used") defaultKind = "used";
    if (newType === "bundle") defaultKind = "bundle";

    setFormData((prev: any) => ({
      ...prev,
      category: catId,
      categoryId: catId,
      kind: defaultKind,
    }));
  };

  const handleBannerImageChange = (index: number, value: string) => {
    const updated = [...(formData.bannerImages || [""])];
    updated[index] = value;
    setFormData((prev: any) => ({ ...prev, bannerImages: updated }));
  };

  const addBannerImage = () => {
    setFormData((prev: any) => ({
      ...prev,
      bannerImages: [...(prev.bannerImages || [""]), ""],
    }));
  };

  const removeBannerImage = (index: number) => {
    const updated = formData.bannerImages.filter((_: any, i: number) => i !== index);
    setFormData((prev: any) => ({
      ...prev,
      bannerImages: updated.length > 0 ? updated : [""],
    }));
  };

  const toggleGenre = (genre: string) => {
    const current = formData.genres || [];
    const updated = current.includes(genre)
      ? current.filter((g: string) => g !== genre)
      : [...current, genre];
    handleChange("genres", updated);
  };

  /* Validation shown next to the field it is about, and on the save bar. */
  const [nameError, setNameError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isSaving) return;
    setSaveError(null);

    if (!formData.titleEn && !formData.title) {
      setActiveTab("basics");
      setNameError("اكتب اسم المنتج بالإنجليزية.");
      setSaveError("اكتب اسم المنتج قبل الحفظ.");
      toast.error("يرجى إدخال اسم المنتج باللغة الإنجليزية");
      window.setTimeout(() => nameInputRef.current?.focus(), 60);
      return;
    }

    /*
      Device performance does not block a save (owner's ruling, 2026-11-21).
      An incomplete table is marked on the «الأداء» tab instead.
    */

    setIsSaving(true);
    try {
      const cleanedData: Record<string, any> = buildProductSavePayload(formData, activeSchema);

      /*
        Measure the cover once, here, and store the crop with the record.

        This is the import-time half of the normalisation: with
        `cartridgeImageTrim` present, every visitor gets the tight framing from
        the server-rendered HTML and no browser ever decodes the file to work it
        out. Products saved before this existed still render correctly — the
        storefront falls back to a cached client-side measurement.

        Failure here is not failure to save. Artwork framing is a presentation
        detail; losing the product edit over it would be absurd.
      */
      try {
        for (const [field, trimField] of Object.entries(TRIM_FIELDS)) {
          const url = cleanedData[field];
          if (!isUsableImageUrl(url)) {
            delete cleanedData[trimField];
            continue;
          }
          const record = await measureTrim(cdnImage(url));
          if (record?.trim) cleanedData[trimField] = record.trim;
          else delete cleanedData[trimField];
        }
      } catch (err) {
        console.warn("[AdminProductEditor] cover normalisation skipped", err);
      }

      void saveCanonicalPricing(cleanedData);
      await onSave(cleanedData);
    } catch (err) {
      // onSave catches and toasts the specific server error
      console.error("[AdminProductEditor:handleSubmit]", err);
      setSaveError("تعذّر الحفظ. راجع الرسالة وحاول مرة أخرى.");
    } finally {
      setIsSaving(false);
    }
  };

  /*
    ── The editor's layout ────────────────────────────────────────────────

    A full screen of its own on a phone: a sticky header (back, the product's
    name, whether it is shown), the tabs under it, and the save bar at the
    bottom once something changed. What an admin opens a product for comes
    first — the name, the price and options, the pictures, whether it is
    shown — and the long reference data (the game page, performance, trade
    prices, the full template) after. On a desk the summary card stands
    beside every tab.
  */
  const isHardware = categoryType === "hardware";
  const hasMediaTab = !isHardware;

  const performanceIncomplete =
    isGameCategory &&
    validateGameDevicePerformance(formData, { allowUnstarted: true }).some(
      (issue) => issue.severity === "error",
    );

  const tabs: EditorTab[] = isGameCategory
    ? [
        { id: "basics", label: "الأساسيات" },
        { id: "pricing", label: "السعر والخيارات" },
        { id: "media", label: "الصور" },
        { id: "details", label: "صفحة اللعبة" },
        { id: "performance", label: "الأداء", attention: performanceIncomplete },
        { id: "trade", label: "المقايضة" },
        { id: "more", label: "إعدادات" },
      ]
    : [
        { id: "basics", label: "الأساسيات" },
        { id: "pricing", label: "السعر والخيارات" },
        ...(hasMediaTab ? [{ id: "media", label: "الصور" }] : []),
        { id: "details", label: "التفاصيل" },
        { id: "more", label: "إعدادات" },
      ];
  const [activeTab, setActiveTab] = useState<string>("basics");
  const currentTab = tabs.some((t) => t.id === activeTab) ? activeTab : "basics";
  const editorTopRef = useRef<HTMLDivElement | null>(null);
  const goToTab = useCallback(
    (id: string) => {
      setActiveTab(id === "media" && !hasMediaTab ? "details" : id);
      editorTopRef.current?.scrollIntoView({ block: "start" });
    },
    [hasMediaTab],
  );

  /*
    Unsaved changes. The snapshot is taken once, from the first render's form;
    anything the editor itself changes after that (a picture copied into our
    storage on open, say) is a real change and is shown as one.
  */
  const currentSnapshot = safeStringify(formData);
  const latestSnapshotRef = useRef(currentSnapshot);
  latestSnapshotRef.current = currentSnapshot;
  const latestFormRef = useRef(formData);
  latestFormRef.current = formData;
  /* The form object itself at the baseline, for «تجاهل» — never re-parsed from the snapshot. */
  const baselineFormRef = useRef<any>(null);
  const [baselineSnapshot, setBaselineSnapshot] = useState<string | null>(null);
  useEffect(() => {
    /*
      The options and performance editors tidy the stored record when they
      mount (fresh ids, normalised rows). That is not an edit, so the baseline
      is taken once they have settled.
    */
    const timer = window.setTimeout(() => {
      baselineFormRef.current = latestFormRef.current;
      setBaselineSnapshot(latestSnapshotRef.current);
    }, 300);
    return () => window.clearTimeout(timer);
  }, []);
  const isDirty = baselineSnapshot !== null && currentSnapshot !== baselineSnapshot;
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  useEffect(() => {
    if (!isDirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const { confirm, dialog: confirmDialog } = useConfirm();

  /** Leaves the editor; asks first when something is not saved. Resolves to whether it left. */
  const requestClose = useCallback(async () => {
    if (isDirtyRef.current) {
      const leave = await confirm({
        title: "الخروج بدون حفظ؟",
        description: "التغييرات التي لم تحفظها ستضيع.",
        confirmLabel: "خروج بدون حفظ",
      });
      if (!leave) return false;
    }
    onCancel?.();
    return true;
  }, [confirm, onCancel]);

  /*
    The phone's back button leaves the editor for the product list, not the
    admin. If the admin stays (unsaved changes, «تراجع»), the entry is put
    back once the question's own entry is gone.
  */
  const [backArmed, setBackArmed] = useState(true);
  useBackToClose(backArmed, () => {
    setBackArmed(false);
    void requestClose().then((left) => {
      if (!left) window.setTimeout(() => setBackArmed(true), 350);
    });
  });

  /*
    Full screen on a phone: the shell's top bar and bottom bar step aside
    (data-admin-fullscreen, see kit/admin.css), and the editor's own header and save
    bar take their place. A desk keeps the shell.
  */
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-admin-fullscreen");
    root.setAttribute("data-admin-fullscreen", "1");
    return () => {
      if (previous === null) root.removeAttribute("data-admin-fullscreen");
      else root.setAttribute("data-admin-fullscreen", previous);
    };
  }, []);

  const discardChanges = async () => {
    if (!baselineFormRef.current) return;
    const ok = await confirm({
      title: "تجاهل التغييرات؟",
      description: "يعود المنتج كما كان عند فتحه.",
      confirmLabel: "تجاهل التغييرات",
    });
    if (!ok) return;
    setFormData(baselineFormRef.current);
    setNameError(null);
    setSaveError(null);
    setCoverTextureError(null);
  };

  /* Ctrl/⌘+S saves, from any tab. */
  const submitRef = useRef<() => void>(() => {});
  submitRef.current = () => {
    void handleSubmit();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        submitRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openImport = () => (isGameCategory ? setShowImportModal(true) : setShowSchemaImport(true));

  const sectionPicker = (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="نوع المنتج">
      {sectionOptions.map(({ def, id, title }) => {
        const isSelected = categoryType === def.type;
        return (
          <button
            key={id}
            type="button"
            onClick={() => handleCategorySwitch(id)}
            aria-pressed={isSelected}
            className={cn(
              "flex min-h-12 items-center gap-2 rounded-lg border px-3 py-2 text-start text-[14px] font-semibold leading-tight transition-colors lg:min-h-11 lg:text-[13.5px]",
              isSelected
                ? "border-foreground bg-[var(--adm-selected)] text-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-[var(--adm-hover)] hover:text-foreground",
            )}
          >
            <def.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0">{title}</span>
          </button>
        );
      })}
    </div>
  );

  const price = Number(formData.price) || 0;
  const cost = Number(formData.cost) || 0;
  const originalPrice = Number(formData.originalPrice) || 0;
  const profit = price - cost;
  const discountPct =
    originalPrice > price && price > 0 ? Math.round((1 - price / originalPrice) * 100) : 0;
  const descriptionText = String(formData.descriptionEn || formData.description || "");
  const descriptionLength = descriptionText.trim().length;
  const isHidden = formData.isHidden === true;
  const productName = formData.titleEn || formData.title || "";

  const menuActions: MenuAction[] = [
    { label: "استيراد البيانات", icon: Download, onSelect: openImport },
    ...(product && formData.id
      ? [
          {
            label: "عرض في المتجر",
            icon: ExternalLink,
            onSelect: () =>
              window.open(`/product/${encodeURIComponent(formData.id)}`, "_blank", "noopener"),
          },
        ]
      : []),
  ];

  const idPrefix = "product-editor";

  return (
    <div ref={editorTopRef} className="mx-auto w-full max-w-[1280px] scroll-mt-0">
      {/* ── Header: back, which product, is it shown — then the tabs ─────── */}
      <div className="sticky top-0 z-30 -mx-4 -mt-4 mb-4 border-b border-border bg-background px-4 pt-[env(safe-area-inset-top)] lg:-mx-8 lg:-mt-6 lg:mb-6 lg:px-8">
        <div className="flex h-14 items-center gap-1.5 lg:h-16 lg:gap-2">
          <IconButton
            icon={ArrowRight}
            label="رجوع إلى المنتجات"
            onClick={() => void requestClose()}
            className="-ms-2"
          />
          <div className="min-w-0 flex-1">
            {/* dir=auto so a long English name loses its end, not its start; right-aligned to sit on the RTL header's start edge. */}
            <h1
              dir="auto"
              className="truncate text-right text-[16px] font-extrabold leading-tight text-foreground lg:text-[19px]"
            >
              {productName || (product ? "منتج بدون اسم" : "منتج جديد")}
            </h1>
            <p className="truncate text-[12.5px] leading-snug text-muted-foreground">
              {product ? "تعديل" : "إضافة"} · {activeCategoryDef.labelAr}
            </p>
          </div>
          {isDirty ? (
            <StatusBadge tone="warning" className="max-lg:hidden">
              غير محفوظ
            </StatusBadge>
          ) : null}
          <button
            type="button"
            onClick={() => {
              goToTab("basics");
              window.setTimeout(
                () =>
                  document
                    .getElementById("product-editor-visibility")
                    ?.scrollIntoView({ block: "center" }),
                60,
              );
            }}
            className="shrink-0 rounded-full lg:hidden"
            aria-label={isHidden ? "مخفي عن الزبائن — الظهور" : "ظاهر للزبائن — الظهور"}
          >
            <StatusBadge tone={isHidden ? "neutral" : "success"} dot>
              {isHidden ? "مخفي" : "ظاهر"}
            </StatusBadge>
          </button>
          <StatusBadge tone={isHidden ? "neutral" : "success"} dot className="max-lg:hidden">
            {isHidden ? "مخفي" : "ظاهر"}
          </StatusBadge>
          <OverflowMenu actions={menuActions} label="خيارات المنتج" />
        </div>
        <EditorTabs
          tabs={tabs}
          value={currentTab}
          onChange={goToTab}
          idPrefix={idPrefix}
          className="-mx-4 px-2 lg:mx-0 lg:px-0"
        />
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]"
        noValidate
      >
        <div className="min-w-0">
          {/* ══ الأساسيات ══════════════════════════════════════════════ */}
          <TabPanel idPrefix={idPrefix} id="basics" active={currentTab === "basics"}>
            {!product ? (
              <Panel title="نوع المنتج" description="اختر القسم أولاً — تتغير الحقول حسبه.">
                {sectionPicker}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <p className="min-w-0 flex-1 text-[13.5px] text-muted-foreground">
                    {isGameCategory
                      ? "عندك اللعبة في متجر نينتندو أو قالب جاهز؟ املأ الحقول منه."
                      : "عندك ملف القسم جاهزاً؟ املأ الحقول منه."}
                  </p>
                  <Button variant="secondary" icon={Download} onClick={openImport}>
                    استيراد البيانات
                  </Button>
                </div>
              </Panel>
            ) : null}

            <Panel title="الاسم والوصف">
              <div className="space-y-4">
                <div className="relative" ref={titleDropdownRef}>
                  <Field
                    label="الاسم بالإنجليزية"
                    required
                    error={nameError}
                    hint={
                      isGameCategory
                        ? "كما في متجر نينتندو. تظهر اقتراحات من الفهرس لربطها."
                        : undefined
                    }
                  >
                    <div className="relative" dir="ltr">
                      <TextInput
                        ref={nameInputRef}
                        dir="ltr"
                        autoComplete="off"
                        className="pr-11 text-[16px] font-bold"
                        value={formData.titleEn || formData.title || ""}
                        onChange={(e) => {
                          if (nameError) setNameError(null);
                          handleTitleInputChange(e.target.value);
                        }}
                        onFocus={() => {
                          if (titleSuggestions.length > 0) setShowTitleDropdown(true);
                        }}
                        placeholder={
                          categoryType === "hardware"
                            ? "Nintendo Switch - OLED Model White Set"
                            : categoryType === "amiibo"
                              ? "amiibo Link (Tears of the Kingdom)"
                              : categoryType === "accessory"
                                ? "SanDisk 256GB microSDXC-Card for Nintendo Switch"
                                : categoryType === "gift_card"
                                  ? "Nintendo eShop $50 Gift Card [Digital Code]"
                                  : categoryType === "used"
                                    ? "Super Mario Odyssey (Pre-owned Game Cartridge)"
                                    : categoryType === "bundle"
                                      ? "Ultimate Zelda & Mario 4-in-1 Account Bundle"
                                      : "The Legend of Zelda: Tears of the Kingdom"
                        }
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-0 grid w-11 place-items-center text-muted-foreground">
                        {titleSearching ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Search className="h-4 w-4" aria-hidden="true" />
                        )}
                      </span>
                    {showTitleDropdown && (titleSuggestions.length > 0 || titleSearching) && (
                      <div
                          dir="rtl"
                          className="absolute inset-x-0 top-full z-40 mt-1 max-h-80 overflow-y-auto rounded-xl border border-border bg-popover text-popover-foreground shadow-[var(--adm-float)]">
                        <div className="flex items-center justify-between gap-2 border-b border-border ps-3 pe-1 text-[12.5px] font-bold text-muted-foreground">
                          <span>من فهرس ألعاب نينتندو ({titleSuggestions.length})</span>
                          <IconButton
                            icon={X}
                            label="إغلاق الاقتراحات"
                            onClick={() => setShowTitleDropdown(false)}
                          />
                        </div>
                        {titleSuggestions.map((item) => (
                          <button
                            key={item.game_id || item.title}
                            type="button"
                            onClick={() => handleSelectGameSuggestion(item)}
                            className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-border px-3 py-2 text-start last:border-0 hover:bg-[var(--adm-hover)]"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-[14px] font-bold text-foreground" dir="auto">
                                {item.canonical_name || item.title}
                              </span>
                              <span className="mt-0.5 flex items-center gap-2 text-[12px] text-muted-foreground">
                                {item.switch_version ? <span>{item.switch_version}</span> : null}
                                <span dir="ltr" className="truncate">
                                  {item.game_id}
                                </span>
                              </span>
                            </span>
                            <span className="shrink-0 text-end text-[12.5px] font-semibold text-muted-foreground">
                              مقايضة {fmtIqd(item.trade_value_iqd || 0)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    </div>
                  </Field>

                  {formData.game_id ? (
                    <div className="mt-2 flex min-h-11 items-center justify-between gap-2 rounded-lg bg-[var(--adm-success-tint)] ps-3 text-[13px]">
                      <span className="flex min-w-0 items-center gap-1.5 font-bold text-[var(--adm-success-ink)]">
                        <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="shrink-0">مرتبط بالفهرس</span>
                        <span className="truncate font-normal opacity-80" dir="ltr">
                          {formData.game_id}
                        </span>
                      </span>
                      <Button variant="ghost" size="sm" onClick={handleCanonicalUnlink}>
                        إلغاء الربط
                      </Button>
                    </div>
                  ) : null}
                </div>

                {isGameCategory ? (
                  <Field label="الجهاز">
                    <div className="grid grid-cols-3 gap-2" role="group" aria-label="الجهاز">
                      {[
                        { value: "switch1", label: "Switch 1" },
                        { value: "switch2", label: "Switch 2" },
                        { value: "both", label: "الجهازين" },
                      ].map((o) => (
                        <Chip
                          key={o.value}
                          pressed={((formData.platform as string) || "switch1") === o.value}
                          onClick={() => handleChange("platform", o.value)}
                          className="justify-center rounded-lg"
                        >
                          {o.label}
                        </Chip>
                      ))}
                    </div>
                  </Field>
                ) : null}

                <Field
                  label="الوصف"
                  hint={
                    <span
                      className={cn(
                        descriptionLength < 40 && "font-semibold text-[var(--adm-warning-ink)]",
                      )}
                    >
                      {descriptionLength} حرف
                      {descriptionLength < 40 ? " · يلزم 40 على الأقل للنشر" : ""}
                    </span>
                  }
                >
                  <TextArea
                    rows={6}
                    dir="auto"
                    value={descriptionText}
                    onChange={(e) => {
                      handleChange("descriptionEn", e.target.value);
                      handleChange("description", e.target.value);
                    }}
                    placeholder="ما هي اللعبة، لمن تناسب، وما الذي يميّزها…"
                  />
                </Field>

                <Field
                  label="الرابط المختصر"
                  hint="يظهر في رابط الصفحة بعد /product/. حروف إنجليزية صغيرة وشرطات؛ اتركه فارغاً ليُنشأ من الاسم."
                >
                  <TextInput
                    dir="ltr"
                    autoComplete="off"
                    className="font-mono text-[14px]"
                    value={formData.slug || ""}
                    onChange={(e) => handleChange("slug", e.target.value)}
                    placeholder="the-legend-of-zelda"
                  />
                </Field>
              </div>
            </Panel>

            {/* The visibility switch: on a desk it is in the side card. */}
            <div id="product-editor-visibility" className="scroll-mt-32 lg:hidden">
              <VisibilityCard form={formData} onChange={handleChange} onGoTo={goToTab} />
            </div>
          </TabPanel>

          {/* ══ السعر والخيارات ════════════════════════════════════════ */}
          <TabPanel idPrefix={idPrefix} id="pricing" active={currentTab === "pricing"}>
            <Panel
              title="السعر"
              actions={
                <span className="text-[12.5px] text-muted-foreground" dir="ltr">
                  1 USD = {usdIqdRate.toLocaleString("en-US")} IQD
                </span>
              }
            >
              <div className="space-y-4">
                <Field
                  label="سعر البيع"
                  required
                  error={
                    price > 0 && cost > 0 && profit <= 0
                      ? "لا يغطي التكلفة — لن يُقبل نشر المنتج بهذا السعر."
                      : undefined
                  }
                  hint={price > 0 ? `≈ $${convertFromIQD(price, "USD").toFixed(2)}` : undefined}
                >
                  <MoneyInput
                    value={formData.price}
                    onChange={(v) => handleChange("price", v)}
                    placeholder="25,000"
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label="قبل الخصم"
                    hint={
                      originalPrice > 0 && originalPrice <= price ? (
                        <span className="font-semibold text-[var(--adm-warning-ink)]">
                          ليس أعلى من سعر البيع، فلن يظهر مشطوباً.
                        </span>
                      ) : (
                        "يظهر مشطوباً إن كان أعلى."
                      )
                    }
                  >
                    <MoneyInput
                      value={formData.originalPrice}
                      onChange={(v) => handleChange("originalPrice", v)}
                      placeholder="—"
                    />
                  </Field>
                  <Field label="التكلفة" hint="لا يراها الزبون.">
                    <MoneyInput
                      value={formData.cost}
                      onChange={(v) => handleChange("cost", v)}
                      placeholder="—"
                    />
                  </Field>
                </div>
                <Facts
                  items={[
                    {
                      label: "الربح",
                      value: price > 0 && cost > 0 ? fmtIqd(profit) : "—",
                      tone: price > 0 && cost > 0 ? (profit > 0 ? "good" : "bad") : undefined,
                    },
                    {
                      label: "الهامش",
                      value: price > 0 && cost > 0 ? `${Math.round((profit / price) * 100)}%` : "—",
                    },
                    { label: "الخصم الظاهر", value: discountPct > 0 ? `${discountPct}%` : "لا يوجد" },
                  ]}
                />
              </div>
            </Panel>

            <Panel title="المخزون">
              <div className="space-y-4">
                <Field label="مخزون غير محدود" inline hint="للحسابات الرقمية التي لا تنفد.">
                  <Switch
                    checked={formData.isInfiniteStock === true}
                    onChange={(v) => handleChange("isInfiniteStock", v)}
                  />
                </Field>
                <Field label="الكمية المتوفرة">
                  <TextInput
                    type="number"
                    min={0}
                    inputMode="numeric"
                    dir="ltr"
                    disabled={formData.isInfiniteStock}
                    className="block max-w-[12rem] font-bold tabular-nums"
                    value={
                      formData.isInfiniteStock
                        ? ""
                        : formData.stock === undefined || formData.stock === null
                          ? ""
                          : formData.stock
                    }
                    onChange={(e) =>
                      handleChange(
                        "stock",
                        e.target.value === "" ? 0 : parseInt(e.target.value) || 0,
                      )
                    }
                    placeholder={formData.isInfiniteStock ? "∞" : "0"}
                  />
                </Field>
              </div>
            </Panel>

            {/* Options & Variants: how a customer chooses (offline/online account, colour…). */}
            <ProductOptionsEditor
              options={formData.options || []}
              onOptionsChange={(newOptions) => handleChange("options", newOptions)}
              types={formData.types || []}
              onTypesChange={(newTypes) => handleChange("types", newTypes)}
              basePrice={Number(formData.price) || 0}
              baseCost={Number(formData.cost) || 0}
            />

            {/* Occasion deal: follow the campaigns, sit them out, or carry its own. */}
            <ProductOccasionDeal
              product={formData}
              onChange={(value) => handleChange("occasionDeal", value)}
            />
          </TabPanel>

          {/* ══ الصور ══════════════════════════════════════════════════ */}
          {hasMediaTab ? (
            <TabPanel idPrefix={idPrefix} id="media" active={currentTab === "media"}>
              {isGameCategory ? (
                <>
                  <Panel
                    title="صور اللعبة"
                    description="ارفع من جهازك أو الصق رابطاً — تُنسخ الصورة إلى تخزين المتجر تلقائياً."
                  >
                    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                      {/*
                        The canonical front cover (`cartridgeImage`): a clean
                        rectangular front box cover. Every Nintendo surface reads it
                        through `resolveNintendoImage` — see src/lib/nintendoImages.ts.
                      */}
                      <ImageUploadField
                        productId={formData.id}
                        imageType="front"
                        label="غلاف العلبة (الصورة الأساسية)"
                        value={formData.cartridgeImage || ""}
                        onChange={(url) => handleChange("cartridgeImage", url)}
                        aspect="cartridge"
                        folder="cartridges"
                        helperText="علبة أمامية عمودية. تظهر في الرئيسية والسلة وصفحة اللعبة. تُقصّ الهوامش البيضاء تلقائياً."
                      />
                      {/* Square artwork for compact cards only — never a cover substitute. */}
                      <ImageUploadField
                        productId={formData.id}
                        imageType="square"
                        label="صورة مربعة للبطاقات"
                        value={formData.nintendoCardImage || ""}
                        onChange={(url) => handleChange("nintendoCardImage", url)}
                        aspect="square"
                        folder="cards"
                        warnIfNotSquare
                        helperText="تُستخدم في بطاقات الألعاب المربعة فقط."
                      />
                      <ImageUploadField
                        productId={formData.id}
                        imageType="cover"
                        label="صورة صفحة التفاصيل"
                        value={formData.coverImage || ""}
                        onChange={(url) => handleChange("coverImage", url)}
                        aspect="square"
                        folder="covers"
                        helperText="الغلاف الذي يظهر أعلى صفحة اللعبة."
                      />
                      {/*
                        The full printable case wrap — Back + Spine + Front in one
                        image — for the 3D sleeve. Stored whole, never cropped.
                        See src/lib/coverTexture.ts.
                      */}
                      <ImageUploadField
                        productId={formData.id}
                        imageType="3d-texture"
                        label="غلاف كامل للمجسم ثلاثي الأبعاد"
                        value={formData.coverHiResImage || ""}
                        onChange={(url) => {
                          setCoverTextureError(null);
                          handleChange("coverHiResImage", url);
                        }}
                        aspect="cartridge"
                        folder="cartridges"
                        helperText={`اختيارية. ${COVER_TEXTURE_HELPER}`}
                        error={coverTextureError ? COVER_TEXTURE_FETCH_FAILED : undefined}
                        errorDetail={coverTextureError?.url}
                      />
                    </div>
                  </Panel>

                  <Panel
                    title="البنرات"
                    description="صور عريضة أعلى صفحة اللعبة وفي المعرض."
                    actions={
                      <Button variant="secondary" size="sm" icon={Plus} onClick={addBannerImage}>
                        إضافة بنر
                      </Button>
                    }
                  >
                    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                      {(formData.bannerImages || [""]).map((banner: string, idx: number) => (
                        <div key={idx} className="min-w-0">
                          <ImageUploadField
                            productId={formData.id}
                            imageType={"banner-" + idx}
                            label={`بنر ${idx + 1}`}
                            value={banner}
                            onChange={(url) => handleBannerImageChange(idx, url)}
                            aspect="banner"
                            folder="banners"
                            headerAction={
                              formData.bannerImages.length > 1 ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  icon={Trash2}
                                  onClick={() => removeBannerImage(idx)}
                                  className="text-[var(--adm-danger-ink)]"
                                >
                                  حذف الخانة
                                </Button>
                              ) : undefined
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </Panel>
                </>
              ) : (
                <Panel
                  title="الصور"
                  description="ارفع من جهازك أو الصق رابطاً — تُنسخ الصورة إلى تخزين المتجر تلقائياً."
                >
                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                    {categoryType === "amiibo" && (
                      <>
                        <ImageUploadField
                          productId={formData.id}
                          imageType="amiibo-main"
                          label="صورة المجسم الأساسية"
                          value={formData.coverImage || ""}
                          onChange={(url) => handleChange("coverImage", url)}
                          aspect="square"
                          folder="amiibo"
                          helperText="صورة المجسم بدقة عالية."
                        />
                        <ImageUploadField
                          productId={formData.id}
                          imageType="amiibo-box"
                          label="صورة العلبة أو المكافأة داخل اللعبة"
                          value={formData.cartridgeImage || ""}
                          onChange={(url) => handleChange("cartridgeImage", url)}
                          aspect="square"
                          folder="amiibo"
                          helperText="كرتون المجسم أو معاينة المكافأة."
                        />
                      </>
                    )}
                    {categoryType === "accessory" && (
                      <>
                        <ImageUploadField
                          productId={formData.id}
                          imageType="accessory-main"
                          label="الصورة الأساسية"
                          value={formData.coverImage || ""}
                          onChange={(url) => handleChange("coverImage", url)}
                          aspect="square"
                          folder="accessories"
                          helperText="تظهر في البطاقة وأعلى صفحة المنتج."
                        />
                        <ImageUploadField
                          productId={formData.id}
                          imageType="accessory-fitted"
                          label="صورة من زاوية أخرى أو أثناء الاستخدام"
                          value={formData.cartridgeImage || ""}
                          onChange={(url) => handleChange("cartridgeImage", url)}
                          aspect="square"
                          folder="accessories"
                          helperText="الإكسسوار مركّباً أو من زاوية ثانية."
                        />
                      </>
                    )}
                    {categoryType === "gift_card" && (
                      <>
                        <ImageUploadField
                          productId={formData.id}
                          imageType="giftcard-main"
                          label="صورة البطاقة"
                          value={
                            formData.coverImage || formData.cardArtwork || formData.mainImage || ""
                          }
                          /*
                            Both names, because this one control owns both roles.

                            A card's artwork is its detail cover *and* its hero image,
                            and the two systems that render it read different keys:
                            `nintendoImages` resolves `detail-cover` from `coverImage`,
                            while `productGalleryImages` — which builds the product
                            page's gallery — leads with `mainImage` and never looks at
                            `coverImage` at all.

                            Writing both keeps one control honest about the two keys it
                            reads. The alternative — teaching the gallery to lead with
                            `coverImage` — moves the lead image on some thirty games
                            that have a cover and no `mainImage`, which is a change
                            nobody asked for.
                          */
                          onChange={(url) => {
                            handleChange("coverImage", url);
                            handleChange("mainImage", url);
                          }}
                          aspect="square"
                          folder="giftcards"
                          helperText="صورة البطاقة وقيمتها."
                        />
                        {/*
                          A wide region banner, which is not a front box cover — it used
                          to be written into `cartridgeImage` and so appeared wherever a
                          cover was expected. It has its own key now; the read still
                          falls back to the old column so existing gift cards keep
                          rendering.
                        */}
                        <ImageUploadField
                          productId={formData.id}
                          imageType="giftcard-banner"
                          label="بنر الريجون"
                          value={
                            formData.regionBanner ||
                            formData.bannerImage ||
                            formData.cartridgeImage ||
                            ""
                          }
                          onChange={(url) => handleChange("regionBanner", url)}
                          aspect="banner"
                          folder="giftcards"
                          helperText="علم الدولة أو الريجون الذي تعمل فيه البطاقة."
                        />
                      </>
                    )}
                    {categoryType === "used" && (
                      <>
                        <ImageUploadField
                          productId={formData.id}
                          imageType="used-front"
                          label="صورة حقيقية من الأمام"
                          value={formData.coverImage || ""}
                          onChange={(url) => handleChange("coverImage", url)}
                          aspect="square"
                          folder="used"
                          helperText="صورة حقيقية تبيّن نظافة القطعة وواجهتها."
                        />
                        <ImageUploadField
                          productId={formData.id}
                          imageType="used-back"
                          label="صورة حقيقية للعلبة أو الخلف"
                          value={formData.cartridgeImage || ""}
                          onChange={(url) => handleChange("cartridgeImage", url)}
                          aspect="square"
                          folder="used"
                          helperText="العلبة أو ظهر الشريط أو السيريال."
                        />
                      </>
                    )}
                    {categoryType === "bundle" && (
                      <>
                        <ImageUploadField
                          productId={formData.id}
                          imageType="bundle-main"
                          label="بنر البندل الرئيسي"
                          value={formData.coverImage || ""}
                          onChange={(url) => handleChange("coverImage", url)}
                          aspect="banner"
                          folder="bundles"
                          helperText="بنر عريض يعرض الحزمة وألعابها."
                        />
                        <ImageUploadField
                          productId={formData.id}
                          imageType="bundle-thumb"
                          label="الصورة المصغرة"
                          value={formData.cartridgeImage || ""}
                          onChange={(url) => handleChange("cartridgeImage", url)}
                          aspect="square"
                          folder="bundles"
                          helperText="الصورة المربعة في البطاقات."
                        />
                      </>
                    )}
                  </div>
                </Panel>
              )}
            </TabPanel>
          ) : null}

          {/* ══ صفحة اللعبة / التفاصيل ═════════════════════════════════ */}
          <TabPanel idPrefix={idPrefix} id="details" active={currentTab === "details"}>
            {isGameCategory ? (
              <>
                <Panel title="معلومات اللعبة">
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      <Field label="تاريخ الإصدار" hint="يُرتَّب «الأحدث» حسبه.">
                        <TextInput
                          type="date"
                          dir="ltr"
                          value={formData.releaseDate || ""}
                          onChange={(e) => handleChange("releaseDate", e.target.value)}
                        />
                      </Field>
                      <Field label="التصنيف العمري">
                        <SelectInput
                          value={formData.ageRating || ""}
                          onChange={(e) => handleChange("ageRating", e.target.value)}
                        >
                          <option value="">غير محدد</option>
                          {AGE_RATINGS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                          {formData.ageRating && !AGE_RATINGS.includes(formData.ageRating) ? (
                            <option value={formData.ageRating}>{formData.ageRating}</option>
                          ) : null}
                        </SelectInput>
                      </Field>
                      <Field label="تقييم Metacritic" hint="من 0 إلى 100.">
                        <TextInput
                          type="number"
                          min="0"
                          max="100"
                          inputMode="numeric"
                          dir="ltr"
                          value={formData.metacriticRating || ""}
                          onChange={(e) => handleChange("metacriticRating", e.target.value)}
                          placeholder="—"
                        />
                      </Field>
                      <Field label="حجم اللعبة">
                        <TextInput
                          dir="ltr"
                          value={formData.size || ""}
                          onChange={(e) => handleChange("size", e.target.value)}
                          placeholder="18.2 GB"
                        />
                      </Field>
                      <Field label="عدد اللاعبين">
                        <TextInput
                          dir="auto"
                          value={formData.numberOfPlayers || ""}
                          onChange={(e) => handleChange("numberOfPlayers", e.target.value)}
                          placeholder="1-4"
                        />
                      </Field>
                      <Field label="فيديو التريلر (يوتيوب)">
                        <TextInput
                          type="url"
                          dir="ltr"
                          value={formData.youtubeTrailer || ""}
                          onChange={(e) => handleChange("youtubeTrailer", e.target.value)}
                          placeholder="https://www.youtube.com/watch?v=…"
                        />
                      </Field>
                      <Field label="اللغات المدعومة" className="sm:col-span-2 xl:col-span-3">
                        <TextInput
                          dir="ltr"
                          value={formData.supportedLanguages || ""}
                          onChange={(e) => handleChange("supportedLanguages", e.target.value)}
                          placeholder="English, Japanese, French, …"
                        />
                      </Field>
                    </div>

                    <fieldset>
                      <legend className="text-[14px] font-bold text-foreground">نوع اللعبة</legend>
                      <p className="mt-0.5 text-[12.5px] text-muted-foreground">اختر واحداً أو أكثر.</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {[
                          ...GAME_GENRES,
                          ...(formData.genres || []).filter(
                            (g: string) => !GAME_GENRES.includes(g),
                          ),
                        ].map((genre: string) => (
                          <Chip
                            key={genre}
                            pressed={(formData.genres || []).includes(genre)}
                            onClick={() => toggleGenre(genre)}
                          >
                            {genre}
                          </Chip>
                        ))}
                      </div>
                    </fieldset>
                  </div>
                </Panel>

                <HubFields
                  formData={formData}
                  onChange={handleChange}
                  omitKeys={["ageRating", "metacriticRating"]}
                  omitGroups={["prices"]}
                />
              </>
            ) : (
              <>
                {categoryType === "amiibo" && (
                  <Panel title="بيانات المجسم">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      <Field label="اسم الشخصية">
                        <TextInput
                          dir="auto"
                          value={formData.characterName || ""}
                          onChange={(e) => handleChange("characterName", e.target.value)}
                          placeholder="Link / Mario / Zelda / Samus"
                        />
                      </Field>
                      <Field label="السلسلة">
                        <TextInput
                          dir="auto"
                          value={formData.amiiboSeries || ""}
                          onChange={(e) => handleChange("amiiboSeries", e.target.value)}
                          placeholder="Super Smash Bros. / The Legend of Zelda"
                        />
                      </Field>
                      <Field label="نوع المنتج">
                        <SelectInput
                          value={formData.figureType || "figure"}
                          onChange={(e) => handleChange("figureType", e.target.value)}
                        >
                          <option value="figure">مجسم (Figure)</option>
                          <option value="card">بطاقة amiibo</option>
                          <option value="yarn">مجسم صوفي (Yarn)</option>
                          <option value="band">سوار (Power-Up Band)</option>
                        </SelectInput>
                      </Field>
                      <Field label="حالة التغليف">
                        <SelectInput
                          value={formData.boxCondition || "mib"}
                          onChange={(e) => handleChange("boxCondition", e.target.value)}
                        >
                          <option value="mib">جديد بالكرتون (MIB)</option>
                          <option value="loose">مفتوح بلا كرتون (Loose)</option>
                        </SelectInput>
                      </Field>
                      <Field label="موجة الإصدار">
                        <TextInput
                          dir="auto"
                          value={formData.releaseWave || ""}
                          onChange={(e) => handleChange("releaseWave", e.target.value)}
                          placeholder="Wave 1 / 2024 Restock"
                        />
                      </Field>
                      <Field label="الندرة">
                        <SelectInput
                          value={formData.rarity || "standard"}
                          onChange={(e) => handleChange("rarity", e.target.value)}
                        >
                          <option value="standard">عادي</option>
                          <option value="rare">نادر</option>
                          <option value="limited">إصدار محدود</option>
                        </SelectInput>
                      </Field>
                      <Field label="المكافآت داخل الألعاب" className="sm:col-span-2">
                        <TextInput
                          dir="auto"
                          value={formData.inGameUnlock || ""}
                          onChange={(e) => handleChange("inGameUnlock", e.target.value)}
                          placeholder="ملابس وأسلحة حصرية، شخصية تدريب…"
                        />
                      </Field>
                      <Field label="الألعاب المتوافقة">
                        <TextInput
                          dir="auto"
                          value={formData.compatibleGames || ""}
                          onChange={(e) => handleChange("compatibleGames", e.target.value)}
                          placeholder="Smash Ultimate, Mario Kart 8"
                        />
                      </Field>
                    </div>
                  </Panel>
                )}

                {categoryType === "accessory" && (
                  <Panel title="مواصفات الإكسسوار">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      <Field label="نوع الإكسسوار">
                        <TextInput
                          dir="auto"
                          value={formData.accessoryType || ""}
                          onChange={(e) => handleChange("accessoryType", e.target.value)}
                          placeholder="حقيبة حماية / قاعدة شحن / بطاقة ذاكرة"
                        />
                      </Field>
                      <Field label="الأجهزة المتوافقة">
                        <TextInput
                          dir="auto"
                          value={formData.compatibleDevices || ""}
                          onChange={(e) => handleChange("compatibleDevices", e.target.value)}
                          placeholder="Switch OLED / Switch Lite / Switch 2"
                        />
                      </Field>
                      <Field label="الماركة">
                        <TextInput
                          dir="auto"
                          value={formData.brand || ""}
                          onChange={(e) => handleChange("brand", e.target.value)}
                          placeholder="Nintendo Official / 8BitDo / HORI"
                        />
                      </Field>
                      <Field label="مادة الصنع">
                        <TextInput
                          dir="auto"
                          value={formData.material || ""}
                          onChange={(e) => handleChange("material", e.target.value)}
                          placeholder="EVA Shell / 9H Tempered Glass"
                        />
                      </Field>
                      <Field label="الألوان المتوفرة">
                        <TextInput
                          dir="auto"
                          value={formData.availableColors || ""}
                          onChange={(e) => handleChange("availableColors", e.target.value)}
                          placeholder="Black, White, Neon"
                        />
                      </Field>
                      <Field label="المزايا البارزة">
                        <TextInput
                          dir="auto"
                          value={formData.keyFeatures || ""}
                          onChange={(e) => handleChange("keyFeatures", e.target.value)}
                          placeholder="مقاوم للصدمات، يتسع لـ 10 أشرطة"
                        />
                      </Field>
                    </div>
                  </Panel>
                )}

                {categoryType === "gift_card" && (
                  <Panel title="البطاقة والتفعيل">
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        <Field label="القيمة">
                          <TextInput
                            dir="auto"
                            className="font-bold"
                            value={formData.cardValue || ""}
                            onChange={(e) => handleChange("cardValue", e.target.value)}
                            placeholder="$10 / $20 / 12 Months NSO"
                          />
                        </Field>
                        <Field label="ريجون المتجر">
                          <SelectInput
                            value={formData.region || "US"}
                            onChange={(e) => handleChange("region", e.target.value)}
                          >
                            <option value="US">الأمريكي (US)</option>
                            <option value="UK">البريطاني (UK)</option>
                            <option value="JP">الياباني (JP)</option>
                            <option value="EU">الأوروبي (EU)</option>
                            <option value="Global">عالمي (Global)</option>
                          </SelectInput>
                        </Field>
                        <Field label="نوع الخدمة">
                          <SelectInput
                            value={formData.cardType || "eshop"}
                            onChange={(e) => handleChange("cardType", e.target.value)}
                          >
                            <option value="eshop">رصيد eShop</option>
                            <option value="nso_individual">Switch Online فردي</option>
                            <option value="nso_family">Switch Online عائلي</option>
                            <option value="nso_expansion">Expansion Pack</option>
                          </SelectInput>
                        </Field>
                        <Field label="طريقة التسليم">
                          <SelectInput
                            value={formData.deliveryMethod || "instant_code"}
                            onChange={(e) => handleChange("deliveryMethod", e.target.value)}
                          >
                            <option value="instant_code">كود رقمي فوري</option>
                            <option value="direct_recharge">شحن مباشر في الحساب</option>
                          </SelectInput>
                        </Field>
                        <Field label="الصلاحية">
                          <TextInput
                            dir="auto"
                            value={formData.validity || "no_expiry"}
                            onChange={(e) => handleChange("validity", e.target.value)}
                            placeholder="لا تنتهي الصلاحية"
                          />
                        </Field>
                      </div>
                      <fieldset>
                        <legend className="text-[14px] font-bold text-foreground">
                          خطوات التفعيل للزبون
                        </legend>
                        <div className="mt-2">
                          <StepsEditor
                            steps={redemptionSteps}
                            onChange={setRedemptionSteps}
                            placeholder="مثال: افتح متجر Nintendo eShop"
                          />
                        </div>
                      </fieldset>
                    </div>
                  </Panel>
                )}

                {categoryType === "used" && (
                  <Panel title="حالة القطعة">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      <Field label="نوع القطعة">
                        <SelectInput
                          value={formData.usedType || "cartridge"}
                          onChange={(e) => handleChange("usedType", e.target.value)}
                        >
                          <option value="cartridge">شريط لعبة</option>
                          <option value="console">جهاز سويتش</option>
                          <option value="controller">يد تحكم</option>
                          <option value="dock_accessory">دوك أو ملحق</option>
                        </SelectInput>
                      </Field>
                      <Field label="درجة الحالة">
                        <SelectInput
                          value={formData.conditionGrade || "like_new"}
                          onChange={(e) => handleChange("conditionGrade", e.target.value)}
                        >
                          <option value="like_new">10/10 كالجديد</option>
                          <option value="excellent">9/10 ممتاز</option>
                          <option value="very_good">8/10 جيد جداً</option>
                          <option value="acceptable">7/10 مقبول</option>
                        </SelectInput>
                      </Field>
                      <Field label="العلبة والملحقات">
                        <SelectInput
                          value={formData.packaging || "cib"}
                          onChange={(e) => handleChange("packaging", e.target.value)}
                        >
                          <option value="cib">كامل مع العلبة الأصلية</option>
                          <option value="cartridge_only">الشريط فقط</option>
                          <option value="generic_case">علبة بديلة</option>
                        </SelectInput>
                      </Field>
                      <Field label="الفحص والضمان">
                        <TextInput
                          dir="auto"
                          value={formData.guaranteeStatus || ""}
                          onChange={(e) => handleChange("guaranteeStatus", e.target.value)}
                          placeholder="مفحوص 100% مع ضمان استبدال 30 يوم"
                        />
                      </Field>
                      <Field label="ملاحظات الفحص" className="sm:col-span-2">
                        <TextInput
                          dir="auto"
                          value={formData.conditionNotes || ""}
                          onChange={(e) => handleChange("conditionNotes", e.target.value)}
                          placeholder="منافذ نظيفة، بطارية مفحوصة، لا انجراف في الأنالوج"
                        />
                      </Field>
                    </div>
                  </Panel>
                )}

                {categoryType === "bundle" && (
                  <Panel title="الحزمة">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <Field label="نوع الحساب">
                        <SelectInput
                          value={formData.accountType || "primary"}
                          onChange={(e) => handleChange("accountType", e.target.value)}
                        >
                          <option value="primary">حساب رئيسي</option>
                          <option value="secondary">حساب فرعي</option>
                          <option value="offline">حساب أوفلاين</option>
                          <option value="full_access">وصول كامل مع الإيميل</option>
                        </SelectInput>
                      </Field>
                      <Field label="شارة التوفير">
                        <TextInput
                          dir="auto"
                          value={formData.badge || ""}
                          onChange={(e) => handleChange("badge", e.target.value)}
                          placeholder="وفر 40% / أفضل قيمة"
                        />
                      </Field>
                      <Field label="الألعاب المشمولة" className="sm:col-span-2">
                        <TextInput
                          dir="auto"
                          value={formData.bundleGamesSummary || ""}
                          onChange={(e) => handleChange("bundleGamesSummary", e.target.value)}
                          placeholder="Mario Odyssey + Zelda BOTW + Mario Kart 8"
                        />
                      </Field>
                    </div>
                  </Panel>
                )}

                {isHardware ? (
                  <HardwareAdminEditor value={formData} onChange={setFormData} />
                ) : activeSchema ? (
                  /*
                    Every non-game section gets the full schema as a collapsible
                    form under the hand-made fields above: the two hundred fields
                    an import file can carry, grouped by the schema's own headings,
                    filtered to this product's type, and marked so it is visible
                    which groups still need work. Hardware has its own editor.
                  */
                  <SchemaAdminEditor schema={activeSchema} value={formData} onChange={setFormData} />
                ) : null}
              </>
            )}
          </TabPanel>

          {/* ══ الأداء ═════════════════════════════════════════════════ */}
          {isGameCategory ? (
            <TabPanel idPrefix={idPrefix} id="performance" active={currentTab === "performance"}>
              {performanceIncomplete ? (
                <Notice tone="warning">
                  معلومات الأداء غير مكتملة. لا تمنع الحفظ، لكنها تظهر ناقصة في صفحة اللعبة.
                </Notice>
              ) : null}
              <GamePerformanceEditor
                value={formData.devicePerformance}
                platform={formData.platform}
                requiresSwitch2={productSupportsSwitch2(formData)}
                hardwareProducts={availableHardware}
                onChange={(records) => handleChange("devicePerformance", records)}
              />
            </TabPanel>
          ) : null}

          {/* ══ المقايضة ═══════════════════════════════════════════════ */}
          {isGameCategory ? (
            <TabPanel idPrefix={idPrefix} id="trade" active={currentTab === "trade"}>
              <Panel
                title="المقايضة ورصيد المتجر"
                description={
                  formData.game_id ? (
                    <>
                      مرتبطة بالفهرس: الأسعار هنا تُطبَّق على كل المنتجات المرتبطة بنفس اللعبة وعلى
                      صفحة استبدال الأقراص.
                      {formData.trade_value_source ? (
                        <>
                          {" "}
                          المصدر: {String(formData.trade_value_source)}
                          {formData.trade_value_updated_at
                            ? ` — آخر تحديث ${String(formData.trade_value_updated_at).slice(0, 10)}`
                            : ""}
                        </>
                      ) : null}
                    </>
                  ) : (
                    "غير مرتبطة بالفهرس. اربطها من حقل الاسم في «الأساسيات» لتأخذ الأسعار الرسمية، أو أدخلها يدوياً."
                  )
                }
              >
                <div className="space-y-4">
                  <Field
                    label="المقايضة مفعّلة"
                    inline
                    hint="يستطيع الزبون استبدال شريطه بهذه اللعبة."
                  >
                    <Switch
                      checked={formData.trade_enabled !== false}
                      onChange={(v) => handleChange("trade_enabled", v)}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="قيمة الشريط" hint="ما يحصل عليه الزبون نقداً.">
                      <MoneyInput
                        value={formData.trade_value_iqd}
                        onChange={(v) => handleChange("trade_value_iqd", v)}
                        placeholder="25,000"
                      />
                    </Field>
                    <Field label="مكافأة رصيد المتجر" hint="تُضاف عند الشراء من المتجر.">
                      <MoneyInput
                        value={formData.store_offer_bonus_iqd}
                        onChange={(v) => handleChange("store_offer_bonus_iqd", v)}
                        placeholder="5,000"
                      />
                    </Field>
                  </div>
                  <Facts
                    items={[
                      {
                        label: "مجموع رصيد الزبون",
                        value: fmtIqd(
                          Number(formData.trade_value_iqd || 0) +
                            Number(formData.store_offer_bonus_iqd || 0),
                        ),
                      },
                    ]}
                  />
                  <Field label="تثبيت السعر" inline hint="لا يغيّره التحديث التلقائي للأسعار.">
                    <Switch
                      checked={Boolean(formData.trade_value_locked)}
                      onChange={(v) => handleChange("trade_value_locked", v)}
                    />
                  </Field>
                </div>
              </Panel>
            </TabPanel>
          ) : null}

          {/* ══ إعدادات ════════════════════════════════════════════════ */}
          <TabPanel idPrefix={idPrefix} id="more" active={currentTab === "more"}>
            <Panel title="القسم" description="يغيّر الحقول المعروضة حسب نوع المنتج.">
              {sectionPicker}
            </Panel>

            <Panel title="الترتيب والمعرّف">
              <div className="space-y-4">
                <Field label="ترتيب العرض" hint="الرقم الأصغر يظهر أولاً.">
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    dir="ltr"
                    className="block max-w-[12rem]"
                    value={
                      formData.displayOrder === undefined || formData.displayOrder === null
                        ? 0
                        : formData.displayOrder
                    }
                    onChange={(e) =>
                      handleChange(
                        "displayOrder",
                        e.target.value === "" ? 0 : parseInt(e.target.value) || 0,
                      )
                    }
                  />
                </Field>
                {formData.id ? (
                  <div className="flex min-h-11 items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[13px] text-muted-foreground">المعرّف</p>
                      <p className="truncate font-mono text-[13.5px] text-foreground" dir="ltr">
                        {formData.id}
                      </p>
                    </div>
                    <IconButton
                      icon={Copy}
                      label="نسخ المعرّف"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(String(formData.id))
                          .then(() => toast.success("تم نسخ المعرّف"))
                          .catch(() => undefined);
                      }}
                    />
                  </div>
                ) : null}
              </div>
            </Panel>

            {/* PricesAPI.io global price comparison for games */}
            {formData.title && isGameCategory ? (
              <GlobalPriceTracker productTitle={formData.title} />
            ) : null}
          </TabPanel>
        </div>

        <div className="hidden lg:block">
          <div className="lg:sticky lg:top-[132px]">
            <EditorSummary
              form={formData}
              isNew={!product}
              isGame={isGameCategory}
              sectionLabel={activeCategoryDef.labelAr}
              onChange={handleChange}
              onGoTo={goToTab}
            />
          </div>
        </div>
      </form>

      <SaveBar
        dirty={isDirty || Boolean(saveError)}
        saving={isSaving}
        error={saveError}
        onSave={() => void handleSubmit()}
        onDiscard={() => void discardChanges()}
      />

      {confirmDialog}

      {/* Import Modals */}
      {showImportModal && (
        <AdminImportModal
          onClose={() => setShowImportModal(false)}
          onImport={(importedData) => {
            setFormData((prev: any) => applyGameImportToForm(prev, importedData));
            setShowImportModal(false);
            toast.success("تم استيراد بيانات اللعبة بنجاح");
            const wrap = (importedData as Record<string, unknown>)[COVER_TEXTURE_FIELD];
            if (typeof wrap === "string") void adoptCoverTextureSource(wrap);
          }}
        />
      )}

      {showSchemaImport && activeSchema && (
        <ProductImportModal
          schema={activeSchema}
          onClose={() => setShowSchemaImport(false)}
          onImport={(result) => {
            setFormData((prev: any) => applySchemaImportToForm(prev, result, activeSchema));
            setShowSchemaImport(false);
            toast.success(t("admin.import.success"));
          }}
        />
      )}
    </div>
  );
}

const AGE_RATINGS = [
  "PEGI 3",
  "PEGI 7",
  "PEGI 12",
  "PEGI 16",
  "PEGI 18",
  "ESRB E",
  "ESRB E10+",
  "ESRB T",
  "ESRB M",
];

const GAME_GENRES = [
  "Action",
  "Adventure",
  "RPG",
  "Platformer",
  "Puzzle",
  "Racing",
  "Sports",
  "Fighting",
  "Strategy",
  "Family",
  "Horror",
  "Metroidvania",
  "Roguelike",
  "Visual Novel",
  "Music / Rhythm",
  "Simulation",
];
