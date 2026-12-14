import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  EyeOff,
  Folder,
  Gift,
  ImageOff,
  Image as ImageIcon,
  MessageSquare,
  Package,
  Pencil,
  ShoppingCart,
  Star,
  Tag,
  Ticket,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { financeTotals, orderFinance } from "@/lib/finance";
import { normalizePromotions } from "@/lib/promotions";
import { cn } from "@/lib/utils";

import {
  AdminPage,
  Button,
  Count,
  DataList,
  Field,
  formatCount,
  formatMoney,
  formatRelative,
  LinkList,
  Money,
  orderStatus,
  Panel,
  Section,
  Segmented,
  Sheet,
  StatRow,
  StatTile,
  StatusBadge,
  TextInput,
} from "./kit";
import { orderNeedsAction, threadWaitsForAdmin } from "./shell/adminNav";
import { StoreAdvisorSection } from "./StoreAdvisorSection";

type Row = Record<string, any>;

const PERIODS = [
  { id: "day", label: "اليوم", days: 1 },
  { id: "week", label: "7 أيام", days: 7 },
  { id: "month", label: "30 يوماً", days: 30 },
  { id: "year", label: "سنة", days: 365 },
] as const;
type PeriodId = (typeof PERIODS)[number]["id"];

const createdAtOf = (row: Row) => Date.parse(String(row?.createdAt ?? row?.created_at ?? ""));

/**
 * The admin's first screen — and the kit's reference page: copy its shape.
 *
 * It answers, top to bottom, the questions an admin opens it with on a phone:
 * what is waiting on me (the queues, each a door to the screen that clears
 * it), how the shop is doing (the takings for a period), what just happened
 * (the last orders), and where to go next (the catalogue's gaps, the
 * campaigns, shortcuts). Loud only where something waits; the rest is calm.
 *
 * Revenue goes through `financeTotals`, the finance screen's own reckoning:
 * goods only, never the courier's fee, and a cancelled order is not a sale.
 */
