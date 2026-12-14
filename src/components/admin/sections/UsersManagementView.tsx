import { useState } from "react";
import { Search, Plus, RefreshCw, Users, X } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { RechargeReviewPanel } from "@/components/admin/RechargeReviewPanel";
import { adminApi } from "@/lib/api";

/*
  `MarketSettingsView` lived here and was referenced by nothing.

  It fetched `/api/banana/admin` — an endpoint that does not exist; the real
  ones are `/api/banana` and `/api/admin/banana` — and POSTed to it to save
  the reward rate, the banana price and the promo rate. Ninety lines shipped
  to every admin, wired to a 404, and never rendered. The live editor for
  those three settings is `BananaManagementView`.

  Deleted rather than repaired: a second settings screen for the same three
  numbers is how two screens come to disagree about them.
*/
export function UsersManagementView() {
  const [search, setSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustNote, setAdjustNote] = useState("");
  const [bananAmount, setBananAmount] = useState("");

  const { data, refetch, isLoading } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => adminApi.getUsers(),
  });

  const logsQuery = useQuery({
    queryKey: ["user-logs", selectedUserId],
    queryFn: () => (selectedUserId ? adminApi.getUserLogs(selectedUserId) : null),
    enabled: !!selectedUserId,
  });

  const adjustBalance = useMutation({
    mutationFn: (payload: any) => adminApi.adjustBalance(payload),
    onSuccess: () => {
      toast.success("تم تحديث الرصيد بنجاح");
      setAdjustAmount("");
      setAdjustNote("");
      refetch();
    },
  });

  const approveRecharge = useMutation({
    mutationFn: (requestId: string) => adminApi.approveRecharge(requestId, "Approved by admin"),
    onSuccess: () => {
      toast.success("تمت الموافقة على طلب الشحن");
      refetch();
    },
  });

  const rejectRecharge = useMutation({
    mutationFn: (requestId: string) => adminApi.rejectRecharge(requestId, "Rejected by admin"),
    onSuccess: () => {
      toast.success("تم رفض طلب الشحن");
      refetch();
    },
  });

  const createBananCodeAction = useMutation({
    mutationFn: (amount: number) => adminApi.createBananCode(amount),
    onSuccess: (res: any) => {
      toast.success(`تم إنشاء كود بنانتو: ${res.code.code}`);
      setBananAmount("");
    },
  });

  const filteredUsers =
    data?.users.filter(
      (u: any) =>
        (u?.name || "").toLowerCase().includes((search || "").toLowerCase()) ||
        (u?.username || "").toLowerCase().includes((search || "").toLowerCase()) ||
        (u?.email || "").toLowerCase().includes((search || "").toLowerCase()) ||
        (u?.phone || "").includes(search || ""),
    ) || [];

  if (isLoading) return <div className="p-10 text-center">جاري التحميل...</div>;

  return (
    <div className="w-full p-6 space-y-8 animate-in fade-in duration-300">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-black flex items-center gap-2">
          <Users className="w-8 h-8 text-blue-600" />
          إدارة المستخدمين
        </h1>
      </div>

      {/* Banan Code Generator */}
      <div className="bg-card rounded-3xl p-6 border border-border shadow-sm">
        <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
          <Plus className="w-5 h-5 text-green-600" />
          إنشاء أكواد بنانتو
        </h2>
        <div className="flex gap-2">
          <input
            type="number"
            value={bananAmount}
            onChange={(e) => setBananAmount(e.target.value)}
            placeholder="المبلغ ($)"
            className="flex-1 rounded-xl border border-border px-4 py-2 outline-none bg-muted/30 focus:border-black transition-colors"
          />
          <button
            onClick={() => createBananCodeAction.mutate(Number(bananAmount))}
            disabled={createBananCodeAction.isPending || !bananAmount}
            className="bg-green-600 text-white font-bold px-6 py-2 rounded-xl hover:bg-green-700 transition-colors disabled:opacity-50"
          >
            إنشاء كود
          </button>
        </div>
      </div>

      {/* Recharge Requests — review with the receipt and the member in view */}
      <div className="bg-card rounded-3xl p-6 border border-border shadow-sm">
        <RechargeReviewPanel
          requests={(data?.rechargeRequests ?? []) as any}
          onSettled={() => refetch()}
          compact
        />
      </div>

      {/* Users Table */}
      <div className="bg-card rounded-3xl border border-border shadow-sm overflow-hidden">
        <div className="p-6 border-b border-border bg-muted/30">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground w-5 h-5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="البحث بالاسم، البريد، الهاتف أو المعرف..."
              className="w-full pl-12 pr-4 py-3 rounded-2xl bg-card border border-border outline-none focus:ring-2 ring-blue-500/20"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead>
              <tr className="text-xs text-muted-foreground bg-muted/50 border-b border-border">
                <th className="px-6 py-4 font-bold">المستخدم</th>
                <th className="px-6 py-4 font-bold">التواصل</th>
                <th className="px-6 py-4 font-bold">المحفظة</th>
                <th className="px-6 py-4 font-bold">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredUsers.map((u: any) => (
                <tr key={u.id} className="hover:bg-muted/10 transition-colors">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold">
                        {u.name ? u.name[0] : u.username ? u.username[0] : "👤"}
                      </div>
                      <div>
                        <p className="font-bold text-sm">{u.name}</p>
                        <p className="text-xs text-muted-foreground">
                          @{u.username || "بدون_معرف"}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <p className="text-xs font-medium">{u.email}</p>
                    <p className="text-xs text-muted-foreground">{u.phone}</p>
                  </td>
                  <td className="px-6 py-4">
                    <p className="font-black text-blue-600">{u.walletBalance || 0} $</p>
                  </td>
                  <td className="px-6 py-4">
                    <button
                      onClick={() => setSelectedUserId(u.id)}
                      className="text-xs bg-blue-50 text-blue-600 hover:bg-blue-100 px-3 py-1.5 rounded-lg font-bold transition-colors"
                    >
                      إدارة الرصيد والسجل
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Details Modal */}
      {selectedUserId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-card w-full max-w-2xl rounded-3xl p-6 border border-border shadow-2xl space-y-6 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center sticky top-0 bg-card py-2 border-b border-border mb-4">
              <h2 className="text-lg font-bold">تفاصيل المستخدم ورصيده</h2>
              <button
                onClick={() => setSelectedUserId(null)}
                className="p-2 hover:bg-muted rounded-full transition-colors"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-8">
              <div className="space-y-4">
                <h3 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">
                  تعديل الرصيد يدوياً
                </h3>
                <div className="space-y-3">
                  <input
                    type="number"
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    placeholder="المبلغ (مثال: 50 أو -20)"
                    className="w-full rounded-xl border border-border px-4 py-2 outline-none bg-muted/30 focus:border-black transition-colors"
                  />
                  <input
                    value={adjustNote}
                    onChange={(e) => setAdjustNote(e.target.value)}
                    placeholder="ملاحظة التعديل"
                    className="w-full rounded-xl border border-border px-4 py-2 outline-none bg-muted/30 focus:border-black transition-colors"
                  />
                  <button
                    onClick={() =>
                      adjustBalance.mutate({
                        userId: selectedUserId,
                        amount: Number(adjustAmount),
                        description: adjustNote,
                      })
                    }
                    disabled={adjustBalance.isPending || !adjustAmount}
                    className="w-full bg-blue-600 text-white font-bold py-3 rounded-xl hover:bg-blue-700 transition-colors disabled:opacity-50"
                  >
                    تحديث الرصيد
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="font-bold text-sm text-muted-foreground uppercase tracking-wider">
                  سجل الحركات
                </h3>
                <div className="bg-muted/50 rounded-2xl p-4 max-h-[300px] overflow-y-auto space-y-2 border border-border">
                  {logsQuery.isLoading ? (
                    <div className="flex justify-center py-8">
                      <RefreshCw className="w-6 h-6 animate-spin text-muted-foreground" />
                    </div>
                  ) : logsQuery.data?.logs?.length === 0 ? (
                    <p className="text-center text-xs py-8 text-muted-foreground">
                      لا يوجد حركات مسجلة
                    </p>
                  ) : (
                    logsQuery.data?.logs.map((tx: any) => (
                      <div
                        key={tx.id}
                        className="bg-card p-3 rounded-xl border border-border flex justify-between items-center shadow-sm"
                      >
                        <div className="max-w-[70%]">
                          <p className="text-[11px] font-bold leading-tight line-clamp-2">
                            {tx.description}
                          </p>
                          <p className="text-[10px] text-muted-foreground mt-1">
                            {new Date(tx.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-black shrink-0 ${tx.amount > 0 ? "text-green-600" : "text-rose-600"}`}
                        >
                          {tx.amount > 0 ? "+" : ""}
                          {tx.amount} $
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
