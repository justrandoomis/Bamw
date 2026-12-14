import { CheckCircle } from "lucide-react";
import { XCircle } from "./shared";

export function GameRequestsView({
  gameRequests,
  setGameRequests,
}: {
  gameRequests: any[];
  setGameRequests: any;
}) {
  const handleStatus = (id: string, status: string) => {
    setGameRequests(gameRequests.map((r: any) => (r.id === id ? { ...r, status } : r)));
  };

  return (
    <div className="animate-in fade-in duration-300">
      <h1 className="text-[22px] font-bold text-[var(--admin-ink)] mb-6">
        طلبات إضافة ألعاب جديدة
      </h1>
      <div className="border border-border rounded-lg bg-card overflow-hidden shadow-sm">
        <table className="w-full text-sm text-right">
          <thead className="bg-muted font-semibold border-b border-border">
            <tr>
              <th className="px-4 py-3">اسم اللعبة</th>
              <th className="px-4 py-3">المستخدم</th>
              <th className="px-4 py-3">التاريخ</th>
              <th className="px-4 py-3">الحالة</th>
              <th className="px-4 py-3">إجراء</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {gameRequests.map((r: any) => (
              <tr key={r.id} className="hover:bg-muted">
                <td className="px-4 py-3 font-medium">{r.game_name}</td>
                <td className="px-4 py-3 text-muted-foreground">{r.user_name || "مستخدم"}</td>
                <td className="px-4 py-3 text-muted-foreground">
                  {new Date(r.created_at).toLocaleDateString("ar-EG")}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${r.status === "approved" ? "bg-green-100 text-green-700" : r.status === "rejected" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}
                  >
                    {r.status === "approved"
                      ? "مقبول"
                      : r.status === "rejected"
                        ? "مرفوض"
                        : "قيد الانتظار"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleStatus(r.id, "approved")}
                      className="text-green-600 hover:text-green-800"
                    >
                      <CheckCircle className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleStatus(r.id, "rejected")}
                      className="text-red-600 hover:text-red-800"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
