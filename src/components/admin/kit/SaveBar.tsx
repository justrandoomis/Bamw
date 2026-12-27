import { AnimatePresence, m } from "motion/react";
import { useReducedMotion } from "@/hooks/useReducedMotion";

import { Button } from "./Button";
import { StickyFooterSpacer } from "./StickyFooter";

/**
 * «تغييرات غير محفوظة · تجاهل · حفظ» — appears while a form differs from what
 * was loaded and leaves when it is saved or discarded. One per screen. The
 * form itself has no other save button.
 */
export function SaveBar({
  dirty,
  saving = false,
  onSave,
  onDiscard,
  message = "تغييرات غير محفوظة",
  saveLabel = "حفظ",
  discardLabel = "تجاهل",
  error,
}: {
  dirty: boolean;
  saving?: boolean;
  onSave: () => void;
  onDiscard: () => void;
  message?: string;
  saveLabel?: string;
  discardLabel?: string;
  /** Why the last save failed, in one line. */
  error?: string | null;
}) {
  const reduce = useReducedMotion();
  return (
    <>
      {dirty ? <StickyFooterSpacer /> : null}
      <AnimatePresence>
        {dirty ? (
          <m.div
            key="save-bar"
            role="region"
            aria-label="حفظ التغييرات"
            initial={reduce ? { opacity: 0 } : { y: "100%", opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { y: "100%", opacity: 0 }}
            transition={{ type: "spring", bounce: 0, duration: 0.28 }}
            className="fixed inset-x-0 bottom-[var(--adm-dock-h,0px)] z-[45] border-t border-border bg-card px-4 py-2.5 shadow-[var(--adm-float)] lg:start-[var(--adm-side-w,0px)] lg:px-6"
          >
            <div className="mx-auto flex w-full max-w-[1200px] items-center gap-2">
              <p
                className="min-w-0 flex-1 text-[14px] font-semibold leading-snug"
                aria-live="polite"
              >
                {error ? (
                  <span className="text-[var(--adm-danger-ink)]">{error}</span>
                ) : (
                  <span className="text-foreground">{message}</span>
                )}
              </p>
              <Button variant="ghost" onClick={onDiscard} disabled={saving}>
                {discardLabel}
              </Button>
              <Button variant="primary" onClick={onSave} loading={saving}>
                {saveLabel}
              </Button>
            </div>
          </m.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
