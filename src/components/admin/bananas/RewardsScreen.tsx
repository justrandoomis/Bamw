import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Gift, Plus, Trash2 } from "lucide-react";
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
  Money,
  OverflowMenu,
  SelectInput,
  Sheet,
  StatusBadge,
  Switch,
  TextArea,
  TextInput,
  Toolbar,
  useConfirm,
} from "../kit";
import {
  BANANA_KEY,
  Bananas,
  REWARD_CATEGORIES,
  rewardCategoryLabel,
  showFailure,
  useBananaData,
} from "./shared";

type RewardForm = {
  id: string;
  title: string;
  cost: number;
  stock: number;
  icon: string;
  category: string;
  description: string;
  couponValue: number;
  couponType: string;
  rewardCode: string;
  isActive: boolean;
  sortOrder: number;
  /* Wheel tickets this reward hands over. 0 means it is not a ticket offer. */
  ticketQuantity: number;
};

const stockText = (stock: unknown) => (Number(stock) === -1 ? "غير محدود" : `${Number(stock)} قطعة`);

/**
 * What a member can buy with bananas. A list, a sheet to edit one, a switch to
 * pause one without opening it (desk), and delete behind a confirmation.
 */
export function RewardsScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useBananaData();
  const { confirm, dialog } = useConfirm();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string[]>([]);

  const [rewardModalOpen, setRewardModalOpen] = useState(false);
  const [editingReward, setEditingReward] = useState<any | null>(null);
  const [rewardForm, setRewardForm] = useState<RewardForm>({
    id: "",
    title: "",
    cost: 1000,
    stock: -1,
    icon: "🍌",
    category: "vouchers",
    description: "",
    couponValue: 0,
    couponType: "fixed",
    rewardCode: "",
    isActive: true,
    sortOrder: 0,
    ticketQuantity: 0,
  });

  const all = useMemo(() => (data?.rewards || []) as any[], [data?.rewards]);
  const categoryFilter = category[0] ?? "all";

  const rows = useMemo(() => {
    return all.filter((r: any) => {
      const matchCat = categoryFilter === "all" || r.category === categoryFilter;
      const matchSearch =
        !search ||
        r.title?.toLowerCase().includes(search.toLowerCase()) ||
        r.description?.toLowerCase().includes(search.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [all, categoryFilter, search]);

  const saveRewardMutation = useMutation({
    mutationFn: async (reward: any) => {
      const result = await adminApi.saveBananaReward(reward);
      /*
        The ticket count lives in its own table, so it is its own write — and
        it goes second deliberately: if the reward did not save there is no
        offer for a ticket count to belong to.

        Only when it actually changed. A blind write would send 0 for any
        reward whose card was opened before the screen learned to read the
        number, and 0 removes the offer from the wheel.
      */
      const offerId = String((result as any)?.reward?.id ?? reward.id ?? "").trim();
      const before = Number(
        (data?.rewards || []).find((r: any) => r.id === offerId)?.ticketQuantity ?? 0,
      );
      const after = Math.max(0, Math.floor(Number(reward.ticketQuantity) || 0));
      if (offerId && after !== before) await adminApi.setBananaRewardTickets(offerId, after);
      return result;
    },
    onError: showFailure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      setRewardModalOpen(false);
      setEditingReward(null);
      toast.success("تم حفظ الجائزة");
    },
  });

  const deleteRewardMutation = useMutation({
    mutationFn: (rewardId: string) => adminApi.deleteBananaReward(rewardId),
    onError: showFailure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      toast.success("تم حذف الجائزة");
    },
  });

  const toggleRewardMutation = useMutation({
    mutationFn: ({ rewardId, isActive }: { rewardId: string; isActive: boolean }) =>
      adminApi.toggleBananaReward(rewardId, isActive),
    onError: showFailure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
    },
  });

  const handleOpenEditReward = (r?: any) => {
    if (r) {
      setEditingReward(r);
      setRewardForm({
        id: r.id,
        title: r.title,
        cost: r.cost,
        stock: r.stock,
        icon: r.icon,
        category: r.category,
        description: r.description || "",
        couponValue: r.couponValue || 0,
        couponType: r.couponType || "fixed",
        rewardCode: r.rewardCode || "",
        isActive: r.isActive !== false,
        sortOrder: r.sortOrder || 0,
        ticketQuantity: Number(r.ticketQuantity ?? 0),
      });
    } else {
      setEditingReward(null);
      setRewardForm({
        id: `rw-${Math.random().toString(36).substring(2, 8)}`,
        title: "",
        cost: 2000,
        stock: 50,
        icon: "🎁",
        category: "vouchers",
        description: "",
        couponValue: 5000,
        couponType: "fixed",
        rewardCode: "",
        isActive: true,
        sortOrder: (data?.rewards?.length || 0) + 1,
        ticketQuantity: 0,
      });
    }
    setRewardModalOpen(true);
  };

  const removeReward = async (reward: any) => {
    const ok = await confirm({
      title: "حذف الجائزة؟",
      description: `«${reward.title}» لن تظهر للأعضاء بعد الآن. لا يمكن التراجع.`,
      confirmLabel: "حذف الجائزة",
    });
    if (!ok) return;
    deleteRewardMutation.mutate(reward.id);
    setRewardModalOpen(false);
    setEditingReward(null);
  };

  const saving = saveRewardMutation.isPending;
  const set = (patch: Partial<RewardForm>) => setRewardForm({ ...rewardForm, ...patch });

  const extras = (reward: any) => {
    const parts: string[] = [];
    if (reward.couponValue > 0) parts.push(`كود خصم ${Number(reward.couponValue).toLocaleString("en-US")} د.ع`);
    if (Number(reward.ticketQuantity) > 0) parts.push(`${Number(reward.ticketQuantity)} تذكرة للعجلة`);
    return parts.join(" · ");
  };

  return (
    <AdminPage
      title="جوائز الاستبدال"
      count={all.length}
      back={{ label: "اقتصاد الموز", onClick: onBack }}
      primaryAction={{ label: "جائزة جديدة", icon: Plus, onClick: () => handleOpenEditReward() }}
      toolbar={
        <Toolbar
          search={{ value: search, onChange: setSearch, placeholder: "ابحث في الجوائز" }}
          filters={{
            label: "النوع",
            single: true,
            value: category,
            onChange: setCategory,
            options: REWARD_CATEGORIES.map((c) => ({
              id: c.id,
              label: c.label,
              count: all.filter((r: any) => r.category === c.id).length,
            })),
          }}
        />
      }
    >
      <DataList<any>
        label="جوائز الاستبدال"
        rows={rows}
        rowKey={(r) => String(r.id)}
        loading={isLoading}
        onRowClick={handleOpenEditReward}
        activeKey={rewardModalOpen ? editingReward?.id : null}
        columns={[
          {
            key: "title",
            header: "الجائزة",
            cell: (r) => (
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted text-[18px]" aria-hidden="true">
                  {r.icon || "🎁"}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{r.title}</span>
                  {extras(r) ? (
                    <span className="block truncate text-[12.5px] text-muted-foreground">{extras(r)}</span>
                  ) : null}
                </span>
              </span>
            ),
          },
          {
            key: "category",
            header: "النوع",
            hideBelow: "lg",
            cell: (r) => <span className="text-muted-foreground">{rewardCategoryLabel(r.category)}</span>,
          },
          { key: "cost", header: "الكلفة", numeric: true, cell: (r) => <Bananas value={r.cost} /> },
          {
            key: "stock",
            header: "المخزون",
            numeric: true,
            cell: (r) => <span className="text-muted-foreground">{stockText(r.stock)}</span>,
          },
          {
            key: "active",
            header: "ظاهرة",
            align: "center",
            width: "w-[88px]",
            cell: (r) => (
              /* Pausing a reward is one tap here; the row itself opens the editor. */
              <span className="inline-flex" onClick={(event) => event.stopPropagation()}>
                <Switch
                  checked={r.isActive !== false}
                  label={r.isActive === false ? `تفعيل ${r.title}` : `إيقاف ${r.title} مؤقتاً`}
                  disabled={toggleRewardMutation.isPending}
                  onChange={() =>
                    toggleRewardMutation.mutate({
                      rewardId: r.id,
                      isActive: r.isActive === false,
                    })
                  }
                />
              </span>
            ),
          },
        ]}
        card={(r) => ({
          leading: (
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-muted text-[20px]" aria-hidden="true">
              {r.icon || "🎁"}
            </span>
          ),
          title: r.title,
          subtitle: extras(r) || rewardCategoryLabel(r.category),
          meta: `المخزون: ${stockText(r.stock)}`,
          trailing: <Bananas value={r.cost} />,
          badge:
            r.isActive === false ? <StatusBadge tone="neutral">موقوفة</StatusBadge> : undefined,
        })}
        empty={
          <EmptyState
            icon={Gift}
            compact
            title={all.length ? "لا جوائز مطابقة" : "لا جوائز بعد"}
            description={all.length ? "غيّر البحث أو النوع." : "أضف جائزة يستبدلها الأعضاء بموزهم."}
          />
        }
      />

      <Sheet
        open={rewardModalOpen}
        onOpenChange={(open) => (open ? null : setRewardModalOpen(false))}
        title={editingReward ? "تعديل الجائزة" : "جائزة جديدة"}
        description="تظهر للأعضاء في صفحة استبدال الموز."
        size="lg"
        dismissible={!saving}
        footer={
          <>
            {editingReward ? (
              <OverflowMenu
                actions={[
                  {
                    label: "حذف الجائزة",
                    icon: Trash2,
                    danger: true,
                    onSelect: () => void removeReward(editingReward),
                  },
                ]}
              />
            ) : (
              <Button variant="ghost" onClick={() => setRewardModalOpen(false)} disabled={saving}>
                إلغاء
              </Button>
            )}
            <Button
              variant="primary"
              block
              loading={saving}
              disabled={!rewardForm.title}
              onClick={() => saveRewardMutation.mutate(rewardForm)}
            >
              حفظ الجائزة
            </Button>
          </>
        }
      >
        <div className="space-y-8">
          <FormSection title="الأساسيات">
            <Field label="اسم الجائزة" required>
              <TextInput
                placeholder="مثال: كوبون خصم 10,000 د.ع"
                value={rewardForm.title}
                onChange={(e) => set({ title: e.target.value })}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="الكلفة" required>
                <TextInput
                  type="number"
                  inputMode="numeric"
                  end="موزة"
                  value={rewardForm.cost}
                  onChange={(e) => set({ cost: parseInt(e.target.value) || 0 })}
                />
              </Field>
              <Field label="الرمز">
                <TextInput
                  value={rewardForm.icon}
                  onChange={(e) => set({ icon: e.target.value })}
                  className="text-center text-[18px]"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="النوع">
                <SelectInput value={rewardForm.category} onChange={(e) => set({ category: e.target.value })}>
                  {REWARD_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.option}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label="المخزون" hint="اكتب &#x200E;-1 لمخزون غير محدود.">
                <TextInput
                  type="number"
                  dir="ltr"
                  inputMode="numeric"
                  value={rewardForm.stock}
                  onChange={(e) => set({ stock: parseInt(e.target.value) || 0 })}
                />
              </Field>
            </div>
            <Field label="الوصف والشروط">
              <TextArea
                rows={2}
                placeholder="شرح قصير يوضح فائدة الجائزة للعضو"
                value={rewardForm.description}
                onChange={(e) => set({ description: e.target.value })}
              />
            </Field>
            <Field label="ظاهرة للأعضاء" inline hint="عند الإيقاف تختفي من صفحة الاستبدال.">
              <Switch checked={rewardForm.isActive} onChange={(isActive) => set({ isActive })} />
            </Field>
          </FormSection>

          {rewardForm.category === "vouchers" ? (
            <FormSection title="الكوبون" description="يُولَّد كود خصم في المتجر عند الاستبدال.">
              <Field label="قيمة الخصم" hint={<Money value={rewardForm.couponValue} />}>
                <TextInput
                  type="number"
                  inputMode="numeric"
                  step="500"
                  end="د.ع"
                  value={rewardForm.couponValue}
                  onChange={(e) => set({ couponValue: parseInt(e.target.value) || 0 })}
                />
              </Field>
            </FormSection>
          ) : null}

          {rewardForm.category === "digital" ? (
            <FormSection title="البطاقة الرقمية">
              <Field
                label="كود البطاقة الافتراضي"
                hint="اختياري. إذا تركته فارغاً تدخله يدوياً في طلب الاستبدال عند التسليم."
              >
                <TextInput
                  dir="ltr"
                  placeholder="XXXX-YYYY-ZZZZ"
                  className="font-mono"
                  value={rewardForm.rewardCode}
                  onChange={(e) => set({ rewardCode: e.target.value })}
                />
              </Field>
            </FormSection>
          ) : null}

          {/*
            Tickets, on every category rather than behind one.
            A ticket offer is not a coupon and not a digital code — it is
            whatever the owner decides to call it, and hiding the field
            behind a category would mean the reward's name has to be
            chosen before the thing it sells can be.
          */}
          <FormSection title="تذاكر عجلة الحظ">
            <Field
              label="تذاكر يحصل عليها العضو"
              hint="اتركها صفراً إذا لم تكن الجائزة تذاكر. سعر التذكرة بالموز هو كلفة الجائزة نفسها."
            >
              <TextInput
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step="1"
                end="تذكرة"
                value={rewardForm.ticketQuantity}
                onChange={(e) => set({ ticketQuantity: Math.max(0, parseInt(e.target.value) || 0) })}
              />
            </Field>
          </FormSection>
        </div>
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
