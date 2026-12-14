import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Check,
  CheckCheck,
  MessageSquareText,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  countKb,
  kbStatusOf,
  splitPhrases,
  splitSteps,
  type KbCounts,
  type KbStatus,
  type StoredKbArticle,
} from "@/lib/support/kb-articles";

import {
  AdminPage,
  Button,
  Count,
  DataList,
  EmptyState,
  Field,
  formatDate,
  formatRelative,
  FormSection,
  Panel,
  Sheet,
  StatusBadge,
  Switch,
  Tabs,
  tabPanelId,
  TextArea,
  TextInput,
  Toolbar,
  useConfirm,
  type Tone,
} from "../kit";
import {
  fetchLearned,
  LEARNED_KEY,
  LEARNED_SUMMARY_KEY,
  LearnedError,
  postLearned,
  type LearnedList,
  type MineRun,
} from "./learnedApi";

type TabId = "pending" | "approved" | "off";

const TAB_STATUS: Record<TabId, KbStatus> = {
  pending: "pending_review",
  approved: "approved",
  off: "disabled",
};

const STATUS: Record<KbStatus, { label: string; tone: Tone }> = {
  pending_review: { label: "بانتظار الموافقة", tone: "warning" },
  approved: { label: "معتمدة", tone: "success" },
  disabled: { label: "مرفوضة", tone: "neutral" },
};

interface Draft {
  title: string;
  match: string;
  steps: string;
  ask: string;
  escalate: boolean;
}

const EMPTY_DRAFT: Draft = { title: "", match: "", steps: "", ask: "", escalate: false };

const draftOf = (row: StoredKbArticle): Draft => ({
  title: row.title ?? "",
  // One phrasing per line in the editor, whatever separated them before.
  match: splitPhrases(row.match).join("\n"),
  steps: row.steps ?? "",
  ask: row.ask ?? "",
  escalate: row.escalate === true,
});

const timesSeen = (row: StoredKbArticle) => Math.max(0, Number(row.usageCount) || 0);
const lastSeen = (row: StoredKbArticle) => row.lastSeenAt || row.updatedAt || row.createdAt || "";

const SORTS = [
  { id: "seen", label: "الأكثر تكراراً" },
  { id: "recent", label: "الأحدث" },
];

/**
 * «إجابات البوت» — the answers the support bot learned from the team's replies
 * in the chats, and the ones the team wrote by hand.
 *
 * A learned answer waits under «بانتظار الموافقة» until an admin approves it
 * (as it is, or after editing); the bot never uses one before that. Every
 * button sends one action naming one answer (or the selected ones); the
 * server applies it to the list as it is now and sends the list back.
 */
