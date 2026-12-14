import { Package, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";

import { financeTotals, isRevenueOrder, orderFinance } from "@/lib/finance";
import { cn } from "@/lib/utils";

import {
  AdminPage,
  Button,
  Count,
  EmptyState,
  formatCount,
  formatMoney,
  Money,
  orderStatus,
  ORDER_STATUS,
  Panel,
  Section,
  Segmented,
  StatRow,
  StatTile,
  type StatTrend,
} from "../kit";

type Row = Record<string, any>;

const DAY = 86_400_000;

const PERIODS = [
  { id: "day", label: "اليوم", caption: "اليوم، ساعة بساعة" },
  { id: "week", label: "7 أيام", caption: "آخر 7 أيام" },
  { id: "month", label: "30 يوماً", caption: "آخر 30 يوماً" },
  { id: "year", label: "سنة", caption: "آخر 12 شهراً" },
] as const;
type PeriodId = (typeof PERIODS)[number]["id"];

interface Bucket {
  from: number;
  to: number;
  label: string;
}

const HOUR = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { hour: "numeric" });
const DAY_MONTH = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { day: "numeric", month: "short" });
const MONTH = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "short" });

/** The period cut into bars: hours of today, days of a week or month, months of a year. */
function bucketsFor(period: PeriodId, now = new Date()): Bucket[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (period === "day") {
    return Array.from({ length: 24 }, (_, h) => {
      const from = today.getTime() + h * 3_600_000;
      return { from, to: from + 3_600_000, label: HOUR.format(from) };
    });
  }
  if (period === "year") {
    return Array.from({ length: 12 }, (_, i) => {
      const start = new Date(today.getFullYear(), today.getMonth() - 11 + i, 1);
      const end = new Date(today.getFullYear(), today.getMonth() - 10 + i, 1);
      return { from: start.getTime(), to: end.getTime(), label: MONTH.format(start) };
    });
  }
  const days = period === "week" ? 7 : 30;
  return Array.from({ length: days }, (_, i) => {
    const from = today.getTime() - (days - 1 - i) * DAY;
    return { from, to: from + DAY, label: DAY_MONTH.format(from) };
  });
}

const createdAtOf = (row: Row) => Date.parse(String(row?.createdAt ?? row?.created_at ?? ""));

function trendOf(now: number, before: number): StatTrend | undefined {
  if (!before) return undefined;
  const change = Math.round(((now - before) / before) * 100);
  if (change === 0) return { label: "0%", direction: "flat" };
  return {
    label: `${change > 0 ? "+" : "−"}${Math.abs(change)}%`,
    direction: change > 0 ? "up" : "down",
  };
}

/**
 * The shop's numbers for a period you pick: what was sold (net of discounts,
 * without delivery — `financeTotals`, the finance screen's own reckoning), how
 * that compares with the period before, when it came in, what sold most, and
 * where the period's orders stand now. Visits are the shop's all-time count.
 *
 * Plain on purpose: numbers, bars in the text colour, no decoration. For cost
 * and profit, the finance screen goes deeper.
 */
