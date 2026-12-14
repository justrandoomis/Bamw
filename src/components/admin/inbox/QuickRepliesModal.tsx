import React, { useState, useMemo, useEffect } from "react";
import { Zap, Search, X, Send, Sparkles } from "lucide-react";
import { DEFAULT_QUICK_REPLIES, QUICK_REPLIES_CATEGORIES } from "./QuickRepliesData";
import { fillReplyTemplate, REPLY_VARIABLES } from "./inboxModel";
import { foldArabic } from "../shell/adminNav";

interface QuickRepliesModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The text is already filled in ({الاسم}, {رقم_الطلب}) when it arrives here. */
  onSelectReply: (replyText: string, andSend?: boolean) => void;
  customerName?: string;
  orderCode?: string;
}

/**
 * Every ready reply, by category — a bottom sheet on a phone, a dialog on a
 * desktop. The quicker way is «/» in the reply box; this is for browsing.
 */
export function QuickRepliesModal({
  isOpen,
  onClose,
  onSelectReply,
  customerName,
  orderCode,
}: QuickRepliesModalProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const filteredReplies = useMemo(() => {
    const words = foldArabic(searchTerm).split(" ").filter(Boolean);
    return DEFAULT_QUICK_REPLIES.filter((reply) => {
      const matchesCategory = selectedCategory === "all" || reply.category === selectedCategory;
      const haystack = foldArabic(`${reply.title} ${reply.text}`);
      return matchesCategory && words.every((word) => haystack.includes(word));
    });
  }, [searchTerm, selectedCategory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const fill = (text: string) => fillReplyTemplate(text, { name: customerName, orderCode });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center md:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="الردود الجاهزة"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-card md:h-[640px] md:max-h-[90vh] md:max-w-2xl md:rounded-2xl"
        dir="rtl"
      >
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-border md:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
          <div className="flex items-center gap-2">
            <Zap className="size-5 text-amber-500" />
            <h2 className="text-sm font-bold text-foreground">الردود الجاهزة</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground md:size-9"
            aria-label="إغلاق"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-2 border-b border-border p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              placeholder="ابحث في الردود…"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-11 w-full rounded-lg border border-border bg-background pl-3 pr-9 text-[16px] text-foreground focus:border-primary focus:outline-none md:h-9 md:text-[13px]"
            />
          </div>

          <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 no-scrollbar">
            {QUICK_REPLIES_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                aria-pressed={selectedCategory === cat.id}
                className={`h-9 shrink-0 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors md:h-7 ${
                  selectedCategory === cat.id
                    ? "border-foreground bg-foreground text-background"
                    : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            تُملأ تلقائياً من المحادثة:
            {REPLY_VARIABLES.map((v) => (
              <span
                key={v.token}
                className="mx-0.5 rounded border border-border px-1 font-sans"
                title={v.label}
              >
                {v.token}
              </span>
            ))}
          </p>
        </div>

        <div className="flex-1 divide-y divide-border/60 overflow-y-auto overscroll-contain">
          {filteredReplies.length === 0 ? (
            <div className="space-y-2 p-12 text-center text-xs text-muted-foreground">
              <Sparkles className="mx-auto size-8 text-muted-foreground/40" />
              <div>لا توجد ردود مطابقة لبحثك</div>
            </div>
          ) : (
            filteredReplies.map((reply) => {
              const text = fill(reply.text);
              return (
                <div key={reply.id} className="flex items-start gap-3 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => onSelectReply(text, false)}
                    className="min-w-0 flex-1 space-y-1 text-right"
                    title="إدراج في مربع الرد"
                  >
                    <span className="flex items-center gap-2">
                      <span className="text-xs font-bold text-foreground">{reply.title}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {QUICK_REPLIES_CATEGORIES.find((c) => c.id === reply.category)?.label}
                      </span>
                    </span>
                    <span className="block text-xs leading-relaxed text-muted-foreground">
                      {text}
                    </span>
                  </button>

                  <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => onSelectReply(text, false)}
                      title="إدراج في مربع الرد للتعديل قبل الإرسال"
                      className="h-9 rounded-lg border border-border px-3 text-[11px] font-semibold text-foreground hover:bg-muted"
                    >
                      إدراج
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectReply(text, true)}
                      title="إرسال مباشرة للعميل"
                      className="flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-[11px] font-semibold text-foreground hover:bg-muted"
                    >
                      <Send className="size-3 rtl:rotate-180" />
                      إرسال فوراً
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
