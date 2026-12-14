import { Bell, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  Field,
  KeyValue,
  Sheet,
  StatusBadge,
  TextArea,
  TextInput,
  useConfirm,
  useCreateIntent,
} from "../kit";
import { Note } from "../marketing/parts";
import { formatWhen, wallClockTime } from "../marketing/time";

type Notice = {
  id: string;
  title: string;
  message: string;
  scheduledDate?: string;
  status?: string;
};

const EMPTY = { title: "", message: "", scheduledDate: "" };

/** «مجدول» while its time is ahead, otherwise what was stored. */
function stateOf(n: Notice, now: number) {
  const at = wallClockTime(n.scheduledDate);
  if (Number.isFinite(at) && at > now) return { label: "مجدول", tone: "info" as const };
  if (n.status === "مجدول") return { label: "حان وقته", tone: "neutral" as const };
  return { label: n.status || "محفوظ", tone: "neutral" as const };
}

/**
 * «الإشعارات» — notices written by the admin, kept in the store document.
 *
 * Saving is the dashboard's: `setNotifications` updates the list and the
 * dashboard writes `notifications` to the store, exactly as before. The
 * stored shape (`title`, `message`, `scheduledDate` as typed, `status`) is
 * unchanged.
 */
export function NotificationsView({
  notifications,
  setNotifications,
}: {
  notifications: any[];
  setNotifications: any;
}) {
  const { confirm, dialog } = useConfirm();
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<Notice | null>(null);
  const [newNotif, setNewNotif] = useState(EMPTY);
  const now = Date.now();

  const startNew = () => {
    setNewNotif(EMPTY);
    setCreating(true);
  };
  useCreateIntent(startNew, ["notifications"]);

  const list = useMemo(
    () => (Array.isArray(notifications) ? (notifications as Notice[]).filter(Boolean) : []),
    [notifications],
  );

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
      setNewNotif(EMPTY);
      setCreating(false);
    }
  };

  const remove = async (n: Notice) => {
    const ok = await confirm({
      title: "حذف الإشعار؟",
      description: `«${n.title}» يُحذف من القائمة. لا يمكن التراجع.`,
      confirmLabel: "حذف",
    });
    if (!ok) return;
    setNotifications(notifications.filter((x: any) => x.id !== n.id));
    setViewing(null);
  };

  const when = (n: Notice) =>
    n.scheduledDate ? formatWhen(wallClockTime(n.scheduledDate)) || n.scheduledDate : "فوري";

  return (
    <AdminPage
      title="الإشعارات"
      count={list.length}
      primaryAction={{ label: "إشعار جديد", icon: Plus, onClick: startNew }}
    >
      <div className="space-y-4">
        <Note>تُحفظ هنا كسجل. لا يرسلها المتجر إلى الأعضاء تلقائياً بعد.</Note>
        <DataList<Notice>
          label="الإشعارات"
          rows={list}
          rowKey={(n) => String(n.id)}
          onRowClick={setViewing}
          activeKey={viewing ? String(viewing.id) : null}
          empty={
            <EmptyState
              icon={Bell}
              title="لا إشعارات بعد"
              description="اكتب إشعاراً واختر وقته إن أردت جدولته."
              compact
            />
          }
          columns={[
            {
              key: "title",
              header: "الإشعار",
              cell: (n) => (
                <span className="block min-w-0">
                  <span className="block truncate font-semibold">{n.title}</span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">
                    {n.message}
                  </span>
                </span>
              ),
            },
            { key: "when", header: "الوقت", cell: (n) => when(n) },
            {
              key: "status",
              header: "الحالة",
              cell: (n) => (
                <StatusBadge tone={stateOf(n, now).tone} dot>
                  {stateOf(n, now).label}
                </StatusBadge>
              ),
            },
          ]}
          card={(n) => ({
            title: n.title,
            subtitle: n.message,
            meta: when(n),
            badge: <StatusBadge tone={stateOf(n, now).tone}>{stateOf(n, now).label}</StatusBadge>,
          })}
        />
      </div>

      <Sheet
        open={creating}
        onOpenChange={setCreating}
        title="إشعار جديد"
        description="الوقت بتوقيت بغداد. فارغ = الآن."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              إلغاء
            </Button>
            <Button
              variant="primary"
              block
              disabled={!newNotif.title || !newNotif.message}
              onClick={handleAdd}
            >
              {newNotif.scheduledDate ? "جدولة الإشعار" : "حفظ الإشعار"}
            </Button>
          </>
        }
      >
        <div className="space-y-4 py-2">
          <Field label="العنوان" required>
            <TextInput
              value={newNotif.title}
              onChange={(e) => setNewNotif({ ...newNotif, title: e.target.value })}
              placeholder="عرض خاص"
            />
          </Field>
          <Field label="النص" required>
            <TextArea
              rows={4}
              value={newNotif.message}
              onChange={(e) => setNewNotif({ ...newNotif, message: e.target.value })}
              placeholder="تفاصيل الإشعار"
            />
          </Field>
          <Field label="وقت الجدولة" hint="اختياري.">
            <TextInput
              type="datetime-local"
              dir="ltr"
              value={newNotif.scheduledDate}
              onChange={(e) => setNewNotif({ ...newNotif, scheduledDate: e.target.value })}
            />
          </Field>
        </div>
      </Sheet>

      <Sheet
        open={viewing !== null}
        onOpenChange={(open) => (open ? null : setViewing(null))}
        title={viewing?.title ?? ""}
        footer={
          viewing ? (
            <Button variant="dangerQuiet" block icon={Trash2} onClick={() => void remove(viewing)}>
              حذف الإشعار
            </Button>
          ) : undefined
        }
      >
        {viewing ? (
          <div className="space-y-3 py-2">
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{viewing.message}</p>
            <KeyValue
              items={[
                { label: "الوقت", value: when(viewing) },
                {
                  label: "الحالة",
                  value: (
                    <StatusBadge tone={stateOf(viewing, now).tone}>
                      {stateOf(viewing, now).label}
                    </StatusBadge>
                  ),
                },
              ]}
            />
          </div>
        ) : null}
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
