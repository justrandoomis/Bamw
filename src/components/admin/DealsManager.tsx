import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Percent, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { DealRibbon } from "@/components/deals/DealBadge";
import { adminApi } from "@/lib/api";
import {
  OCCASIONS,
  OCCASION_KEYS,
  applyDealToProduct,
  liveDealOf,
  occasionTheme,
  readDealsConfig,
  type DealCampaign,
  type DealScope,
  type DealsConfig,
  type OccasionKey,
} from "@/lib/deals";
import { listingPricing } from "@/lib/productPricing";

import {
  AdminPage,
  Button,
  Count,
  DataList,
  EmptyState,
  Field,
  formatCount,
  Panel,
  Section,
  Segmented,
  SelectInput,
  Sheet,
  StatusBadge,
  Switch,
  TextInput,
  Toolbar,
  useConfirm,
  useCreateIntent,
} from "./kit";
import { Chip, Note, SheetSection } from "./marketing/parts";
import {
  formatWindow,
  windowShort,
  fromShopInput,
  timeLeft,
  toShopInput,
  WINDOW_LABEL,
  windowState,
  type WindowState,
} from "./marketing/time";

/**
 * «تخفيضات المناسبات» — the owner's switchboard for occasion sales.
 *
 * One master switch: on, every running sale discounts its products; off, every
 * price is exactly what is stored. Each sale carries an occasion (its own look
 * on the storefront), a percentage, dates and what it covers. Nothing here
 * edits a price: the discount is applied on the way out, never below cost, and
 * shown as the old price struck through beside the new one.
 *
 * Every change is written at once through the same call as before
 * (`adminApi.saveStore({ settings: { deals } })`, the whole deals config).
 */

const PERCENT_CHIPS = [5, 10, 15, 20, 25, 30, 40, 50];
const SCOPES: { value: DealScope; label: string }[] = [
  { value: "games", label: "كل الألعاب" },
  { value: "all", label: "كل المنتجات" },
  { value: "selected", label: "منتجات مختارة" },
];
const SCOPE_LABEL: Record<DealScope, string> = {
  games: "كل الألعاب",
  all: "كل المنتجات",
  selected: "منتجات مختارة",
};

type Product = Record<string, unknown>;
type Filter = "all" | WindowState;

