import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Coins, Copy, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  AdminPage,
  Button,
  Count,
  DataList,
  EmptyState,
  Field,
  FilterChip,
  formatMoney,
  formatRelative,
  IconButton,
  KeyValue,
  Money,
  Panel,
  Sheet,
  StatRow,
  StatTile,
  StatusBadge,
  TextInput,
  Toolbar,
  useConfirm,
} from "@/components/admin/kit";
import { adminApi } from "@/lib/api";

const PRESET_AMOUNTS = [5000, 10000, 25000, 50000, 100000];
const PRESET_COUNTS = [1, 5, 10, 20, 50];

const isUsed = (c: any) => Boolean(c.isUsed || c.is_used);
const longDate = (value: unknown) =>
  value
    ? new Date(String(value)).toLocaleString("ar-IQ-u-nu-latn", { dateStyle: "medium", timeStyle: "short" })
    : "—";

/**
 * Banan.to top-up codes: make a batch, hand them out, and see who used each
 * one. The list is the tracking — every used code names the member it
 * credited.
 */
export function BananCodesView() {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [amount, setAmount] = useState("10000");
  const [count, setCount] = useState("1");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<any | null>(null);
  const [latestBatch, setLatestBatch] = useState<any[] | null>(null);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["admin-banan-codes"],
    queryFn: () => adminApi.listBananCodes(),
  });

  const createBatchMutation = useMutation({
    mutationFn: ({ val, cnt }: { val: number; cnt: number }) => adminApi.createBananCode(val, cnt),
    onSuccess: (res) => {
      const created = res.codes || (res.code ? [res.code] : []);
      setLatestBatch(created);
      setCreating(false);
      toast.success(`تم إنشاء ${created.length} كود`);
      queryClient.invalidateQueries({ queryKey: ["admin-banan-codes"] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "فشل إنشاء الأكواد");
    },
  });

  const deleteCodeMutation = useMutation({
    mutationFn: (id: string) => adminApi.deleteBananCode(id),
    onSuccess: () => {
      toast.success("تم حذف الكود");
      setOpen(null);
      queryClient.invalidateQueries({ queryKey: ["admin-banan-codes"] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "فشل حذف الكود");
    },
  });

  const handleGenerate = () => {
    const numAmount = Number(amount);
    const numCount = Number(count) || 1;
    if (!numAmount || numAmount <= 0) {
      toast.error("يرجى تحديد قيمة الكود بالدينار العراقي");
      return;
    }
    if (numCount < 1 || numCount > 100) {
      toast.error("الكمية يجب أن تكون بين 1 و 100 كود");
      return;
    }
    createBatchMutation.mutate({ val: numAmount, cnt: numCount });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`تم نسخ الكود: ${text}`);
  };

  const copyAllBatchCodes = (codes: any[]) => {
    const textList = codes
      .map((c) => `${c.code} (${c.value?.toLocaleString("en-US")} د.ع)`)
      .join("\n");
    navigator.clipboard.writeText(textList);
    toast.success(`تم نسخ ${codes.length} كود`);
  };

  const removeCode = async (c: any) => {
    const ok = await confirm({
      title: "حذف الكود؟",
      description: `الكود ${c.code} لن يعمل بعد الآن. لا يمكن التراجع.`,
      confirmLabel: "حذف الكود",
    });
    if (ok) deleteCodeMutation.mutate(c.id);
  };

  const allCodes = data?.codes || [];

  const totalCodesCount = allCodes.length;
  const activeCodes = allCodes.filter((c: any) => !c.isUsed && !c.is_used);
  const usedCodes = allCodes.filter((c: any) => c.isUsed || c.is_used);
  const totalValue = allCodes.reduce((acc: number, c: any) => acc + (Number(c.value) || 0), 0);
  const activeValue = activeCodes.reduce((acc: number, c: any) => acc + (Number(c.value) || 0), 0);
  const usedValue = usedCodes.reduce((acc: number, c: any) => acc + (Number(c.value) || 0), 0);

  const statusFilter = status[0] ?? "all";
  const filteredCodes = allCodes.filter((c: any) => {
    const isCodeUsed = isUsed(c);
    if (statusFilter === "active" && isCodeUsed) return false;
    if (statusFilter === "used" && !isCodeUsed) return false;

    if (!search.trim()) return true;
    const query = search.trim().toLowerCase();

    const codeMatch = String(c.code || "")
      .toLowerCase()
      .includes(query);
    const userNameMatch = String(c.usedByUser?.name || "")
      .toLowerCase()
      .includes(query);
    const userPhoneMatch = String(c.usedByUser?.phone || "").includes(query);
    const userEmailMatch = String(c.usedByUser?.email || "")
      .toLowerCase()
      .includes(query);
    const userMemberMatch = String(c.usedByUser?.memberNo || "")
      .toLowerCase()
      .includes(query);
    const usedByMatch = String(c.usedBy || c.used_by || "")
      .toLowerCase()
      .includes(query);

    return (
      codeMatch ||
      userNameMatch ||
      userPhoneMatch ||
      userEmailMatch ||
      userMemberMatch ||
      usedByMatch
    );
  });

  const numAmount = Number(amount || 0);
  const numCount = Number(count || 1);

  return (
    <AdminPage
      title="أكواد بنانتو"
      count={totalCodesCount}
      subtitle="أكواد شحن فوري للمحفظة، ومن استخدم كل كود."
      primaryAction={{ label: "إنشاء أكواد", icon: Plus, onClick: () => setCreating(true) }}
      secondaryActions={[
        {
          label: isFetching ? "جارٍ التحديث…" : "تحديث السجل",
          icon: RefreshCw,
          onSelect: () => void refetch(),
        },
      ]}
      toolbar={
        <Toolbar
          search={{
            value: search,
            onChange: setSearch,
            placeholder: "ابحث بالكود أو العضو",
          }}
          filters={{
            label: "الحالة",
            single: true,
            value: status,
            onChange: setStatus,
            options: [
              { id: "active", label: "متاحة", count: activeCodes.length },
              { id: "used", label: "مستخدمة", count: usedCodes.length },
            ],
          }}
        />
      }
    >
      <div className="space-y-6">
        <StatRow>
          <StatTile
            label="متاحة"
            value={<Count value={activeCodes.length} />}
            hint={<Money value={activeValue} />}
            loading={isLoading}
          />
          <StatTile
            label="مستخدمة"
            value={<Count value={usedCodes.length} />}
            hint={<Money value={usedValue} />}
            loading={isLoading}
          />
          <StatTile
            label="كل الأكواد"
            value={<Count value={totalCodesCount} />}
            hint={<Money value={totalValue} />}
            loading={isLoading}
          />
          <StatTile
            label="نسبة الاستهلاك"
            value={
              <span className="adm-num">
                {totalCodesCount > 0
                  ? `${Math.round((usedCodes.length / totalCodesCount) * 100)}%`
                  : "0%"}
              </span>
            }
            loading={isLoading}
          />
        </StatRow>

        {latestBatch && latestBatch.length > 0 ? (
          <Panel
            title={`أكواد جديدة (${latestBatch.length})`}
            description="اضغط على كود لنسخه."
            actions={
              <>
                <Button size="sm" icon={Copy} onClick={() => copyAllBatchCodes(latestBatch)}>
                  نسخ الكل
                </Button>
                <IconButton icon={X} label="إخفاء الأكواد الجديدة" onClick={() => setLatestBatch(null)} />
              </>
            }
          >
            <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
              {latestBatch.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => copyToClipboard(c.code)}
                  className="inline-flex h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 font-mono text-[14px] font-bold tracking-wider hover:bg-[var(--adm-hover)] lg:h-9"
                  dir="ltr"
                >
                  {c.code}
                  <Copy className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                </button>
              ))}
            </div>
          </Panel>
        ) : null}

        <DataList<any>
          label="سجل الأكواد"
          rows={filteredCodes}
          rowKey={(c) => String(c.id)}
          loading={isLoading}
          onRowClick={setOpen}
          activeKey={open?.id}
          columns={[
            {
              key: "code",
              header: "الكود",
              cell: (c) => (
                <span className="font-mono font-bold tracking-wider" dir="ltr">
                  {c.code}
                </span>
              ),
            },
            { key: "value", header: "القيمة", numeric: true, cell: (c) => <Money value={c.value || 0} /> },
            {
              key: "status",
              header: "الحالة",
              cell: (c) =>
                isUsed(c) ? (
                  <StatusBadge tone="neutral">مُستخدم</StatusBadge>
                ) : (
                  <StatusBadge tone="success">متاح</StatusBadge>
                ),
            },
            {
              key: "user",
              header: "المستفيد",
              cell: (c) => <Beneficiary code={c} />,
            },
            {
              key: "created",
              header: "الإنشاء",
              hideBelow: "lg",
              cell: (c) => (
                <span className="text-muted-foreground">
                  {formatRelative(c.createdAt || c.created_at) || "—"}
                </span>
              ),
            },
            {
              key: "copy",
              header: <span className="sr-only">نسخ</span>,
              align: "end",
              width: "w-[56px]",
              cell: (c) => (
                <span onClick={(event) => event.stopPropagation()}>
                  <IconButton icon={Copy} label={`نسخ ${c.code}`} onClick={() => copyToClipboard(c.code)} />
                </span>
              ),
            },
          ]}
          card={(c) => ({
            title: <span dir="ltr" className="font-mono tracking-wider">{c.code}</span>,
            subtitle: isUsed(c)
              ? c.usedByUser?.name || "مستخدم مسجل"
              : `أُنشئ ${formatRelative(c.createdAt || c.created_at) || "—"}`,
            trailing: <Money value={c.value || 0} />,
            badge: isUsed(c) ? (
              <StatusBadge tone="neutral">مُستخدم</StatusBadge>
            ) : (
              <StatusBadge tone="success">متاح</StatusBadge>
            ),
          })}
          empty={
            <EmptyState
              icon={Coins}
              compact
              title={search ? "لا أكواد مطابقة للبحث." : "لا أكواد بعد."}
              description={search ? undefined : "أنشئ دفعة لتظهر هنا."}
              action={
                search ? undefined : (
                  <Button variant="secondary" icon={Plus} onClick={() => setCreating(true)}>
                    إنشاء أكواد
                  </Button>
                )
              }
            />
          }
        />
      </div>

      <Sheet
        open={creating}
        onOpenChange={setCreating}
        title="إنشاء أكواد"
        description="تُحفظ فوراً وتظهر هنا لتنسخها وتوزعها."
        dismissible={!createBatchMutation.isPending}
        footer={
          <Button
            variant="primary"
            block
            icon={Coins}
            loading={createBatchMutation.isPending}
            disabled={!amount || !count}
            onClick={handleGenerate}
          >
            {`إنشاء ${numCount || 1} × ${formatMoney(numAmount)}`}
          </Button>
        }
      >
        <div className="space-y-6">
          <Field label="قيمة الكود">
            <TextInput
              type="number"
              inputMode="numeric"
              end="د.ع"
              placeholder="10000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <div role="group" aria-label="قيم جاهزة" className="-mt-3 flex flex-wrap gap-2">
            {PRESET_AMOUNTS.map((amt) => (
              <FilterChip
                key={amt}
                option={{ id: String(amt), label: formatMoney(amt) }}
                active={amount === String(amt)}
                onToggle={() => setAmount(String(amt))}
              />
            ))}
          </div>

          <Field label="عدد الأكواد" hint="من 1 إلى 100.">
            <TextInput
              type="number"
              dir="ltr"
              inputMode="numeric"
              min="1"
              max="100"
              placeholder="10"
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </Field>
          <div role="group" aria-label="أعداد جاهزة" className="-mt-3 flex flex-wrap gap-2">
            {PRESET_COUNTS.map((cnt) => (
              <FilterChip
                key={cnt}
                option={{ id: String(cnt), label: String(cnt) }}
                active={count === String(cnt)}
                onToggle={() => setCount(String(cnt))}
              />
            ))}
          </div>
        </div>
      </Sheet>

      <Sheet
        open={open !== null}
        onOpenChange={(next) => (next ? null : setOpen(null))}
        title={open ? <span dir="ltr" className="font-mono tracking-wider">{open.code}</span> : ""}
        description={open ? (isUsed(open) ? "مُستخدم" : "متاح للشحن") : undefined}
        footer={
          open ? (
            <>
              <Button variant="secondary" icon={Copy} block onClick={() => copyToClipboard(open.code)}>
                نسخ الكود
              </Button>
              {!isUsed(open) ? (
                <Button
                  variant="dangerQuiet"
                  icon={Trash2}
                  loading={deleteCodeMutation.isPending}
                  onClick={() => void removeCode(open)}
                >
                  حذف
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      >
        {open ? (
          <KeyValue
            items={[
              { label: "القيمة", value: <Money value={open.value || 0} /> },
              {
                label: "الحالة",
                value: isUsed(open) ? (
                  <StatusBadge tone="neutral">مُستخدم</StatusBadge>
                ) : (
                  <StatusBadge tone="success">متاح</StatusBadge>
                ),
              },
              ...(isUsed(open)
                ? [
                    {
                      label: "المستفيد",
                      value: open.usedByUser?.name || "مستخدم مسجل",
                      hint: open.usedByUser?.memberNo ? `#${open.usedByUser.memberNo}` : undefined,
                    },
                    ...(open.usedByUser?.phone
                      ? [{ label: "الهاتف", value: open.usedByUser.phone, ltr: true, copy: open.usedByUser.phone }]
                      : []),
                    ...(open.usedByUser?.email
                      ? [{ label: "البريد", value: open.usedByUser.email, ltr: true }]
                      : []),
                    ...(!open.usedByUser && (open.usedBy || open.used_by)
                      ? [{ label: "معرّف المستفيد", value: open.usedBy || open.used_by, ltr: true }]
                      : []),
                    { label: "وقت الاستخدام", value: longDate(open.usedAt || open.used_at) },
                  ]
                : []),
              { label: "الإنشاء", value: longDate(open.createdAt || open.created_at) },
            ]}
          />
        ) : null}
      </Sheet>
      {dialog}
    </AdminPage>
  );
}

/** Who a used code credited — the tracking the owner asked for. */
function Beneficiary({ code }: { code: any }) {
  if (!isUsed(code)) return <span className="text-muted-foreground">—</span>;
  const user = code.usedByUser;
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 truncate font-semibold">
        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--adm-success)]" aria-hidden="true" />
        {user?.name || "مستخدم مسجل"}
        {user?.memberNo ? (
          <span className="adm-num text-[12px] font-semibold text-muted-foreground">#{user.memberNo}</span>
        ) : null}
      </div>
      <div className="truncate text-[12.5px] text-muted-foreground" dir="ltr">
        {user?.phone || user?.email || (!user ? code.usedBy || code.used_by : "") || ""}
      </div>
    </div>
  );
}
