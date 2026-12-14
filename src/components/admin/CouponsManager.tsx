import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Shuffle, Tag, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { adminApi, api } from "@/lib/api";
import type { Coupon, DiscountType, MemberMatch, Product } from "@/lib/types";

import {
  AdminPage,
  Button,
  Count,
  DataList,
  EmptyState,
  Field,
  formatCount,
  Money,
  SelectInput,
  Sheet,
  StatusBadge,
  Switch,
  TextInput,
  Toolbar,
  useConfirm,
  useCreateIntent,
} from "./kit";
import { Chip, CopyButton, SheetSection } from "./marketing/parts";
import {
  formatWindow,
  windowShort,
  fromShopInput,
  timeLeft,
  toShopInput,
  WINDOW_LABEL,
  windowState,
  type WindowState,
} from "./marketing/time";

/**
 * An instant, as the wall-clock string `datetime-local` speaks — on the
 * shop's clock (Baghdad), whatever the admin's device is set to.
 *
 * Both dates used to be written into the input with an ISO string cut to 16
 * characters — which is UTC. An admin in Baghdad who set a coupon to expire at
 * 23:00 saw 20:00 when they reopened it, and saving again wrote 20:00 as the
 * new local time: every edit moved the expiry three hours earlier. Writing
 * back goes through `fromShopInput`, the same clock in the other direction.
 */
function toDateTimeLocal(value?: string): string {
  return toShopInput(value);
}

type Row = Record<string, any>;
type Filter = "all" | WindowState | "single";

const EMPTY_FORM: Partial<Coupon> = {
  code: "",
  discountType: "percentage",
  discountValue: 10,
  perUserLimit: 1,
  minOrderAmount: 0,
  isActive: true,
  onlyDigitalProducts: false,
  isStackable: false,
  oncePerUserLifetime: false,
  offlineAccountOnly: false,
  eligibleProducts: [],
  eligibleUsers: [],
  startAt: "",
  expirationAt: "",
};

const randomTail = () => Math.random().toString(36).substring(2, 6).toUpperCase();

/** The list reads either spelling the API sends (snake_case rows, camelCase drafts). */
function readCoupon(c: Row) {
  const type = String(c.discount_type || c.discountType || "percentage") as DiscountType;
  const value = Number(c.discount_value !== undefined ? c.discount_value : c.discountValue) || 0;
  const active = c.is_active !== undefined ? Boolean(Number(c.is_active)) : Boolean(c.isActive);
  const startAt = String(c.start_at || c.startAt || "");
  const endAt = String(c.expiration_at || c.expirationAt || c.expires_at || "");
  const startMs = startAt ? Date.parse(startAt) : NaN;
  const endMs = endAt ? Date.parse(endAt) : NaN;
  const lifetime = Boolean(Number(c.once_per_user_lifetime ?? c.oncePerUserLifetime ?? 0));
  const perUser = Number(c.per_user_limit || c.perUserLimit || 1);
  const usageLimit = Number(c.usage_limit || c.usageLimit || 0);
  const minOrder = Number(c.min_order_amount || c.minOrderAmount || 0);
  const maxDiscount = Number(c.max_discount_amount || c.maxDiscountAmount || 0);
  const digital = Boolean(Number(c.only_digital_products ?? c.onlyDigitalProducts ?? 0));
  const offline = Boolean(Number(c.offline_account_only ?? c.offlineAccountOnly ?? 0));
  return {
    id: String(c.id),
    code: String(c.code || ""),
    type,
    value,
    active,
    startMs,
    endMs,
    lifetime,
    perUser,
    usageLimit,
    minOrder,
    maxDiscount,
    digital,
    offline,
    state: windowState({ active, startMs, endMs }),
  };
}
type CouponView = ReturnType<typeof readCoupon>;

function DiscountText({ coupon }: { coupon: Pick<CouponView, "type" | "value"> }) {
  if (coupon.type === "fixed") return <Money value={coupon.value} />;
  return (
    <span>
      <span className="adm-num font-bold">{coupon.value}%</span>
      {coupon.type === "single_item_percent" ? (
        <span className="text-muted-foreground"> على لعبة واحدة</span>
      ) : null}
    </span>
  );
}

function limitsText(c: CouponView): string {
  const perUser = c.lifetime ? "مرة لكل حساب مدى العمر" : `${formatCount(c.perUser)} لكل حساب`;
  return c.usageLimit ? `${perUser} · ${formatCount(c.usageLimit)} للكل` : perUser;
}

