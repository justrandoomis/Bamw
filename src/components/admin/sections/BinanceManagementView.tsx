import { useState } from "react";
import { Search, RefreshCw, Zap } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { adminApi } from "@/lib/api";

export function BinanceManagementView() {
  const [activeTab, setActiveTab] = useState<"topups" | "intents" | "logs">("topups");
  const [searchTerm, setSearchTerm] = useState("");

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["admin-binance-topups"],
    queryFn: () => adminApi.getBinanceTopups(),
  });

  const topups = data?.topups || [];
  const intents = data?.intents || [];
  const logs = data?.logs || [];

  const totalCreditedUsdt = topups.reduce(
    (acc: number, t: any) => acc + (t.amount_atomic || 0) / 1_000_000,
    0,
  );

  const pendingIntentsCount = intents.filter((i: any) => i.status === "pending").length;

  const filteredTopups = topups.filter(
    (t: any) =>
      t.user_id?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.transaction_id_masked?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.id?.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const filteredIntents = intents.filter(
    (i: any) =>
      i.user_id?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      i.id?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      i.status?.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const filteredLogs = logs.filter(
    (l: any) =>
      l.user_id?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.intent_id?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.result?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.rejection_reason?.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  return (
    <div className="p-6 space-y-8 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black flex items-center gap-2">
            <Zap className="w-8 h-8 text-amber-500 fill-amber-500" />
            إدارة ومراقبة تعبئة Binance Pay
          </h1>
          <p className="text-xs text-muted-foreground font-medium mt-1">
            سجلات التحقق الآلي والإيداع الفوري عبر Binance Transaction History API
          </p>
        </div>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="flex items-center gap-2 px-4 py-2.5 bg-card border border-border hover:bg-muted/50 rounded-xl text-xs font-bold transition-all shadow-xs"
        >
          <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} />
          تحديث السجلات
        </button>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-card p-5 rounded-2xl border border-border shadow-xs">
          <span className="text-[11px] font-bold text-muted-foreground uppercase">
            إجمالي الرصيد المودع
          </span>
          <div className="text-2xl font-black text-emerald-600 mt-1">
            ${totalCreditedUsdt.toFixed(2)}{" "}
            <span className="text-xs font-bold text-zinc-500">USDT</span>
          </div>
        </div>

        <div className="bg-card p-5 rounded-2xl border border-border shadow-xs">
          <span className="text-[11px] font-bold text-muted-foreground uppercase">
            العمليات المكتملة
          </span>
          <div className="text-2xl font-black text-zinc-900 mt-1">{topups.length}</div>
        </div>

        <div className="bg-card p-5 rounded-2xl border border-border shadow-xs">
          <span className="text-[11px] font-bold text-muted-foreground uppercase">
            طلبات جارية (Pending)
          </span>
          <div className="text-2xl font-black text-amber-600 mt-1">{pendingIntentsCount}</div>
        </div>

        <div className="bg-card p-5 rounded-2xl border border-border shadow-xs">
          <span className="text-[11px] font-bold text-muted-foreground uppercase">
            سجلات التدقيق الأمني
          </span>
          <div className="text-2xl font-black text-blue-600 mt-1">{logs.length}</div>
        </div>
      </div>

      {/* Tabs & Search */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex gap-2">
            <button
              onClick={() => setActiveTab("topups")}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${
                activeTab === "topups"
                  ? "bg-zinc-900 text-white shadow-xs"
                  : "bg-muted/40 text-muted-foreground hover:bg-muted"
              }`}
            >
              العمليات الناجحة ({topups.length})
            </button>
            <button
              onClick={() => setActiveTab("intents")}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${
                activeTab === "intents"
                  ? "bg-zinc-900 text-white shadow-xs"
                  : "bg-muted/40 text-muted-foreground hover:bg-muted"
              }`}
            >
              طلبات التعبئة ({intents.length})
            </button>
            <button
              onClick={() => setActiveTab("logs")}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${
                activeTab === "logs"
                  ? "bg-zinc-900 text-white shadow-xs"
                  : "bg-muted/40 text-muted-foreground hover:bg-muted"
              }`}
            >
              سجل التدقيق ({logs.length})
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="بحث بالمعرف أو المستخدم..."
              className="w-full pl-9 pr-3 py-2 bg-card border border-border rounded-xl text-xs font-medium outline-none focus:ring-2 ring-blue-500/20"
            />
          </div>
        </div>

        {/* Tab 1: Top-Ups Table */}
        {activeTab === "topups" && (
          <div className="bg-card rounded-2xl border border-border shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-muted/40 text-muted-foreground font-bold border-b border-border">
                  <tr>
                    <th className="p-3">معرف العملية</th>
                    <th className="p-3">المستخدم</th>
                    <th className="p-3">المبلغ</th>
                    <th className="p-3">رقم العملية (Masked)</th>
                    <th className="p-3">النوع</th>
                    <th className="p-3">تاريخ الإيداع</th>
                    <th className="p-3">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isLoading ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground">
                        جاري تحميل البيانات...
                      </td>
                    </tr>
                  ) : filteredTopups.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground font-bold">
                        لا توجد عمليات تعبئة مطابقة
                      </td>
                    </tr>
                  ) : (
                    filteredTopups.map((item: any) => (
                      <tr key={item.id} className="hover:bg-muted/20 transition-colors">
                        <td className="p-3 font-mono font-bold text-zinc-900">{item.id}</td>
                        <td className="p-3 font-mono text-muted-foreground">{item.user_id}</td>
                        <td className="p-3 font-black text-emerald-600">
                          +{(item.amount_atomic / 1_000_000).toFixed(2)} USDT
                        </td>
                        <td className="p-3 font-mono">{item.transaction_id_masked}</td>
                        <td className="p-3 text-muted-foreground">{item.order_type || "C2C"}</td>
                        <td className="p-3 text-muted-foreground font-medium">
                          {item.credited_at
                            ? new Date(item.credited_at).toLocaleString("ar-EG")
                            : "—"}
                        </td>
                        <td className="p-3">
                          <span className="bg-emerald-50 text-emerald-700 font-bold px-2.5 py-1 rounded-full text-[10px]">
                            مكتملة ومقيدة
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Intents Table */}
        {activeTab === "intents" && (
          <div className="bg-card rounded-2xl border border-border shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-muted/40 text-muted-foreground font-bold border-b border-border">
                  <tr>
                    <th className="p-3">معرف الطلب</th>
                    <th className="p-3">المستخدم</th>
                    <th className="p-3">المبلغ المتوقع</th>
                    <th className="p-3">المحاولات</th>
                    <th className="p-3">وقت الإنشاء</th>
                    <th className="p-3">انتهاء الصلاحية</th>
                    <th className="p-3">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isLoading ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground">
                        جاري تحميل البيانات...
                      </td>
                    </tr>
                  ) : filteredIntents.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground font-bold">
                        لا توجد طلبات تعبئة مطابقة
                      </td>
                    </tr>
                  ) : (
                    filteredIntents.map((intent: any) => (
                      <tr key={intent.id} className="hover:bg-muted/20 transition-colors">
                        <td className="p-3 font-mono font-bold text-zinc-900">{intent.id}</td>
                        <td className="p-3 font-mono text-muted-foreground">{intent.user_id}</td>
                        <td className="p-3 font-black text-zinc-900">
                          {(intent.expected_amount_atomic / 1_000_000).toFixed(2)} USDT
                        </td>
                        <td className="p-3 font-mono">{intent.verify_attempts} / 5</td>
                        <td className="p-3 text-muted-foreground">
                          {new Date(intent.created_at).toLocaleString("ar-EG")}
                        </td>
                        <td className="p-3 text-muted-foreground">
                          {new Date(intent.expires_at).toLocaleString("ar-EG")}
                        </td>
                        <td className="p-3">
                          <span
                            className={`font-bold px-2.5 py-1 rounded-full text-[10px] ${
                              intent.status === "credited"
                                ? "bg-emerald-50 text-emerald-700"
                                : intent.status === "pending"
                                  ? "bg-amber-50 text-amber-700"
                                  : intent.status === "expired"
                                    ? "bg-zinc-100 text-zinc-600"
                                    : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {intent.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 3: Security Logs Table */}
        {activeTab === "logs" && (
          <div className="bg-card rounded-2xl border border-border shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-muted/40 text-muted-foreground font-bold border-b border-border">
                  <tr>
                    <th className="p-3">معرف السجل</th>
                    <th className="p-3">المستخدم</th>
                    <th className="p-3">رقم العملية المدخل</th>
                    <th className="p-3">النتيجة</th>
                    <th className="p-3">السبب / التفاصيل</th>
                    <th className="p-3">عنوان IP</th>
                    <th className="p-3">الوقت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isLoading ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground">
                        جاري تحميل البيانات...
                      </td>
                    </tr>
                  ) : filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground font-bold">
                        لا توجد سجلات مطابقة
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map((log: any) => (
                      <tr key={log.id} className="hover:bg-muted/20 transition-colors">
                        <td className="p-3 font-mono font-bold text-zinc-900">{log.id}</td>
                        <td className="p-3 font-mono text-muted-foreground">{log.user_id}</td>
                        <td className="p-3 font-mono">{log.input_transaction_id_masked}</td>
                        <td className="p-3">
                          <span
                            className={`font-bold px-2.5 py-1 rounded-full text-[10px] ${
                              log.result === "credited"
                                ? "bg-emerald-50 text-emerald-700"
                                : log.result === "rejected"
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {log.result}
                          </span>
                        </td>
                        <td className="p-3 font-medium text-zinc-700">
                          {log.rejection_reason || "تم التحقق والإيداع بنجاح"}
                        </td>
                        <td className="p-3 font-mono text-muted-foreground">
                          {log.client_ip || "—"}
                        </td>
                        <td className="p-3 text-muted-foreground">
                          {new Date(log.created_at).toLocaleString("ar-EG")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
