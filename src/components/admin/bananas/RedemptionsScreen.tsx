import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Award, MessageSquare } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";

import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  Field,
  FormSection,
  formatRelative,
  KeyValue,
  SelectInput,
  Sheet,
  StatusBadge,
  TextArea,
  TextInput,
  Toolbar,
} from "../kit";
import { BANANA_KEY, Bananas, redemptionStatus, REDEMPTION_STATUS, showFailure, useBananaData } from "./shared";

/**
 * Rewards members bought with bananas, and the admin's part in each: a status,
 * a delivery code and a note. The queue is the «قيد المعالجة» chip.
 */
export function RedemptionsScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useBananaData();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string[]>([]);

  const [selected, setSelected] = useState<any | null>(null);
  const [redemptionNotes, setRedemptionNotes] = useState("");
  const [redemptionCode, setRedemptionCode] = useState("");
  const [redemptionStatusValue, setRedemptionStatusValue] = useState<string>("completed");

  const all = useMemo(() => (data?.redemptions || []) as any[], [data?.redemptions]);
  const statusFilter = status[0] ?? "all";

  const rows = useMemo(() => {
    return all.filter((rd: any) => {
      const matchStatus = statusFilter === "all" || rd.status === statusFilter;
      const matchSearch =
        !search ||
        rd.userName?.toLowerCase().includes(search.toLowerCase()) ||
        rd.userPhone?.includes(search) ||
        rd.rewardTitle?.toLowerCase().includes(search.toLowerCase()) ||
        rd.deliveryCode?.toLowerCase().includes(search.toLowerCase());
      return matchStatus && matchSearch;
    });
  }, [all, statusFilter, search]);

  const countOf = (id: string) => all.filter((rd: any) => rd.status === id).length;

  const updateRedemptionMutation = useMutation({
    mutationFn: ({ id, status, adminNotes, deliveryCode }: any) =>
      adminApi.updateBananaRedemption(id, { status, adminNotes, deliveryCode }),
    onError: showFailure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      setSelected(null);
      toast.success("تم تحديث طلب الاستبدال");
    },
  });

  const openRedemption = (rd: any) => {
    setSelected(rd);
    setRedemptionStatusValue(rd.status || "completed");
    setRedemptionNotes(rd.adminNotes || "");
    setRedemptionCode(rd.deliveryCode || "");
  };

  const saving = updateRedemptionMutation.isPending;

  return (
    <AdminPage
      title="طلبات الاستبدال"
      count={all.length}
      back={{ label: "اقتصاد الموز", onClick: onBack }}
      toolbar={
        <Toolbar
          search={{
            value: search,
            onChange: setSearch,
            placeholder: "ابحث بالاسم أو الهاتف أو الكود",
          }}
          filters={{
            label: "الحالة",
            single: true,
            value: status,
            onChange: setStatus,
            options: Object.entries(REDEMPTION_STATUS).map(([id, s]) => ({
              id,
              label: s.label,
              count: countOf(id),
            })),
          }}
        />
      }
    >
      <DataList<any>
        label="طلبات الاستبدال"
        rows={rows}
        rowKey={(rd) => String(rd.id)}
        loading={isLoading}
        onRowClick={openRedemption}
        activeKey={selected?.id}
        columns={[
          {
            key: "member",
            header: "العضو",
            cell: (rd) => (
              <div className="min-w-0">
                <div className="truncate font-semibold">{rd.userName || "مستخدم"}</div>
                {rd.userPhone ? (
                  <div className="text-[12.5px] text-muted-foreground" dir="ltr">
                    {rd.userPhone}
                  </div>
                ) : null}
              </div>
            ),
          },
          {
            key: "reward",
            header: "الجائزة",
            cell: (rd) => (
              <span className="flex items-center gap-2">
                <span aria-hidden="true">{rd.rewardIcon || "🎁"}</span>
                <span className="truncate">{rd.rewardTitle || rd.rewardId}</span>
              </span>
            ),
          },
          { key: "cost", header: "الكلفة", numeric: true, cell: (rd) => <Bananas value={rd.cost} /> },
          {
            key: "code",
            header: "كود التسليم",
            hideBelow: "lg",
            cell: (rd) =>
              rd.deliveryCode ? (
                <span className="font-mono text-[13px]" dir="ltr">
                  {rd.deliveryCode}
                </span>
              ) : (
                <span className="text-muted-foreground">—</span>
              ),
          },
          {
            key: "status",
            header: "الحالة",
            cell: (rd) => {
              const s = redemptionStatus(rd.status);
              return <StatusBadge tone={s.tone}>{s.label}</StatusBadge>;
            },
          },
          {
            key: "at",
            header: "التاريخ",
            hideBelow: "lg",
            cell: (rd) => <span className="text-muted-foreground">{formatRelative(rd.createdAt)}</span>,
          },
        ]}
        card={(rd) => {
          const s = redemptionStatus(rd.status);
          return {
            leading: (
              <span className="grid h-10 w-10 place-items-center rounded-lg bg-muted text-[20px]" aria-hidden="true">
                {rd.rewardIcon || "🎁"}
              </span>
            ),
            title: rd.rewardTitle || rd.rewardId,
            subtitle: rd.userName || "مستخدم",
            meta: formatRelative(rd.createdAt),
            trailing: <Bananas value={rd.cost} />,
            badge: <StatusBadge tone={s.tone}>{s.label}</StatusBadge>,
          };
        }}
        empty={
          <EmptyState
            icon={Award}
            compact
            title={all.length ? "لا طلبات بهذه التصفية" : "لا طلبات استبدال بعد"}
            description={all.length ? "غيّر البحث أو الحالة." : undefined}
          />
        }
      />

      <Sheet
        open={selected !== null}
        onOpenChange={(open) => (open ? null : setSelected(null))}
        title="طلب استبدال"
        description={selected ? `${selected.rewardTitle || selected.rewardId} · ${formatRelative(selected.createdAt)}` : undefined}
        dismissible={!saving}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSelected(null)} disabled={saving}>
              إغلاق
            </Button>
            <Button
              variant="primary"
              block
              loading={saving}
              onClick={() =>
                selected &&
                updateRedemptionMutation.mutate({
                  id: selected.id,
                  status: redemptionStatusValue,
                  adminNotes: redemptionNotes,
                  deliveryCode: redemptionCode,
                })
              }
            >
              حفظ
            </Button>
          </>
        }
      >
        {selected ? (
          <div className="space-y-6">
            <KeyValue
              items={[
                {
                  label: "العضو",
                  value: selected.userName || "مستخدم",
                  hint: selected.userPhone ? (
                    <a
                      href={`https://wa.me/${String(selected.userPhone).replace(/\D/g, "")}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-foreground underline underline-offset-4"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span dir="ltr">{selected.userPhone}</span>
                    </a>
                  ) : undefined,
                },
                { label: "الجائزة", value: selected.rewardTitle || selected.rewardId },
                { label: "الموز المستبدل", value: <Bananas value={selected.cost} /> },
              ]}
            />
            <FormSection title="التسليم">
              <Field label="الحالة">
                <SelectInput
                  value={redemptionStatusValue}
                  onChange={(e) => setRedemptionStatusValue(e.target.value)}
                >
                  <option value="completed">مكتمل ومسلّم</option>
                  <option value="processing">قيد المعالجة والتجهيز</option>
                  <option value="delivered">تم التسليم للشحن</option>
                  <option value="cancelled">ملغي</option>
                </SelectInput>
              </Field>
              <Field label="كود التسليم أو القسيمة" hint="يظهر للعضو مع الطلب.">
                <TextInput
                  dir="ltr"
                  placeholder="BNN-5K-XXXXXX"
                  value={redemptionCode}
                  onChange={(e) => setRedemptionCode(e.target.value)}
                  className="font-mono"
                />
              </Field>
              <Field label="ملاحظة داخلية" hint="للإدارة فقط: رقم الشحنة، تتبع…">
                <TextArea
                  rows={2}
                  value={redemptionNotes}
                  onChange={(e) => setRedemptionNotes(e.target.value)}
                />
              </Field>
            </FormSection>
          </div>
        ) : null}
      </Sheet>
    </AdminPage>
  );
}