function newId(): string {
  return `deal_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** The coming Friday at midnight, local — when a Black Friday usually opens. */
function nextFriday(): Date {
  const at = new Date();
  at.setHours(0, 0, 0, 0);
  const days = (5 - at.getDay() + 7) % 7 || 7;
  at.setDate(at.getDate() + days);
  return at;
}

function campaignFor(occasion: OccasionKey): DealCampaign {
  const isBlackFriday = occasion === "black_friday" || occasion === "white_friday";
  const start = isBlackFriday ? nextFriday() : new Date();
  const end = new Date(start);
  end.setDate(end.getDate() + (occasion === "flash" ? 1 : isBlackFriday ? 4 : 7));
  return {
    id: newId(),
    occasion,
    label: "",
    percent: 15,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    scope: "games",
    active: true,
  };
}

const ms = (iso?: string) => (iso ? Date.parse(iso) : NaN);
const stateOf = (c: DealCampaign, now: number) =>
  windowState({ active: c.active, startMs: ms(c.startsAt), endMs: ms(c.endsAt) }, now);
const titleOf = (title: unknown) => String(title ?? "");

/** A colour swatch of the occasion — the storefront's own look for it. */
function Swatch({ occasion }: { occasion: OccasionKey }) {
  const theme = occasionTheme(occasion);
  return (
    <span
      aria-hidden="true"
      className="inline-block h-8 w-8 shrink-0 rounded-lg border border-border"
      style={{ background: theme.background }}
    />
  );
}

/** What the storefront would show with `config` at `at`, on the admin's catalogue (with costs). */
function previewOf(products: Product[], config: DealsConfig, at: number, onlyId?: string) {
  const visible = products.filter((p) => p["isHidden"] !== true);
  let discounted = 0;
  let limited = 0;
  const samples: { product: Product; dealt: Product }[] = [];
  for (const product of visible) {
    const dealt = applyDealToProduct(product, config, at);
    if (dealt === product) continue;
    const deal = liveDealOf(dealt, at);
    if (onlyId && deal?.id !== onlyId) continue;
    discounted += 1;
    const wanted = config.campaigns.find((c) => c.id === deal?.id)?.percent;
    if (deal && wanted && deal.percent < wanted) limited += 1;
    if (samples.length < 6) samples.push({ product, dealt });
  }
  return { discounted, limited, samples, total: visible.length };
}

function Samples({ samples, at }: { samples: { product: Product; dealt: Product }[]; at: number }) {
  return (
    <div className="@container">
      <ul className="grid grid-cols-2 gap-2 @md:grid-cols-3 @4xl:grid-cols-6">
        {samples.map(({ product, dealt }) => {
          const deal = liveDealOf(dealt, at);
          const { unitPrice, originalUnitPrice } = listingPricing(dealt);
          return (
            <li
              key={String(product["id"])}
              className="overflow-hidden rounded-lg border border-border bg-card"
            >
              <div
                className="relative flex aspect-[4/3] items-center justify-center bg-muted p-2 text-center text-[12px] font-bold"
                dir="auto"
              >
                <span className="line-clamp-3">
                  {titleOf(product["titleEn"] || product["title"])}
                </span>
                {deal ? <DealRibbon deal={deal} /> : null}
              </div>
              <div
                className="flex flex-wrap items-baseline gap-x-1.5 px-2 py-1.5 text-[13px]"
                dir="ltr"
              >
                <span className="adm-num text-[11.5px] text-muted-foreground line-through">
                  {formatCount(originalUnitPrice)}
                </span>
                <span className="adm-num font-extrabold">{formatCount(unitPrice)} د.ع</span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function DealsManager() {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const {
    data: store,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["admin", "deals-store"],
    queryFn: () => adminApi.store(),
  });
  const settings = useMemo(
    () => (store?.settings ?? {}) as Record<string, unknown>,
    [store?.settings],
  );
  const products = useMemo(
    () => ((store?.products ?? []) as unknown as Product[]).filter(Boolean),
    [store?.products],
  );

  const [config, setConfig] = useState<DealsConfig>({ enabled: false, campaigns: [] });
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [draft, setDraft] = useState<DealCampaign | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");

  useEffect(() => {
    if (!store || loaded) return;
    setConfig(readDealsConfig(settings));
    setLoaded(true);
  }, [store, loaded, settings]);

  const now = Date.now();

  /** Writes the whole deals config — the one call this screen makes. */
  const persist = async (next: DealsConfig, done: string) => {
    setSaving(true);
    try {
      await adminApi.saveStore({ settings: { deals: next } as never });
      setConfig(next);
      toast.success(done);
      await queryClient.invalidateQueries({ queryKey: ["admin", "deals-store"] });
      await queryClient.invalidateQueries({ queryKey: ["store"] });
      return true;
    } catch {
      toast.error("تعذّر الحفظ. حاول مرة أخرى.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const startNew = (occasion: OccasionKey = "custom") => {
    setDraft(campaignFor(occasion));
    setIsNew(true);
    setPickerQuery("");
  };
  useCreateIntent(() => startNew(), ["deals"]);

  const openCampaign = (campaign: DealCampaign) => {
    setDraft({ ...campaign });
    setIsNew(false);
    setPickerQuery("");
  };
  const closeSheet = () => setDraft(null);

  const toggleMaster = async (on: boolean) => {
    const ok = await confirm(
      on
        ? {
            title: "تشغيل التخفيضات على المتجر؟",
            description: `ستنخفض الأسعار الآن حسب التخفيضات الجارية (${formatCount(
              previewOf(products, { ...config, enabled: true }, now).discounted,
            )} منتجاً).`,
            confirmLabel: "تشغيل",
            tone: "default",
          }
        : {
            title: "إيقاف كل التخفيضات؟",
            description: "ترجع كل الأسعار كما هي مخزّنة. تبقى التخفيضات محفوظة هنا.",
            confirmLabel: "إيقاف",
          },
    );
    if (!ok) return;
    await persist(
      { ...config, enabled: on },
      on ? "التخفيضات تعمل على المتجر" : "التخفيضات متوقفة",
    );
  };

  const draftError = (() => {
    if (!draft) return null;
    if (!(draft.percent >= 1 && draft.percent <= 90)) return "النسبة بين 1% و90%.";
    if (draft.startsAt && draft.endsAt && ms(draft.endsAt) <= ms(draft.startsAt))
      return "الانتهاء قبل البداية.";
    return null;
  })();

  const saveDraft = async () => {
    if (!draft) return;
    if (draftError) {
      toast.error(draftError);
      return;
    }
    const campaigns = isNew
      ? [draft, ...config.campaigns]
      : config.campaigns.map((c) => (c.id === draft.id ? draft : c));
    if (await persist({ ...config, campaigns }, "حُفظ التخفيض")) closeSheet();
  };

  const removeDraft = async () => {
    if (!draft || isNew) return;
    const ok = await confirm({
      title: "حذف هذا التخفيض؟",
      description: "يختفي من المتجر فوراً إن كان جارياً. لا يمكن التراجع.",
      confirmLabel: "حذف التخفيض",
    });
    if (!ok) return;
    if (
      await persist(
        { ...config, campaigns: config.campaigns.filter((c) => c.id !== draft.id) },
        "حُذف التخفيض",
      )
    )
      closeSheet();
  };

  const live = useMemo(() => previewOf(products, config, now), [products, config, now]);

  /* The sheet's own preview: this sale alone, at the moment it starts (or now). */
  const draftPreview = useMemo(() => {
    if (!draft) return null;
    const start = ms(draft.startsAt);
    const at = Number.isFinite(start) && start > now ? start + 1 : now;
    const end = ms(draft.endsAt);
    if (Number.isFinite(end) && end <= at) return { at, ended: true, ...previewOf([], config, at) };
    const others = config.campaigns.filter((c) => c.id !== draft.id);
    const probe: DealsConfig = {
      enabled: true,
      campaigns: [{ ...draft, active: true }, ...others],
    };
    return { at, ended: false, ...previewOf(products, probe, at, draft.id) };
  }, [draft, config, products, now]);

  const counts = useMemo(() => {
    const out: Record<Filter, number> = { all: 0, running: 0, scheduled: 0, ended: 0, off: 0 };
    for (const c of config.campaigns) {
      out.all += 1;
      out[stateOf(c, now)] += 1;
    }
    return out;
  }, [config.campaigns, now]);

  const rows = useMemo(
    () =>
      filter === "all"
        ? config.campaigns
        : config.campaigns.filter((c) => stateOf(c, now) === filter),
    [config.campaigns, filter, now],
  );

  const pickerMatches = useMemo(() => {
    const query = pickerQuery.trim().toLowerCase();
    if (!draft || draft.scope !== "selected" || !query) return [];
    return products
      .filter((p) =>
        `${p["titleEn"] ?? ""} ${p["title"] ?? ""} ${p["titleAr"] ?? ""}`
          .toLowerCase()
          .includes(query),
      )
      .slice(0, 12);
  }, [products, pickerQuery, draft]);
  const productTitle = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) map.set(String(p["id"] ?? ""), titleOf(p["titleEn"] || p["title"]));
    return map;
  }, [products]);

  const setDraftPatch = (patch: Partial<DealCampaign>) =>
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));

  const badge = (c: DealCampaign) => {
    const state = stateOf(c, now);
    const label =
      state === "running" && !config.enabled ? "جاهز — المفتاح متوقف" : WINDOW_LABEL[state].label;
    return (
      <StatusBadge
        tone={state === "running" && !config.enabled ? "warning" : WINDOW_LABEL[state].tone}
        dot
      >
        {label}
      </StatusBadge>
    );
  };

  if (!loaded && (isLoading || isError)) {
    return (
      <AdminPage title="تخفيضات المناسبات">
        {isError ? (
          <EmptyState
            title="تعذّر تحميل التخفيضات"
            description="تحقق من الاتصال ثم أعد المحاولة."
            action={
              <Button variant="secondary" onClick={() => void refetch()}>
                إعادة المحاولة
              </Button>
            }
          />
        ) : (
          <DataList<DealCampaign>
            label="التخفيضات"
            rows={[]}
            loading
            rowKey={(c) => c.id}
            columns={[]}
            card={() => ({ title: "" })}
          />
        )}
      </AdminPage>
    );
  }

  return (
    <AdminPage
      title="تخفيضات المناسبات"
      count={config.campaigns.length}
      subtitle="خصم على سعر اليوم بشارة المناسبة. السعر المخزّن لا يتغير، ولا يُباع شيء تحت التكلفة."
      primaryAction={{ label: "تخفيض جديد", icon: Plus, onClick: () => startNew() }}
      secondaryActions={[
        {
          label: "الجمعة السوداء على كل الألعاب",
          icon: Percent,
          onSelect: () => startNew("black_friday"),
        },
      ]}
      toolbar={
        <Toolbar
          filters={{
            label: "الحالة",
            single: true,
            value: filter === "all" ? [] : [filter],
            onChange: (next) => setFilter((next[0] as Filter) ?? "all"),
            options: (["running", "scheduled", "ended", "off"] as const).map((id) => ({
              id,
              label: WINDOW_LABEL[id].label,
              count: counts[id],
            })),
          }}
        />
      }
    >
      <div className="space-y-8">
        <Panel>
          <Field
            label="التخفيضات تعمل على المتجر"
            inline
            hint={
              config.enabled
                ? `يُخفَّض الآن ${formatCount(live.discounted)} من ${formatCount(live.total)} منتجاً.${
                    live.limited
                      ? ` ${formatCount(live.limited)} بخصم أقل حتى لا يُباع تحت التكلفة.`
                      : ""
                  }`
                : "متوقفة: كل الأسعار كما هي مخزّنة."
            }
          >
            <Switch
              checked={config.enabled}
              disabled={saving}
              onChange={(on) => void toggleMaster(on)}
            />
          </Field>
        </Panel>

        <DataList<DealCampaign>
          label="التخفيضات"
          rows={rows}
          rowKey={(c) => c.id}
          onRowClick={openCampaign}
          activeKey={draft && !isNew ? draft.id : null}
          empty={
            config.campaigns.length ? (
              <EmptyState title="لا تخفيضات بهذه الحالة" compact />
            ) : (
              <EmptyState
                icon={Percent}
                title="لا تخفيضات بعد"
                description="أضف تخفيضاً لمناسبة: الجمعة السوداء، رمضان، العيد…"
                compact
              />
            )
          }
          columns={[
            {
              key: "name",
              header: "التخفيض",
              cell: (c) => (
                <span className="flex min-w-0 items-center gap-2.5">
                  <Swatch occasion={c.occasion} />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      {c.label || occasionTheme(c.occasion).ar}
                    </span>
                    <span className="block truncate text-[12.5px] text-muted-foreground">
                      {SCOPE_LABEL[c.scope]}
                      {c.scope === "selected" ? ` (${formatCount(c.productIds?.length ?? 0)})` : ""}
                    </span>
                  </span>
                </span>
              ),
            },
            {
              key: "percent",
              header: "الخصم",
              numeric: true,
              cell: (c) => <span className="adm-num font-bold">{c.percent}%</span>,
            },
            {
              key: "window",
              header: "المدة",
              cell: (c) => (
                <span className="block">
                  <span className="block">
                    {formatWindow(ms(c.startsAt), ms(c.endsAt), "مفتوحة")}
                  </span>
                  {stateOf(c, now) === "running" && timeLeft(ms(c.endsAt)) ? (
                    <span className="block text-[12.5px] text-muted-foreground">
                      {timeLeft(ms(c.endsAt))}
                    </span>
                  ) : null}
                </span>
              ),
            },
            { key: "status", header: "الحالة", cell: badge },
          ]}
          card={(c) => ({
            leading: <Swatch occasion={c.occasion} />,
            title: c.label || occasionTheme(c.occasion).ar,
            subtitle: `${c.percent}% · ${SCOPE_LABEL[c.scope]}`,
            meta: windowShort(stateOf(c, now), ms(c.startsAt), ms(c.endsAt), "مفتوحة"),
            badge: badge(c),
          })}
        />

        <Section
          title="ما يراه الزبون الآن"
          description="بالإعدادات المحفوظة. لوحة الإدارة تعرض لك الأسعار الأصلية؛ لترى المتجر كما يراه الزبون افتحه من نافذة خاصة."
        >
          {live.samples.length ? (
            <Samples samples={live.samples} at={now} />
          ) : (
            <Note>
              {config.enabled
                ? "لا تخفيض جارٍ الآن على أي منتج."
                : "التخفيضات متوقفة، فالأسعار كما هي."}
            </Note>
          )}
        </Section>
      </div>

      <Sheet
        open={draft !== null}
        onOpenChange={(open) => (open ? null : closeSheet())}
        title={
          draft ? (isNew ? "تخفيض جديد" : draft.label || occasionTheme(draft.occasion).ar) : ""
        }
        description="الأوقات بتوقيت بغداد."
        size="lg"
        dismissible={!saving}
        footer={
          <>
            {isNew ? (
              <Button variant="ghost" onClick={closeSheet}>
                إلغاء
              </Button>
            ) : (
              <Button variant="dangerQuiet" icon={Trash2} onClick={() => void removeDraft()}>
                حذف
              </Button>
            )}
            <Button
              variant="primary"
              block
              loading={saving}
              disabled={Boolean(draftError)}
              onClick={() => void saveDraft()}
            >
              {isNew ? "إضافة التخفيض" : "حفظ"}
            </Button>
          </>
        }
      >
        {draft ? (
          <>
            <SheetSection title="المناسبة">
              <div className="flex items-end gap-3">
                <Swatch occasion={draft.occasion} />
                <Field label="نوع المناسبة" className="min-w-0 flex-1">
                  <SelectInput
                    value={draft.occasion}
                    onChange={(e) => setDraftPatch({ occasion: e.target.value as OccasionKey })}
                  >
                    {OCCASION_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {OCCASIONS[key].ar} — {OCCASIONS[key].en}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
              </div>
              <Field label="الاسم الظاهر للزبون" hint="فارغ = اسم المناسبة.">
                <TextInput
                  value={draft.label ?? ""}
                  onChange={(e) => setDraftPatch({ label: e.target.value })}
                  placeholder={occasionTheme(draft.occasion).ar}
                  maxLength={60}
                />
              </Field>
            </SheetSection>

            <SheetSection
              title="الخصم"
              description="مثال: بعد رفع اليوان 25%، خصم 15% يعيد السعر قريباً مما كان عليه."
            >
              <div className="flex flex-wrap items-center gap-2">
                {PERCENT_CHIPS.map((chip) => (
                  <Chip
                    key={chip}
                    on={draft.percent === chip}
                    onClick={() => setDraftPatch({ percent: chip })}
                    ltr
                  >
                    {chip}%
                  </Chip>
                ))}
              </div>
              <Field
                label="نسبة أخرى"
                error={draftError?.startsWith("النسبة") ? draftError : undefined}
              >
                <div className="max-w-40">
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={90}
                    end="%"
                    value={draft.percent}
                    onChange={(e) =>
                      setDraftPatch({ percent: Math.floor(Number(e.target.value) || 0) })
                    }
                  />
                </div>
              </Field>
            </SheetSection>

            <SheetSection title="المدة" description="فارغ = يبدأ الآن / يبقى حتى توقفه.">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="يبدأ">
                  <TextInput
                    type="datetime-local"
                    dir="ltr"
                    value={toShopInput(draft.startsAt)}
                    onChange={(e) => setDraftPatch({ startsAt: fromShopInput(e.target.value) })}
                  />
                </Field>
                <Field
                  label="ينتهي"
                  error={draftError?.startsWith("الانتهاء") ? draftError : undefined}
                >
                  <TextInput
                    type="datetime-local"
                    dir="ltr"
                    value={toShopInput(draft.endsAt)}
                    onChange={(e) => setDraftPatch({ endsAt: fromShopInput(e.target.value) })}
                  />
                </Field>
              </div>
              <Field label="التخفيض مفعّل" inline hint="عند الإيقاف يبقى محفوظاً ولا يُطبَّق.">
                <Switch checked={draft.active} onChange={(active) => setDraftPatch({ active })} />
              </Field>
            </SheetSection>

            <SheetSection title="يشمل">
              <Segmented<DealScope>
                label="يشمل"
                block
                value={draft.scope}
                onChange={(scope) => setDraftPatch({ scope })}
                options={SCOPES}
              />
              {draft.scope === "selected" ? (
                <div className="space-y-3">
                  <TextInput
                    type="search"
                    aria-label="ابحث عن منتج"
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    placeholder="ابحث عن لعبة لإضافتها"
                  />
                  {pickerMatches.length ? (
                    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                      {pickerMatches.map((p) => {
                        const id = String(p["id"] ?? "");
                        const selected = new Set(draft.productIds ?? []);
                        const on = selected.has(id);
                        return (
                          <li key={id}>
                            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 hover:bg-[var(--adm-hover)]">
                              <input
                                type="checkbox"
                                checked={on}
                                className="h-[18px] w-[18px] shrink-0 accent-[var(--foreground)]"
                                onChange={() =>
                                  setDraftPatch({
                                    productIds: on
                                      ? [...selected].filter((x) => x !== id)
                                      : [...selected, id],
                                  })
                                }
                              />
                              <span className="min-w-0 truncate text-[14px]" dir="auto">
                                {titleOf(p["titleEn"] || p["title"] || id)}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  ) : pickerQuery.trim() ? (
                    <p className="text-[13px] text-muted-foreground">لا منتج بهذا الاسم.</p>
                  ) : null}
                  {(draft.productIds?.length ?? 0) > 0 ? (
                    <div className="space-y-2">
                      <p className="text-[13px] font-bold">
                        مختار: <Count value={draft.productIds?.length ?? 0} />
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {(draft.productIds ?? []).map((id) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              setDraftPatch({
                                productIds: (draft.productIds ?? []).filter((x) => x !== id),
                              })
                            }
                            className="inline-flex h-9 max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-3 text-[13px] hover:bg-[var(--adm-hover)]"
                            aria-label={`إزالة ${productTitle.get(id) || id}`}
                          >
                            <span className="truncate" dir="auto">
                              {productTitle.get(id) || id}
                            </span>
                            <span aria-hidden="true" className="text-muted-foreground">
                              ×
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </SheetSection>

            {draftPreview ? (
              <SheetSection
                title="معاينة"
                description={
                  draftPreview.ended
                    ? "المدة انتهت، فلا يظهر هذا التخفيض."
                    : draftPreview.at > now
                      ? "كما سيظهر عند البداية، قبل الحفظ."
                      : "كما سيظهر الآن بعد الحفظ."
                }
              >
                {!draftPreview.ended ? (
                  <>
                    <p className="text-[14px]">
                      يُخفَّض <Count value={draftPreview.discounted} /> منتجاً
                      {draftPreview.limited ? (
                        <span className="text-muted-foreground">
                          {" "}
                          (منها {formatCount(draftPreview.limited)} بخصم أقل حتى لا يُباع تحت
                          التكلفة)
                        </span>
                      ) : null}
                      .
                    </p>
                    {draftPreview.samples.length ? (
                      <Samples samples={draftPreview.samples} at={draftPreview.at} />
                    ) : null}
                    {!config.enabled ? (
                      <Note tone="warning">
                        مفتاح التخفيضات متوقف: لن يرى الزبون هذا حتى تشغّله.
                      </Note>
                    ) : null}
                  </>
                ) : null}
              </SheetSection>
            ) : null}
          </>
        ) : null}
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
