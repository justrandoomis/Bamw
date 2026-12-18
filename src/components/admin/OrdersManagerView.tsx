import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, MessageSquare, ShoppingBag } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import type { GuaranteeView } from "@/lib/delivery-guarantee";
import type { Order, OrderStatus, PaymentStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  formatCount,
  formatRelative,
  IconButton,
  Money,
  orderStatus,
  Skeleton,
  StatusBadge,
  Tabs,
  tabPanelId,
  Toolbar,
  useConfirm,
  useIsTableWidth,
} from "./kit";
import { OrderDetailsSheet, type OrderActions } from "./orders/OrderDetailsSheet";
import {
  ORDER_TABS,
  PAYMENT_FILTERS,
  createdAtOf,
  guaranteeBadge,
  inTab,
  itemCount,
  matchesPayment,
  matchesSearch,
  nextAction,
  orderPhone,
  paymentStatus,
  tabCounts,
  type NextAction,
  type OrderTab,
} from "./orders/orderModel";

interface OrdersManagerViewProps {
  onNavigateToChat?: (threadId: string) => void;
  /** Open this order's details once the list has it (a chat's «فتح الطلب»). Id or code. */
  initialOrderId?: string | null;
}

const LIST_KEY = ["admin-orders-list"];
const PAGE = 30;

type Guarantees = Record<string, GuaranteeView>;

type SortId = "newest" | "oldest" | "total";

async function postAction(body: Record<string, unknown>, fallback: string) {
  const res = await fetch("/api/admin/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || fallback);
  }
  return res.json();
}

/**
 * The orders screen — the one the owner opens most, on a phone.
 *
 * Top to bottom it answers: which orders wait on me (the first tab, with the
 * same count as the bottom bar's badge), which one is it (search by code,
 * name or phone), and what do I do with it (the next step as one tap on its
 * card). Everything else about an order is in its sheet.
 *
 * The calls are the ones this screen always made: the list from
 * `/api/admin/orders` (falling back to `/api/orders?all=1`), `set_status`,
 * `set_payment` and `cancel_order` posted to it, and a DELETE to remove.
 */
