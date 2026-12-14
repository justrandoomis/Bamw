import { ExternalLink, MessageSquare, Trash2, XCircle } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import type { Order, OrderStatus } from "@/lib/types";

import {
  Button,
  KeyValue,
  Money,
  orderStatus,
  SelectInput,
  Sheet,
  StatusBadge,
  formatMoney,
  formatRelative,
  type KeyValueItem,
} from "../kit";
import {
  SETTABLE_STATUSES,
  autoDeleteNotice,
  canDelete,
  eventLabel,
  itemCount,
  nextAction,
  orderAmounts,
  orderPhone,
  paymentStatus,
  type NextAction,
} from "./orderModel";

const DATE_TIME = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const dateTime = (at: unknown) => {
  const time = Date.parse(String(at ?? ""));
  return Number.isNaN(time) ? "" : DATE_TIME.format(time);
};

export interface OrderActions {
  /** Which order is being changed right now, and how. */
  busy: { orderId: string; what: string } | null;
  run: (order: Order, action: NextAction) => void;
  setStatus: (order: Order, status: OrderStatus) => void;
  confirmPayment: (order: Order) => void;
  rejectPayment: (order: Order) => void;
  cancel: (order: Order) => void;
  remove: (order: Order) => void;
  openChat: (order: Order) => void;
}

/**
 * One order, everything about it, in a sheet over the list: what was bought
 * and for how much, who and where, how it was paid, what happened to it — and
 * the next step as the one main button at the bottom, where the thumb is.
 *
 * The rarer moves (setting any status by hand, rejecting a receipt, cancelling,
 * deleting) are lower down, and the ones that cannot be undone ask first.
 */
export function OrderDetailsSheet({
  order,
  open,
  onOpenChange,
  actions,
}: {
  order: Order | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: OrderActions;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={
        order ? (
          <>
            طلب{" "}
            <span dir="ltr" className="adm-num tabular-nums">
              {order.code || order.id.slice(-8)}
            </span>
          </>
        ) : (
          "طلب"
        )
      }
      description={
        order ? `${order.userName || "زبون"} · ${formatRelative(order.createdAt)}` : undefined
      }
      footer={order ? <Footer order={order} actions={actions} /> : undefined}
    >
      {order ? <OrderBody order={order} actions={actions} /> : null}
    </Sheet>
  );
}

