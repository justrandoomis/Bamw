import { m } from "motion/react";
import { Check, Printer, Receipt, X } from "lucide-react";

import { tr } from "@/i18n";
import type { Order } from "@/lib/types";

import { CHAT_COPY, say } from "./chatCopy";
import { paymentSummary } from "./chatMessages";
import { FADE, POP_SPRING } from "./chatMotion";

/**
 * The order's invoice, over the conversation.
 *
 * Its own chunk: it opens from one chip and one button of an order card, and
 * was part of every visit to the chat.
 */
export default function InvoiceModal({
  order,
  onClose,
  isRtl,
  lang,
}: {
  order: Order;
  onClose: () => void;
  isRtl: boolean;
  lang: string;
}) {
  const isAr = lang === "ar";
  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={FADE}
      role="dialog"
      aria-modal="true"
      aria-label={tr("فاتورة الطلب الرقمي")}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      dir={isRtl ? "rtl" : "ltr"}
    >
      <m.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8, transition: FADE }}
        transition={POP_SPRING}
        className="relative w-full max-w-md rounded-2xl bg-card border border-[var(--line)] p-5 shadow-2xl text-[var(--ink)] max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--line)] shrink-0">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center">
              <Receipt className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--ink)]">
                {tr("فاتورة الطلب الرقمي")}
              </h3>
              <p className="text-[11px] font-mono text-[var(--muted-ink)]">
                {order.code}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onClose()}
            aria-label={say(CHAT_COPY.close)}
            className="relative h-8 w-8 before:absolute before:-inset-1.5 before:content-[''] active:scale-90 rounded-full bg-[var(--surface-3)] hover:bg-[var(--line)] flex items-center justify-center text-[var(--ink)] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto py-4 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--line)]">
            <div>
              <span className="text-[10px] text-[var(--muted-ink)] block">
                {tr("تاريخ الطلب")}
              </span>
              <span className="font-bold text-[var(--ink)] text-[11px]">
                {new Date(order.createdAt).toLocaleDateString(
                  isAr ? "ar-IQ" : lang === "tr" ? "tr-TR" : "en-US",
                  {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  },
                )}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[var(--muted-ink)] block">
                {tr("حالة الدفع")}
              </span>
              {(() => {
                /*
                  What the order says, not «مدفوع من المحفظة» for every
                  order: a cash-on-delivery order, or a transfer under
                  review, was shown as settled from the wallet.
                */
                const pay = paymentSummary(order, isAr ? "ar" : "en");
                return (
                  <span
                    className={`font-bold text-[11px] flex items-center gap-1 ${
                      pay.tone === "paid"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : pay.tone === "problem"
                          ? "text-red-600 dark:text-red-400"
                          : pay.tone === "waiting"
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-[var(--muted-ink)]"
                    }`}
                  >
                    {pay.isPaid && <Check className="h-3 w-3" />}
                    {pay.status ? tr(pay.status) : "—"}
                    {pay.method ? ` · ${tr(pay.method)}` : ""}
                  </span>
                );
              })()}
            </div>
            <div>
              <span className="text-[10px] text-[var(--muted-ink)] block">
                {tr("طريقة التسليم")}
              </span>
              <span className="font-bold text-[var(--ink)] text-[11px]">
                {tr("تسليم رقمي في المحادثة")}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[var(--muted-ink)] block">
                {tr("حالة الطلب")}
              </span>
              <span className="font-bold text-amber-600 dark:text-amber-400 text-[11px]">
                {order.status === "completed"
                  ? tr("مكتمل")
                  : tr("قيد التجهيز")}
              </span>
            </div>
          </div>

          {/* Items */}
          <div>
            <div className="text-[11px] font-bold text-[var(--muted-ink)] mb-2 uppercase tracking-wider">
              {tr("تفاصيل المنتجات")}
            </div>
            <div className="border border-[var(--line)] rounded-xl overflow-hidden divide-y divide-[var(--line)]">
              {order.items.map((item, i) => (
                <div
                  key={i}
                  className="p-2.5 flex items-center justify-between gap-2 bg-card"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-[var(--ink)] truncate text-xs">
                      {item.title}
                    </div>
                    <div className="text-[10px] text-[var(--muted-ink)]">
                      {item.quantity || 1} × {(item.unitPrice || 0).toLocaleString()}{" "}
                      {order.currency || "IQD"}
                    </div>
                  </div>
                  <div className="font-bold text-[var(--ink)] font-mono text-xs">
                    {((item.unitPrice || 0) * (item.quantity || 1)).toLocaleString()}{" "}
                    {order.currency || "IQD"}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Totals */}
          <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--line)] space-y-1.5">
            <div className="flex justify-between text-[var(--muted-ink)] text-[11px]">
              <span>{tr("المجموع الفرعي:")}</span>
              <span className="font-mono font-medium">
                {order.total.toLocaleString()}{" "}
                {order.currency || "IQD"}
              </span>
            </div>
            <div className="flex justify-between text-[var(--muted-ink)] text-[11px]">
              <span>{tr("رسوم التجهيز والتسليم:")}</span>
              <span className="font-mono text-emerald-600 font-bold">
                {tr("مجاناً")}
              </span>
            </div>
            <div className="pt-2 border-t border-[var(--line)] flex justify-between items-baseline font-bold text-[var(--ink)] text-sm">
              <span>
                {order.paymentStatus === "paid"
                  ? tr("المجموع النهائي المدفوع:")
                  : say({ ar: "المجموع النهائي:", en: "Total:" })}
              </span>
              <span className="text-base font-black font-mono text-amber-600 dark:text-amber-400">
                {order.total.toLocaleString()}{" "}
                {order.currency || "IQD"}
              </span>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="pt-3 border-t border-[var(--line)] flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              window.print();
            }}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[var(--surface-3)] hover:bg-[var(--line)] text-xs font-bold text-[var(--ink)] transition-colors cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{tr("طباعة الفاتورة")}</span>
          </button>
          <button
            type="button"
            onClick={() => onClose()}
            className="flex-1 py-2.5 rounded-xl bg-[var(--ink)] text-[var(--page)] text-xs font-bold hover:bg-[var(--ink-strong)] transition-colors cursor-pointer"
          >
            {tr("إغلاق")}
          </button>
        </div>
      </m.div>
    </m.div>
  );
}
