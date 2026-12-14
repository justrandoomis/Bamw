import { useState } from "react";
import { Trash2, Bell } from "lucide-react";

export function NotificationsView({
  notifications,
  setNotifications,
}: {
  notifications: any[];
  setNotifications: any;
}) {
  const [newNotif, setNewNotif] = useState({ title: "", message: "", scheduledDate: "" });

  const handleAdd = () => {
    if (newNotif.title && newNotif.message) {
      setNotifications([
        {
          ...newNotif,
          id: Date.now().toString(),
          status: newNotif.scheduledDate ? "مجدول" : "تم الإرسال",
        },
        ...notifications,
      ]);
      setNewNotif({ title: "", message: "", scheduledDate: "" });
    }
  };

  return (
    <div className="animate-in fade-in duration-300 pb-10">
      <h1 className="text-[22px] font-bold text-[var(--admin-ink)] mb-6">الإشعارات</h1>

      <div className="bg-card border border-border rounded-lg p-6 mb-8 shadow-sm">
        <h2 className="text-[16px] font-bold mb-4">إرسال / جدولة إشعار جديد</h2>
        <div className="space-y-4 mb-4">
          <div>
            <label className="block text-[13px] text-muted-foreground mb-1">عنوان الإشعار</label>
            <input
              type="text"
              className="w-full border border-border focus:border-black rounded-lg px-3 py-2 text-sm outline-none"
              value={newNotif.title}
              onChange={(e) => setNewNotif({ ...newNotif, title: e.target.value })}
              placeholder="عرض خاص..."
            />
          </div>
          <div>
            <label className="block text-[13px] text-muted-foreground mb-1">نص الإشعار</label>
            <textarea
              className="w-full border border-border focus:border-black rounded-lg px-3 py-2 text-sm outline-none resize-none"
              rows={3}
              value={newNotif.message}
              onChange={(e) => setNewNotif({ ...newNotif, message: e.target.value })}
              placeholder="تفاصيل الإشعار..."
            ></textarea>
          </div>
          <div>
            <label className="block text-[13px] text-muted-foreground mb-1">
              تاريخ ووقت الجدولة (اختياري)
            </label>
            <input
              type="datetime-local"
              className="w-full border border-border focus:border-black rounded-lg px-3 py-2 text-sm outline-none max-w-sm"
              value={newNotif.scheduledDate}
              onChange={(e) => setNewNotif({ ...newNotif, scheduledDate: e.target.value })}
            />
          </div>
        </div>
        <button
          onClick={handleAdd}
          className="bg-[var(--admin-ink)] text-white px-5 py-2 rounded-lg text-sm font-bold hover:bg-black transition-colors flex items-center gap-2"
        >
          <Bell className="w-4 h-4" /> إرسال الإشعار
        </button>
      </div>

      <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-muted text-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-4 py-3">العنوان</th>
                <th className="px-4 py-3">الرسالة</th>
                <th className="px-4 py-3">التاريخ المجدول</th>
                <th className="px-4 py-3">الحالة</th>
                <th className="px-4 py-3">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {notifications.map((n: any) => (
                <tr key={n.id} className="hover:bg-muted">
                  <td className="px-4 py-3 font-medium">{n.title}</td>
                  <td className="px-4 py-3 text-muted-foreground max-w-xs truncate">{n.message}</td>
                  <td className="px-4 py-3 text-muted-foreground" dir="ltr">
                    {n.scheduledDate ? new Date(n.scheduledDate).toLocaleString("ar-EG") : "فوري"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[12px] font-medium ${n.status === "تم الإرسال" ? "bg-[var(--ok-bg)] text-[var(--ok-ink)]" : "bg-orange-100 text-orange-700"}`}
                    >
                      {n.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() =>
                        setNotifications(notifications.filter((x: any) => x.id !== n.id))
                      }
                      className="text-muted-foreground hover:text-red-600 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {notifications.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    لا توجد إشعارات
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