function Footer({ order, actions }: { order: Order; actions: OrderActions }) {
  const next = nextAction(order);
  const busy = actions.busy?.orderId === order.id;
  const chat = (
    <Button
      variant="secondary"
      icon={MessageSquare}
      block={!next}
      onClick={() => actions.openChat(order)}
    >
      المحادثة
    </Button>
  );
  if (!next) return chat;
  return (
    <>
      {next.kind === "chat" ? null : chat}
      <Button
        variant="primary"
        block
        icon={next.kind === "chat" ? MessageSquare : undefined}
        loading={busy && actions.busy?.what === "next"}
        disabled={busy}
        onClick={() => actions.run(order, next)}
      >
        {next.label}
      </Button>
    </>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[14px] font-extrabold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function OrderBody({ order, actions }: { order: Order; actions: OrderActions }) {
  const status = orderStatus(order.status);
  const payment = paymentStatus(order);
  const amounts = orderAmounts(order);
  const currency = order.currency === "USD" ? "USD" : "IQD";
  const notice = autoDeleteNotice(order);
  const busy = actions.busy?.orderId === order.id;
  const phone = orderPhone(order);
  const cancelled = order.status === "cancelled";

  return (
    <div className="space-y-6 pb-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        <StatusBadge tone={payment.tone}>{payment.label}</StatusBadge>
        {order.isGift ? <StatusBadge tone="brand">هدية</StatusBadge> : null}
        {notice ? <span className="text-[12.5px] text-muted-foreground">{notice}</span> : null}
      </div>

      {/* ───────────── What was bought ───────────── */}
      <Block title={`المنتجات (${itemCount(order)})`}>
        <ul className="divide-y divide-border rounded-xl border border-border">
          {(order.items ?? []).map((item, index) => {
            const details = [
              item.edition,
              item.meta?.optionName,
              item.meta?.typeName,
              item.meta?.platform,
            ].filter(Boolean);
            const quantity = Math.max(1, Math.floor(Number(item.quantity) || 1));
            return (
              <li key={item.id || index} className="space-y-1 px-3 py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 text-[14.5px] font-semibold leading-snug text-foreground">
                    {item.title}
                  </span>
                  <span className="shrink-0 text-[14px] font-bold text-foreground">
                    {quantity > 1 ? (
                      <span className="adm-num me-1 text-muted-foreground tabular-nums">
                        {quantity}×
                      </span>
                    ) : null}
                    <Money value={item.unitPrice} currency={currency} />
                  </span>
                </div>
                {details.length ? (
                  <p className="text-[12.5px] text-muted-foreground">{details.join(" · ")}</p>
                ) : null}
                {item.deliveryEmail ? (
                  <p className="text-[12.5px] text-muted-foreground">
                    الحساب المسلَّم:{" "}
                    <span dir="ltr" className="font-mono text-foreground">
                      {item.deliveryEmail}
                    </span>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
        <KeyValue
          items={[
            { label: "المنتجات", value: <Money value={amounts.goods} currency={currency} /> },
            ...(amounts.discount > 0
              ? [
                  {
                    label: "الخصم",
                    value: (
                      <span dir="ltr" className="adm-num whitespace-nowrap tabular-nums">
                        −{formatMoney(amounts.discount, { currency })}
                      </span>
                    ) as ReactNode,
                    hint: order.couponCode ? (
                      <span dir="ltr">{order.couponCode}</span>
                    ) : order.promotion ? (
                      "عرض ⁦3+1⁩"
                    ) : order.referral ? (
                      "إحالة"
                    ) : undefined,
                  },
                ]
              : []),
            ...(amounts.delivery > 0
              ? [
                  {
                    label: "التوصيل",
                    value: <Money value={amounts.delivery} currency={currency} />,
                  },
                ]
              : []),
            {
              label: "الإجمالي",
              value: (
                <Money
                  value={amounts.total}
                  currency={currency}
                  className="text-[15px] font-extrabold"
                />
              ),
            },
          ]}
        />
      </Block>

      {/* ───────────── Who ───────────── */}
      <Block title="الزبون">
        <KeyValue
          items={[
            { label: "الاسم", value: order.userName || "—" },
            ...(phone
              ? [
                  {
                    label: "الهاتف",
                    value: (
                      <a href={`tel:${phone}`} className="underline underline-offset-4">
                        {phone}
                      </a>
                    ) as ReactNode,
                    ltr: true,
                    copy: phone,
                  },
                ]
              : []),
            ...(order.userId
              ? [{ label: "رقم العضو", value: order.userId, ltr: true, copy: order.userId }]
              : []),
          ]}
        />
      </Block>

      {/* ───────────── Where ───────────── */}
      <Block title="التوصيل">
        {order.needsAddress && order.address ? (
          <KeyValue
            items={
              [
                { label: "المستلم", value: order.address.fullName || "—" },
                order.address.phone && order.address.phone !== phone
                  ? {
                      label: "هاتف المستلم",
                      value: order.address.phone,
                      ltr: true,
                      copy: order.address.phone,
                    }
                  : null,
                { label: "المدينة", value: order.address.city || "—" },
                order.address.area ? { label: "المنطقة", value: order.address.area } : null,
                order.address.street ? { label: "العنوان", value: order.address.street } : null,
                order.address.notes ? { label: "ملاحظات", value: order.address.notes } : null,
              ].filter(Boolean) as KeyValueItem[]
            }
          />
        ) : order.needsAddress ? (
          <p className="text-[13.5px] text-muted-foreground">يحتاج عنواناً، ولم يُكتب عنوان بعد.</p>
        ) : (
          <p className="text-[13.5px] text-muted-foreground">رقمي، يُسلَّم في المحادثة.</p>
        )}
      </Block>

      {/* ───────────── Payment ───────────── */}
      <Block title="الدفع">
        <KeyValue
          items={
            [
              {
                label: "الطريقة",
                value:
                  order.paymentMethod === "cash_on_delivery"
                    ? "الدفع عند الاستلام"
                    : order.paymentMethod === "wallet"
                      ? "المحفظة"
                      : "—",
              },
              {
                label: "الحالة",
                value: <StatusBadge tone={payment.tone}>{payment.label}</StatusBadge>,
              },
              order.paymentReceiptUrl
                ? {
                    label: "الإيصال",
                    value: (
                      <a
                        href={order.paymentReceiptUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold underline underline-offset-4"
                      >
                        عرض الإيصال
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    ),
                  }
                : null,
              order.paymentReference
                ? {
                    label: "المرجع",
                    value: order.paymentReference,
                    ltr: true,
                    copy: order.paymentReference,
                  }
                : null,
            ].filter(Boolean) as KeyValueItem[]
          }
        />
        {!cancelled && order.paymentStatus !== "paid" ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={busy && actions.busy?.what === "paid"}
              disabled={busy}
              onClick={() => actions.confirmPayment(order)}
            >
              تأكيد الدفع
            </Button>
            {order.paymentStatus === "unpaid" || order.paymentStatus === "review" ? (
              <Button
                variant="dangerQuiet"
                size="sm"
                loading={busy && actions.busy?.what === "rejected"}
                disabled={busy}
                onClick={() => actions.rejectPayment(order)}
              >
                رفض الإيصال
              </Button>
            ) : null}
          </div>
        ) : null}
      </Block>

      {/* ───────────── Status by hand ───────────── */}
      {!cancelled ? <StatusPicker order={order} actions={actions} /> : null}

      {/* ───────────── History ───────────── */}
      <History order={order} />

      {/* ───────────── Cannot be undone ───────────── */}
      {!cancelled || canDelete(order) ? (
        <Block title="إجراءات لا تُعاد">
          <div className="flex flex-wrap gap-2">
            {!cancelled ? (
              <Button
                variant="dangerQuiet"
                size="sm"
                icon={XCircle}
                loading={busy && actions.busy?.what === "cancel"}
                disabled={busy}
                onClick={() => actions.cancel(order)}
              >
                إلغاء الطلب
              </Button>
            ) : null}
            {canDelete(order) ? (
              <Button
                variant="dangerQuiet"
                size="sm"
                icon={Trash2}
                loading={busy && actions.busy?.what === "delete"}
                disabled={busy}
                onClick={() => actions.remove(order)}
              >
                حذف نهائي
              </Button>
            ) : null}
          </div>
        </Block>
      ) : null}
    </div>
  );
}

function StatusPicker({ order, actions }: { order: Order; actions: OrderActions }) {
  const [draft, setDraft] = useState<OrderStatus>(order.status);
  useEffect(() => setDraft(order.status), [order.id, order.status]);
  const busy = actions.busy?.orderId === order.id;
  const options = SETTABLE_STATUSES.includes(order.status)
    ? SETTABLE_STATUSES
    : [order.status, ...SETTABLE_STATUSES];

  return (
    <Block title="تغيير الحالة">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <SelectInput
            aria-label="الحالة"
            value={draft}
            onChange={(event) => setDraft(event.target.value as OrderStatus)}
          >
            {options.map((value) => (
              <option key={value} value={value}>
                {orderStatus(value).label}
              </option>
            ))}
          </SelectInput>
        </div>
        <Button
          variant="secondary"
          disabled={draft === order.status || busy}
          loading={busy && actions.busy?.what === "status"}
          onClick={() => actions.setStatus(order, draft)}
        >
          تطبيق
        </Button>
      </div>
      <p className="text-[12.5px] text-muted-foreground">يصل الزبونَ إشعار بالحالة الجديدة.</p>
    </Block>
  );
}

function History({ order }: { order: Order }) {
  const [all, setAll] = useState(false);
  const events = [
    { type: "order_created", at: order.createdAt },
    ...(order.events ?? []).filter((event) => event?.type !== "order_created"),
  ]
    .filter((event) => event && !Number.isNaN(Date.parse(String(event.at))))
    .sort((a, b) => Date.parse(String(b.at)) - Date.parse(String(a.at)));
  const shown = all ? events : events.slice(0, 6);

  return (
    <Block title="السجل">
      <ol className="space-y-0">
        {shown.map((event, index) => (
          <li key={`${event.type}-${event.at}-${index}`} className="flex gap-3">
            <span className="flex flex-col items-center pt-1.5" aria-hidden="true">
              <span
                className={
                  index === 0
                    ? "h-2 w-2 rounded-full bg-foreground"
                    : "h-2 w-2 rounded-full bg-muted-foreground/40"
                }
              />
              {index < shown.length - 1 ? <span className="w-px flex-1 bg-border" /> : null}
            </span>
            <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3 pb-3">
              <span className="text-[14px] font-semibold text-foreground">
                {eventLabel(event.type)}
                {statusNote(event)}
              </span>
              <span className="adm-num shrink-0 text-[12.5px] text-muted-foreground tabular-nums">
                {dateTime(event.at)}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {events.length > shown.length ? (
        <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
          عرض كل السجل ({events.length})
        </Button>
      ) : null}
    </Block>
  );
}

/** «→ مكتمل» after a status change, when the event says which. */
function statusNote(event: { type: string; payload?: unknown }): ReactNode {
  const payload = event.payload as { newStatus?: string } | undefined;
  if (event.type === "status_changed" && payload?.newStatus) {
    return (
      <span className="font-normal text-muted-foreground">
        {" "}
        ← {orderStatus(payload.newStatus).label}
      </span>
    );
  }
  return null;
}
