import React from "react";
import { Layers, Plus, Trash2, Wand2 } from "lucide-react";
import {
  Button,
  Field,
  IconButton,
  OverflowMenu,
  Panel,
  SelectInput,
  TextInput,
  formatMoney,
  useConfirm,
} from "@/components/admin/kit";
import { AmountInput, Chip } from "@/components/admin/product-editor/ui";
import { cn } from "@/lib/utils";
import { normalizeNintendoAccountPricing } from "@/lib/nintendoPricing";
import {
  resolveOptionStandardDescription,
  resolveTypeStandardDescription,
  STANDARD_OPTION_DESCRIPTIONS,
  STANDARD_TYPE_DESCRIPTIONS,
} from "@/lib/productOptionDescriptions";

export interface ProductOption {
  id: string;
  name: string;
  /** Compare-at price shown crossed out when it is greater than `price`. */
  originalPrice?: number | string;
  price?: number | string;
  cost?: number | string;
  /** Stock for this option; ignored while `isInfiniteStock` is set. */
  stock?: number | string;
  isInfiniteStock?: boolean;
  description?: string;
}

export interface ProductTypeVariant {
  id: string;
  name: string;
  optionId?: string; // Empty or "all" = applies to all options, otherwise specific option ID
  /** Compare-at price shown crossed out when it is greater than `price`. */
  originalPrice?: number | string;
  price: number | string;
  cost?: number | string;
  /** Overrides the stock of the option this type belongs to when present. */
  stock?: number | string;
  isInfiniteStock?: boolean;
  description?: string;
}

interface ProductOptionsEditorProps {
  options: ProductOption[];
  types: ProductTypeVariant[];
  onOptionsChange: (options: ProductOption[]) => void;
  onTypesChange: (types: ProductTypeVariant[]) => void;
  basePrice?: number | string;
  baseCost?: number | string;
}