export default function LearnedAnswersView({
  onOpenThread,
}: {
  /** Opens a conversation in the inbox. */
  onOpenThread?: (threadId: string) => void;
}) {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const query = useQuery({ queryKey: LEARNED_KEY, queryFn: fetchLearned, staleTime: 30_000 });
  const articles = useMemo(() => query.data?.articles ?? [], [query.data]);
  const counts: KbCounts = query.data?.counts ?? countKb(articles);

  const [tab, setTab] = useState<TabId>("pending");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("seen");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; approve: boolean } | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [fieldError, setFieldError] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [mining, setMining] = useState<{ checked: number; added: number; merged: number } | null>(
    null,
  );
  const stopMining = useRef(false);

  /** The server's list after an action replaces ours, and the badge follows. */
  const take = (data: Pick<LearnedList, "articles" | "counts"> & Partial<LearnedList>) => {
    queryClient.setQueryData<LearnedList>(LEARNED_KEY, (old) => ({
      mining: old?.mining,
      ...data,
    }));
    queryClient.setQueryData(LEARNED_SUMMARY_KEY, { counts: data.counts });
  };

  const run = async (key: string, payload: Record<string, unknown>, done?: string) => {
    setBusy(key);
    try {
      const data = await postLearned(payload);
      take(data);
      if (done) toast.success(done);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذّر الحفظ. حاول مرة أخرى.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const rows = useMemo(() => {
    const want = TAB_STATUS[tab];
    const term = search.trim().toLowerCase();
    const list = articles.filter((row) => {
      if (kbStatusOf(row) !== want) return false;
      if (!term) return true;
      return `${row.title} ${row.match} ${row.steps}`.toLowerCase().includes(term);
    });
    return list.sort((a, b) =>
      sort === "seen"
        ? timesSeen(b) - timesSeen(a) || lastSeen(b).localeCompare(lastSeen(a))
        : lastSeen(b).localeCompare(lastSeen(a)),
    );
  }, [articles, tab, search, sort]);

  const open = openId ? (articles.find((row) => row.id === openId) ?? null) : null;

  const switchTab = (next: TabId) => {
    setTab(next);
    setSelected(new Set());
  };

  const startEdit = (row: StoredKbArticle | null, approve: boolean) => {
    setDraft(row ? draftOf(row) : EMPTY_DRAFT);
    setFieldError(null);
    setOpenId(null);
    setEditing({ id: row?.id ?? null, approve });
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusy("edit");
    setFieldError(null);
    try {
      const data = await postLearned(
        editing.id
          ? { action: "update", id: editing.id, article: draft, approve: editing.approve }
          : { action: "create", article: draft },
      );
      take(data);
      toast.success(
        editing.id ? (editing.approve ? "اعتُمدت الإجابة." : "حُفظت الإجابة.") : "أُضيفت الإجابة.",
      );
      setEditing(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "تعذّر الحفظ. حاول مرة أخرى.";
      setFieldError({ field: error instanceof LearnedError ? error.field : undefined, message });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (ids: string[]) => {
    const many = ids.length > 1;
    const ok = await confirm({
      title: many ? `حذف ${ids.length} إجابات؟` : "حذف الإجابة؟",
      description: "تُحذف نهائياً. إن سأل الزبائن السؤال نفسه مرة أخرى قد يتعلّمه البوت من جديد.",
      confirmLabel: "حذف",
    });
    if (!ok) return;
    const done = await run(
      "delete",
      many ? { action: "bulk", op: "delete", ids } : { action: "delete", id: ids[0] },
      many ? "حُذفت الإجابات." : "حُذفت الإجابة.",
    );
    if (done) {
      setOpenId(null);
      setSelected(new Set());
    }
  };

  const bulk = async (op: "approve" | "reject", ids: string[]) => {
    const done = await run(
      `bulk-${op}`,
      { action: "bulk", op, ids },
      op === "approve" ? `اعتُمدت ${ids.length} إجابة.` : `رُفضت ${ids.length} إجابة.`,
    );
    if (done) setSelected(new Set());
  };

  /** «تعلّم الآن»: one batch per request until the chats are all read. */
  const learn = async () => {
    stopMining.current = false;
    const total = { checked: 0, added: 0, merged: 0 };
    setMining(total);
    try {
      for (let round = 0; round < 30 && !stopMining.current; round++) {
        const result = await postLearned<MineRun>({ action: "mine" });
        if (result.busy) {
          toast.message("البوت يتعلّم الآن في الخلفية. افتح الشاشة بعد دقائق.");
          break;
        }
        total.checked += result.threadsChecked;
        total.added += result.added;
        total.merged += result.merged;
        setMining({ ...total });
        if (result.done) break;
      }
      toast.success(
        total.added
          ? `تعلّم ${total.added} إجابة جديدة تنتظر موافقتك.`
          : total.merged
            ? "لا أسئلة جديدة. زادت مرات تكرار إجابات موجودة."
            : "لا ردود جديدة يتعلّم منها.",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذّر التعلّم الآن. حاول لاحقاً.");
    } finally {
      setMining(null);
      await queryClient.invalidateQueries({ queryKey: LEARNED_KEY });
      await queryClient.invalidateQueries({ queryKey: LEARNED_SUMMARY_KEY });
    }
  };

  const info = query.data?.mining;
  const learning = mining !== null;
  const empty =
    search.trim() !== "" ? (
      <EmptyState compact title="لا نتائج لهذا البحث." description="جرّب كلمة أخرى." />
    ) : tab === "pending" ? (
      <EmptyState
        icon={CheckCheck}
        title="لا إجابات تنتظر موافقتك."
        description="يتعلّم البوت كل يوم من ردود الفريق في المحادثات، وتظهر هنا قبل أن يستخدمها."
      />
    ) : tab === "approved" ? (
      <EmptyState
        icon={MessageSquareText}
        title="لا إجابات معتمدة بعد."
        description="اعتمد إجابة من «بانتظار الموافقة» أو اكتب واحدة بنفسك."
        action={
          <Button icon={Plus} onClick={() => startEdit(null, true)}>
            إضافة إجابة
          </Button>
        }
      />
    ) : (
      <EmptyState compact title="لا إجابات مرفوضة أو موقوفة." />
    );

  return (
    <AdminPage
      title="إجابات البوت"
      subtitle="يتعلّمها البوت من ردود الفريق في المحادثات، ولا يستخدم أي إجابة قبل موافقتك."
      primaryAction={{ label: "إضافة إجابة", icon: Plus, onClick: () => startEdit(null, true) }}
      toolbar={
        <div className="space-y-3">
          <Panel>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <div className="min-w-0 flex-1 text-[13.5px] leading-relaxed">
                {learning ? (
                  <p role="status" aria-live="polite" className="font-semibold">
                    يقرأ المحادثات…{" "}
                    <span className="adm-num tabular-nums">
                      <Count value={mining.checked} />
                    </span>{" "}
                    محادثة،{" "}
                    <span className="adm-num tabular-nums">
                      <Count value={mining.added} />
                    </span>{" "}
                    إجابة جديدة
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    {info?.lastRunAt
                      ? `آخر تعلّم ${formatRelative(info.lastRunAt)}`
                      : "لم يتعلّم البوت من المحادثات بعد."}
                    {info?.inProgress || info?.history ? " · ما زال يقرأ المحادثات القديمة." : ""}
                  </p>
                )}
              </div>
              {learning ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    stopMining.current = true;
                  }}
                >
                  إيقاف
                </Button>
              ) : (
                <Button size="sm" icon={Sparkles} onClick={() => void learn()}>
                  تعلّم الآن
                </Button>
              )}
            </div>
          </Panel>
          <Tabs<TabId>
            label="حالة الإجابات"
            idPrefix="learned"
            value={tab}
            onChange={switchTab}
            tabs={[
              { value: "pending", label: "بانتظار الموافقة", count: counts.pending },
              { value: "approved", label: "معتمدة", count: counts.approved },
              { value: "off", label: "مرفوضة/موقوفة", count: counts.disabled },
            ]}
          />
          <Toolbar
            search={{
              value: search,
              onChange: setSearch,
              placeholder: "ابحث في السؤال أو الإجابة",
            }}
            sort={{ value: sort, onChange: setSort, options: SORTS }}
          />
        </div>
      }
    >
      <div role="tabpanel" id={tabPanelId("learned", tab)}>
        {query.isError && !articles.length ? (
          <div className="rounded-xl border border-border bg-card">
            <EmptyState
              title="تعذّر تحميل الإجابات."
              description="تحقق من الاتصال ثم أعد المحاولة."
              action={
                <Button variant="secondary" onClick={() => void query.refetch()}>
                  إعادة المحاولة
                </Button>
              }
            />
          </div>
        ) : (
          <DataList<StoredKbArticle>
            label="الإجابات"
            rows={rows}
            rowKey={(row) => row.id}
            loading={query.isLoading || query.isFetching}
            onRowClick={(row) => setOpenId(row.id)}
            activeKey={openId}
            empty={empty}
            columns={[
              {
                key: "question",
                header: "يسأل الزبون",
                cell: (row) => (
                  <div className="min-w-0 max-w-[420px]">
                    <p className="truncate font-semibold">{row.title}</p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {splitPhrases(row.match).slice(0, 3).join(" · ")}
                    </p>
                  </div>
                ),
              },
              {
                key: "answer",
                header: "الإجابة",
                hideBelow: "lg",
                cell: (row) => (
                  <p className="line-clamp-2 max-w-[380px] text-[13.5px] text-muted-foreground">
                    {splitSteps(row.steps).join(" · ") || (row.escalate ? "يحوّل للإدارة" : "")}
                  </p>
                ),
              },
              {
                key: "seen",
                header: "تكرر",
                numeric: true,
                cell: (row) => <Count value={timesSeen(row)} />,
              },
              {
                key: "last",
                header: "آخر مرة",
                hideBelow: "lg",
                cell: (row) => (
                  <span className="whitespace-nowrap text-[13px] text-muted-foreground">
                    {formatRelative(lastSeen(row))}
                  </span>
                ),
              },
            ]}
            card={(row) => ({
              title: row.title,
              subtitle: splitSteps(row.steps)[0] ?? (row.escalate ? "يحوّل للإدارة" : ""),
              meta: [
                row.origin === "admin" ? "كتبها الفريق" : `تكرر ${timesSeen(row)} مرة`,
                formatRelative(lastSeen(row)),
              ]
                .filter(Boolean)
                .join(" · "),
            })}
            selection={{
              selected,
              onChange: setSelected,
              actions: (ids) =>
                tab === "approved" ? (
                  <>
                    <Button
                      size="sm"
                      icon={Ban}
                      loading={busy === "bulk-reject"}
                      disabled={busy !== null}
                      onClick={() => void bulk("reject", ids)}
                    >
                      إيقاف
                    </Button>
                    <Button
                      size="sm"
                      variant="dangerQuiet"
                      icon={Trash2}
                      disabled={busy !== null}
                      onClick={() => void remove(ids)}
                    >
                      حذف
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      icon={Check}
                      loading={busy === "bulk-approve"}
                      disabled={busy !== null}
                      onClick={() => void bulk("approve", ids)}
                    >
                      اعتماد
                    </Button>
                    {tab === "pending" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={Ban}
                        loading={busy === "bulk-reject"}
                        disabled={busy !== null}
                        onClick={() => void bulk("reject", ids)}
                      >
                        رفض
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="dangerQuiet"
                        icon={Trash2}
                        disabled={busy !== null}
                        onClick={() => void remove(ids)}
                      >
                        حذف
                      </Button>
                    )}
                  </>
                ),
            }}
          />
        )}
      </div>

      {/* One answer: what the customer asks, the steps, where it came from. */}
      <Sheet
        open={!!open}
        onOpenChange={(next) => !next && setOpenId(null)}
        title={open?.title ?? ""}
        description={
          open ? (
            <StatusBadge tone={STATUS[kbStatusOf(open)].tone}>
              {STATUS[kbStatusOf(open)].label}
            </StatusBadge>
          ) : null
        }
        size="lg"
        dismissible={busy === null}
        footer={open ? detailActions(open) : null}
      >
        {open ? answerDetail(open) : null}
      </Sheet>

      {/* Writing or editing an answer. */}
      <Sheet
        open={!!editing}
        onOpenChange={(next) => !next && busy === null && setEditing(null)}
        title={
          editing?.id ? (editing.approve ? "تعديل ثم اعتماد" : "تعديل الإجابة") : "إضافة إجابة"
        }
        description={
          editing?.id
            ? "عدّل ما يلزم. يستخدمها البوت بعد الاعتماد."
            : "إجابة يكتبها الفريق: يستخدمها البوت فوراً."
        }
        size="lg"
        dismissible={busy === null}
        footer={
          <>
            <Button variant="ghost" disabled={busy !== null} onClick={() => setEditing(null)}>
              إلغاء
            </Button>
            <Button
              variant="primary"
              block
              icon={Check}
              loading={busy === "edit"}
              onClick={() => void saveEdit()}
            >
              {editing?.id ? (editing.approve ? "حفظ واعتماد" : "حفظ") : "إضافة"}
            </Button>
          </>
        }
      >
        <FormSection title="الإجابة">
          {fieldError && !fieldError.field ? (
            <p role="alert" className="text-[13.5px] font-semibold text-[var(--adm-danger-ink)]">
              {fieldError.message}
            </p>
          ) : null}
          <Field
            label="العنوان"
            required
            hint="جملة قصيرة تصف السؤال، يراها الفريق فقط."
            error={fieldError?.field === "title" ? fieldError.message : undefined}
          >
            <TextInput
              value={draft.title}
              maxLength={120}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </Field>
          <Field
            label="كيف يسأل الزبون"
            hint="كل صيغة في سطر: «اللعبة ما تفتح»، «تطلب انترنت»."
            error={fieldError?.field === "match" ? fieldError.message : undefined}
          >
            <TextArea
              rows={4}
              value={draft.match}
              onChange={(event) => setDraft({ ...draft, match: event.target.value })}
            />
          </Field>
          <Field
            label="الخطوات"
            required={!draft.escalate}
            hint="كل خطوة في سطر. يرسلها البوت مرقّمة."
            error={fieldError?.field === "steps" ? fieldError.message : undefined}
          >
            <TextArea
              rows={6}
              value={draft.steps}
              onChange={(event) => setDraft({ ...draft, steps: event.target.value })}
            />
          </Field>
          <Field
            label="سؤال توضيحي"
            hint="اختياري: يسأله البوت حين لا يكون متأكداً أن هذه هي المشكلة."
            error={fieldError?.field === "ask" ? fieldError.message : undefined}
          >
            <TextInput
              value={draft.ask}
              maxLength={300}
              onChange={(event) => setDraft({ ...draft, ask: event.target.value })}
            />
          </Field>
          <Field
            label="تحويل للإدارة"
            inline
            hint="بعد الخطوات يحوّل البوت المحادثة لشخص من الفريق."
          >
            <Switch
              checked={draft.escalate}
              onChange={(escalate) => setDraft({ ...draft, escalate })}
            />
          </Field>
        </FormSection>
      </Sheet>
      {dialog}
    </AdminPage>
  );

  function detailActions(open: StoredKbArticle) {
    const status = kbStatusOf(open);
    const id = open.id;
    return (
      <>
        {status === "approved" ? (
          <Button
            variant="ghost"
            icon={Ban}
            loading={busy === "reject"}
            disabled={busy !== null}
            onClick={() => void run("reject", { action: "reject", id }, "أُوقفت الإجابة.")}
          >
            إيقاف
          </Button>
        ) : status === "pending_review" ? (
          <Button
            variant="ghost"
            icon={Ban}
            loading={busy === "reject"}
            disabled={busy !== null}
            onClick={() =>
              void run("reject", { action: "reject", id }, "رُفضت الإجابة.").then(
                (ok) => ok && setOpenId(null),
              )
            }
          >
            رفض
          </Button>
        ) : null}
        <Button
          icon={Pencil}
          disabled={busy !== null}
          onClick={() => startEdit(open, status !== "approved")}
        >
          {status === "approved" ? "تعديل" : "تعديل ثم اعتماد"}
        </Button>
        {status !== "approved" ? (
          <Button
            variant="primary"
            block
            icon={Check}
            loading={busy === "approve"}
            disabled={busy !== null}
            onClick={() =>
              void run("approve", { action: "approve", id }, "اعتُمدت الإجابة.").then(
                (ok) => ok && setOpenId(null),
              )
            }
          >
            اعتماد
          </Button>
        ) : null}
      </>
    );
  }

  function answerDetail(row: StoredKbArticle) {
    const openThread = onOpenThread;
    const phrases = splitPhrases(row.match);
    const steps = splitSteps(row.steps);
    const sources = row.sources?.length
      ? row.sources
      : row.sourceThreadId
        ? [{ threadId: row.sourceThreadId, messageId: "", at: row.createdAt ?? "" }]
        : [];
    return (
      <div className="space-y-6">
        <section className="space-y-2">
          <h3 className="text-[13px] font-bold text-muted-foreground">يسأل الزبون</h3>
          {phrases.length ? (
            <ul className="space-y-1.5">
              {phrases.map((phrase, index) => (
                <li
                  key={index}
                  className="rounded-lg border border-border bg-muted px-3 py-2 text-[14.5px]"
                >
                  {phrase}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[14px] text-muted-foreground">بلا صيغ: يطابق العنوان فقط.</p>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-[13px] font-bold text-muted-foreground">يجيب البوت</h3>
          {steps.length ? (
            <ol className="list-decimal space-y-1.5 ps-5 text-[14.5px] leading-relaxed marker:font-bold marker:text-muted-foreground">
              {steps.map((step, index) => (
                <li key={index}>{step}</li>
              ))}
            </ol>
          ) : null}
          {row.ask ? (
            <p className="text-[13.5px] text-muted-foreground">
              سؤال توضيحي: <span className="text-foreground">{row.ask}</span>
            </p>
          ) : null}
          {row.escalate ? (
            <p className="text-[13.5px] text-muted-foreground">ثم يحوّل المحادثة للإدارة.</p>
          ) : null}
        </section>

        <section className="space-y-2">
          <h3 className="text-[13px] font-bold text-muted-foreground">من أين جاءت</h3>
          <p className="text-[14px]">
            {row.origin === "admin" ? (
              "كتبها الفريق."
            ) : (
              <>
                تكرر السؤال{" "}
                <b className="adm-num tabular-nums">
                  <Count value={timesSeen(row)} />
                </b>{" "}
                مرة في ردود الفريق
                {lastSeen(row) ? `، آخرها ${formatRelative(lastSeen(row))}` : ""}.
              </>
            )}
          </p>
          {sources.length ? (
            <ul className="divide-y divide-border overflow-clip rounded-xl border border-border">
              {sources.map((source, index) => (
                <li key={`${source.threadId}-${index}`}>
                  <a
                    href={`/admin?tab=messages&thread=${encodeURIComponent(source.threadId)}`}
                    onClick={(event) => {
                      if (!openThread) return;
                      event.preventDefault();
                      openThread(source.threadId);
                    }}
                    className="flex min-h-[48px] items-center justify-between gap-3 px-3 py-2 text-[14px] font-semibold hover:bg-[var(--adm-hover)]"
                  >
                    <span>فتح المحادثة</span>
                    <span className="text-[13px] font-normal text-muted-foreground">
                      {source.at ? formatDate(source.at, { long: true }) : ""}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {row.reviewedAt ? (
            <p className="text-[13px] text-muted-foreground">
              {kbStatusOf(row) === "disabled" ? "رفضها" : "راجعها"} {row.reviewedBy || "مشرف"}{" "}
              {formatRelative(row.reviewedAt)}.
            </p>
          ) : null}
        </section>

        <Button
          variant="dangerQuiet"
          icon={Trash2}
          disabled={busy !== null}
          onClick={() => void remove([row.id])}
        >
          حذف الإجابة
        </Button>
      </div>
    );
  }
}
