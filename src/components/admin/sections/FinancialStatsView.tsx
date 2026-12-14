import { financeTotals } from "@/lib/finance";
import { BarChart2, PieChart } from "lucide-react";

/**
 * What the store actually earned.
 *
 * The five figures are shown as a chain — Gross, less discounts, less refunds,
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
  const iqd = (value: number) => `${Math.round(value).toLocaleString()} د.ع`;

  const chain: { label: string; value: number; tone: string; hint?: string }[] = [
    {
      label: "إجمالي المبيعات (قبل الخصم)",
      value: totals.gross,
      tone: "text-emerald-600",
      hint: "مجموع أسعار المنتجات كما هي في الطلبات",
    },
    {
      label: "الخصومات والكوبونات",
      value: -totals.discount,
      tone: "text-amber-600",
      hint: "ما تم التنازل عنه من الهامش",
    },
    {
      label: "المبالغ المُعادة",
      value: -totals.refunded,
      tone: "text-amber-600",
      hint: "الطلبات الملغاة غير محتسبة أصلاً",
    },
    {
      label: "صافي المبيعات",
      value: totals.net,
      tone: "text-emerald-700",
      hint: "ما دفعه الزبون فعلياً مقابل المنتجات",
    },
    {
      label: "تكلفة البضاعة المباعة",
      value: -totals.cost,
      tone: "text-rose-600",
      hint: "من التكلفة المسجّلة وقت الطلب",
    },
  ];

  return (
    <div className="p-6 space-y-8 animate-in fade-in duration-300">
      <h1 className="text-2xl font-black flex items-center gap-2">
        <BarChart2 className="w-8 h-8 text-indigo-600" />
        التكلفة والأرباح
      </h1>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        {chain.map((row) => (
          <div key={row.label} className="bg-card p-5 rounded-3xl border border-border shadow-sm">
            <p className="text-muted-foreground text-xs font-bold mb-1">{row.label}</p>
            <p className={`text-2xl font-black ${row.tone}`} dir="ltr">
              {iqd(row.value)}
            </p>
            {row.hint && <p className="mt-1 text-[11px] text-muted-foreground">{row.hint}</p>}
          </div>
        ))}
      </div>

      <div className="bg-card p-6 rounded-3xl border border-border shadow-sm">
        <p className="text-muted-foreground text-sm font-bold mb-1">صافي الأرباح</p>
        <p
          className={`text-4xl font-black ${totals.profit >= 0 ? "text-blue-600" : "text-rose-600"}`}
          dir="ltr"
        >
          {iqd(totals.profit)}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          صافي المبيعات ناقص التكلفة، من {totals.orders.toLocaleString()} طلب محتسب
          {totals.margin !== null && <> · هامش {(totals.margin * 100).toFixed(1)}%</>}
        </p>
        {totals.shipping > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            {/* Collected for the courier, so it is neither revenue nor margin. */}
            رسوم التوصيل المحصّلة ({iqd(totals.shipping)}) غير محتسبة ضمن المبيعات أو الأرباح
          </p>
        )}
        {totals.costIsEstimated && (
          <p className="mt-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-700">
            {/* Saying so beats quietly presenting a guess as a fact. */}
            {totals.ordersWithEstimatedCost.toLocaleString()} طلب لا يحمل تكلفة مسجّلة وقت الشراء،
            فاستُخدمت تكلفة المنتج الحالية لها — الرقم تقديري لهذه الطلبات
          </p>
        )}
      </div>

      <div className="bg-card p-8 rounded-3xl border border-border shadow-sm h-[400px] flex items-center justify-center">
        <div className="text-center space-y-2">
          <PieChart className="w-12 h-12 text-muted-foreground mx-auto opacity-20" />
          <p className="text-muted-foreground font-bold italic">
            الرسوم البيانية التفصيلية قيد التطوير...
          </p>
        </div>
      </div>
    </div>
  );
}
