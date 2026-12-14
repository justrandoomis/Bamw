/*
  Not rendered anywhere: nothing imports or references `OrdersView` — it was an
  inline view in AdminDashboard.tsx that no section switch case reached.
  Moved here unchanged so it can be reviewed and then deleted; do not import it.
*/
import { useState } from "react";
import { Search, Plus, Eye, X } from "lucide-react";

export function OrdersView({ orders, setOrders }: { orders: any[]; setOrders: any }) {
  const [filterStatus, setFilterStatus] = useState<string>("الكل");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [selectedOrderDetails, setSelectedOrderDetails] = useState<any | null>(null);

  const [newOrder, setNewOrder] = useState({
    customer: "",
    total: "",
    status: "بانتظار الدفع",
  });

  const filteredOrders = orders.filter((o: any) => {
    const matchesStatus = filterStatus === "الكل" || o.status === filterStatus;
    const matchesSearch =
      o.customer.toLowerCase().includes(searchTerm.toLowerCase()) ||
      o.id.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const handleUpdateStatus = (orderId: string, newStatus: string) => {
    setOrders(orders.map((o: any) => (o.id === orderId ? { ...o, status: newStatus } : o)));
  };

  const handleCreateOrder = () => {
    if (!newOrder.customer.trim() || !newOrder.total.trim()) return;
    const orderObj = {
      id: `#ORD-${Math.floor(1000 + Math.random() * 9000)}`,
      customer: newOrder.customer.trim(),
      date: new Date().toISOString().split("T")[0],
      total: parseFloat(newOrder.total).toLocaleString("en-US", { minimumFractionDigits: 2 }),
      status: newOrder.status,
    };
    setOrders([orderObj, ...orders]);
    setNewOrder({ customer: "", total: "", status: "بانتظار الدفع" });
    setShowAddModal(false);
  };

  const statusColors: Record<string, string> = {
    مكتمل: "bg-emerald-100 text-emerald-800 border-emerald-200",
    "قيد الشحن": "bg-blue-100 text-blue-800 border-blue-200",
    "بانتظار الدفع": "bg-amber-100 text-amber-800 border-amber-200",
    ملغى: "bg-red-100 text-red-800 border-red-200",
  };

  return (
    <div className="animate-in fade-in duration-300 pb-12">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-[22px] font-bold text-[var(--admin-ink)]">الطلبات والمبيعات</h1>
          <p className="text-xs text-muted-foreground mt-1">
            إدارة وتتبع الطلبات المباشرة وتحديث حالات الشحن والدفع
          </p>
        </div>
        <button
          onClick={() => setShowAddModal(true)}
          className="bg-[var(--admin-ink)] hover:bg-black text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" />
          إضافة طلب يدوي
        </button>
      </div>

      {/* Filter Tabs & Search */}
      <div className="bg-card border border-border rounded-lg p-4 mb-6 shadow-sm flex flex-col sm:flex-row justify-between gap-4">
        <div className="flex flex-wrap gap-1 bg-muted p-1 rounded-lg">
          {["الكل", "بانتظار الدفع", "قيد الشحن", "مكتمل", "ملغى"].map((status) => (
            <button
              key={status}
              onClick={() => setFilterStatus(status)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${filterStatus === status ? "bg-card text-foreground shadow-sm font-bold" : "text-muted-foreground hover:text-foreground"}`}
            >
              {status}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="بحث برقم الطلب أو اسم العميل..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-card border border-border rounded-md py-1.5 pr-9 pl-3 text-xs focus:outline-none focus:border-black transition-colors"
          />
        </div>
      </div>

      {/* Orders Table */}
      <div className="border border-border rounded-lg bg-card overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-muted text-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-4 py-3">رقم الطلب</th>
                <th className="px-4 py-3">العميل</th>
                <th className="px-4 py-3">التاريخ</th>
                <th className="px-4 py-3">الإجمالي</th>
                <th className="px-4 py-3">حالة الطلب</th>
                <th className="px-4 py-3">تحديث الحالة</th>
                <th className="px-4 py-3">التفاصيل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-[14px]">
              {filteredOrders.map((o: any) => (
                <tr key={o.id} className="hover:bg-muted transition-colors">
                  <td className="px-4 py-3 font-medium text-[var(--admin-ink)]" dir="ltr">
                    {o.id}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[var(--admin-ink)]">{o.customer}</td>
                  <td className="px-4 py-3 text-muted-foreground text-xs">{o.date}</td>
                  <td className="px-4 py-3 font-bold text-foreground" dir="ltr">
                    د.ع {o.total}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-bold border ${statusColors[o.status] || "bg-muted text-foreground"}`}
                    >
                      {o.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={o.status}
                      onChange={(e) => handleUpdateStatus(o.id, e.target.value)}
                      className="text-xs bg-muted border border-border rounded-md px-2 py-1 focus:outline-none focus:border-black cursor-pointer"
                    >
                      <option value="بانتظار الدفع">بانتظار الدفع</option>
                      <option value="قيد الشحن">قيد الشحن</option>
                      <option value="مكتمل">مكتمل</option>
                      <option value="ملغى">ملغى</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => setSelectedOrderDetails(o)}
                      className="text-xs text-blue-600 hover:text-blue-800 font-semibold underline flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" /> عرض
                    </button>
                  </td>
                </tr>
              ))}
              {filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    لا توجد طلبات تطابق الفلتر المحدد
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Order Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-card rounded-xl max-w-md w-full p-6 shadow-xl animate-in zoom-in-95">
            <h2 className="text-lg font-bold mb-4">إضافة طلب يدوي جديد</h2>
            <div className="space-y-4 mb-6">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  اسم العميل
                </label>
                <input
                  type="text"
                  placeholder="مثال: محمد علي"
                  value={newOrder.customer}
                  onChange={(e) => setNewOrder({ ...newOrder, customer: e.target.value })}
                  className="w-full border border-border rounded-lg p-2.5 text-sm focus:outline-none focus:border-black"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  المبلغ الإجمالي (د.ع)
                </label>
                <input
                  type="number"
                  placeholder="مثال: 1500"
                  value={newOrder.total}
                  onChange={(e) => setNewOrder({ ...newOrder, total: e.target.value })}
                  className="w-full border border-border rounded-lg p-2.5 text-sm focus:outline-none focus:border-black"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  حالة الطلب الأولية
                </label>
                <select
                  value={newOrder.status}
                  onChange={(e) => setNewOrder({ ...newOrder, status: e.target.value })}
                  className="w-full border border-border rounded-lg p-2.5 text-sm focus:outline-none focus:border-black bg-card"
                >
                  <option value="بانتظار الدفع">بانتظار الدفع</option>
                  <option value="قيد الشحن">قيد الشحن</option>
                  <option value="مكتمل">مكتمل</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
              >
                إلغاء
              </button>
              <button
                onClick={handleCreateOrder}
                className="px-5 py-2 bg-black text-white rounded-lg text-sm font-bold"
              >
                حفظ الطلب
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Order Details Modal */}
      {selectedOrderDetails && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-card rounded-xl max-w-md w-full p-6 shadow-xl animate-in zoom-in-95">
            <div className="flex justify-between items-center mb-4 border-b pb-3">
              <h2 className="text-lg font-bold">تفاصيل الطلب {selectedOrderDetails.id}</h2>
              <button
                onClick={() => setSelectedOrderDetails(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm mb-6">
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">اسم العميل:</span>
                <span className="font-bold text-foreground">{selectedOrderDetails.customer}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">تاريخ الطلب:</span>
                <span className="font-medium text-foreground">{selectedOrderDetails.date}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">المبلغ الإجمالي:</span>
                <span className="font-bold text-foreground" dir="ltr">
                  د.ع {selectedOrderDetails.total}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-muted-foreground">الحالة الحالية:</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${statusColors[selectedOrderDetails.status]}`}
                >
                  {selectedOrderDetails.status}
                </span>
              </div>
            </div>
            <button
              onClick={() => setSelectedOrderDetails(null)}
              className="w-full py-2 bg-muted hover:bg-muted text-foreground rounded-lg text-sm font-bold"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
