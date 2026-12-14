import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Eye, EyeOff, Lock, Plus, RotateCcw, Trophy } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";
import {
  DEFAULT_CONTEST_SETTINGS,
  PHASE_LABELS,
  type ContestPhase,
  type ContestSettings,
} from "@/lib/contests";
import type { AdminContestDetail, AdminContestRow } from "@/lib/contests.admin";

import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  formatCount,
  type MenuAction,
  Panel,
  SkeletonText,
  StatusBadge,
  tabPanelId,
  Tabs,
  Toolbar,
  useConfirm,
  useCreateIntent,
  type Tone,
} from "../kit";
import { formatWhen } from "../marketing/time";
import ContestDrawPanel from "./ContestDrawPanel";
import ContestEditor from "./ContestEditor";
import { EntriesPanel, TicketsPanel } from "./ContestEntriesPanel";
import InstagramPanel from "./InstagramPanel";

type DetailTab = "settings" | "entries" | "tickets" | "instagram" | "draw";

/** A contest's phase by meaning: draft is quiet, open is live, ended waits for the draw. */
const PHASE_TONE: Record<ContestPhase, Tone> = {
  draft: "neutral",
  upcoming: "info",
  open: "success",
  ended: "warning",
  drawn: "neutral",
  cancelled: "neutral",
};

const PHASE_ORDER: ContestPhase[] = ["open", "upcoming", "ended", "draft", "drawn", "cancelled"];

function PhaseBadge({ phase }: { phase: ContestPhase }) {
  return (
    <StatusBadge tone={PHASE_TONE[phase]} dot>
      {PHASE_LABELS[phase]}
    </StatusBadge>
  );
}

function PrizeThumb({ src }: { src?: string }) {
  return src ? (
    <img src={src} alt="" className="h-11 w-11 shrink-0 rounded-lg border border-border object-cover" />
  ) : (
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border bg-muted text-muted-foreground">
      <Trophy className="h-5 w-5" aria-hidden="true" />
    </span>
  );
}

function whenLine(row: AdminContestRow): string {
  if (row.phase === "upcoming" && row.startsAt) return `تبدأ ${formatWhen(row.startsAt)}`;
  if ((row.phase === "open" || row.phase === "draft") && row.endsAt)
    return `تنتهي ${formatWhen(row.endsAt)}`;
  if (row.endsAt) return `انتهت ${formatWhen(row.endsAt)}`;
  return row.phase === "open" ? "بلا موعد نهاية" : "";
}

/**
 * «المسابقات» — every contest, and everything about one: its settings, who
 * entered, the tickets handed out, the Instagram comments, the draw and its
 * winners. The draw itself is the server's (`contestAction: draw`) and is
 * published with its seed; nothing here picks a winner.
 */
