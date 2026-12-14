import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, RotateCcw, Undo2, UserX } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  AdminPage,
  Button,
  Count,
  DataList,
  EmptyState,
  Field,
  formatCount,
  formatMoney,
  KeyValue,
  Money,
  Panel,
  SaveBar,
  Section,
  Sheet,
  SkeletonText,
  StatRow,
  StatTile,
  StatusBadge,
  Switch,
  tabPanelId,
  Tabs,
  TextInput,
  Toolbar,
  useConfirm,
  type Tone,
} from "./kit";
import { Chip, Note, SheetSection } from "./marketing/parts";
import { formatWhen } from "./marketing/time";

/**
 * Referral programme administration («دعوة صديق»).
 *
 * The queue of rewards (each opens with everything behind it), the attempts
 * that were refused, the members barred from the programme, and the
 * programme's settings. Every manual action posts to `/api/admin/referrals`,
 * which writes an admin audit entry — a person overriding an automatic
 * decision is exactly what has to be attributable afterwards.
 *
 * Note what the screen does *not* show: no device string, no address, no
 * fingerprint. The server sends "device match: yes" and nothing else, because
 * a screen that renders the identifier is a screen that puts it in a
 * screenshot.
 */

interface AdminReward {
  id: string;
  orderId: string;
  orderCode: string;
  orderStatus: string;
  productId: string;
  referralCode: string | null;
  referrerUserId: string;
  referrerName: string;
  referrerUsername: string;
  buyerUserId: string;
  buyerName: string;
  buyerUsername: string;
  originalPriceIqd: number;
  buyerDiscountIqd: number;
  referrerRewardIqd: number;
  reversedAmountIqd: number;
  buyerPercentBps: number;
  referrerPercentBps: number;
  status: string;
  riskScore: number;
  riskVerdict: string | null;
  blockedReason: string | null;
  walletTransactionId: string | null;
  deviceMatch: boolean;
  ipMatch: boolean;
  createdAt: string;
  approvedAt: string | null;
  reversedAt: string | null;
  attributionId: string | null;
}

interface AdminSettings {
  enabled: boolean;
  buyerPercent: number;
  referrerPercent: number;
  maxRewardIqd: number;
  linkTtlDays: number;
  eligibleCategories: string[];
  stackWithCoupon: boolean;
  holdDays: number;
  dailyInviteLimit: number;
  dailyRewardCapIqd: number;
  monthlyRewardCapIqd: number;
  blockSameIp: boolean;
}

interface ListPayload {
  rewards: AdminReward[];
  totals: {
    total: number;
    pendingIqd: number;
    approvedIqd: number;
    reversedIqd: number;
    discountIqd: number;
  };
  blocked: { userId: string; name: string; username: string; reason: string; createdAt: string }[];
  refusals: AdminRefusal[];
  settings: AdminSettings;
}

/**
 * A referral that was refused and never became a reward. The rewards list is
 * built from `referral_rewards`, and a code refused before checkout never gets
 * that far — this is the only place "my link does not work" has an answer.
 */
interface AdminRefusal {
  id: string;
  eventType: string;
  riskScore: number;
  createdAt: string;
  orderId: string | null;
  orderCode: string;
  referrerName: string;
  referrerUsername: string;
  buyerName: string;
  buyerUsername: string;
  stage: string;
  reasons: string[];
}

interface DetailPayload {
  reward: AdminReward;
  events: {
    id: string;
    eventType: string;
    riskScore: number;
    metadata: Record<string, unknown>;
    createdAt: string;
  }[];
  walletTransaction: Record<string, unknown> | null;
}

const STATUS: Record<string, { label: string; tone: Tone }> = {
  eligible: { label: "مؤهلة", tone: "info" },
  pending: { label: "للمراجعة", tone: "warning" },
  approved: { label: "معتمدة", tone: "success" },
  blocked: { label: "ممنوعة", tone: "danger" },
  reversed: { label: "معكوسة", tone: "neutral" },
  expired: { label: "منتهية", tone: "neutral" },
};
const statusOf = (status: string) => STATUS[status] ?? { label: status, tone: "neutral" as Tone };

