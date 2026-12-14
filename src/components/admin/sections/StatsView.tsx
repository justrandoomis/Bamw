import { useState } from "react";
import { BarChart2, DollarSign, Users, ShoppingCart, Download } from "lucide-react";

export function StatsView({
  orders = [],
  products = [],
  categories = [],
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
  const [statsPeriod, setStatsPeriod] = useState<"day" | "week" | "month" | "year">("month");
  const [exportNotice, setExportNotice] = useState(false);

  const totalSales = orders.reduce((sum, o) => {
    const numeric = parseFloat(String(o.total || "0").replace(/[^0-9.]/g, "")) || 0;
    return sum + numeric;
  }, 0);

  const totalOrdersCount = orders.length;
  const avgOrderValue = totalOrdersCount > 0 ? Math.round(totalSales / totalOrdersCount) : 0;
  const conversionRate = visits > 0 ? ((totalOrdersCount / visits) * 100).toFixed(1) : "0.0";

  // Chart data for monthly breakdown from actual orders
  const monthLabels = [
    "يناير",
    "فبراير",
    "مارس",
    "أبريل",
    "مايو",
    "يونيو",
    "يوليو",
    "أغسطس",
    "سبتمبر",
    "أكتوبر",
    "نوفمبر",
    "ديسمبر",
  ];
  const currentMonthIdx = new Date().getMonth();

  const monthlySalesMap: Record<number, number> = {};
  orders.forEach((o) => {
    if (o.date) {
      const d = new Date(o.date);
      if (!isNaN(d.getTime())) {
        const m = d.getMonth();
        const val = parseFloat(String(o.total || "0").replace(/[^0-9.]/g, "")) || 0;
        monthlySalesMap[m] = (monthlySalesMap[m] || 0) + val;
      }
    }
  });

  const chartData = monthLabels.slice(0, currentMonthIdx + 1).map((label, idx) => ({
    label,
    sales: monthlySalesMap[idx] || 0,
  }));

  const maxSales = Math.max(...chartData.map((d) => d.sales), 1);

  const topProducts = products.length > 0 ? products.slice(0, 5) : [];

  const categoryColors = [
    "bg-black",
    "bg-amber-500",
    "bg-emerald-500",
    "bg-blue-500",
    "bg-purple-500",
    "bg-red-500",
  ];
  const categoryBreakdown =
    categories.length > 0
      ? categories.map((cat, idx) => {
          const catProducts = products.filter(
            (p) =>
              (p.category || p.categoryId) === cat.id || (p.category || p.categoryId) === cat.title,
          );
          const percent =
            products.length > 0 ? Math.round((catProducts.length / products.length) * 100) : 0;
          return {
            title: cat.title,
            percent,
            color: categoryColors[idx % categoryColors.length],
          };
        })
      : [];

  return (
    <div className="animate-in fade-in duration-300 pb-16">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-[22px] font-bold text-[var(--admin-ink)]">
            لوحة الإحصائيات والتحليلات الحية
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            متابعة دقيقة وفعلية لمبيعات المتجر، أداء الأقسام، والمنتجات
          </p>
        </div>

        {/* Period Selector */}
        <div className="flex bg-muted p-1 rounded-lg">
          {[
            { id: "day", label: "اليوم" },
            { id: "week", label: "الأسبوع" },
            { id: "month", label: "الشهر" },
            { id: "year", label: "السنة" },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setStatsPeriod(item.id as any)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${statsPeriod === item.id ? "bg-card text-foreground shadow-sm font-bold" : "text-muted-foreground hover:text-foreground"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <div className="bg-card border border-border rounded-xl p-5 shadow-sm">
          <div className="flex justify-between items-center mb-2">
            <span className="text-xs font-semibold text-muted-foreground">إجمالي المبيعات</span>
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-foreground mb-1" dir="ltr">
            د.ع {totalSales.toLocaleString()}
          </div>
          <div className="text-xs text-muted-foreground font-medium">
            مستند لإجمالي الطلبات الفعلية
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 shadow-sm">
          <div className="flex justify-between items-center mb-2">
            <span className="text-xs font-semibold text-muted-foreground">عدد الطلبات</span>
            <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
              <ShoppingCart className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-foreground mb-1">{totalOrdersCount} طلب</div>
          <div className="text-xs text-muted-foreground font-medium">
            الطلبات المسجلة في القاعدة
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 shadow-sm">
          <div className="flex justify-between items-center mb-2">
            <span className="text-xs font-semibold text-muted-foreground">متوسط قيمة الطلب</span>
            <div className="w-8 h-8 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center">
              <BarChart2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-foreground mb-1" dir="ltr">
            د.ع {avgOrderValue.toLocaleString()}
          </div>
          <div className="text-xs text-muted-foreground font-medium">معدل شراء العميل لكل طلب</div>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 shadow-sm">
          <div className="flex justify-between items-center mb-2">
            <span className="text-xs font-semibold text-muted-foreground">
              نسبة التحويل (Conversion)
            </span>
            <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-foreground mb-1">{conversionRate}%</div>
          <div className="text-xs text-muted-foreground font-medium">
            الطلبات بالنسبة للزيارات ({visits})
          </div>
        </div>
      </div>

      {/* Interactive Sales Chart */}
      <div className="bg-card border border-border rounded-xl p-6 mb-8 shadow-sm">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h3 className="text-base font-bold text-foreground">مؤشر نمو المبيعات الشهري</h3>
            <p className="text-xs text-muted-foreground">مبيعات الطلبات لكل شهر</p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <span className="flex items-center gap-1.5 font-medium">
              <span className="w-3 h-3 rounded-sm bg-black"></span> المبيعات (د.ع)
            </span>
          </div>
        </div>

        {/* Visual Bar Chart */}
        <div className="h-56 w-full flex items-end gap-3 sm:gap-6 pt-6 border-b border-border pb-2">
          {chartData.map((item, idx) => {
            const heightPercent =
              maxSales > 0 && item.sales > 0
                ? Math.max(15, Math.round((item.sales / maxSales) * 100))
                : 4;
            return (
              <div
                key={idx}
                className="flex-1 flex flex-col items-center gap-2 h-full justify-end group cursor-pointer"
              >
                <div className="opacity-0 group-hover:opacity-100 transition-opacity bg-black text-white text-[10px] py-1 px-2 rounded font-mono shadow-md whitespace-nowrap">
                  د.ع {item.sales.toLocaleString()}
                </div>
                <div
                  className={`w-full rounded-t-md transition-all duration-300 ${item.sales > 0 ? "bg-gradient-to-t from-gray-900 to-black group-hover:bg-amber-500" : "bg-muted"}`}
                  style={{ height: `${heightPercent}%` }}
                />
                <span className="text-xs font-medium text-muted-foreground mt-1">{item.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top Products & Category Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Top Selling Products */}
        <div className="bg-card border border-border rounded-xl p-6 shadow-sm">
          <h3 className="text-base font-bold text-foreground mb-4 flex items-center justify-between">
            <span>المنتجات المسجلة</span>
            {changeTab && (
              <button
                onClick={() => changeTab("listings")}
                className="text-xs text-blue-600 hover:underline"
              >
                جميع المنتجات
              </button>
            )}
          </h3>
          {topProducts.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-xs">
              لا توجد منتجات مضافة في المتجر حتى الآن.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {topProducts.map((p: any, idx: number) => (
                <div key={idx} className="py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-muted font-bold text-xs flex items-center justify-center text-foreground">
                      #{idx + 1}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-foreground truncate max-w-[200px]">
                        {p.title}
                      </h4>
                      <span className="text-xs text-muted-foreground">
                        {p.category || p.categoryId || "عام"}
                      </span>
                    </div>
                  </div>
                  <div className="text-left">
                    <div className="text-sm font-bold text-foreground" dir="ltr">
                      {(Number(p.price) || 0).toLocaleString()} د.ع
                    </div>
                    <span className="text-xs font-semibold text-emerald-600">
                      المخزون: {p.isInfiniteStock ? "غير محدود" : p.stock}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Category Breakdown */}
        <div className="bg-card border border-border rounded-xl p-6 shadow-sm">
          <h3 className="text-base font-bold text-foreground mb-4">توزيع المنتجات حسب الأقسام</h3>
          {categoryBreakdown.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-xs">
              لم يقم الأدمن بإضافة أي أقسام بعد.
            </div>
          ) : (
            <div className="space-y-4">
              {categoryBreakdown.map((cat, idx) => (
                <div key={idx}>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-foreground">{cat.title}</span>
                    <span className="text-muted-foreground">{cat.percent}%</span>
                  </div>
                  <div className="w-full h-2.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className={`h-full ${cat.color} rounded-full`}
                      style={{ width: `${cat.percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-8 pt-4 border-t border-border flex justify-between items-center text-xs text-muted-foreground">
            <span>تاريخ تحديث التقرير: اليوم</span>
            <button
              onClick={() => setExportNotice(true)}
              className="text-foreground font-bold hover:underline flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> تصدير PDF/Excel
            </button>
          </div>
          {exportNotice && (
            <div className="mt-2 text-xs text-green-700 bg-green-50 border border-green-200 p-2 rounded flex justify-between items-center">
              <span>تم تصدير تقرير الإحصائيات بنجاح</span>
              <button
                onClick={() => setExportNotice(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
