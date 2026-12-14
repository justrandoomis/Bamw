import { Check, Gamepad2, RotateCcw, X } from "lucide-react";
import { useMemo, useState } from "react";

import {
  AdminPage,
  Button,
  EmptyState,
  formatRelative,
  StatusBadge,
  Toolbar,
  type Tone,
} from "@/components/admin/kit";
import { QueueList, QueueStages } from "@/components/admin/services/QueueList";

type Stage = "pending" | "approved" | "rejected";

const STATUS: Record<Stage, { label: string; tone: Tone }> = {
  pending: { label: "بانتظار القرار", tone: "warning" },
  approved: { label: "مقبول", tone: "success" },
  rejected: { label: "مرفوض", tone: "danger" },
};

const stageOf = (r: any): Stage =>
  r?.status === "approved" ? "approved" : r?.status === "rejected" ? "rejected" : "pending";

/**
 * Games members asked the shop to add. A queue: the waiting ones first, each
 * with «قبول» and «رفض» on the row. The list is the store document's
 * `gameRequests`; the dashboard saves it when it changes.
 */
export function GameRequestsView({
  gameRequests,
  setGameRequests,
}: {
  gameRequests: any[];
  setGameRequests: any;
}) {
  const [stage, setStage] = useState<Stage>("pending");
  const [search, setSearch] = useState("");

  const handleStatus = (id: string, status: string) => {
    setGameRequests(gameRequests.map((r: any) => (r.id === id ? { ...r, status } : r)));
  };

  const counts = useMemo(() => {
    const c: Record<Stage, number> = { pending: 0, approved: 0, rejected: 0 };
    for (const r of gameRequests ?? []) c[stageOf(r)] += 1;
    return c;
  }, [gameRequests]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const has = (value: unknown) =>
      String(value ?? "")
        .toLowerCase()
        .includes(term);
    return (gameRequests ?? [])
      .filter((r: any) => stageOf(r) === stage)
      .filter((r: any) => !term || has(r?.game_name) || has(r?.user_name))
      .sort(
        (a: any, b: any) =>
          (Date.parse(b?.created_at ?? "") || 0) - (Date.parse(a?.created_at ?? "") || 0),
      );
  }, [gameRequests, stage, search]);

  return (
    <AdminPage
      title="طلبات الألعاب"
      count={gameRequests?.length ?? 0}
      subtitle="ألعاب طلب الأعضاء إضافتها إلى المتجر."
      toolbar={
        <div className="space-y-3">
          <QueueStages<Stage>
            value={stage}
            onChange={setStage}
            stages={[
              { value: "pending", label: "جديدة", count: counts.pending },
              { value: "approved", label: "مقبولة", count: counts.approved },
              { value: "rejected", label: "مرفوضة", count: counts.rejected },
            ]}
          />
          <Toolbar
            search={{
              value: search,
              onChange: setSearch,
              placeholder: "ابحث باسم اللعبة أو العضو",
            }}
          />
        </div>
      }
    >
      <QueueList
        label="طلبات الألعاب"
        rows={rows}
        rowKey={(r: any) => String(r.id)}
        row={(r: any) => {
          const s = stageOf(r);
          return {
            leading: (
              <span
                aria-hidden
                className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground"
              >
                <Gamepad2 className="h-5 w-5" />
              </span>
            ),
            title: r.game_name || "—",
            badge:
              s === "pending" ? null : (
                <StatusBadge tone={STATUS[s].tone}>{STATUS[s].label}</StatusBadge>
              ),
            meta: `${r.user_name || "مستخدم"} · ${formatRelative(r.created_at)}`,
            actions:
              s === "pending" ? (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Check}
                    onClick={() => handleStatus(r.id, "approved")}
                  >
                    قبول
                  </Button>
                  <Button
                    size="sm"
                    variant="dangerQuiet"
                    icon={X}
                    onClick={() => handleStatus(r.id, "rejected")}
                  >
                    رفض
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={s === "approved" ? X : RotateCcw}
                  onClick={() => handleStatus(r.id, s === "approved" ? "rejected" : "approved")}
                >
                  {s === "approved" ? "تحويل إلى مرفوض" : "قبول بدلاً من ذلك"}
                </Button>
              ),
          };
        }}
        empty={
          <EmptyState
            compact
            icon={Gamepad2}
            title={
              search
                ? "لا طلبات بهذا البحث"
                : stage === "pending"
                  ? "لا طلبات تنتظر."
                  : "لا طلبات هنا بعد."
            }
          />
        }
      />
    </AdminPage>
  );
}