export default function ContestsManager() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | "new" | null>(null);
  const [filter, setFilter] = useState<ContestPhase | "all">("all");
  const [search, setSearch] = useState("");
  const list = useQuery({ queryKey: ["admin", "contests"], queryFn: () => adminApi.contests() });

  useCreateIntent(() => setSelected("new"), ["contests"]);

  const create = useMutation({
    mutationFn: (settings: ContestSettings) =>
      adminApi.contestAction<{ id: string }>({ action: "save", settings }),
    onSuccess: (data) => {
      toast.success("أُنشئت المسابقة كمسودة. انشرها عندما تكون جاهزة.");
      void queryClient.invalidateQueries({ queryKey: ["admin", "contests"] });
      setSelected(data.id);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const contests = useMemo(() => list.data?.contests ?? [], [list.data]);
  const counts = useMemo(() => {
    const out: Partial<Record<ContestPhase, number>> = {};
    for (const c of contests) out[c.phase] = (out[c.phase] ?? 0) + 1;
    return out;
  }, [contests]);
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return contests.filter(
      (c) =>
        (filter === "all" || c.phase === filter) &&
        (!needle || `${c.title} ${c.prizeTitle}`.toLowerCase().includes(needle)),
    );
  }, [contests, filter, search]);

  if (selected === "new") {
    return (
      <AdminPage
        title="مسابقة جديدة"
        width="narrow"
        back={{ label: "كل المسابقات", onClick: () => setSelected(null) }}
      >
        <ContestEditor
          initial={DEFAULT_CONTEST_SETTINGS}
          locked={false}
          isNew
          saving={create.isPending}
          onSave={(settings) => create.mutateAsync(settings).then(() => undefined)}
        />
      </AdminPage>
    );
  }

  if (selected) {
    return <ContestDetail id={selected} onBack={() => setSelected(null)} />;
  }

  return (
    <AdminPage
      title="المسابقات"
      count={contests.length}
      subtitle="بتذاكر الموقع أو بتعليقات إنستغرام. الفائز يأخذ اللعبة في «ألعابه» مجاناً."
      primaryAction={{ label: "مسابقة جديدة", icon: Plus, onClick: () => setSelected("new") }}
      toolbar={
        <Toolbar
          search={{ value: search, onChange: setSearch, placeholder: "ابحث بالعنوان أو الجائزة" }}
          filters={{
            label: "الحالة",
            single: true,
            value: filter === "all" ? [] : [filter],
            onChange: (next) => setFilter((next[0] as ContestPhase) ?? "all"),
            options: PHASE_ORDER.map((phase) => ({
              id: phase,
              label: PHASE_LABELS[phase],
              count: counts[phase] ?? 0,
            })),
          }}
        />
      }
    >
      <DataList<AdminContestRow>
        label="المسابقات"
        rows={rows}
        rowKey={(c) => c.id}
        onRowClick={(c) => setSelected(c.id)}
        loading={list.isPending}
        empty={
          list.isError ? (
            <EmptyState
              title="تعذّر تحميل المسابقات"
              description={(list.error as Error)?.message}
              action={
                <Button variant="secondary" onClick={() => void list.refetch()}>
                  إعادة المحاولة
                </Button>
              }
              compact
            />
          ) : contests.length ? (
            <EmptyState title="لا مسابقات بهذه الحالة" compact />
          ) : (
            <EmptyState icon={Trophy} title="لا مسابقات بعد" description="أنشئ أول مسابقة." compact />
          )
        }
        columns={[
          {
            key: "title",
            header: "المسابقة",
            cell: (c) => (
              <span className="flex min-w-0 items-center gap-3">
                <PrizeThumb src={c.prizeImage} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{c.title || "بلا عنوان"}</span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">
                    {c.prizeTitle || "بلا جائزة"}
                    {c.drawSource === "instagram" ? " · إنستغرام" : ""}
                  </span>
                </span>
              </span>
            ),
          },
          {
            key: "people",
            header: "المشاركون",
            numeric: true,
            cell: (c) => (
              <span className="block">
                <span className="adm-num block font-semibold">{formatCount(c.participants)}</span>
                <span className="block text-[12px] text-muted-foreground">
                  {formatCount(c.tickets)} تذكرة
                </span>
              </span>
            ),
          },
          {
            key: "when",
            header: "الموعد",
            hideBelow: "lg",
            cell: (c) => <span className="text-muted-foreground">{whenLine(c) || "—"}</span>,
          },
          { key: "phase", header: "الحالة", cell: (c) => <PhaseBadge phase={c.phase} /> },
        ]}
        card={(c) => ({
          leading: <PrizeThumb src={c.prizeImage} />,
          title: c.title || "بلا عنوان",
          subtitle: `${c.prizeTitle || "بلا جائزة"}${c.drawSource === "instagram" ? " · إنستغرام" : ""}`,
          meta: [`${formatCount(c.participants)} مشارك · ${formatCount(c.tickets)} تذكرة`, whenLine(c)]
            .filter(Boolean)
            .join(" · "),
          badge: <PhaseBadge phase={c.phase} />,
        })}
      />
    </AdminPage>
  );
}

const STATUS_NOTE: Record<string, string> = {
  draft: "مسودة: لا يراها الأعضاء حتى تنشرها.",
  closed: "أُغلق الدخول. بانتظار السحب.",
  drawn: "تم السحب.",
  cancelled: "أُلغيت.",
};

function ContestDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [tab, setTab] = useState<DetailTab>("settings");
  const detail = useQuery({
    queryKey: ["admin", "contest", id],
    queryFn: () => adminApi.contest(id),
    refetchInterval: 20_000,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "contest", id] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "contests"] });
  };

  const save = useMutation({
    mutationFn: (settings: ContestSettings) =>
      adminApi.contestAction({ action: "save", contestId: id, settings }),
    onSuccess: () => {
      toast.success("حُفظت الإعدادات");
      refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const status = useMutation({
    mutationFn: (action: string) =>
      adminApi.contestAction<{ refunded?: number }>({ action, contestId: id }),
    onSuccess: (data, action) => {
      toast.success(
        action === "cancel" && data.refunded
          ? `أُلغيت وأُعيد ${data.refunded} موزة للمشاركين`
          : action === "publish"
            ? "نُشرت المسابقة للأعضاء"
            : "تم",
      );
      refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const back = { label: "كل المسابقات", onClick: onBack };

  if (detail.isPending) {
    return (
      <AdminPage title="المسابقة" back={back}>
        <Panel>
          <SkeletonText lines={5} />
        </Panel>
      </AdminPage>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <AdminPage title="المسابقة" back={back}>
        <EmptyState
          title="تعذّر تحميل المسابقة"
          description={(detail.error as Error)?.message}
          action={
            <Button variant="secondary" onClick={() => void detail.refetch()}>
              إعادة المحاولة
            </Button>
          }
        />
      </AdminPage>
    );
  }

  const data: AdminContestDetail = detail.data;
  const contest = data.contest;
  const instagram = contest.settings.drawSource === "instagram";
  const tabs: { value: DetailTab; label: string; count?: number }[] = [
    { value: "settings", label: "الإعدادات" },
    ...(instagram
      ? [{ value: "instagram" as const, label: "إنستغرام", count: data.instagram.comments }]
      : [
          { value: "entries" as const, label: "المشاركون", count: data.stats.participants },
          { value: "tickets" as const, label: "التذاكر" },
        ]),
    { value: "draw", label: "السحب والفائزون" },
  ];
  const activeTab = tabs.some((t) => t.value === tab) ? tab : "settings";

  const act = async (
    action: string,
    question?: { title: string; description?: string; confirmLabel: string; danger?: boolean },
  ) => {
    if (
      question &&
      !(await confirm({
        title: question.title,
        description: question.description,
        confirmLabel: question.confirmLabel,
        tone: question.danger ? "danger" : "default",
      }))
    )
      return;
    status.mutate(action);
  };

  const menu: MenuAction[] = [];
  if (contest.status !== "draft") {
    menu.push({
      label: "كما يراها الأعضاء",
      icon: Eye,
      onSelect: () => window.open(`/banana?contest=${contest.id}`, "_blank", "noopener,noreferrer"),
    });
  }
  if (contest.status === "open") {
    menu.push({
      label: "إنهاء الدخول",
      icon: Lock,
      onSelect: () =>
        void act("close", {
          title: "إنهاء الدخول الآن؟",
          description: "لا يدخل أحد بعدها. يبقى السحب بيدك.",
          confirmLabel: "إنهاء الدخول",
        }),
    });
    if (data.stats.tickets === 0) {
      menu.push({ label: "إخفاء (مسودة)", icon: EyeOff, onSelect: () => void act("unpublish") });
    }
  }
  if (contest.status === "closed") {
    menu.push({ label: "إعادة فتح الدخول", icon: RotateCcw, onSelect: () => void act("reopen") });
  }
  if (contest.status !== "drawn" && contest.status !== "cancelled") {
    menu.push({
      label: "إلغاء المسابقة",
      icon: Ban,
      danger: true,
      separated: true,
      onSelect: () =>
        void act("cancel", {
          title: "إلغاء المسابقة نهائياً؟",
          description: "يُعاد موز من دخل بالموز تلقائياً. لا يمكن التراجع.",
          confirmLabel: "إلغاء المسابقة",
          danger: true,
        }),
    });
  }

  return (
    <AdminPage
      title={contest.settings.title || "بلا عنوان"}
      back={back}
      subtitle={
        <span className="inline-flex flex-wrap items-center gap-2">
          <PhaseBadge phase={contest.phase} />
          <span>
            {contest.status === "open"
              ? `منشورة · ${formatCount(data.stats.participants)} مشارك · ${formatCount(
                  data.stats.tickets,
                )} تذكرة`
              : (STATUS_NOTE[contest.status] ?? "")}
          </span>
        </span>
      }
      primaryAction={
        contest.status === "draft"
          ? {
              label: "نشر للأعضاء",
              loading: status.isPending,
              onClick: () =>
                void act("publish", {
                  title: "نشر المسابقة للأعضاء؟",
                  description: "تظهر في صفحة الموز. لا يتغير مصدر السحب بعد النشر.",
                  confirmLabel: "نشر",
                }),
            }
          : undefined
      }
      secondaryActions={menu.length ? menu : undefined}
    >
      <Tabs<DetailTab>
        label="أقسام المسابقة"
        idPrefix="contest"
        value={activeTab}
        onChange={setTab}
        tabs={tabs}
      />
      <div role="tabpanel" id={tabPanelId("contest", activeTab)} className="pt-4">
        {activeTab === "settings" ? (
          contest.status === "drawn" || contest.status === "cancelled" ? (
            <EmptyState
              title={
                contest.status === "drawn"
                  ? "لا تُعدّل مسابقة تم السحب فيها."
                  : "لا تُعدّل مسابقة ملغاة."
              }
              compact
            />
          ) : (
            <ContestEditor
              key={`${contest.id}:${contest.status}`}
              initial={contest.settings}
              locked={contest.status !== "draft"}
              saving={save.isPending}
              onSave={(settings) => save.mutateAsync(settings).then(() => undefined)}
            />
          )
        ) : activeTab === "entries" ? (
          <EntriesPanel detail={data} onChanged={refresh} />
        ) : activeTab === "tickets" ? (
          <TicketsPanel detail={data} onChanged={refresh} />
        ) : activeTab === "instagram" ? (
          <InstagramPanel detail={data} onChanged={refresh} />
        ) : (
          <ContestDrawPanel detail={data} onChanged={refresh} />
        )}
      </div>
      {dialog}
    </AdminPage>
  );
}
