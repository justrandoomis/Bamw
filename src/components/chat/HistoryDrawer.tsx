import { m } from "motion/react";
import { X } from "lucide-react";

import { tr } from "@/i18n";
import { threadKind } from "@/lib/thread-lifecycle";
import type { Thread } from "@/lib/types";

import { isThreadUnread } from "./chatMessages";
import { FADE } from "./chatMotion";

/* Three layers slide in one after another: peach, line, then the panel. */
const LAYER = { type: "spring", stiffness: 380, damping: 40, mass: 0.9 } as const;

/**
 * The member's earlier conversations, sliding in from the right.
 *
 * Its own chunk, loaded at the first touch of the history button. The panel
 * and its layers move on springs that settle in about a third of a second;
 * the rows used to wait 0.4 s and then come in 60 ms apart, so the twentieth
 * conversation appeared after more than a second and a half.
 */
export default function HistoryDrawer({
  threads,
  threadId,
  isAdmin,
  onClose,
  onPick,
}: {
  threads: readonly Thread[];
  threadId: string | undefined;
  isAdmin: boolean;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  return (
    <>
      <m.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: { ...FADE, delay: 0.08 } }}
        transition={FADE}
        onClick={onClose}
        className="absolute inset-0 z-40 bg-black/40"
      />
      <m.div
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%", transition: { ...LAYER, delay: 0.06 } }}
        transition={LAYER}
        className="absolute bottom-0 right-0 top-0 z-[45] w-[85%] bg-[var(--peach)] sm:w-[320px]"
      />
      <m.div
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%", transition: { ...LAYER, delay: 0.03 } }}
        transition={{ ...LAYER, delay: 0.04 }}
        className="absolute bottom-0 right-0 top-0 z-[46] w-[85%] bg-[var(--line)] sm:w-[320px]"
      />
      <m.div
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%", transition: LAYER }}
        transition={{ ...LAYER, delay: 0.08 }}
        role="dialog"
        aria-modal="true"
        aria-label={isAdmin ? tr("كل المحادثات") : tr("المحادثات السابقة")}
        className="absolute bottom-0 right-0 top-0 z-[50] flex w-[85%] flex-col bg-[var(--surface)] text-[var(--ink)] shadow-2xl sm:w-[320px]"
      >
        <div
          className="flex h-full flex-col space-y-4 overflow-y-auto overscroll-contain border-l border-[var(--line)] p-6"
          dir="rtl"
        >
          <div className="mb-6 flex items-center justify-between">
            <h2 className="text-xl font-bold text-[var(--ink)]">
              {isAdmin ? tr("كل المحادثات") : tr("المحادثات السابقة")}
            </h2>
            <button
              onClick={onClose}
              aria-label={tr("إغلاق")}
              className="relative rounded-full bg-[var(--surface-3)] p-2 text-[var(--ink)] transition-[background-color,transform] duration-150 hover:bg-[var(--line)] active:scale-90 cursor-pointer before:absolute before:-inset-1.5 before:content-['']"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3">
            {threads.map((thread, idx) => {
              /*
                One classifier, shared with the server: the label and the
                deletion rule cannot disagree.
              */
              const kind = threadKind(thread);
              const isOrder = kind === "order";
              const isDelivery = thread.chatType === "DELIVERY";
              const isAi = kind === "bot";
              const isHuman = kind === "human_support";

              return (
                <m.button
                  key={thread.id}
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    type: "spring",
                    stiffness: 420,
                    damping: 38,
                    // The first screenful staggers in; the rest are already there.
                    delay: 0.1 + Math.min(idx, 8) * 0.025,
                  }}
                  onClick={() => onPick(thread.id)}
                  className={`group flex w-full items-center justify-between rounded-xl border p-4 text-right shadow-xs transition-colors cursor-pointer active:scale-[0.98] ${
                    threadId === thread.id
                      ? "border-[var(--ink)] bg-[var(--surface-3)]/60"
                      : "border-[var(--surface-4)] bg-card hover:border-[var(--line)]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      {thread.id !== threadId && isThreadUnread(thread) && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                      )}
                      <h3 className="truncate text-[15px] font-semibold text-[var(--ink)] transition-colors group-hover:text-[var(--ink-strong)]">
                        {thread.subject
                          ? tr(thread.subject)
                          : isAi
                            ? tr("المساعد الآلي")
                            : tr("محادثة الدعم")}
                      </h3>
                    </div>
                    <p className="truncate text-[12px] text-[var(--muted-ink)]">
                      {isAdmin ? `${thread.userName} · ` : ""}
                      {thread.lastMessagePreview ?? new Date(thread.lastMessageAt).toLocaleString("ar")}
                    </p>
                  </div>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {isAdmin && thread.needsAdmin ? (
                      <span className="rounded-md bg-[var(--danger,#dc2626)] px-2 py-1 text-[10px] font-bold text-white">
                        {tr("يحتاج ردك")}
                      </span>
                    ) : null}
                    <span
                      className={`rounded-md px-2.5 py-1 text-[10px] font-bold ${
                        isAi
                          ? "bg-sky-500/15 text-sky-700 dark:text-sky-400"
                          : isHuman
                            ? "bg-violet-500/15 text-violet-700 dark:text-violet-400"
                            : isDelivery
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                              : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      }`}
                    >
                      {isOrder
                        ? isDelivery
                          ? `⚡ ${tr("تسليم")}`
                          : `📦 ${tr("طلب")}`
                        : isAi
                          ? `🤖 ${tr("مساعد آلي")}`
                          : `👤 ${tr("دعم الإدارة")}`}
                    </span>
                  </span>
                </m.button>
              );
            })}
            {threads.length === 0 && (
              <p className="text-sm text-[var(--muted-ink)]">{tr("لا توجد محادثات سابقة.")}</p>
            )}
          </div>
        </div>
      </m.div>
    </>
  );
}