/** Every anti-abuse reason, in the admin's language. */
const REASON_LABEL: Record<string, string> = {
  self_referral: "إحالة ذاتية",
  same_device: "نفس نوع الجهاز",
  same_device_id: "نفس الجهاز",
  same_ip: "نفس عنوان الشبكة",
  same_phone: "نفس رقم الهاتف",
  same_email: "نفس البريد",
  same_telegram: "نفس حساب تليكرام",
  same_session: "نفس الجلسة",
  circular_referral: "إحالة دائرية",
  referrer_blocked: "صاحب الإحالة محظور",
  buyer_blocked: "المشتري محظور",
  code_inactive: "كود معطّل",
  not_first_purchase: "ليست أول عملية شراء",
  daily_invite_limit: "تجاوز حد الدعوات اليومي",
  daily_reward_cap: "تجاوز الحد اليومي للمكافآت",
  monthly_reward_cap: "تجاوز الحد الشهري للمكافآت",
  attribution_expired: "انتهت صلاحية الإحالة",
  clear: "لا توجد ملاحظات",
  /*
    The other half of "refused": nothing was wrong with the two members, the
    purchase itself was never in the programme. These arrive by a different
    route and read identically to the customer, so the admin screen has to be
    able to tell them apart.
  */
  programme_disabled: "البرنامج متوقف",
  product_excluded: "المنتج خارج البرنامج",
  category_excluded: "القسم خارج البرنامج",
  kind_excluded: "نوع المنتج غير مؤهل",
  marketplace_item: "منتج من السوق وليس من المتجر",
  not_offline_account: "الخصم للحسابات الأوفلاين فقط",
  no_price: "لا يوجد سعر للمنتج",
  not_the_shared_product: "ليست اللعبة التي تمت مشاركتها",
  no_eligible_line: "لا توجد لعبة مؤهلة في السلة",
};

/** Which stage refused it, in the admin's language. */
const REFUSAL_EVENT_LABEL: Record<string, string> = {
  capture_blocked: "عند فتح الرابط",
  bind_blocked: "عند تسجيل الدخول",
  checkout_not_applicable: "عند الدفع — غير مؤهلة",
  checkout_limit_blocked: "عند الدفع — تجاوز الحدود",
};

const CATEGORIES: [string, string][] = [
  ["game", "ألعاب"],
  ["bundle", "حزم"],
  ["hardware", "أجهزة"],
  ["accessory", "إكسسوارات"],
  ["amiibo", "أميبو"],
  ["gift_card", "بطاقات"],
  ["used", "مستعمل"],
];

const NUMBER_FIELDS: { key: keyof AdminSettings; label: string; end?: string }[] = [
  { key: "buyerPercent", label: "خصم المشتري", end: "%" },
  // The referrer's share is fixed at 5% in code, so there is no field for it:
  // an input that cannot change the payout would only invite somebody to try.
  { key: "maxRewardIqd", label: "أقصى مكافأة", end: "د.ع" },
  { key: "linkTtlDays", label: "صلاحية الرابط", end: "يوم" },
  { key: "holdDays", label: "تعليق المكافأة", end: "يوم" },
  { key: "dailyInviteLimit", label: "حد الدعوات اليومي" },
  { key: "dailyRewardCapIqd", label: "حد المكافآت اليومي", end: "د.ع" },
  { key: "monthlyRewardCapIqd", label: "حد المكافآت الشهري", end: "د.ع" },
];

function verdictLabels(verdict: string | null): string[] {
  if (!verdict) return [];
  return verdict
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => REASON_LABEL[part] ?? part);
}

const reasonsText = (reasons: string[]) =>
  reasons.map((reason) => REASON_LABEL[reason] ?? reason).join("، ");

function RiskBadge({ reward }: { reward: AdminReward }) {
  const tone: Tone =
    reward.riskScore >= 70 ? "danger" : reward.riskScore >= 40 ? "warning" : "neutral";
  const flags = [reward.deviceMatch ? "جهاز" : "", reward.ipMatch ? "IP" : ""].filter(Boolean);
  return (
    <StatusBadge tone={tone}>
      خطورة <span className="adm-num">{reward.riskScore}</span>
      {flags.length ? ` · ${flags.join(" · ")}` : ""}
    </StatusBadge>
  );
}