export default function AdminHome({
  changeTab,
  orders = [],
  threads = [],
  gameRequests = [],
  products = [],
  categories = [],
  catalogue,
  visits = 0,
  views = 0,
}: {
  changeTab: (tab: string) => void;
  orders?: Row[];
  threads?: Row[];
  gameRequests?: Row[];
  products?: Row[];
  categories?: Row[];
  catalogue: { total: number | null; hidden: number; unpriced: number };
  visits?: number;
  views?: number;
}) {
  const [period, setPeriod] = useState<PeriodId>("week");

  const ordersWaiting = orders.filter(orderNeedsAction).length;
  const chatsWaiting = threads.filter(threadWaitsForAdmin).length;
  const requestsWaiting = gameRequests.filter((r) => String(r?.status ?? "") === "pending").length;
  const waitingTotal = ordersWaiting + chatsWaiting + requestsWaiting;

  const days = PERIODS.find((p) => p.id === period)!.days;
  const since = Date.now() - days * 86_400_000;
  const inPeriod = useMemo(
    () =>
      orders.filter((o) => {
        const at = createdAtOf(o);
        return Number.isNaN(at) ? false : at >= since;
      }),
    [orders, since],
  );
  const totals = financeTotals(inPeriod as never);
  const averageOrder = totals.orders ? totals.net / totals.orders : 0;

  const recent = useMemo(
    () =>
      [...orders]
        .filter((o) => !Number.isNaN(createdAtOf(o)))
        .sort((a, b) => createdAtOf(b) - createdAtOf(a))
        .slice(0, 6),
    [orders],
  );

  const { data: reviews } = useQuery({
    queryKey: ["admin_community_reviews"],
    queryFn: async () => {
      const res = await fetch("/api/reviews?scope=all", { credentials: "include" });
      if (!res.ok) return { reviews: [] as Row[] };
      return (await res.json()) as { reviews?: Row[] };
    },
    staleTime: 30_000,
  });
  const reviewList = reviews?.reviews ?? [];
  const rating = reviewList.length
    ? reviewList.reduce((sum, r) => sum + (Number(r?.rating) || 5), 0) / reviewList.length
    : null;

  const { data: promotions } = useQuery({
    queryKey: ["admin", "promotions"],
    queryFn: async () => {
      const res = await fetch("/api/promotions", { credentials: "include", cache: "no-store" });
      return normalizePromotions(res.ok ? await res.json() : undefined);
    },
    staleTime: 30_000,
  });

  const store = useStoreName();
  const [renaming, setRenaming] = useState(false);

  const today = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  const hour = new Date().getHours();
  const greeting = hour >= 4 && hour < 12 ? "صباح الخير" : "مساء الخير";

  return (
    <AdminPage
      title="الرئيسية"
      subtitle={
        <>
          {greeting}، {store.name} · {today}
        </>
      }
      secondaryActions={[
        { label: "تعديل اسم المتجر", icon: Pencil, onSelect: () => setRenaming(true) },
        { label: "التقييمات", icon: Star, onSelect: () => changeTab("reviews") },
      ]}
    >
      <div className="space-y-8">
        {/* ───────────────── Waiting on you — the one loud part ───────────────── */}
        <Section
          title="بانتظارك الآن"
          description={waitingTotal ? undefined : "لا شيء ينتظرك الآن."}
        >
          <StatRow columns={3}>
            <WaitingTile
              label="طلبات تنتظر التنفيذ"
              count={ordersWaiting}
              icon={ShoppingCart}
              onClick={() => changeTab("orders")}
            />
            <WaitingTile
              label="محادثات تنتظر رداً"
              count={chatsWaiting}
              icon={MessageSquare}
              onClick={() => changeTab("messages")}
            />
            <WaitingTile
              label="طلبات ألعاب جديدة"
              count={requestsWaiting}
              icon={Ticket}
              onClick={() => changeTab("game_requests")}
            />
          </StatRow>
        </Section>

        {/* ───────────────────────────── Takings ───────────────────────────── */}
        <Section title="المبيعات">
          <Segmented<PeriodId>
            label="المدة"
            value={period}
            onChange={setPeriod}
            block
            className="lg:inline-flex lg:w-auto"
            options={PERIODS.map((p) => ({ value: p.id, label: p.label }))}
          />
          <StatRow>
            <StatTile
              label="صافي المبيعات"
              value={<Money value={totals.net} compact={totals.net >= 100_000_000} />}
              hint="بعد الخصومات، دون التوصيل"
            />
            <StatTile
              label="الطلبات"
              value={<Count value={totals.orders} />}
              hint="المحسوبة مبيعات"
            />
            <StatTile label="متوسط الطلب" value={<Money value={averageOrder} />} />
            <StatTile
              label="الخصومات"
              value={<Money value={totals.discount} />}
              hint="كوبونات وإحالات وعروض"
            />
          </StatRow>
          <Panel
            flush
            footer={
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                <Count value={views} /> مشاهدة · <Count value={visits} /> زيارة منذ البداية.{" "}
                <button
                  type="button"
                  onClick={() => changeTab("financial_stats")}
                  className="font-bold text-foreground underline underline-offset-4"
                >
                  الأرباح والتكلفة بالتفصيل
                </button>
              </p>
            }
          >
            <DailyBars orders={orders} />
          </Panel>
        </Section>

        <div className="grid gap-8 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] xl:gap-6">
          {/* ─────────────────────────── Last orders ─────────────────────────── */}
          <Section
            title="آخر الطلبات"
            actions={
              <Button variant="ghost" size="sm" onClick={() => changeTab("orders")}>
                كل الطلبات
              </Button>
            }
          >
            <DataList
              label="آخر الطلبات"
              rows={recent}
              rowKey={(order) => String(order?.id ?? order?.code)}
              onRowClick={() => changeTab("orders")}
              empty={
                <p className="px-4 py-10 text-center text-[14px] text-muted-foreground">
                  لا طلبات بعد.
                </p>
              }
              columns={[
                {
                  key: "code",
                  header: "الطلب",
                  cell: (order) => (
                    <span dir="ltr" className="adm-num font-bold tabular-nums">
                      {String(order?.code ?? "")}
                    </span>
                  ),
                },
                {
                  key: "customer",
                  header: "الزبون",
                  cell: (order) => (
                    <span className="font-semibold">{String(order?.userName ?? "")}</span>
                  ),
                },
                {
                  key: "when",
                  header: "الوقت",
                  hideBelow: "lg",
                  cell: (order) => (
                    <span className="text-muted-foreground">
                      {formatRelative(createdAtOf(order))}
                    </span>
                  ),
                },
                {
                  key: "status",
                  header: "الحالة",
                  cell: (order) => {
                    const status = orderStatus(order?.status);
                    return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
                  },
                },
                {
                  key: "total",
                  header: "المبلغ",
                  numeric: true,
                  cell: (order) => <Money value={order?.total} className="font-bold" />,
                },
              ]}
              card={(order) => {
                const status = orderStatus(order?.status);
                const items = Array.isArray(order?.items) ? order.items.length : 0;
                return {
                  title: (
                    <>
                      <span dir="ltr" className="adm-num tabular-nums">
                        {String(order?.code ?? "")}
                      </span>{" "}
                      <span className="font-semibold text-muted-foreground">
                        {String(order?.userName ?? "")}
                      </span>
                    </>
                  ),
                  meta: `${formatRelative(createdAtOf(order))} · ${formatCount(items)} منتج`,
                  trailing: formatMoney(order?.total),
                  badge: <StatusBadge tone={status.tone}>{status.label}</StatusBadge>,
                };
              }}
            />
          </Section>

          <div className="space-y-8 xl:space-y-6">
            {/* ─────────────────────────── Catalogue ─────────────────────────── */}
            <Section title="الكتالوج">
              <Panel flush>
                <LinkList
                  label="حال الكتالوج"
                  items={[
                    {
                      icon: Package,
                      label: "منتجات في المتجر",
                      value: catalogue.total === null ? "—" : formatCount(catalogue.total),
                      onClick: () => changeTab("listings_all"),
                    },
                    {
                      icon: EyeOff,
                      label: "مخفية عن الزبائن",
                      value: formatCount(catalogue.hidden),
                      onClick: () => changeTab("listings_all"),
                    },
                    {
                      icon: Tag,
                      label: "بلا سعر",
                      value: formatCount(catalogue.unpriced),
                      warn: catalogue.unpriced > 0,
                      onClick: () => changeTab("listings_all"),
                    },
                    {
                      icon: ImageOff,
                      label: "ألعاب بلا صورة مربعة",
                      onClick: () => changeTab("missing_square_images"),
                    },
                  ]}
                />
              </Panel>
            </Section>

            {/* ─────────────────────────── Campaigns ─────────────────────────── */}
            <Section title="العروض والتقييمات">
              <Panel flush>
                <LinkList
                  label="العروض والتقييمات"
                  items={[
                    {
                      icon: Gift,
                      label: "عرض \u20663+1\u2069",
                      hint: "لعبة مجانية لكل 4 ألعاب",
                      badge: promotions?.buy3get1.enabled ? (
                        <StatusBadge tone="success" dot>
                          مفعّل
                        </StatusBadge>
                      ) : (
                        <StatusBadge dot>متوقف</StatusBadge>
                      ),
                      onClick: () => changeTab("promotions"),
                    },
                    {
                      icon: Star,
                      label: "التقييمات",
                      hint:
                        rating !== null
                          ? `من ${formatCount(reviewList.length)} تقييم`
                          : "لا تقييمات بعد",
                      value: rating !== null ? rating.toFixed(1) : undefined,
                      onClick: () => changeTab("reviews"),
                    },
                  ]}
                />
              </Panel>
            </Section>
          </div>
        </div>

        {/* ─────────────────────────── Shortcuts ─────────────────────────── */}
        <Section title="اختصارات">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {SHORTCUTS.map((shortcut) => (
              <Shortcut
                key={shortcut.tab}
                label={shortcut.label}
                icon={shortcut.icon}
                onClick={() => changeTab(shortcut.tab)}
              />
            ))}
          </div>
        </Section>

        <StoreAdvisorSection
          orders={orders}
          messages={threads}
          products={products}
          categories={categories}
          changeTab={changeTab}
        />
      </div>

      <RenameSheet
        open={renaming}
        onOpenChange={setRenaming}
        current={store.name}
        onSave={store.save}
      />
    </AdminPage>
  );
}