export function ProductOptionsEditor({
  options = [],
  types = [],
  onOptionsChange,
  onTypesChange,
  basePrice = 0,
  baseCost = 0,
}: ProductOptionsEditorProps) {


  /*
   * Legacy catalogues called Offline/Online “shared/private”. Convert those
   * labels and links once when the editor opens, retaining every numeric value.
   */
  React.useEffect(() => {
    const normalized = normalizeNintendoAccountPricing({ options, types });
    const normalizedOptions = normalized.options || [];
    const normalizedTypes = normalized.types || [];
    if (JSON.stringify(normalizedOptions) !== JSON.stringify(options)) {
      onOptionsChange(normalizedOptions);
    }
    if (JSON.stringify(normalizedTypes) !== JSON.stringify(types)) {
      onTypesChange(normalizedTypes);
    }
  }, [options, types, onOptionsChange, onTypesChange]);

  // Options handlers
  const addOption = (
    name = "",
    description = "",
    price: number | string = "",
    cost: number | string = "",
  ) => {
    const newId =
      "opt_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 6);
    onOptionsChange([...options, { id: newId, name, description, price, cost }]);
  };

  const updateOption = (index: number, field: keyof ProductOption, value: any) => {
    const next = [...options];
    if (next[index]) {
      const current = next[index]!;
      next[index] = {
        ...current,
        id:
          current.id && String(current.id).trim()
            ? String(current.id).trim()
            : `opt_${Date.now()}_${index}`,
        [field]: value,
      };
      onOptionsChange(next);
    }
  };

  const removeOption = (index: number) => {
    const targetOpt = options[index];
    const targetId = targetOpt?.id;
    const next = options.filter((_, i) => i !== index);
    onOptionsChange(next);
    // Clear optionId from types referencing this option
    if (targetId) {
      onTypesChange(types.map((t) => (t.optionId === targetId ? { ...t, optionId: "" } : t)));
    }
  };

  // Types / Variants handlers
  const addType = (
    name = "",
    optionId = "",
    price: number | string = "",
    cost: number | string = "",
  ) => {
    const newId =
      "typ_" + Date.now().toString(36) + "_" + Math.random().toString(36).substring(2, 6);
    onTypesChange([
      ...types,
      {
        id: newId,
        name,
        optionId,
        price: price ?? "",
        cost: cost ?? "",
        description: "",
      },
    ]);
  };

  const updateType = (index: number, field: keyof ProductTypeVariant, value: any) => {
    const next = [...types];
    if (next[index]) {
      const current = next[index]!;
      next[index] = {
        ...current,
        id:
          current.id && String(current.id).trim()
            ? String(current.id).trim()
            : `typ_${Date.now()}_${index}`,
        [field]: value,
      };
      onTypesChange(next);
    }
  };

  const removeType = (index: number) => {
    const next = types.filter((_, i) => i !== index);
    onTypesChange(next);
  };

  // Quick preset loader with standardized descriptions
  const applyAccountsPreset = () => {
    const optOfflineId = "opt_offline_" + Date.now().toString(36);
    const optOnlineId = "opt_online_" + Date.now().toString(36);

    const newOptions: ProductOption[] = [
      {
        id: optOfflineId,
        name: "حساب أوفلاين (Offline)",
        description: STANDARD_OPTION_DESCRIPTIONS.OFFLINE,
        originalPrice: "",
        price: "",
        cost: "",
      },
      {
        id: optOnlineId,
        name: "حساب أونلاين (Online)",
        description: STANDARD_OPTION_DESCRIPTIONS.ONLINE,
        originalPrice: "",
        price: Number(basePrice || 25000) > 0 ? Number(basePrice || 25000) + 5000 : "",
        cost: Number(baseCost || 18000) > 0 ? Number(baseCost || 18000) + 3000 : "",
      },
    ];

    const newTypes: ProductTypeVariant[] = [
      {
        id: "typ_std_" + Date.now(),
        name: "النسخة القياسية Standard",
        optionId: "",
        originalPrice: "",
        price: "",
        cost: "",
        description: STANDARD_TYPE_DESCRIPTIONS.BASE,
      },
      {
        id: "typ_dlx_" + Date.now(),
        name: "نسخة مع الإضافات Deluxe",
        optionId: "",
        originalPrice: "",
        price: Number(basePrice || 25000) + 10000,
        cost: Number(baseCost || 18000) + 7000,
        description: STANDARD_TYPE_DESCRIPTIONS.DLC,
      },
      {
        id: "typ_ult_" + Date.now(),
        name: "النسخة الفاخرة Ultimate (خاص بالأوفلاين)",
        optionId: optOfflineId,
        originalPrice: "",
        price: Number(basePrice || 25000) + 15000,
        cost: Number(baseCost || 18000) + 10000,
        description: STANDARD_TYPE_DESCRIPTIONS.DLC,
      },
    ];

    onOptionsChange(newOptions);
    onTypesChange(newTypes);
  };

  const standardizeAllDescriptions = () => {
    const newOptions = options.map((opt) => ({
      ...opt,
      description:
        resolveOptionStandardDescription(opt.name || opt.id, opt.description) || opt.description,
    }));
    const newTypes = types.map((t) => ({
      ...t,
      description: resolveTypeStandardDescription(t.name || t.id, t.description) || t.description,
    }));
    onOptionsChange(newOptions);
    onTypesChange(newTypes);
  };

  const applyColorsPreset = () => {
    const optRedBlue = "opt_neon_" + Date.now().toString(36);
    const optGrey = "opt_grey_" + Date.now().toString(36);
    const optOledWhite = "opt_white_" + Date.now().toString(36);

    const newOptions: ProductOption[] = [
      {
        id: optRedBlue,
        name: "نيون أحمر وأزرق (Neon Red/Blue)",
        description: "الإصدار الكلاسيكي الملون",
        price: "",
        cost: "",
      },
      {
        id: optGrey,
        name: "رمادي (Grey)",
        description: "الإصدار الكلاسيكي الرمادي",
        price: "",
        cost: "",
      },
      {
        id: optOledWhite,
        name: "أبيض أوليد (OLED White)",
        description: "إصدار شاشة OLED الفاخر",
        price: Number(basePrice || 350000) + 20000,
        cost: Number(baseCost || 310000) + 15000,
      },
    ];

    const newTypes: ProductTypeVariant[] = [
      {
        id: "typ_64_" + Date.now(),
        name: "سعة 64GB",
        optionId: "",
        price: "",
        cost: "",
      },
      {
        id: "typ_128_" + Date.now(),
        name: "سعة 128GB",
        optionId: "",
        price: Number(basePrice || 350000) + 40000,
        cost: Number(baseCost || 310000) + 30000,
      },
      {
        id: "typ_oled_bundle_" + Date.now(),
        name: "باقة OLED مع ملحقات فاخرة (خاص بالأبيض)",
        optionId: optOledWhite,
        price: Number(basePrice || 350000) + 90000,
        cost: Number(baseCost || 310000) + 70000,
      },
    ];

    onOptionsChange(newOptions);
    onTypesChange(newTypes);
  };

  const { confirm, dialog } = useConfirm();
  const isSet = (v: unknown) => v !== "" && v != null;
  const hasRows = options.length > 0 || types.length > 0;

  /* A template replaces the rows; ask first when there are rows to lose. */
  const applyPreset = async (apply: () => void) => {
    if (
      hasRows &&
      !(await confirm({
        title: "استبدال الخيارات بالقالب؟",
        description: "تُحذف الخيارات والأنواع الحالية وتحلّ محلها خيارات القالب.",
        confirmLabel: "استبدال",
      }))
    )
      return;
    apply();
  };

  const confirmRemoveOption = async (index: number) => {
    const opt = options[index];
    const filled = Boolean(opt && (opt.name?.trim() || isSet(opt.price) || isSet(opt.cost)));
    if (
      filled &&
      !(await confirm({
        title: `حذف الخيار «${opt?.name?.trim() || `خيار ${index + 1}`}»؟`,
        description: "الأنواع المرتبطة به تصبح متاحة لكل الخيارات.",
        confirmLabel: "حذف الخيار",
      }))
    )
      return;
    removeOption(index);
  };

  const confirmRemoveType = async (index: number) => {
    const typ = types[index];
    const filled = Boolean(typ && (typ.name?.trim() || isSet(typ.price) || isSet(typ.cost)));
    if (
      filled &&
      !(await confirm({
        title: `حذف النوع «${typ?.name?.trim() || `نوع ${index + 1}`}»؟`,
        confirmLabel: "حذف النوع",
      }))
    )
      return;
    removeType(index);
  };

  const baseLabel = formatMoney(Number(basePrice) || 0);

  return (
    <Panel
      title="الخيارات والأنواع"
      description="اختياري. اترك السعر فارغاً ليأخذ سعر المنتج."
      actions={
        <OverflowMenu
          label="قوالب الخيارات"
          header="قوالب"
          actions={[
            {
              label: "قالب الحسابات (أوفلاين / أونلاين)",
              icon: Wand2,
              onSelect: () => void applyPreset(applyAccountsPreset),
            },
            {
              label: "قالب الألوان والسعات",
              icon: Wand2,
              onSelect: () => void applyPreset(applyColorsPreset),
            },
            ...(hasRows
              ? [
                  {
                    label: "توحيد الأوصاف القياسية",
                    icon: Layers,
                    separated: true,
                    onSelect: standardizeAllDescriptions,
                  },
                ]
              : []),
          ]}
        />
      }
    >
      <div className="space-y-6">
        {/* ── 1. Options: what the customer picks first ─────────────────── */}
        <section className="space-y-3" aria-labelledby="poe-options">
          <div>
            <h4 id="poe-options" className="text-[14.5px] font-extrabold text-foreground">
              الخيارات
            </h4>
            <p className="text-[12.5px] text-muted-foreground">
              ما يختاره الزبون أولاً: نوع الحساب، اللون…
            </p>
          </div>

          {options.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-3 text-[13.5px] text-muted-foreground">
              لا خيارات. يُباع المنتج بسعره: <span className="adm-num">{baseLabel}</span>.
            </p>
          ) : (
            <ol className="space-y-3">
              {options.map((opt, idx) => (
                <li key={opt.id} className="space-y-3 rounded-lg border border-border bg-card p-3">
                  <div className="flex items-end gap-2">
                    <Field label={`الخيار ${idx + 1}`} className="min-w-0 flex-1">
                      <TextInput
                        value={opt.name}
                        onChange={(e) => updateOption(idx, "name", e.target.value)}
                        placeholder="حساب أوفلاين، لون أسود…"
                        className="font-bold"
                      />
                    </Field>
                    <IconButton
                      icon={Trash2}
                      label={`حذف الخيار ${idx + 1}`}
                      onClick={() => void confirmRemoveOption(idx)}
                      className="text-[var(--adm-danger-ink)]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <Field
                      label="السعر"
                      className="col-span-2 sm:col-span-1"
                      hint={isSet(opt.price) ? undefined : "فارغ = سعر المنتج"}
                    >
                      <AmountInput
                        value={opt.price}
                        onChange={(v) => updateOption(idx, "price", v)}
                        placeholder={String(basePrice || 0)}
                      />
                    </Field>
                    <Field label="قبل الخصم">
                      <AmountInput
                        value={opt.originalPrice}
                        onChange={(v) => updateOption(idx, "originalPrice", v)}
                        placeholder="اختياري"
                      />
                    </Field>
                    <Field label="التكلفة">
                      <AmountInput
                        value={opt.cost}
                        onChange={(v) => updateOption(idx, "cost", v)}
                        placeholder={String(baseCost || 0)}
                      />
                    </Field>
                  </div>

                  <Field label="الوصف">
                    <TextInput
                      value={opt.description || ""}
                      onChange={(e) => updateOption(idx, "description", e.target.value)}
                      placeholder="حساب مشترك أو حساب خاص بك…"
                    />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    {[STANDARD_OPTION_DESCRIPTIONS.OFFLINE, STANDARD_OPTION_DESCRIPTIONS.ONLINE].map(
                      (text) => (
                        <Chip
                          key={text}
                          pressed={opt.description === text}
                          onClick={() => updateOption(idx, "description", text)}
                        >
                          {text}
                        </Chip>
                      ),
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}

          <Button variant="secondary" icon={Plus} onClick={() => addOption()} className="max-sm:w-full">
            إضافة خيار
          </Button>
        </section>

        {/* ── 2. Types: editions, optionally tied to one option ─────────── */}
        <section className="space-y-3 border-t border-border pt-5" aria-labelledby="poe-types">
          <div>
            <h4 id="poe-types" className="text-[14.5px] font-extrabold text-foreground">
              الأنواع والإصدارات
            </h4>
            <p className="text-[12.5px] text-muted-foreground">
              مثل النسخة القياسية أو الفاخرة. اربط النوع بخيار ليظهر معه فقط.
            </p>
          </div>

          {types.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-3 text-[13.5px] text-muted-foreground">
              لا أنواع. يُباع كل خيار بسعره أو بسعر المنتج.
            </p>
          ) : (
            <ol className="space-y-3">
              {types.map((typeItem, idx) => {
                const linkedOption = options.find((o) => o.id === typeItem.optionId);
                const fallbackPrice =
                  linkedOption && isSet(linkedOption.price) ? linkedOption.price : basePrice;
                const fallbackCost =
                  linkedOption && isSet(linkedOption.cost) ? linkedOption.cost : baseCost;
                return (
                  <li
                    key={typeItem.id}
                    className="space-y-3 rounded-lg border border-border bg-card p-3"
                  >
                    <div className="flex items-end gap-2">
                      <Field label={`النوع ${idx + 1}`} className="min-w-0 flex-1">
                        <TextInput
                          value={typeItem.name}
                          onChange={(e) => updateType(idx, "name", e.target.value)}
                          placeholder="Standard / Deluxe"
                          className="font-bold"
                        />
                      </Field>
                      <IconButton
                        icon={Trash2}
                        label={`حذف النوع ${idx + 1}`}
                        onClick={() => void confirmRemoveType(idx)}
                        className="text-[var(--adm-danger-ink)]"
                      />
                    </div>

                    <Field label="يظهر مع">
                      <SelectInput
                        value={typeItem.optionId || ""}
                        onChange={(e) => updateType(idx, "optionId", e.target.value)}
                      >
                        <option value="">كل الخيارات</option>
                        {options.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.name || "خيار بلا اسم"} فقط
                            {opt.price ? ` (${Number(opt.price).toLocaleString("en-US")} د.ع)` : ""}
                          </option>
                        ))}
                      </SelectInput>
                    </Field>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <Field
                        label="السعر"
                        className="col-span-2 sm:col-span-1"
                        hint={
                          isSet(typeItem.price)
                            ? undefined
                            : linkedOption
                              ? "فارغ = سعر الخيار"
                              : "فارغ = سعر المنتج"
                        }
                      >
                        <AmountInput
                          value={typeItem.price}
                          onChange={(v) => updateType(idx, "price", v)}
                          placeholder={String(fallbackPrice || 0)}
                        />
                      </Field>
                      <Field label="قبل الخصم">
                        <AmountInput
                          value={typeItem.originalPrice}
                          onChange={(v) => updateType(idx, "originalPrice", v)}
                          placeholder="اختياري"
                        />
                      </Field>
                      <Field label="التكلفة">
                        <AmountInput
                          value={typeItem.cost}
                          onChange={(v) => updateType(idx, "cost", v)}
                          placeholder={String(fallbackCost || 0)}
                        />
                      </Field>
                    </div>

                    <Field label="الوصف">
                      <TextInput
                        value={typeItem.description || ""}
                        onChange={(e) => updateType(idx, "description", e.target.value)}
                        placeholder="اللعبة الأساسية أو مع الإضافات…"
                      />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      {[STANDARD_TYPE_DESCRIPTIONS.BASE, STANDARD_TYPE_DESCRIPTIONS.DLC].map(
                        (text) => (
                          <Chip
                            key={text}
                            pressed={typeItem.description === text}
                            onClick={() => updateType(idx, "description", text)}
                          >
                            {text}
                          </Chip>
                        ),
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <Button variant="secondary" icon={Plus} onClick={() => addType()} className="max-sm:w-full">
            إضافة نوع
          </Button>
        </section>

        {/* ── What the customer will see ────────────────────────────────── */}
        {hasRows ? (
          <section
            className="space-y-3 rounded-lg bg-muted p-3"
            aria-labelledby="poe-preview"
          >
            <h4 id="poe-preview" className="text-[13.5px] font-bold text-muted-foreground">
              معاينة ما يراه الزبون
            </h4>
            <div className="space-y-1.5">
              <p className="text-[12.5px] text-muted-foreground">١ · الخيار</p>
              <div className="flex flex-wrap gap-1.5">
                {options.length > 0 ? (
                  options.map((opt, i) => {
                    const price = isSet(opt.price) ? Number(opt.price) : Number(basePrice || 0);
                    const originalPrice = Number(opt.originalPrice) || 0;
                    return (
                      <span
                        key={opt.id}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-bold",
                          i === 0
                            ? "border-foreground bg-card text-foreground"
                            : "border-border bg-card text-muted-foreground",
                        )}
                      >
                        {opt.name || `خيار ${i + 1}`}
                        <span className="adm-num font-semibold">
                          {originalPrice > price ? (
                            <span className="me-1 line-through opacity-60">
                              {originalPrice.toLocaleString("en-US")}
                            </span>
                          ) : null}
                          {formatMoney(price)}
                        </span>
                      </span>
                    );
                  })
                ) : (
                  <span className="text-[13px] text-muted-foreground">سعر المنتج ({baseLabel})</span>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-[12.5px] text-muted-foreground">٢ · النوع</p>
              <div className="flex flex-wrap gap-1.5">
                {types.length > 0 ? (
                  types.map((t, i) => {
                    const linked = options.find((o) => o.id === t.optionId);
                    const optPrice =
                      linked && isSet(linked.price) ? Number(linked.price) : Number(basePrice || 0);
                    const finalPrice = isSet(t.price) ? Number(t.price) : optPrice;
                    const originalPrice = Number(t.originalPrice) || 0;
                    return (
                      <span
                        key={t.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[13px] font-bold text-foreground"
                      >
                        {t.name || `نوع ${i + 1}`}
                        {linked ? (
                          <span className="font-normal text-muted-foreground">
                            · {linked.name || "خيار"}
                          </span>
                        ) : null}
                        <span className="adm-num font-semibold text-muted-foreground">
                          {originalPrice > finalPrice ? (
                            <span className="me-1 line-through opacity-60">
                              {originalPrice.toLocaleString("en-US")}
                            </span>
                          ) : null}
                          {formatMoney(finalPrice)}
                        </span>
                      </span>
                    );
                  })
                ) : (
                  <span className="text-[13px] text-muted-foreground">بلا أنواع</span>
                )}
              </div>
            </div>
          </section>
        ) : null}
      </div>
      {dialog}
    </Panel>
  );
}
