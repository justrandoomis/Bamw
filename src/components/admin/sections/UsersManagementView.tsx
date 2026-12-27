import { useMutation, useQuery } from "@tanstack/react-query";
import { History, Ticket, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  Field,
  formatDate,
  formatRelative,
  KeyValue,
  Money,
  Panel,
  Sheet,
  SkeletonText,
  StatusBadge,
  Toolbar,
} from "@/components/admin/kit";
import { RechargeReviewPanel } from "@/components/admin/RechargeReviewPanel";
import { WalletAdjustment } from "@/components/admin/WalletAdjustment";
import { adminApi } from "@/lib/api";
import { LtrInput } from "@/components/admin/services/LtrInput";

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

type Member = Record<string, any>;

const PAGE = 50;

const FILTERS = [
  { id: "balance", label: "لديه رصيد" },
  { id: "admin", label: "مشرفون" },
] as const;

const SORTS = [
  { id: "new", label: "الأحدث" },
  { id: "balance", label: "الأعلى رصيداً" },
  { id: "name", label: "الاسم" },
];

const nameOf = (u: Member) => String(u?.name || u?.username || u?.email || "بدون اسم");
const balanceOf = (u: Member) => Number(u?.walletBalance) || 0;

function SignedDinars({ value }: { value: number }) {
  const n = Number(value) || 0;
  return (
    <span
      className={
        n < 0
          ? "adm-num shrink-0 font-bold text-[var(--adm-danger-ink)]"
          : "adm-num shrink-0 font-bold text-foreground"
      }
    >
      {n > 0 ? "+" : n < 0 ? "−" : ""}
      <Money value={Math.abs(n)} />
    </span>
  );
}

function Avatar({ user }: { user: Member }) {
  const letter = nameOf(user).trim().charAt(0) || "؟";
  return (
    <span
      aria-hidden
      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-[15px] font-bold text-muted-foreground"
    >
      {letter}
    </span>
  );
}

/**
 * The members: find one fast (name, handle, email or phone), open them in a
 * sheet to see their wallet history and correct the balance. Top-up requests
 * that wait for a decision sit above the list, because they are the work.
 */