const SHORTCUTS: { tab: string; label: string; icon: LucideIcon }[] = [
  { tab: "coupons", label: "أكواد الخصم", icon: Tag },
  { tab: "deals", label: "التخفيضات", icon: Zap },
  { tab: "banners", label: "البنرات", icon: ImageIcon },
  { tab: "notifications", label: "الإشعارات", icon: Bell },
  { tab: "categories", label: "الأقسام", icon: Folder },
  { tab: "contests", label: "المسابقات", icon: Trophy },
];

function Shortcut({
  label,
  icon: Icon,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[76px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-2 py-3 text-[13px] font-semibold text-foreground transition-colors hover:bg-[var(--adm-hover)]"
    >
      <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}

/** A queue: its count when something waits (with a warning dot), calm when empty. */
function WaitingTile({
  label,
  count,
  icon,
  onClick,
}: {
  label: string;
  count: number;
  icon: LucideIcon;
  onClick: () => void;
}) {
  const waiting = count > 0;
  return (
    <StatTile
      label={label}
      icon={icon}
      tone={waiting ? "warning" : undefined}
      value={
        waiting ? (
          <Count value={count} />
        ) : (
          <span className="text-[15px] font-semibold text-muted-foreground">لا شيء</span>
        )
      }
      onClick={onClick}
      className={cn(waiting && "bg-[color-mix(in_oklab,var(--adm-warning)_8%,var(--card))]")}
    />
  );
}

/** The store's name, as the shop shows it, and a way to change it. */
function useStoreName() {
  const [name, setName] = useState("بنانتو");

  useEffect(() => {
    fetch("/api/data?slim=1", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const stored = data?.settings?.storeName;
        if (typeof stored === "string" && stored.trim()) setName(stored.trim());
      })
      .catch(() => undefined);
  }, []);

  const save = async (next: string): Promise<boolean> => {
    const trimmed = next.trim();
    if (!trimmed) return false;
    try {
      /* `/api/data` merges `settings` by key, so this touches the name alone. */
      const res = await fetch("/api/data", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ settings: { storeName: trimmed } }),
      });
      if (!res.ok) throw new Error();
      setName(trimmed);
      toast.success("تم حفظ اسم المتجر");
      return true;
    } catch {
      toast.error("تعذّر حفظ اسم المتجر");
      return false;
    }
  };

  return { name, save };
}