function rulesText(c: CouponView): string {
  const rules: string[] = [];
  if (c.digital) rules.push("رقمي فقط");
  if (c.offline) rules.push("أوفلاين فقط");
  if (c.minOrder > 0) rules.push(`حد أدنى ${formatCount(c.minOrder)}`);
  if (c.maxDiscount > 0) rules.push(`سقف ${formatCount(c.maxDiscount)}`);
  return rules.join(" · ");
}

/**
 * «أكواد الخصم» — codes a customer types at checkout.
 *
 * The list says first where each code stands (running, scheduled, ended, off);
 * a code opens in a sheet with everything about it. Saving still goes through
 * `adminApi.createCoupon` / `updateCoupon` with the same payload as before.
 */
export default function CouponsManager() {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [form, setForm] = useState<Partial<Coupon>>(EMPTY_FORM);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-coupons"],
    queryFn: () => adminApi.getCoupons(),
  });

  const { data: storeData } = useQuery({
    queryKey: ["store-products-list"],
    queryFn: () => api.store(),
    enabled: open,
  });

  const [productSearch, setProductSearch] = useState("");
  const [memberSearch, setMemberSearch] = useState("");

  /*
    The "who may use this" picker.

    `eligible_users` holds account ids, which nobody knows by heart — searching
    a name, an email or a phone and storing the id is what makes the
    restriction usable. The search is answered by the database and only the
    matches come back (it used to download the whole members table). Two
    queries, because they answer different questions: what the operator is
    typing, and who the coupon is already restricted to — the second is what
    lets the saved list show names instead of a row of opaque ids.
  */
  const [debouncedMemberSearch, setDebouncedMemberSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedMemberSearch(memberSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [memberSearch]);

  const { data: memberSearchData, isFetching: isSearchingMembers } = useQuery({
    queryKey: ["admin-member-search", debouncedMemberSearch],
    queryFn: () => adminApi.searchMembers(debouncedMemberSearch),
    enabled: debouncedMemberSearch.length > 0,
  });

  const chosenIds = useMemo(
    () => (form.eligibleUsers ?? []).map((id) => String(id)),
    [form.eligibleUsers],
  );
  const { data: chosenMembersData } = useQuery({
    queryKey: ["admin-members-by-id", chosenIds.join(",")],
    queryFn: () => adminApi.membersByIds(chosenIds),
    enabled: chosenIds.length > 0,
  });

  /*
    What the picker lists: the search results when there is a term, and the
    already-chosen members when there is not — so opening a restricted coupon
    shows who it is restricted to without typing anything. A chosen member who
    does not match the current term still keeps their checkbox on screen.
  */
  const membersList = useMemo<MemberMatch[]>(() => {
    const results = debouncedMemberSearch
      ? (memberSearchData?.members ?? [])
      : (chosenMembersData?.members ?? []);
    const chosen = chosenMembersData?.members ?? [];
    const byId = new Map(results.map((member) => [member.id, member]));
    for (const member of chosen) {
      if (!byId.has(member.id)) byId.set(member.id, member);
    }
    return [...byId.values()];
  }, [debouncedMemberSearch, memberSearchData?.members, chosenMembersData?.members]);

  const productsList = useMemo(() => (storeData?.products || []) as Product[], [storeData]);
  const productMatches = useMemo(() => {
    const needle = productSearch.trim().toLowerCase();
    const chosen = new Set((form.eligibleProducts ?? []).map(String));
    return productsList
      .filter((product) => {
        if (!needle) return chosen.has(String(product.id));
        return `${product.title ?? ""} ${(product as any).titleEn ?? ""} ${product.id}`
          .toLowerCase()
          .includes(needle);
      })
      .slice(0, 40);
  }, [productsList, productSearch, form.eligibleProducts]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin-coupons"] });
    await queryClient.refetchQueries({ queryKey: ["admin-coupons"] });
  };

  const close = () => {
    setOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setProductSearch("");
    setMemberSearch("");
  };

  const createMutation = useMutation({
    mutationFn: (payload: Partial<Coupon>) => adminApi.createCoupon(payload),
    onSuccess: async () => {
      toast.success("حُفظ الكود");
      await refresh();
      close();
    },
    onError: (err: any) => {
      toast.error(err?.message || err?.error || "تعذّر حفظ الكود. حاول مرة أخرى.", {
        duration: 6000,
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: Partial<Coupon>) => adminApi.updateCoupon(payload),
    onSuccess: async () => {
      toast.success("حُفظت التعديلات");
      await refresh();
      close();
    },
    onError: (err: any) => {
      toast.error(err?.message || err?.error || "تعذّر حفظ التعديلات. حاول مرة أخرى.", {
        duration: 6000,
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => adminApi.deleteCoupon(id),
    onSuccess: async () => {
      toast.success("حُذف الكود");
      await refresh();
      close();
    },
    onError: (err: any) => {
      toast.error(err?.message || err?.error || "تعذّر الحذف. حاول مرة أخرى.", { duration: 6000 });
    },
  });

  const saving = createMutation.isPending || updateMutation.isPending;

  const startNew = (preset?: Partial<Coupon>) => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, ...preset });
    setOpen(true);
  };
  useCreateIntent(() => startNew(), ["coupons"]);

  const PRESETS: { id: string; label: string; apply: () => Partial<Coupon> }[] = [
    {
      id: "single_50",
      label: "50% على لعبة",
      apply: () => ({
        code: `GAME50-${randomTail()}`,
        discountType: "single_item_percent",
        discountValue: 50,
        perUserLimit: 1,
        oncePerUserLifetime: true,
        onlyDigitalProducts: true,
        isStackable: false,
        isActive: true,
      }),
    },
    {
      id: "offline_once",
      label: "50% أوفلاين",
      apply: () => ({
        code: `OFFLINE50-${randomTail()}`,
        discountType: "single_item_percent",
        discountValue: 50,
        perUserLimit: 1,
        oncePerUserLifetime: true,
        onlyDigitalProducts: true,
        offlineAccountOnly: true,
        isStackable: false,
        isActive: true,
      }),
    },
    {
      id: "percent_10",
      label: "10% على السلة",
      apply: () => ({
        code: "DISCOUNT10",
        discountType: "percentage",
        discountValue: 10,
        perUserLimit: 1,
        oncePerUserLifetime: false,
        isActive: true,
      }),
    },
    {
      id: "fixed_5k",
      label: "5,000 د.ع",
      apply: () => ({
        code: "SAVE5000",
        discountType: "fixed",
        discountValue: 5000,
        minOrderAmount: 25000,
        perUserLimit: 1,
        oncePerUserLifetime: false,
        isActive: true,
      }),
    },
  ];

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = (form.code || "").trim().toUpperCase();
    if (!cleanCode) {
      toast.error("اكتب الكود أولاً.");
      return;
    }

    const payload = {
      ...form,
      code: cleanCode,
      discountValue: Number(form.discountValue || 0),
      perUserLimit: Number(form.perUserLimit || 1),
      minOrderAmount: Number(form.minOrderAmount || 0),
      maxDiscountAmount: form.maxDiscountAmount ? Number(form.maxDiscountAmount) : undefined,
      usageLimit: form.usageLimit ? Number(form.usageLimit) : undefined,
      startAt: form.startAt || undefined,
      expirationAt: form.expirationAt || undefined,
    };

    if (editingId) {
      updateMutation.mutate({ ...payload, id: editingId });
    } else {
      createMutation.mutate(payload as any);
    }
  };

  const openEdit = (coupon: any) => {
    const dType = coupon.discount_type || coupon.discountType;
    const parseList = (raw: unknown, fallback: unknown) => {
      if (typeof raw === "string") {
        try {
          return JSON.parse(raw);
        } catch {
          return [];
        }
      }
      return fallback || [];
    };
    setForm({
      id: coupon.id,
      code: coupon.code,
      discountType: dType,
      discountValue:
        coupon.discount_value !== undefined ? coupon.discount_value : coupon.discountValue,
      perUserLimit:
        coupon.per_user_limit !== undefined ? coupon.per_user_limit : coupon.perUserLimit,
      minOrderAmount:
        coupon.min_order_amount !== undefined ? coupon.min_order_amount : coupon.minOrderAmount,
      maxDiscountAmount: coupon.max_discount_amount || coupon.maxDiscountAmount,
      usageLimit: coupon.usage_limit || coupon.usageLimit,
      isActive: coupon.is_active !== undefined ? Boolean(coupon.is_active) : coupon.isActive,
      onlyDigitalProducts:
        coupon.only_digital_products !== undefined
          ? Boolean(coupon.only_digital_products)
          : coupon.onlyDigitalProducts,
      isStackable:
        coupon.is_stackable !== undefined ? Boolean(coupon.is_stackable) : coupon.isStackable,
      oncePerUserLifetime:
        coupon.once_per_user_lifetime !== undefined
          ? Boolean(coupon.once_per_user_lifetime)
          : coupon.oncePerUserLifetime,
      offlineAccountOnly:
        coupon.offline_account_only !== undefined
          ? Boolean(coupon.offline_account_only)
          : Boolean(coupon.offlineAccountOnly),
      startAt: coupon.start_at || coupon.startAt || "",
      expirationAt: coupon.expiration_at || coupon.expirationAt || "",
      eligibleProducts: parseList(coupon.eligible_products, coupon.eligibleProducts),
      eligibleUsers: parseList(coupon.eligible_users, coupon.eligibleUsers),
    });
    setEditingId(coupon.id);
    setOpen(true);
  };

  const removeCoupon = async () => {
    if (!editingId) return;
    const ok = await confirm({
      title: `حذف الكود ${form.code}؟`,
      description: "لن يعمل عند الدفع بعد الآن. لا يمكن التراجع.",
      confirmLabel: "حذف الكود",
    });
    if (ok) deleteMutation.mutate(editingId);
  };

  const rawCoupons: Row[] = useMemo(() => data?.coupons || [], [data]);
  const views = useMemo(
    () => rawCoupons.map((c) => ({ raw: c, view: readCoupon(c) })),
    [rawCoupons],
  );

  const counts = useMemo(() => {
    const out: Record<Filter, number> = {
      all: views.length,
      running: 0,
      scheduled: 0,
      ended: 0,
      off: 0,
      single: 0,
    };
    for (const { view } of views) {
      out[view.state] += 1;
      if (view.type === "single_item_percent") out.single += 1;
    }
    return out;
  }, [views]);

  const rows = useMemo(() => {
    const needle = searchQuery.trim().toUpperCase();
    return views.filter(({ view }) => {
      if (needle && !view.code.toUpperCase().includes(needle)) return false;
      if (filter === "all") return true;
      if (filter === "single") return view.type === "single_item_percent";
      return view.state === filter;
    });
  }, [views, searchQuery, filter]);

  const set = (patch: Partial<Coupon>) => setForm((prev) => ({ ...prev, ...patch }));
  const percentType =
    form.discountType === "percentage" || form.discountType === "single_item_percent";
  const startError =
    form.startAt && form.expirationAt && Date.parse(form.expirationAt) <= Date.parse(form.startAt)
      ? "الانتهاء قبل البداية."
      : undefined;

  return (
    <AdminPage
      title="أكواد الخصم"
      count={rawCoupons.length}
      subtitle="أكواد يكتبها الزبون عند الدفع."
      primaryAction={{ label: "كود جديد", icon: Plus, onClick: () => startNew() }}
      toolbar={
        <Toolbar
          search={{ value: searchQuery, onChange: setSearchQuery, placeholder: "ابحث بالكود" }}
          filters={{
            label: "الحالة",
            single: true,
            value: filter === "all" ? [] : [filter],
            onChange: (next) => setFilter((next[0] as Filter) ?? "all"),
            options: [
              { id: "running", label: WINDOW_LABEL.running.label, count: counts.running },
              { id: "scheduled", label: WINDOW_LABEL.scheduled.label, count: counts.scheduled },
              { id: "ended", label: WINDOW_LABEL.ended.label, count: counts.ended },
              { id: "off", label: WINDOW_LABEL.off.label, count: counts.off },
              { id: "single", label: "لعبة 50%", count: counts.single },
            ],
          }}
        />
      }
    >
      <DataList<{ raw: Row; view: CouponView }>
        label="أكواد الخصم"
        rows={rows}
        rowKey={({ view }) => view.id}
        onRowClick={({ raw }) => openEdit(raw)}
        activeKey={open ? editingId : null}
        loading={isLoading}
        empty={
          isError ? (
            <EmptyState
              title="تعذّر تحميل الأكواد"
              description="تحقق من الاتصال ثم أعد المحاولة."
              action={
                <Button variant="secondary" onClick={() => void refetch()}>
                  إعادة المحاولة
                </Button>
              }
              compact
            />
          ) : rawCoupons.length ? (
            <EmptyState title="لا أكواد بهذا البحث" description="غيّر البحث أو التصفية." compact />
          ) : (
            <EmptyState
              icon={Tag}
              title="لا أكواد بعد"
              description="أنشئ كوداً لحملة أو لزبون."
              compact
            />
          )
        }
        columns={[
          {
            key: "code",
            header: "الكود",
            cell: ({ view }) => (
              <span className="flex items-center gap-1">
                <b dir="ltr" className="truncate font-mono tracking-wide">
                  {view.code}
                </b>
                <CopyButton text={view.code} label={`نسخ ${view.code}`} />
              </span>
            ),
          },
          { key: "discount", header: "الخصم", cell: ({ view }) => <DiscountText coupon={view} /> },
          {
            key: "limits",
            header: "الاستخدام",
            hideBelow: "lg",
            cell: ({ view }) => <span className="text-muted-foreground">{limitsText(view)}</span>,
          },
          {
            key: "window",
            header: "المدة",
            cell: ({ view }) => (
              <span className="block">
                <span className="block">{formatWindow(view.startMs, view.endMs, "دائم")}</span>
                {view.state === "running" && timeLeft(view.endMs) ? (
                  <span className="block text-[12.5px] text-muted-foreground">
                    {timeLeft(view.endMs)}
                  </span>
                ) : null}
              </span>
            ),
          },
          {
            key: "rules",
            header: "الشروط",
            hideBelow: "xl",
            cell: ({ view }) => (
              <span className="text-muted-foreground">{rulesText(view) || "—"}</span>
            ),
          },
          {
            key: "status",
            header: "الحالة",
            cell: ({ view }) => (
              <StatusBadge tone={WINDOW_LABEL[view.state].tone} dot>
                {WINDOW_LABEL[view.state].label}
              </StatusBadge>
            ),
          },
        ]}
        card={({ view }) => ({
          title: (
            <span dir="ltr" className="font-mono tracking-wide">
              {view.code}
            </span>
          ),
          subtitle: <DiscountText coupon={view} />,
          meta: [windowShort(view.state, view.startMs, view.endMs, "دائم"), limitsText(view)].join(
            " · ",
          ),
          badge: (
            <StatusBadge tone={WINDOW_LABEL[view.state].tone} dot>
              {WINDOW_LABEL[view.state].label}
            </StatusBadge>
          ),
        })}
      />

      <Sheet
        open={open}
        onOpenChange={(next) => (next ? setOpen(true) : close())}
        title={editingId ? `الكود ${form.code ?? ""}` : "كود جديد"}
        description="يكتبه الزبون عند الدفع. الأوقات بتوقيت بغداد."
        size="lg"
        dismissible={!saving}
        footer={
          <>
            {editingId ? (
              <Button
                variant="dangerQuiet"
                icon={Trash2}
                onClick={() => void removeCoupon()}
                loading={deleteMutation.isPending}
              >
                حذف
              </Button>
            ) : (
              <Button variant="ghost" onClick={close}>
                إلغاء
              </Button>
            )}
            <Button variant="primary" block type="submit" form="coupon-form" loading={saving}>
              {editingId ? "حفظ التعديلات" : "إنشاء الكود"}
            </Button>
          </>
        }
      >
        <form id="coupon-form" onSubmit={handleSubmit}>
          {!editingId ? (
            <SheetSection title="ابدأ من قالب" description="يملأ الحقول؛ عدّل ما شئت بعده.">
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((preset) => (
                  <Chip key={preset.id} on={false} onClick={() => set(preset.apply())}>
                    {preset.label}
                  </Chip>
                ))}
              </div>
            </SheetSection>
          ) : null}

          <SheetSection title="الكود والخصم">
            <Field label="الكود" required>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <TextInput
                    required
                    dir="ltr"
                    placeholder="GAME50"
                    className="font-mono uppercase tracking-wider"
                    value={form.code}
                    onChange={(e) => set({ code: e.target.value.toUpperCase() })}
                  />
                </div>
                <Button
                  icon={Shuffle}
                  onClick={() => {
                    const prefix =
                      form.discountType === "single_item_percent" ? "GAME50" : "BANANA";
                    set({ code: `${prefix}-${randomTail()}` });
                  }}
                >
                  توليد
                </Button>
              </div>
            </Field>
            <Field label="نوع الخصم">
              <SelectInput
                value={form.discountType}
                onChange={(e) => {
                  const newType = e.target.value as DiscountType;
                  setForm((prev) => ({
                    ...prev,
                    discountType: newType,
                    discountValue:
                      newType === "single_item_percent" ? 50 : prev.discountValue || 10,
                    oncePerUserLifetime:
                      newType === "single_item_percent" ? true : prev.oncePerUserLifetime,
                    onlyDigitalProducts:
                      newType === "single_item_percent" ? true : prev.onlyDigitalProducts,
                  }));
                }}
              >
                <option value="single_item_percent">نسبة على لعبة واحدة (مرة لكل حساب)</option>
                <option value="percentage">نسبة على مجموع الطلب</option>
                <option value="fixed">مبلغ ثابت من المجموع</option>
              </SelectInput>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={form.discountType === "fixed" ? "المبلغ" : "النسبة"} required>
                <TextInput
                  required
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={percentType ? 100 : undefined}
                  end={form.discountType === "fixed" ? "د.ع" : "%"}
                  value={form.discountValue}
                  onChange={(e) => set({ discountValue: Number(e.target.value) })}
                />
              </Field>
              <Field label="أقصى خصم" hint="فارغ = بلا سقف.">
                <TextInput
                  type="number"
                  inputMode="numeric"
                  min={0}
                  end="د.ع"
                  placeholder="بلا سقف"
                  value={form.maxDiscountAmount || ""}
                  onChange={(e) =>
                    set({ maxDiscountAmount: e.target.value ? Number(e.target.value) : undefined })
                  }
                />
              </Field>
            </div>
          </SheetSection>

          <SheetSection title="المدة" description="فارغ = يبدأ الآن ولا ينتهي. بتوقيت بغداد.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="يبدأ">
                <TextInput
                  type="datetime-local"
                  dir="ltr"
                  value={toDateTimeLocal(form.startAt)}
                  onChange={(e) => set({ startAt: fromShopInput(e.target.value) })}
                />
              </Field>
              <Field label="ينتهي" error={startError}>
                <TextInput
                  type="datetime-local"
                  dir="ltr"
                  value={toDateTimeLocal(form.expirationAt)}
                  onChange={(e) => set({ expirationAt: fromShopInput(e.target.value) })}
                />
              </Field>
            </div>
          </SheetSection>

          <SheetSection title="الاستخدام">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="لكل حساب" required>
                <TextInput
                  required
                  type="number"
                  inputMode="numeric"
                  dir="ltr"
                  min={1}
                  value={form.perUserLimit}
                  onChange={(e) => set({ perUserLimit: Number(e.target.value) })}
                />
              </Field>
              <Field label="للكل" hint="فارغ = بلا حد.">
                <TextInput
                  type="number"
                  inputMode="numeric"
                  dir="ltr"
                  min={1}
                  placeholder="بلا حد"
                  value={form.usageLimit || ""}
                  onChange={(e) =>
                    set({ usageLimit: e.target.value ? Number(e.target.value) : undefined })
                  }
                />
              </Field>
              <Field label="أقل طلب">
                <TextInput
                  type="number"
                  inputMode="numeric"
                  min={0}
                  end="د.ع"
                  value={form.minOrderAmount}
                  onChange={(e) => set({ minOrderAmount: Number(e.target.value) })}
                />
              </Field>
            </div>
            <Field
              label="مرة واحدة لكل حساب مدى العمر"
              inline
              hint="يتحقق الخادم من سجل الطلبات، لا من جهاز الزبون."
            >
              <Switch
                checked={Boolean(form.oncePerUserLifetime)}
                onChange={(on) => set({ oncePerUserLifetime: on })}
              />
            </Field>
          </SheetSection>

          <SheetSection title="الشروط">
            <Field label="الكود يعمل" inline hint="عند الإيقاف يرفضه الدفع.">
              <Switch checked={Boolean(form.isActive)} onChange={(on) => set({ isActive: on })} />
            </Field>
            <Field
              label="للألعاب والمنتجات الرقمية فقط"
              inline
              hint="يُرفض إن كانت في السلة أجهزة أو إكسسوارات."
            >
              <Switch
                checked={Boolean(form.onlyDigitalProducts)}
                onChange={(on) => set({ onlyDigitalProducts: on })}
              />
            </Field>
            <Field
              label="لحساب أوفلاين فقط (نسخة واحدة)"
              inline
              hint="يُطبَّق على لعبة واحدة بخيار «حساب أوفلاين» وكمية 1. لا يشمل الأونلاين والأجهزة والبندلات."
            >
              <Switch
                checked={Boolean(form.offlineAccountOnly)}
                onChange={(on) => set({ offlineAccountOnly: on })}
              />
            </Field>
            <Field
              label="يُجمع مع خصم دعوة صديق"
              inline
              hint="عند الإيقاف يُطبَّق الأكبر منهما فقط ولا يُستهلك الآخر."
            >
              <Switch
                checked={Boolean(form.isStackable)}
                onChange={(on) => set({ isStackable: on })}
              />
            </Field>
          </SheetSection>

          {/*
            Which products the coupon covers. The percentage is taken off the
            covered lines only, never the whole basket.
          */}
          <SheetSection
            title="المنتجات المشمولة"
            description="فارغ = يشمل السلة كلها. عند الاختيار يُحسب الخصم على هذه المنتجات وحدها."
          >
            <TextInput
              type="search"
              aria-label="ابحث عن منتج"
              placeholder="ابحث عن منتج"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
            />
            <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {productMatches.map((product) => {
                const chosen = (form.eligibleProducts ?? []).some(
                  (id) => String(id) === String(product.id),
                );
                return (
                  <li key={String(product.id)}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 hover:bg-[var(--adm-hover)]">
                      <input
                        type="checkbox"
                        className="h-[18px] w-[18px] shrink-0 accent-[var(--foreground)]"
                        checked={chosen}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            eligibleProducts: e.target.checked
                              ? [...(prev.eligibleProducts ?? []), String(product.id)]
                              : (prev.eligibleProducts ?? []).filter(
                                  (id) => String(id) !== String(product.id),
                                ),
                          }))
                        }
                      />
                      <span className="min-w-0 truncate text-[14px]">
                        {product.title || (product as any).titleEn || String(product.id)}
                      </span>
                    </label>
                  </li>
                );
              })}
              {productMatches.length === 0 ? (
                <li className="px-3 py-3 text-[13px] text-muted-foreground">
                  {productSearch.trim() ? "لا منتج بهذا الاسم." : "اكتب للبحث. لم يُختر منتج."}
                </li>
              ) : null}
            </ul>
            {(form.eligibleProducts?.length ?? 0) > 0 ? (
              <p className="text-[13px] text-muted-foreground">
                مختار: <Count value={form.eligibleProducts?.length ?? 0} />
              </p>
            ) : null}
          </SheetSection>

          {/*
            Which accounts may use it. `checkCoupon` refuses a member outside
            this list.
          */}
          <SheetSection title="الحسابات المسموح لها" description="فارغ = متاح لكل الأعضاء.">
            <TextInput
              type="search"
              aria-label="ابحث عن عضو"
              placeholder="ابحث بالاسم أو البريد أو الهاتف"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
            />
            <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {membersList.map((member) => {
                const chosen = chosenIds.includes(String(member.id));
                return (
                  <li key={String(member.id)}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 hover:bg-[var(--adm-hover)]">
                      <input
                        type="checkbox"
                        className="h-[18px] w-[18px] shrink-0 accent-[var(--foreground)]"
                        checked={chosen}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            eligibleUsers: e.target.checked
                              ? [...(prev.eligibleUsers ?? []), String(member.id)]
                              : (prev.eligibleUsers ?? []).filter(
                                  (id) => String(id) !== String(member.id),
                                ),
                          }))
                        }
                      />
                      <span className="min-w-0 truncate text-[14px]">
                        {member.name || member.email || member.phone || String(member.id)}
                      </span>
                    </label>
                  </li>
                );
              })}
              {isSearchingMembers ? (
                <li className="px-3 py-3 text-[13px] text-muted-foreground">جارٍ البحث…</li>
              ) : null}
              {!isSearchingMembers && debouncedMemberSearch !== "" && membersList.length === 0 ? (
                <li className="px-3 py-3 text-[13px] text-muted-foreground">لا عضو بهذا البحث.</li>
              ) : null}
              {memberSearch.trim() === "" && chosenIds.length === 0 ? (
                <li className="px-3 py-3 text-[13px] text-muted-foreground">
                  اكتب للبحث. لم يُختر أحد.
                </li>
              ) : null}
            </ul>
          </SheetSection>
        </form>
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