const who = (name: string, username: string, id?: string) => name || username || id || "—";

type Tab = "rewards" | "refusals" | "blocked" | "settings";

export default function ReferralsManager() {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [tab, setTab] = useState<Tab>("rewards");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [openReward, setOpenReward] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<AdminSettings | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 400);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, isLoading, isError, refetch, isFetching } = useQuery<ListPayload>({
    queryKey: ["admin-referrals", query, status],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (status) params.set("status", status);
      const res = await fetch(`/api/admin/referrals?${params.toString()}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("failed");
      return (await res.json()) as ListPayload;
    },
    placeholderData: (previous) => previous,
  });

  const { data: detail, isPending: detailLoading } = useQuery<DetailPayload>({
    queryKey: ["admin-referral", openReward],
    queryFn: async () => {
      const res = await fetch(`/api/admin/referrals?reward=${encodeURIComponent(openReward!)}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("failed");
      return (await res.json()) as DetailPayload;
    },
    enabled: Boolean(openReward),
  });

  const act = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch("/api/admin/referrals", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as { error?: string; ok?: boolean } | null;
      if (!res.ok) throw new Error(body?.error || "تعذّر تنفيذ الإجراء. حاول مرة أخرى.");
      return body;
    },
    onSuccess: async (_body, payload) => {
      if (payload["action"] === "save_settings") setSettingsDraft(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-referrals"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-referral"] });
      toast.success(payload["action"] === "save_settings" ? "حُفظت الإعدادات" : "تم");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const settings = settingsDraft ?? data?.settings ?? null;
  const patchSettings = (patch: Partial<AdminSettings>) => {
    if (!data?.settings) return;
    setSettingsDraft({ ...(settingsDraft ?? data.settings), ...patch });
  };
  const settingsDirty =
    Boolean(settingsDraft && data?.settings) &&
    JSON.stringify(settingsDraft) !== JSON.stringify(data?.settings);

  const reward = detail?.reward ?? data?.rewards.find((entry) => entry.id === openReward) ?? null;

  const ask = async (payload: Record<string, unknown>, options: Parameters<typeof confirm>[0]) => {
    if (await confirm(options)) act.mutate(payload);
  };

  const statusCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const entry of data?.rewards ?? []) out[entry.status] = (out[entry.status] ?? 0) + 1;
    return out;
  }, [data?.rewards]);

  const totals = data?.totals;

  return (
    <AdminPage title="دعوة صديق" subtitle="مكافآت الإحالة، فحص التلاعب، وإعدادات البرنامج.">
      <div className="space-y-6">
        <StatRow columns={4}>
          <StatTile
            label="مكافآت تنتظر"
            value={<Money value={totals?.pendingIqd ?? 0} />}
            tone={totals?.pendingIqd ? "warning" : undefined}
            loading={isLoading}
          />
          <StatTile
            label="معتمدة"
            value={<Money value={totals?.approvedIqd ?? 0} />}
            loading={isLoading}
          />
          <StatTile
            label="خصومات المشترين"
            value={<Money value={totals?.discountIqd ?? 0} />}
            loading={isLoading}
          />
          <StatTile
            label="الإحالات"
            value={<Count value={totals?.total ?? 0} />}
            hint={totals?.reversedIqd ? `معكوسة ${formatMoney(totals.reversedIqd)}` : undefined}
            loading={isLoading}
          />
        </StatRow>

        <div>
          <Tabs<Tab>
            label="أقسام دعوة صديق"
            idPrefix="referrals"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "rewards", label: "المكافآت" },
              { value: "refusals", label: "محاولات مرفوضة", count: data?.refusals?.length ?? 0 },
              { value: "blocked", label: "المحظورون", count: data?.blocked.length ?? 0 },
              { value: "settings", label: "الإعدادات" },
            ]}
          />
          <div role="tabpanel" id={tabPanelId("referrals", tab)} className="pt-4">
            {isError ? (
              <EmptyState
                title="تعذّر تحميل الإحالات"
                description="تحقق من الاتصال ثم أعد المحاولة."
                action={
                  <Button variant="secondary" onClick={() => void refetch()}>
                    إعادة المحاولة
                  </Button>
                }
              />
            ) : tab === "rewards" ? (
              <div className="space-y-3">
                <Toolbar
                  search={{
                    value: search,
                    onChange: setSearch,
                    placeholder: "ابحث بالكود أو رقم الطلب أو الاسم",
                  }}
                  filters={{
                    label: "الحالة",
                    single: true,
                    value: status ? [status] : [],
                    onChange: (next) => setStatus(next[0] ?? ""),
                    options: Object.entries(STATUS).map(([id, s]) => ({
                      id,
                      label: s.label,
                      count: status && status !== id ? undefined : statusCounts[id],
                    })),
                  }}
                />
                <DataList<AdminReward>
                  label="مكافآت الإحالة"
                  rows={data?.rewards ?? []}
                  rowKey={(r) => r.id}
                  loading={isLoading || isFetching}
                  onRowClick={(r) => setOpenReward(r.id)}
                  activeKey={openReward}
                  empty={
                    <EmptyState
                      title={query || status ? "لا نتائج" : "لا إحالات بعد"}
                      description={query || status ? "غيّر البحث أو التصفية." : undefined}
                      compact
                    />
                  }
                  columns={[
                    {
                      key: "order",
                      header: "الطلب",
                      cell: (r) => (
                        <span className="block min-w-0">
                          <b dir="ltr" className="block truncate">
                            {r.orderCode || r.orderId}
                          </b>
                          <span
                            dir="ltr"
                            className="block truncate text-[12.5px] text-muted-foreground"
                          >
                            {r.referralCode ?? "—"}
                          </span>
                        </span>
                      ),
                    },
                    {
                      key: "people",
                      header: "الداعي ← المدعو",
                      cell: (r) => (
                        <span className="block min-w-0 truncate">
                          {who(r.referrerName, r.referrerUsername, r.referrerUserId)}
                          <span className="text-muted-foreground"> ← </span>
                          {who(r.buyerName, r.buyerUsername, r.buyerUserId)}
                        </span>
                      ),
                    },
                    {
                      key: "price",
                      header: "السعر",
                      numeric: true,
                      hideBelow: "xl",
                      cell: (r) => <Money value={r.originalPriceIqd} />,
                    },
                    {
                      key: "discount",
                      header: "الخصم",
                      numeric: true,
                      hideBelow: "lg",
                      cell: (r) => <Money value={r.buyerDiscountIqd} />,
                    },
                    {
                      key: "reward",
                      header: "المكافأة",
                      numeric: true,
                      cell: (r) => (
                        <span className="block">
                          <Money value={r.referrerRewardIqd} />
                          {r.reversedAmountIqd > 0 ? (
                            <span className="block text-[12px] text-[var(--adm-danger-ink)]">
                              −{formatMoney(r.reversedAmountIqd)}
                            </span>
                          ) : null}
                        </span>
                      ),
                    },
                    {
                      key: "risk",
                      header: "الفحص",
                      hideBelow: "lg",
                      cell: (r) => <RiskBadge reward={r} />,
                    },
                    {
                      key: "status",
                      header: "الحالة",
                      cell: (r) => (
                        <StatusBadge tone={statusOf(r.status).tone} dot>
                          {statusOf(r.status).label}
                        </StatusBadge>
                      ),
                    },
                  ]}
                  card={(r) => ({
                    title: (
                      <span>
                        {who(r.referrerName, r.referrerUsername, r.referrerUserId)}
                        <span className="text-muted-foreground"> ← </span>
                        {who(r.buyerName, r.buyerUsername, r.buyerUserId)}
                      </span>
                    ),
                    subtitle: <span dir="ltr">{r.orderCode || r.orderId}</span>,
                    meta: `خطورة ${r.riskScore}${r.deviceMatch ? " · نفس الجهاز" : ""}${
                      r.ipMatch ? " · نفس IP" : ""
                    }`,
                    trailing: formatMoney(r.referrerRewardIqd),
                    badge: (
                      <StatusBadge tone={statusOf(r.status).tone}>
                        {statusOf(r.status).label}
                      </StatusBadge>
                    ),
                  })}
                />
              </div>
            ) : tab === "refusals" ? (
              <div className="space-y-3">
                <Note>الزبون يرى جملة واحدة عند الرفض. هنا السبب الحقيقي لكل محاولة.</Note>
                <DataList<AdminRefusal>
                  label="محاولات مرفوضة"
                  rows={data?.refusals ?? []}
                  rowKey={(r) => r.id}
                  loading={isLoading}
                  empty={<EmptyState title="لا محاولات مرفوضة" compact />}
                  columns={[
                    {
                      key: "stage",
                      header: "متى",
                      cell: (r) => (
                        <span className="block">
                          <span className="block font-semibold">
                            {REFUSAL_EVENT_LABEL[r.eventType] ?? r.eventType}
                          </span>
                          <span className="block text-[12.5px] text-muted-foreground">
                            {formatWhen(r.createdAt)}
                          </span>
                        </span>
                      ),
                    },
                    {
                      key: "people",
                      header: "صاحب الرابط ← الصديق",
                      cell: (r) => (
                        <span className="block min-w-0 truncate">
                          {who(r.referrerName, r.referrerUsername)}
                          <span className="text-muted-foreground"> ← </span>
                          {r.buyerName || r.buyerUsername || "زائر"}
                        </span>
                      ),
                    },
                    {
                      key: "order",
                      header: "الطلب",
                      hideBelow: "lg",
                      cell: (r) => <span dir="ltr">{r.orderCode || "—"}</span>,
                    },
                    {
                      key: "reasons",
                      header: "السبب",
                      cell: (r) => (
                        <span className="text-[var(--adm-warning-ink)]">
                          {reasonsText(r.reasons) || "—"}
                        </span>
                      ),
                    },
                  ]}
                  card={(r) => ({
                    title: REFUSAL_EVENT_LABEL[r.eventType] ?? r.eventType,
                    subtitle: `${who(r.referrerName, r.referrerUsername)} ← ${
                      r.buyerName || r.buyerUsername || "زائر"
                    }`,
                    meta: [reasonsText(r.reasons), formatWhen(r.createdAt)]
                      .filter(Boolean)
                      .join(" · "),
                  })}
                />
              </div>
            ) : tab === "blocked" ? (
              <Panel flush>
                {data?.blocked.length ? (
                  <ul className="divide-y divide-border">
                    {data.blocked.map((entry) => (
                      <li
                        key={entry.userId}
                        className="flex min-h-[52px] items-center gap-3 px-4 py-2"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">
                            {entry.name || entry.username || entry.userId}
                          </span>
                          <span className="block truncate text-[12.5px] text-muted-foreground">
                            {[entry.reason, formatWhen(entry.createdAt)]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <Button
                          size="sm"
                          icon={RotateCcw}
                          disabled={act.isPending}
                          onClick={() =>
                            act.mutate({ action: "unblock_user", userId: entry.userId })
                          }
                        >
                          رفع الحظر
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : isLoading ? (
                  <div className="p-4">
                    <SkeletonText lines={3} />
                  </div>
                ) : (
                  <EmptyState title="لا أحد محظور من البرنامج" compact />
                )}
              </Panel>
            ) : settings ? (
              <div className="space-y-8">
                <Section title="البرنامج">
                  <Panel>
                    <div className="space-y-4">
                      <Field label="نظام الإحالة يعمل" inline>
                        <Switch
                          checked={settings.enabled}
                          onChange={(enabled) => patchSettings({ enabled })}
                        />
                      </Field>
                      <Note>
                        مكافأة صاحب الإحالة ثابتة 5% من قيمة المنتجات المؤهلة، على أول طلب وكل طلب
                        بعده. خصم المشتري مرة واحدة فقط طوال عمر الحساب.
                      </Note>
                    </div>
                  </Panel>
                </Section>

                <Section title="المبالغ والحدود">
                  <Panel>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {NUMBER_FIELDS.map(({ key, label, end }) => (
                        <Field key={String(key)} label={label}>
                          <TextInput
                            type="number"
                            inputMode="numeric"
                            min={0}
                            end={end}
                            value={Number(settings[key] ?? 0)}
                            onChange={(event) =>
                              patchSettings({
                                [key]: Number(event.target.value),
                              } as Partial<AdminSettings>)
                            }
                          />
                        </Field>
                      ))}
                    </div>
                  </Panel>
                </Section>

                <Section title="القواعد">
                  <Panel>
                    <div className="space-y-4">
                      {/*
                        "أول عملية شراء فقط" used to be a switch and is now a
                        rule: the buyer's discount is once per account for ever,
                        and the referrer earns on every order after it.
                      */}
                      <Field label="يُجمع مع الكوبون" inline>
                        <Switch
                          checked={settings.stackWithCoupon}
                          onChange={(stackWithCoupon) => patchSettings({ stackWithCoupon })}
                        />
                      </Field>
                      <Field
                        label="منع الإحالة عند تطابق عنوان الشبكة (IP)"
                        inline
                        hint="شبكات الهاتف في العراق تضع آلاف المشتركين خلف عنوان واحد، فقد يمنع هذا إحالات صادقة. فحص الجهاز يبقى فعّالاً في الحالتين وهو الأدق."
                      >
                        <Switch
                          checked={settings.blockSameIp !== false}
                          onChange={(blockSameIp) => patchSettings({ blockSameIp })}
                        />
                      </Field>
                      <div className="space-y-2">
                        <p className="text-[14px] font-bold">الأقسام المؤهلة</p>
                        <div className="flex flex-wrap gap-2">
                          {CATEGORIES.map(([value, label]) => {
                            const active = settings.eligibleCategories.includes(value);
                            return (
                              <Chip
                                key={value}
                                on={active}
                                onClick={() =>
                                  patchSettings({
                                    eligibleCategories: active
                                      ? settings.eligibleCategories.filter((e) => e !== value)
                                      : [...settings.eligibleCategories, value],
                                  })
                                }
                              >
                                {label}
                              </Chip>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </Panel>
                </Section>
              </div>
            ) : (
              <Panel>
                <SkeletonText lines={5} />
              </Panel>
            )}
          </div>
        </div>
      </div>

      <SaveBar
        dirty={tab === "settings" && settingsDirty}
        saving={act.isPending}
        onSave={() => settings && act.mutate({ action: "save_settings", settings })}
        onDiscard={() => setSettingsDraft(null)}
      />

      <Sheet
        open={openReward !== null}
        onOpenChange={(open) => (open ? null : setOpenReward(null))}
        title={reward ? `إحالة ${reward.orderCode || reward.orderId}` : "إحالة"}
        description={reward ? formatWhen(reward.createdAt) : undefined}
        size="lg"
        footer={
          reward ? (
            reward.status === "pending" || reward.status === "eligible" ? (
              <>
                <Button
                  variant="dangerQuiet"
                  icon={Ban}
                  disabled={act.isPending}
                  onClick={() =>
                    void ask(
                      { action: "block", rewardId: reward.id, reason: "admin_review" },
                      {
                        title: "منع هذه المكافأة؟",
                        description: "لن يحصل صاحب الإحالة على شيء من هذا الطلب.",
                        confirmLabel: "منع",
                      },
                    )
                  }
                >
                  منع
                </Button>
                <Button
                  variant="primary"
                  block
                  icon={Check}
                  loading={act.isPending}
                  onClick={() =>
                    void ask(
                      { action: "approve", rewardId: reward.id },
                      {
                        title: "اعتماد المكافأة؟",
                        description: `تُضاف ${formatMoney(reward.referrerRewardIqd)} إلى محفظة ${who(
                          reward.referrerName,
                          reward.referrerUsername,
                        )}.`,
                        confirmLabel: "اعتماد",
                        tone: "default",
                      },
                    )
                  }
                >
                  اعتماد
                </Button>
              </>
            ) : reward.status === "approved" ? (
              <Button
                variant="dangerQuiet"
                block
                icon={Undo2}
                loading={act.isPending}
                onClick={() =>
                  void ask(
                    { action: "reverse", rewardId: reward.id, reason: "admin_reversal" },
                    {
                      title: "عكس المكافأة؟",
                      description: `تُسحب ${formatMoney(reward.referrerRewardIqd)} من محفظة صاحب الإحالة.`,
                      confirmLabel: "عكس",
                    },
                  )
                }
              >
                عكس المكافأة
              </Button>
            ) : undefined
          ) : undefined
        }
      >
        {reward ? (
          <>
            <SheetSection title="الإحالة">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={statusOf(reward.status).tone} dot>
                  {statusOf(reward.status).label}
                </StatusBadge>
                <RiskBadge reward={reward} />
              </div>
              <KeyValue
                items={[
                  { label: "الطلب", value: reward.orderCode || reward.orderId, ltr: true },
                  { label: "كود الإحالة", value: reward.referralCode ?? "—", ltr: true },
                  {
                    label: "صاحب الإحالة",
                    value: who(reward.referrerName, reward.referrerUsername, reward.referrerUserId),
                    hint: reward.referrerUsername ? (
                      <bdi dir="ltr">@{reward.referrerUsername}</bdi>
                    ) : undefined,
                  },
                  {
                    label: "المدعو",
                    value: who(reward.buyerName, reward.buyerUsername, reward.buyerUserId),
                    hint: reward.buyerUsername ? (
                      <bdi dir="ltr">@{reward.buyerUsername}</bdi>
                    ) : undefined,
                  },
                  { label: "السعر الأصلي", value: <Money value={reward.originalPriceIqd} /> },
                  { label: "خصم المشتري", value: <Money value={reward.buyerDiscountIqd} /> },
                  {
                    label: "المكافأة",
                    value: <Money value={reward.referrerRewardIqd} />,
                    hint:
                      reward.reversedAmountIqd > 0
                        ? `عُكس منها ${formatMoney(reward.reversedAmountIqd)}`
                        : undefined,
                  },
                ]}
              />
            </SheetSection>

            <SheetSection title="الفحص">
              {verdictLabels(reward.riskVerdict).length ? (
                <div className="flex flex-wrap gap-1.5">
                  {verdictLabels(reward.riskVerdict).map((label) => (
                    <StatusBadge key={label} tone="warning">
                      {label}
                    </StatusBadge>
                  ))}
                </div>
              ) : (
                <p className="text-[13.5px] text-muted-foreground">لا ملاحظات.</p>
              )}
              {detail?.walletTransaction ? (
                <KeyValue
                  items={[
                    {
                      label: "حركة المحفظة",
                      value: String(detail.walletTransaction["id"]),
                      ltr: true,
                      hint: formatMoney(Number(detail.walletTransaction["amount"] ?? 0)),
                    },
                  ]}
                />
              ) : null}
            </SheetSection>

            <SheetSection title="سجل الأحداث">
              {detailLoading ? (
                <SkeletonText lines={3} />
              ) : detail?.events.length ? (
                <ol className="space-y-2">
                  {detail.events.map((event) => (
                    <li
                      key={event.id}
                      className="rounded-lg border border-border px-3 py-2 text-[13px]"
                    >
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span dir="ltr" className="font-mono font-semibold">
                          {event.eventType}
                        </span>
                        <span className="text-muted-foreground">{formatWhen(event.createdAt)}</span>
                      </span>
                      {Array.isArray(event.metadata["reasons"]) ? (
                        <span className="mt-0.5 block text-[var(--adm-warning-ink)]">
                          {reasonsText(event.metadata["reasons"] as string[])}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-[13.5px] text-muted-foreground">لا أحداث.</p>
              )}
            </SheetSection>

            <SheetSection
              title="صاحب الإحالة"
              description="الحظر يمنعه من البرنامج كله، لا من هذا الطلب فقط."
            >
              <Button
                variant="dangerQuiet"
                icon={UserX}
                disabled={act.isPending}
                onClick={() =>
                  void ask(
                    { action: "block_user", userId: reward.referrerUserId, reason: "admin_block" },
                    {
                      title: `حظر ${who(reward.referrerName, reward.referrerUsername)} من البرنامج؟`,
                      description: "لن تُحسب له إحالات بعد الآن. يمكن رفع الحظر من «المحظورون».",
                      confirmLabel: "حظر",
                    },
                  )
                }
              >
                حظر من البرنامج
              </Button>
            </SheetSection>
          </>
        ) : (
          <div className="py-4">
            <SkeletonText lines={4} />
          </div>
        )}
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