export function UsersManagementView() {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<string[]>([]);
  const [sort, setSort] = useState("new");
  const [shown, setShown] = useState(PAGE);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [rechargeHistoryOpen, setRechargeHistoryOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);

  const { data, refetch, isLoading, isError } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => adminApi.getUsers(),
  });

  const users = useMemo(() => (data?.users ?? []) as Member[], [data]);
  const recharge = useMemo(() => (data?.rechargeRequests ?? []) as Member[], [data]);
  const pendingRecharge = recharge.filter((r) => r?.status === "pending").length;

  const counts = useMemo(
    () => ({
      balance: users.filter((u) => balanceOf(u) > 0).length,
      admin: users.filter((u) => Boolean(u?.isAdmin)).length,
    }),
    [users],
  );

  const rows = useMemo(() => {
    const raw = search.trim();
    const term = raw.toLowerCase();
    const has = (value: unknown) =>
      String(value || "")
        .toLowerCase()
        .includes(term);
    const list = users.filter((u) => {
      if (filters.includes("balance") && balanceOf(u) <= 0) return false;
      if (filters.includes("admin") && !u?.isAdmin) return false;
      if (!term) return true;
      return (
        has(u?.name) ||
        has(u?.username) ||
        has(u?.email) ||
        String(u?.phone || "").includes(raw) ||
        String(u?.memberNo || "").includes(raw)
      );
    });
    const sorted = [...list];
    if (sort === "balance") sorted.sort((a, b) => balanceOf(b) - balanceOf(a));
    else if (sort === "name") sorted.sort((a, b) => nameOf(a).localeCompare(nameOf(b), "ar"));
    else
      sorted.sort(
        (a, b) => (Date.parse(b?.createdAt ?? "") || 0) - (Date.parse(a?.createdAt ?? "") || 0),
      );
    return sorted;
  }, [users, search, filters, sort]);

  const selected = users.find((u) => String(u.id) === selectedUserId) ?? null;
  const visible = rows.slice(0, shown);
  const narrowed = Boolean(search.trim() || filters.length);

  return (
    <AdminPage
      title="المستخدمون"
      count={isLoading ? undefined : users.length}
      secondaryActions={[
        { label: "إنشاء كود بنانتو", icon: Ticket, onSelect: () => setCodeOpen(true) },
        ...(recharge.length && pendingRecharge === 0
          ? [
              {
                label: "سجل طلبات الشحن",
                icon: History,
                onSelect: () => setRechargeHistoryOpen(true),
              },
            ]
          : []),
      ]}
      toolbar={
        <Toolbar
          search={{
            value: search,
            onChange: (v) => {
              setSearch(v);
              setShown(PAGE);
            },
            placeholder: "ابحث بالاسم أو البريد أو الهاتف",
          }}
          filters={{
            label: "عرض",
            value: filters,
            onChange: (v) => {
              setFilters(v);
              setShown(PAGE);
            },
            options: FILTERS.map((f) => ({ id: f.id, label: f.label, count: counts[f.id] })),
          }}
          sort={{ value: sort, onChange: setSort, options: SORTS }}
          summary={narrowed ? `${rows.length} نتيجة` : undefined}
        />
      }
    >
      <div className="space-y-8">
        {pendingRecharge > 0 ? (
          /* Top-ups that wait for a decision come first: they are the work. */
          <Panel>
            <RechargeReviewPanel
              requests={recharge as any}
              onSettled={() => void refetch()}
              compact
            />
          </Panel>
        ) : null}

        {isError ? (
          <EmptyState
            title="تعذّر تحميل المستخدمين"
            description="تحقق من الاتصال ثم أعد المحاولة."
            action={
              <Button variant="secondary" onClick={() => void refetch()}>
                إعادة المحاولة
              </Button>
            }
          />
        ) : (
          <DataList<Member>
            label="المستخدمون"
            rows={visible}
            rowKey={(u) => String(u.id)}
            loading={isLoading}
            onRowClick={(u) => setSelectedUserId(String(u.id))}
            activeKey={selectedUserId}
            columns={[
              {
                key: "user",
                header: "المستخدم",
                cell: (u) => (
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar user={u} />
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-semibold">
                        <span className="truncate">{nameOf(u)}</span>
                        {u.isAdmin ? <StatusBadge tone="info">مشرف</StatusBadge> : null}
                      </p>
                      <p className="truncate text-[13px] text-muted-foreground" dir="ltr">
                        {u.username ? `@${u.username}` : "—"}
                      </p>
                    </div>
                  </div>
                ),
              },
              {
                key: "contact",
                header: "التواصل",
                hideBelow: "lg",
                cell: (u) => (
                  <div className="min-w-0 text-[13px]">
                    <p className="truncate" dir="ltr">
                      {u.email || "—"}
                    </p>
                    <p className="truncate text-muted-foreground" dir="ltr">
                      {u.phone || ""}
                    </p>
                  </div>
                ),
              },
              {
                key: "joined",
                header: "انضم",
                hideBelow: "xl",
                cell: (u) => (
                  <span className="text-[13px] text-muted-foreground">
                    {formatRelative(u.createdAt)}
                  </span>
                ),
              },
              {
                key: "balance",
                header: "الرصيد",
                numeric: true,
                cell: (u) => <Money value={balanceOf(u)} />,
              },
            ]}
            card={(u) => ({
              leading: <Avatar user={u} />,
              title: nameOf(u),
              subtitle: (
                <span dir="ltr">{u.phone || (u.username ? `@${u.username}` : u.email || "")}</span>
              ),
              trailing: <Money value={balanceOf(u)} />,
              badge: u.isAdmin ? <StatusBadge tone="info">مشرف</StatusBadge> : undefined,
            })}
            loadMore={{
              hasMore: rows.length > shown,
              onLoadMore: () => setShown((n) => n + PAGE),
            }}
            empty={
              <EmptyState
                icon={Users}
                compact
                title={narrowed ? "لا أحد بهذا البحث" : "لا مستخدمين بعد"}
                description={narrowed ? "جرّب كلمة أخرى أو أزل التصفية." : undefined}
              />
            }
          />
        )}
      </div>

      <MemberSheet
        user={selected}
        onClose={() => setSelectedUserId(null)}
        onChanged={() => void refetch()}
      />

      <Sheet
        open={rechargeHistoryOpen}
        onOpenChange={setRechargeHistoryOpen}
        title="طلبات شحن الرصيد"
        description="المعلّقة والمحسومة."
        size="lg"
      >
        <RechargeReviewPanel requests={recharge as any} onSettled={() => void refetch()} compact />
      </Sheet>

      <BananCodeSheet open={codeOpen} onOpenChange={setCodeOpen} />
    </AdminPage>
  );
}

