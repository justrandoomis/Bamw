import { AlertTriangle } from "lucide-react";

import {
  AdminPage,
  Count,
  Money,
  Panel,
  Section,
  StatRow,
  StatTile,
} from "@/components/admin/kit";
import { financeTotals } from "@/lib/finance";
import { cn } from "@/lib/utils";

/**
 * What the store actually earned.
 *
 * The figures are shown as a chain — Gross, less discounts, less refunds,
 * gives Net; less cost, gives Profit — because a single "صافي الأرباح" number
 * cannot show *where* the margin went, which is the question this screen exists
 * to answer. See `src/lib/finance.ts` for the four errors the previous figure
 * made, all of which pushed profit up.
 */
export function FinancialStatsView({ products, orders }: { products: any[]; orders: any[] }) {
  /*
    Only consulted for lines with no cost snapshot — orders placed before
    checkout started recording one. Every such consultation is surfaced below
    rather than presented as fact, because the catalogue's cost today is not
    what the order cost then.
  */
  const currentCostOf = (productId: unknown) => {
    const product = products.find((p: any) => String(p.id) === String(productId));
    const cost = Number(product?.cost);
    return Number.isFinite(cost) ? cost : undefined;
  };

  const totals = financeTotals(orders || [], currentCostOf);

  /* The chain, top to bottom. A subtotal line closes each step. */
  const chain: { label: string; value: number; hint?: string; total?: boolean }[] = [
    {
      label: "إجمالي المبيعات",
      value: totals.gross,
      hint: "أسعار المنتجات كما هي في الطلبات، قبل الخصم",
    },
    { label: "الخصومات والكوبونات", value: -totals.discount || 0, hint: "ما تم التنازل عنه من الهامش" },
    { label: "المبالغ المُعادة", value: -totals.refunded || 0, hint: "الطلبات الملغاة غير محتسبة أصلاً" },
    {
      label: "صافي المبيعات",
      value: totals.net,
      hint: "ما دفعه الزبون فعلياً مقابل المنتجات",
      total: true,
    },
    { label: "تكلفة البضاعة المباعة", value: -totals.cost || 0, hint: "من التكلفة المسجّلة وقت الطلب" },
    { label: "صافي الأرباح", value: totals.profit, total: true },
  ];

  return (
    <AdminPage
      title="الأرباح والتكلفة"
      subtitle={
        <>
          من <Count value={totals.orders} /> طلب محتسب، منذ البداية.
        </>
      }
    >
      <div className="space-y-8">
        <StatRow columns={3}>
          <StatTile
            label="صافي الأرباح"
            value={<SignedMoney value={totals.profit} />}
            tone={totals.profit < 0 ? "danger" : undefined}
            hint="صافي المبيعات ناقص التكلفة"
          />
          <StatTile
            label="الهامش"
            value={
              totals.margin !== null ? (
                <span className="adm-num">{(totals.margin * 100).toFixed(1)}%</span>
              ) : (
                "—"
              )
            }
            hint="الربح من صافي المبيعات"
          />
          <StatTile
            label="صافي المبيعات"
            value={<Money value={totals.net} />}
            hint="بعد الخصومات والمُعاد"
          />
        </StatRow>

        {totals.costIsEstimated && (
          /* Saying so beats quietly presenting a guess as a fact. */
          <p
            role="status"
            className="flex gap-2 rounded-xl border border-[color-mix(in_oklab,var(--adm-warning)_45%,transparent)] bg-[var(--adm-warning-tint)] px-4 py-3 text-[13.5px] font-semibold leading-relaxed text-[var(--adm-warning-ink)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <Count value={totals.ordersWithEstimatedCost} /> طلب لا يحمل تكلفة مسجّلة وقت الشراء،
              فاستُخدمت تكلفة المنتج الحالية لها — الربح تقديري لهذه الطلبات.
            </span>
          </p>
        )}

        <Section title="من المبيعات إلى الربح">
          <Panel
            flush
            footer={
              totals.shipping > 0 ? (
                /* Collected for the courier, so it is neither revenue nor margin. */
                <p className="text-[13px] leading-relaxed text-muted-foreground">
                  رسوم التوصيل المحصّلة (<Money value={totals.shipping} />) غير محتسبة ضمن المبيعات أو
                  الأرباح.
                </p>
              ) : undefined
            }
          >
            <ul className="divide-y divide-border">
              {chain.map((row) => (
                <li
                  key={row.label}
                  className={cn(
                    "flex min-h-[56px] items-center justify-between gap-4 px-4 py-3",
                    row.total && "bg-muted/60",
                  )}
                >
                  <div className="min-w-0">
                    <div className={cn("text-[15px] lg:text-[14px]", row.total ? "font-extrabold" : "font-semibold")}>
                      {row.label}
                    </div>
                    {row.hint ? (
                      <div className="text-[12.5px] text-muted-foreground">{row.hint}</div>
                    ) : null}
                  </div>
                  <SignedMoney
                    value={row.value}
                    className={cn(
                      "shrink-0 text-[15px] lg:text-[14px]",
                      row.total ? "font-extrabold" : "font-semibold",
                      row.value < 0 && "text-[var(--adm-danger-ink)]",
                    )}
                  />
                </li>
              ))}
            </ul>
          </Panel>
        </Section>
      </div>
    </AdminPage>
  );
}

/**
 * A sum that can be negative. Inside RTL text a bare «-460,000 د.ع» puts the
 * minus on the wrong side; an LTR run keeps «−460,000 د.ع» in reading order.
 */
function SignedMoney({ value, className }: { value: number; className?: string }) {
  if (!(value < 0)) return <Money value={value || 0} className={className} />;
  return (
    <span dir="ltr" className={cn("adm-num whitespace-nowrap tabular-nums", className)}>
      −<Money value={Math.abs(value)} />
    </span>
  );
}