export function StatsView({
  orders = [],
  visits = 0,
  views = 0,
  changeTab,
}: {
  orders?: any[];
  products?: any[];
  categories?: any[];
  visits?: number;
  views?: number;
  changeTab?: (t: string) => void;
}) {
  const [period, setPeriod] = useState<PeriodId>("month");
  const spec = PERIODS.find((p) => p.id === period)!;

  const buckets = useMemo(() => bucketsFor(period), [period]);
  const from = buckets[0]!.from;
  const to = buckets[buckets.length - 1]!.to;
  const length = to - from;

  const { current, previous } = useMemo(() => {
    const current: Row[] = [];
    const previous: Row[] = [];
    for (const order of orders) {
      const at = createdAtOf(order);
      if (Number.isNaN(at)) continue;
      if (at >= from && at < to) current.push(order);
      else if (at >= from - length && at < from) previous.push(order);
    }
    return { current, previous };
  }, [orders, from, to, length]);

  const totals = financeTotals(current as never);
  const before = financeTotals(previous as never);
  const average = totals.orders ? totals.net / totals.orders : 0;
  const cancelled = current.filter((o) => String(o?.status) === "cancelled").length;

  const series = useMemo(
    () =>
      buckets.map((bucket) => ({
        ...bucket,
        net: current.reduce((sum, order) => {
          const at = createdAtOf(order);
          return at >= bucket.from && at < bucket.to ? sum + orderFinance(order as never).net : sum;
        }, 0),
      })),
    [buckets, current],
  );

  const top = useMemo(() => {
    const byProduct = new Map<string, { title: string; units: number; revenue: number }>();
    for (const order of current) {
      if (!isRevenueOrder(order as never)) continue;
      for (const item of Array.isArray(order?.items) ? order.items : []) {
        const units = Math.max(0, Math.floor(Number(item?.quantity) || 0));
        if (!units) continue;
        const key = String(item?.productId ?? item?.title ?? "");
        const entry = byProduct.get(key) ?? {
          title: String(item?.title || "منتج"),
          units: 0,
          revenue: 0,
        };
        entry.units += units;
        entry.revenue += (Number(item?.unitPrice) || 0) * units;
        byProduct.set(key, entry);
      }
    }
    return [...byProduct.values()]
      .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
      .slice(0, 8);
  }, [current]);

  const byStatus = useMemo(() => {
    const counts = new Map<string, number>();
    for (const order of current) {
      const status = String(order?.status ?? "");
      counts.set(status, (counts.get(status) ?? 0) + 1);
    }
    return Object.keys(ORDER_STATUS)
      .map((status) => ({ status, count: counts.get(status) ?? 0 }))
      .filter((row) => row.count > 0);
  }, [current]);

  const conversion = visits > 0 ? (orders.length / visits) * 100 : 0;

  return (
    <AdminPage title="الإحصائيات">
      <div className="space-y-8">
        <Segmented<PeriodId>
          label="المدة"
          value={period}
          onChange={setPeriod}
          block
          className="lg:inline-flex lg:w-auto"
          options={PERIODS.map((p) => ({ value: p.id, label: p.label }))}
        />

        {/* ───────────────────────── Sales ───────────────────────── */}
        <Section
          title="المبيعات"
          description="الطلبات المدفوعة أو المكتملة، دون الملغية."
          actions={
            changeTab ? (
              <Button
                variant="ghost"
                size="sm"
                icon={TrendingUp}
                onClick={() => changeTab("financial_stats")}
              >
                الأرباح
              </Button>
            ) : undefined
          }
        >
          <StatRow>
            <StatTile
              label="صافي المبيعات"
              value={<Money value={totals.net} compact={totals.net >= 100_000_000} />}
              trend={trendOf(totals.net, before.net)}
              hint={before.net ? "عن المدة السابقة" : "بعد الخصم، دون التوصيل"}
            />
            <StatTile
              label="الطلبات"
              value={<Count value={totals.orders} />}
              trend={trendOf(totals.orders, before.orders)}
              hint={cancelled ? `و${formatCount(cancelled)} ملغية` : undefined}
            />
            <StatTile label="متوسط الطلب" value={<Money value={average} />} />
            <StatTile
              label="الخصومات"
              value={<Money value={totals.discount} />}
              hint="كوبونات وإحالات وعروض"
            />
          </StatRow>
          <Panel flush>
            <Bars series={series} caption={spec.caption} total={totals.net} />
          </Panel>
        </Section>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 xl:grid-cols-2 xl:gap-6">
          {/* ───────────────────── Best sellers ───────────────────── */}
          <Section
            title="الأكثر مبيعاً"
            description="حسب قيمة المبيع قبل الخصم."
            actions={
              changeTab ? (
                <Button variant="ghost" size="sm" onClick={() => changeTab("listings_all")}>
                  المنتجات
                </Button>
              ) : undefined
            }
          >
            <Panel flush>
              {top.length === 0 ? (
                <EmptyState icon={Package} title="لا مبيعات في هذه المدة." compact />
              ) : (
                <ol className="divide-y divide-border">
                  {top.map((row, index) => (
                    <li key={`${row.title}-${index}`} className="px-4 py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="flex min-w-0 items-baseline gap-2">
                          <span className="adm-num w-4 shrink-0 text-[13px] font-bold text-muted-foreground tabular-nums">
                            {index + 1}
                          </span>
                          <span className="truncate text-[14.5px] font-semibold text-foreground">
                            {row.title}
                          </span>
                        </span>
                        <Money value={row.revenue} className="shrink-0 font-bold" />
                      </div>
                      <div className="mt-1.5 flex items-center gap-3 ps-6">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-foreground/70"
                            style={{ width: `${(row.revenue / (top[0]!.revenue || 1)) * 100}%` }}
                          />
                        </div>
                        <span className="adm-num shrink-0 text-[12.5px] text-muted-foreground tabular-nums">
                          {formatCount(row.units)} قطعة
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
          </Section>

          {/* ───────────────────── Where orders stand ───────────────────── */}
          <Section title="حالة طلبات المدة" description="كل طلبات المدة، بما فيها الملغية.">
            <Panel flush>
              {byStatus.length === 0 ? (
                <EmptyState title="لا طلبات في هذه المدة." compact />
              ) : (
                <ul className="divide-y divide-border">
                  {byStatus.map(({ status, count }) => {
                    const max = Math.max(...byStatus.map((r) => r.count));
                    return (
                      <li key={status} className="flex items-center gap-3 px-4 py-3">
                        <span className="w-[42%] shrink-0 truncate text-[14px] font-semibold text-foreground">
                          {orderStatus(status).label}
                        </span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-foreground/70"
                            style={{ width: `${(count / max) * 100}%` }}
                          />
                        </div>
                        <Count value={count} className="w-10 shrink-0 text-end font-bold" />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </Section>
        </div>

        {/* ───────────────────────── Visits ───────────────────────── */}
        <Section title="الزيارات" description="منذ البداية.">
          <StatRow columns={3}>
            <StatTile label="الزيارات" value={<Count value={visits} />} />
            <StatTile label="المشاهدات" value={<Count value={views} />} />
            <StatTile
              label="نسبة الشراء"
              value={<span className="adm-num">{conversion.toFixed(1)}%</span>}
              hint="الطلبات ÷ الزيارات"
            />
          </StatRow>
        </Section>
      </div>
    </AdminPage>
  );
}

/** Net sales per bar across the period — the newest bar in full colour. */
function Bars({
  series,
  caption,
  total,
}: {
  series: (Bucket & { net: number })[];
  caption: string;
  total: number;
}) {
  const max = Math.max(1, ...series.map((b) => b.net));
  return (
    <figure className="px-4 pb-3 pt-4">
      <figcaption className="mb-3 flex items-center justify-between text-[13px] font-semibold text-muted-foreground">
        <span>{caption}</span>
        <Money value={total} className="font-bold text-foreground" />
      </figcaption>
      <div
        className={cn("flex h-28 items-end", series.length > 14 ? "gap-[2px]" : "gap-1")}
        role="img"
        aria-label={`صافي المبيعات، ${caption}: ${formatMoney(total)}`}
      >
        {series.map((bucket, i) => (
          <div
            key={bucket.from}
            className="flex h-full min-w-0 flex-1 flex-col justify-end"
            title={`${bucket.label} — ${formatMoney(bucket.net)}`}
          >
            <div
              className={cn(
                "w-full rounded-t-[3px]",
                i === series.length - 1 ? "bg-foreground" : "bg-foreground/15",
              )}
              style={{ height: `${Math.max(bucket.net > 0 ? 6 : 2, (bucket.net / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11.5px] font-semibold text-muted-foreground">
        <span>{series[0]?.label}</span>
        <span>{series[series.length - 1]?.label}</span>
      </div>
    </figure>
  );
}