function RenameSheet({
  open,
  onOpenChange,
  current,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: string;
  onSave: (name: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(current);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setDraft(current);
  }, [open, current]);

  const submit = async () => {
    setSaving(true);
    const ok = await onSave(draft);
    setSaving(false);
    if (ok) onOpenChange(false);
  };

  const unchanged = !draft.trim() || draft.trim() === current;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="اسم المتجر"
      description="يظهر في التحية أعلى هذه الصفحة."
      dismissible={!saving}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            إلغاء
          </Button>
          <Button
            variant="primary"
            block
            loading={saving}
            disabled={unchanged}
            onClick={() => void submit()}
          >
            حفظ
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!unchanged) void submit();
        }}
      >
        <Field label="الاسم" required>
          <TextInput
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            autoComplete="off"
          />
        </Field>
      </form>
    </Sheet>
  );
}

/** Takings per day for the last two weeks, as bars — today at the end. */
function DailyBars({ orders }: { orders: Row[] }) {
  const series = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const days = Array.from({ length: 14 }, (_, i) => {
      const from = start.getTime() - (13 - i) * 86_400_000;
      return { from, to: from + 86_400_000, net: 0 };
    });
    for (const order of orders) {
      const at = createdAtOf(order);
      if (Number.isNaN(at)) continue;
      const day = days.find((d) => at >= d.from && at < d.to);
      if (day) day.net += orderFinance(order as never).net;
    }
    return days;
  }, [orders]);
  const max = Math.max(1, ...series.map((d) => d.net));
  const fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { day: "numeric", month: "short" });
  const total = series.reduce((sum, d) => sum + d.net, 0);

  return (
    <figure className="px-4 pb-3 pt-4">
      <figcaption className="mb-3 flex items-center justify-between text-[13px] font-semibold text-muted-foreground">
        <span>آخر 14 يوماً</span>
        <Money value={total} className="font-bold text-foreground" />
      </figcaption>
      <div
        className="flex h-24 items-end gap-1"
        role="img"
        aria-label={`صافي المبيعات في آخر 14 يوماً: ${formatMoney(total)}`}
      >
        {series.map((day, i) => (
          <div
            key={day.from}
            className="flex h-full flex-1 flex-col justify-end"
            title={`${fmt.format(day.from)} — ${formatMoney(day.net)}`}
          >
            <div
              className={cn(
                "w-full rounded-t-[3px]",
                i === series.length - 1 ? "bg-foreground" : "bg-foreground/15",
              )}
              style={{ height: `${Math.max(day.net > 0 ? 6 : 2, (day.net / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11.5px] font-semibold text-muted-foreground">
        <span>{fmt.format(series[0]!.from)}</span>
        <span>اليوم</span>
      </div>
    </figure>
  );
}