export function OrdersManagerView({
  onNavigateToChat,
  initialOrderId = null,
}: OrdersManagerViewProps) {
  const queryClient = useQueryClient();
  const wide = useIsTableWidth();
  const { confirm, dialog } = useConfirm();

  const [tab, setTab] = useState<OrderTab>("waiting");
  const [search, setSearch] = useState("");
  const [payment, setPayment] = useState<string[]>([]);
  const [sort, setSort] = useState<SortId>("newest");
  const [limit, setLimit] = useState(PAGE);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<OrderActions["busy"]>(null);

  const { data, isLoading } = useQuery({
    queryKey: LIST_KEY,
    queryFn: async () => {
      const res = await fetch("/api/admin/orders", { credentials: "include" });
      if (!res.ok) {
        // Fallback to /api/orders?all=1
        const fallback = await fetch("/api/orders?all=1", { credentials: "include" });
        if (!fallback.ok) return { orders: [] as Order[] };
        const data = await fallback.json();
        return { orders: (data.orders || []) as Order[], guarantees: data.guarantees as Guarantees };
      }
      return res.json() as Promise<{ orders: Order[]; guarantees?: Guarantees }>;
    },
    refetchInterval: 10000,
  });
  const orders = useMemo(() => data?.orders ?? [], [data]);
  const guarantees = data && "guarantees" in data ? data.guarantees : undefined;

  /* Opens the order a chat pointed at, once, as soon as the list holds it. */
  const openedInitial = useRef<string | null>(null);
  useEffect(() => {
    if (!initialOrderId || openedInitial.current === initialOrderId) return;
    const match = orders.find(
      (order) => order.id === initialOrderId || order.code === initialOrderId,
    );
    if (!match) return;
    openedInitial.current = initialOrderId;
    setSelectedId(match.id);
  }, [initialOrderId, orders]);

  /* The sheet keeps showing the last order while it slides away. */
  const selected = orders.find((order) => order.id === selectedId) ?? null;
  const lastShown = useRef<Order | null>(null);
  if (selected) lastShown.current = selected;

  const counts = useMemo(() => tabCounts(orders), [orders]);
  const rows = useMemo(() => {
    const filtered = orders.filter(
      (order) =>
        inTab(order, tab) && matchesPayment(order, payment[0]) && matchesSearch(order, search),
    );
    return filtered.sort((a, b) =>
      sort === "total"
        ? Number(b.total || 0) - Number(a.total || 0)
        : sort === "oldest"
          ? createdAtOf(a) - createdAtOf(b)
          : createdAtOf(b) - createdAtOf(a),
    );
  }, [orders, tab, payment, search, sort]);
  const visible = rows.slice(0, limit);

  useEffect(() => setLimit(PAGE), [tab, payment, search, sort]);

  /* ───────────────────────── Changes ───────────────────────── */

  /** Puts the server's copy of a changed order into the list straight away. */
  const patchOrder = (orderId: string, next: Partial<Order> | undefined) => {
    if (!next) return;
    queryClient.setQueryData<{ orders: Order[] }>(LIST_KEY, (current) =>
      current
        ? {
            ...current,
            orders: current.orders.map((order) =>
              order.id === orderId ? { ...order, ...next } : order,
            ),
          }
        : current,
    );
  };

  const statusMutation = useMutation({
    mutationFn: ({ orderId, status }: { orderId: string; status: OrderStatus; what: string }) =>
      postAction({ orderId, action: "set_status", status }, "تعذّر تغيير حالة الطلب"),
    onMutate: ({ orderId, what }) => setBusy({ orderId, what }),
    onSuccess: (result, vars) => {
      toast.success(`صار الطلب: ${orderStatus(vars.status).label}`);
      patchOrder(vars.orderId, result?.order ?? { status: vars.status });
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setBusy(null),
  });

  const paymentMutation = useMutation({
    mutationFn: ({
      orderId,
      paymentStatus,
    }: {
      orderId: string;
      paymentStatus: PaymentStatus;
      what: string;
    }) => postAction({ orderId, action: "set_payment", paymentStatus }, "تعذّر تغيير حالة الدفع"),
    onMutate: ({ orderId, what }) => setBusy({ orderId, what }),
    onSuccess: (result, vars) => {
      toast.success(
        vars.paymentStatus === "paid"
          ? "تأكّد الدفع، ووصل الزبونَ إشعار."
          : "رُفض الإيصال، ووصل الزبونَ إشعار.",
      );
      patchOrder(vars.orderId, result?.order ?? { paymentStatus: vars.paymentStatus });
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setBusy(null),
  });

  const cancelMutation = useMutation({
    mutationFn: (orderId: string) =>
      postAction({ orderId, action: "cancel_order" }, "تعذّر إلغاء الطلب"),
    onMutate: (orderId) => setBusy({ orderId, what: "cancel" }),
    onSuccess: (result, orderId) => {
      toast.success("أُلغي الطلب.");
      patchOrder(orderId, result?.order);
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
      void queryClient.invalidateQueries({ queryKey: ["user_info"] });
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setBusy(null),
  });

  const deleteMutation = useMutation({
    mutationFn: async (orderId: string) => {
      const res = await fetch(`/api/admin/orders?orderId=${encodeURIComponent(orderId)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "تعذّر حذف الطلب");
      }
      return res.json();
    },
    onMutate: (orderId) => setBusy({ orderId, what: "delete" }),
    onSuccess: (_, orderId) => {
      toast.success("حُذف الطلب نهائياً.");
      setSelectedId(null);
      queryClient.setQueryData<{ orders: Order[] }>(LIST_KEY, (current) =>
        current ? { ...current, orders: current.orders.filter((o) => o.id !== orderId) } : current,
      );
      void queryClient.invalidateQueries({ queryKey: LIST_KEY });
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setBusy(null),
  });

  const openChat = (order: Order) => {
    const threadId = order.threadId;
    if (!threadId) {
      toast.error("لا محادثة مسجّلة لهذا الطلب.");
      return;
    }
    setSelectedId(null);
    if (onNavigateToChat) onNavigateToChat(threadId);
    else window.location.href = `/admin?tab=messages&thread=${threadId}`;
  };

  const code = (order: Order) => order.code || order.id.slice(-8);

  const actions: OrderActions = {
    busy,
    run: (order, next: NextAction) => {
      if (next.kind === "chat") openChat(order);
      else if (next.kind === "payment")
        paymentMutation.mutate({
          orderId: order.id,
          paymentStatus: next.paymentStatus,
          what: "next",
        });
      else statusMutation.mutate({ orderId: order.id, status: next.status, what: "next" });
    },
    setStatus: (order, status) =>
      statusMutation.mutate({ orderId: order.id, status, what: "status" }),
    confirmPayment: (order) =>
      paymentMutation.mutate({ orderId: order.id, paymentStatus: "paid", what: "paid" }),
    rejectPayment: async (order) => {
      if (
        await confirm({
          title: "رفض الإيصال؟",
          description: "يصل الزبونَ أن الدفع لم يُقبل وأن عليه مراجعة الإيصال.",
          confirmLabel: "رفض الإيصال",
        })
      )
        paymentMutation.mutate({ orderId: order.id, paymentStatus: "rejected", what: "rejected" });
    },
    cancel: async (order) => {
      if (
        await confirm({
          title: `إلغاء الطلب ${code(order)}؟`,
          description:
            "إن دُفع من المحفظة يعود المبلغ إليها تلقائياً. الدفع النقدي لا يُعاد من هنا. لا يمكن التراجع.",
          confirmLabel: "إلغاء الطلب",
          cancelLabel: "تراجع",
        })
      )
        cancelMutation.mutate(order.id);
    },
    remove: async (order) => {
      if (
        await confirm({
          title: `حذف الطلب ${code(order)} نهائياً؟`,
          description: "يُحذف الطلب وكل ما يتعلق به من قاعدة البيانات. لا يمكن التراجع.",
          confirmLabel: "حذف نهائي",
        })
      )
        deleteMutation.mutate(order.id);
    },
    openChat,
  };

  /* ───────────────────────── Screen ───────────────────────── */

  const emptyFor: Record<OrderTab, string> = {
    waiting: "لا طلبات تنتظرك.",
    moving: "لا طلبات قيد التسليم.",
    issue: "لا مشاكل تسليم.",
    completed: "لا طلبات مكتملة.",
    cancelled: "لا طلبات ملغية.",
    all: "لا طلبات بعد.",
  };
  const filtering = Boolean(search.trim() || payment.length);
  const empty = (
    <EmptyState
      icon={ShoppingBag}
      compact
      title={filtering ? "لا طلبات تطابق البحث." : emptyFor[tab]}
      description={
        filtering
          ? "جرّب كلمة أخرى أو امسح التصفية."
          : tab === "waiting" && counts.all > 0
            ? "كل الطلبات الجديدة جُهّزت."
            : undefined
      }
      action={
        filtering ? (
          <Button
            variant="secondary"
            onClick={() => {
              setSearch("");
              setPayment([]);
            }}
          >
            مسح البحث والتصفية
          </Button>
        ) : tab !== "all" && counts.all > 0 ? (
          <Button variant="secondary" onClick={() => setTab("all")}>
            كل الطلبات
          </Button>
        ) : undefined
      }
    />
  );

  return (
    <AdminPage
      title="الطلبات"
      /*
        No count and no ⋯ here: the tabs carry the counts («الكل» is the
        total) and the list refreshes itself every 10 seconds, so a header
        row for them would only push the orders down on a phone.
      */
      toolbar={
        <div className="space-y-3">
          <Tabs<OrderTab>
            label="حالات الطلب"
            idPrefix="orders"
            value={tab}
            onChange={setTab}
            tabs={ORDER_TABS.map((t) => ({
              value: t.value,
              label: t.label,
              count: isLoading ? undefined : counts[t.value],
            }))}
          />
          <Toolbar
            search={{
              value: search,
              onChange: setSearch,
              placeholder: "رقم الطلب، الاسم أو الهاتف",
            }}
            filters={{
              label: "الدفع",
              single: true,
              value: payment,
              onChange: setPayment,
              options: PAYMENT_FILTERS.map((option) => ({
                ...option,
                count: orders.filter((o) => inTab(o, tab) && matchesPayment(o, option.id)).length,
              })),
            }}
            sort={{
              value: sort,
              onChange: (id) => setSort(id as SortId),
              options: [
                { id: "newest", label: "الأحدث أولاً" },
                { id: "oldest", label: "الأقدم أولاً" },
                { id: "total", label: "الأعلى مبلغاً" },
              ],
            }}
            summary={
              isLoading ? undefined : filtering ? `${formatCount(rows.length)} نتيجة` : undefined
            }
          />
        </div>
      }
    >
      <div role="tabpanel" id={tabPanelId("orders", tab)} aria-labelledby={`orders-tab-${tab}`}>
        {wide ? (
          <DataList<Order>
            label="الطلبات"
            rows={visible}
            rowKey={(order) => order.id}
            loading={isLoading}
            onRowClick={(order) => setSelectedId(order.id)}
            activeKey={selectedId}
            empty={empty}
            loadMore={{
              hasMore: rows.length > visible.length,
              onLoadMore: () => setLimit((n) => n + PAGE),
            }}
            columns={[
              {
                key: "code",
                header: "الطلب",
                cell: (order) => (
                  <span className="block">
                    <span dir="ltr" className="adm-num block font-bold tabular-nums">
                      {code(order)}
                    </span>
                    <span className="block text-[12.5px] text-muted-foreground">
                      {formatRelative(order.createdAt)}
                    </span>
                  </span>
                ),
              },
              {
                key: "customer",
                header: "الزبون",
                cell: (order) => (
                  <span className="block min-w-0">
                    <span className="block truncate font-semibold">{order.userName || "زبون"}</span>
                    {orderPhone(order) ? (
                      <span
                        dir="ltr"
                        className="adm-num block text-end text-[12.5px] text-muted-foreground tabular-nums"
                      >
                        {orderPhone(order)}
                      </span>
                    ) : null}
                  </span>
                ),
              },
              {
                key: "items",
                header: "المنتجات",
                hideBelow: "lg",
                cell: (order) => <ItemsLine order={order} />,
              },
              {
                key: "status",
                header: "الحالة",
                cell: (order) => <Badges order={order} guarantee={guarantees?.[order.id]} />,
              },
              {
                key: "total",
                header: "المبلغ",
                numeric: true,
                cell: (order) => <Money value={order.total} className="font-bold" />,
              },
              {
                key: "next",
                header: <span className="sr-only">الخطوة التالية</span>,
                align: "end",
                width: "w-[1%]",
                cell: (order) => <NextButton order={order} actions={actions} compact />,
              },
            ]}
            card={() => ({ title: "" })}
          />
        ) : (
          <OrderCards
            rows={visible}
            guarantees={guarantees}
            loading={isLoading}
            activeId={selectedId}
            empty={empty}
            onOpen={(order) => setSelectedId(order.id)}
            actions={actions}
            hasMore={rows.length > visible.length}
            onMore={() => setLimit((n) => n + PAGE)}
          />
        )}
      </div>

      <OrderDetailsSheet
        order={selected ?? lastShown.current}
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        actions={actions}
      />
      {dialog}
    </AdminPage>
  );
}

/* ───────────────────────── Pieces ───────────────────────── */

function Badges({ order, guarantee }: { order: Order; guarantee?: GuaranteeView }) {
  const clock = guaranteeBadge(guarantee);
  const status = orderStatus(order.status);
  const pay = paymentStatus(order);
  return (
    <span className="flex flex-wrap items-center gap-1">
      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      {/* Paid is the usual case; only say something when it is not. */}
      {order.paymentStatus !== "paid" && order.status !== "cancelled" ? (
        <StatusBadge tone={pay.tone}>{pay.label}</StatusBadge>
      ) : null}
      {clock ? <StatusBadge tone={clock.tone}>{clock.label}</StatusBadge> : null}
      {order.isGift ? <StatusBadge tone="brand">هدية</StatusBadge> : null}
    </span>
  );
}

function ItemsLine({ order }: { order: Order }) {
  const items = order.items ?? [];
  const first = items[0]?.title ?? "";
  const more = items.length - 1;
  return (
    <span className="block max-w-[260px] truncate text-muted-foreground">
      {first}
      {more > 0 ? ` +${more}` : ""}
    </span>
  );
}

function NextButton({
  order,
  actions,
  compact = false,
  className,
}: {
  order: Order;
  actions: OrderActions;
  compact?: boolean;
  className?: string;
}) {
  const next = nextAction(order);
  if (!next) return null;
  const busy = actions.busy?.orderId === order.id;
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={next.kind === "chat" ? MessageSquare : undefined}
      loading={busy && actions.busy?.what === "next"}
      disabled={busy}
      className={cn(compact && "whitespace-nowrap", className)}
      onClick={(event) => {
        event.stopPropagation();
        actions.run(order, next);
      }}
    >
      {next.label}
    </Button>
  );
}

/**
 * The phone's list: a card per order, read top to bottom — code and customer,
 * state, when and what — and under it the next step as one tap, with the chat
 * beside it. Tapping the card itself opens the order.
 */
function OrderCards({
  rows,
  guarantees,
  loading,
  activeId,
  empty,
  onOpen,
  actions,
  hasMore,
  onMore,
}: {
  rows: Order[];
  guarantees?: Guarantees;
  loading: boolean;
  activeId: string | null;
  empty: ReactNode;
  onOpen: (order: Order) => void;
  actions: OrderActions;
  hasMore: boolean;
  onMore: () => void;
}) {
  if (loading && rows.length === 0) {
    return (
      <ul
        aria-label="الطلبات"
        aria-busy
        className="divide-y divide-border rounded-xl border border-border bg-card"
      >
        {Array.from({ length: 5 }, (_, i) => (
          <li key={i} className="space-y-2.5 px-4 py-4">
            <div className="flex justify-between gap-3">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-20" />
            </div>
            <Skeleton className="h-5 w-28 rounded-full" />
            <Skeleton className="h-3 w-2/3" />
          </li>
        ))}
      </ul>
    );
  }
  if (rows.length === 0) {
    return <div className="rounded-xl border border-border bg-card">{empty}</div>;
  }

  return (
    <div className="space-y-3">
      <ul
        aria-label="الطلبات"
        className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card"
      >
        {rows.map((order) => {
          const next = nextAction(order);
          const city = order.needsAddress ? order.address?.city : null;
          const meta = [
            formatRelative(order.createdAt),
            `${formatCount(itemCount(order))} منتج`,
            city,
          ].filter(Boolean);
          return (
            <li key={order.id} className={cn(activeId === order.id && "bg-[var(--adm-selected)]")}>
              <button
                type="button"
                onClick={() => onOpen(order)}
                className="flex w-full min-w-0 items-start gap-2 px-4 pb-2 pt-3 text-start transition-colors active:bg-[var(--adm-hover)]"
              >
                <span className="min-w-0 flex-1 space-y-1.5">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-[15px] font-bold text-foreground">
                      <span dir="ltr" className="adm-num tabular-nums">
                        {order.code || order.id.slice(-8)}
                      </span>
                      <span className="font-semibold text-muted-foreground">
                        {" · "}
                        {order.userName || "زبون"}
                      </span>
                    </span>
                    <Money value={order.total} className="shrink-0 text-[15px] font-bold" />
                  </span>
                  <Badges order={order} guarantee={guarantees?.[order.id]} />
                  <span className="block truncate text-[12.5px] text-muted-foreground">
                    {meta.join(" · ")}
                    {order.items?.[0]?.title ? ` · ${order.items[0].title}` : ""}
                  </span>
                </span>
                <ChevronLeft
                  className="mt-1 h-4 w-4 shrink-0 text-muted-foreground/70"
                  aria-hidden="true"
                />
              </button>
              {next ? (
                <div className="flex items-center gap-2 px-4 pb-3">
                  <NextButton order={order} actions={actions} className="flex-1" />
                  {next.kind !== "chat" ? (
                    <IconButton
                      icon={MessageSquare}
                      label={`محادثة ${order.userName || "الزبون"}`}
                      variant="secondary"
                      onClick={() => actions.openChat(order)}
                    />
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {hasMore ? (
        <Button variant="secondary" block onClick={onMore}>
          عرض المزيد
        </Button>
      ) : null}
    </div>
  );
}

export default OrdersManagerView;