/** One member: who they are, their wallet's history, and a manual correction. */
function MemberSheet({
  user,
  onClose,
  onChanged,
}: {
  user: Member | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const userId = user ? String(user.id) : null;

  const logsQuery = useQuery({
    queryKey: ["user-logs", userId],
    queryFn: () => (userId ? adminApi.getUserLogs(userId) : null),
    enabled: !!userId,
  });

  const logs = (logsQuery.data?.logs ?? []) as Member[];

  return (
    <>
      <Sheet
        open={!!user}
        onOpenChange={(open) => (open ? null : onClose())}
        title={user ? nameOf(user) : ""}
        description={user?.username ? <span dir="ltr">@{user.username}</span> : undefined}
        size="lg"
        dismissible={!busy}
      >
        {user ? (
          <div className="space-y-6">
            <KeyValue
              columns={2}
              items={[
                { label: "الرصيد", value: <Money value={balanceOf(user)} /> },
                ...(user.bananaBalance !== undefined
                  ? [{ label: "الموز", value: String(user.bananaBalance ?? 0), ltr: true }]
                  : []),
                { label: "البريد", value: user.email || "—", ltr: true, copy: user.email },
                { label: "الهاتف", value: user.phone || "—", ltr: true, copy: user.phone },
                ...(user.memberNo
                  ? [{ label: "رقم العضوية", value: user.memberNo, ltr: true, copy: user.memberNo }]
                  : []),
                {
                  label: "انضم",
                  value: user.createdAt ? formatDate(user.createdAt, { long: true }) : "—",
                },
              ]}
            />

            <WalletAdjustment
              key={user.id}
              userId={user.id}
              name={nameOf(user)}
              onBusy={setBusy}
              onChanged={onChanged}
            />

            <section className="space-y-3" aria-labelledby="member-logs">
              <h3 id="member-logs" className="text-[15px] font-bold">
                سجل الحركات
              </h3>
              {logsQuery.isLoading ? (
                <SkeletonText lines={4} />
              ) : logsQuery.isError ? (
                <p className="text-[13px] text-muted-foreground">تعذّر تحميل السجل.</p>
              ) : logs.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">لا حركات بعد.</p>
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {logs.map((tx) => (
                    <li key={tx.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="line-clamp-2 text-[14px]">{tx.description || "—"}</p>
                        <p className="text-[12.5px] text-muted-foreground">
                          {formatRelative(tx.createdAt)}
                        </p>
                      </div>
                      <SignedDinars value={Number(tx.amount) || 0} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </Sheet>
    </>
  );
}

/** A one-off code denominated in dinars. */
function BananCodeSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [bananAmount, setBananAmount] = useState("");
  const [made, setMade] = useState<string | null>(null);

  const createBananCodeAction = useMutation({
    mutationFn: (amount: number) => adminApi.createBananCode(amount),
    onSuccess: (res: any) => {
      const code = String(res?.code?.code ?? "");
      toast.success(`تم إنشاء كود بنانتو: ${code}`);
      setMade(code || null);
      setBananAmount("");
    },
    onError: (error: Error) => toast.error(error.message || "تعذّر إنشاء الكود"),
  });

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setMade(null);
        onOpenChange(next);
      }}
      title="كود بنانتو جديد"
      description="كود بقيمة بالدينار العراقي يُدخله العضو في محفظته."
      dismissible={!createBananCodeAction.isPending}
      footer={
        <Button
          variant="primary"
          block
          loading={createBananCodeAction.isPending}
          disabled={!Number.isSafeInteger(Number(bananAmount)) || Number(bananAmount) <= 0}
          onClick={() => createBananCodeAction.mutate(Number(bananAmount))}
        >
          إنشاء الكود
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="القيمة">
          <LtrInput
            dir="ltr"
            type="number"
            inputMode="numeric"
            step={1}
            start="د.ع"
            value={bananAmount}
            onChange={(e) => setBananAmount(e.target.value)}
          />
        </Field>
        {made ? (
          <KeyValue items={[{ label: "الكود الجديد", value: made, ltr: true, copy: made }]} />
        ) : null}
      </div>
    </Sheet>
  );
}
