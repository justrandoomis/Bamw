import * as Alert from "@radix-ui/react-alert-dialog";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Button } from "./Button";
import { useBackToClose } from "./useBackToClose";

export interface ConfirmOptions {
  /** A question: «حذف الكوبون؟» */
  title: string;
  /** What happens, plainly: «لن يعمل الكود بعد الآن. لا يمكن التراجع.» */
  description?: ReactNode;
  /** The verb: «حذف», «إلغاء الطلب». Never «نعم». */
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` (default) paints the confirm button red. */
  tone?: "danger" | "default";
}

/**
 * Asks before something that cannot be undone. The confirm button names the
 * action; focus starts on «تراجع» so Enter never deletes by accident. If
 * `onConfirm` returns a promise the dialog waits for it (button spinning) and
 * stays open if it throws.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmLabel = "تأكيد",
  cancelLabel = "تراجع",
  tone = "danger",
}: ConfirmOptions & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  useBackToClose(open, () => onOpenChange(false));

  const run = async () => {
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch {
      /* the caller reports the failure; the dialog stays so it can be retried */
    } finally {
      setBusy(false);
    }
  };

  return (
    <Alert.Root open={open} onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}>
      <Alert.Portal>
        <Alert.Overlay className="fixed inset-0 z-[90] bg-[var(--adm-overlay)] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Alert.Content
          dir="rtl"
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "admin-flat fixed z-[91] w-[calc(100%-2rem)] max-w-[400px] rounded-2xl border border-border bg-card p-5 text-foreground shadow-[var(--adm-float)] outline-none",
            "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
            "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
          )}
        >
          <Alert.Title className="text-[17px] font-extrabold leading-snug">{title}</Alert.Title>
          {description ? (
            <Alert.Description className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
              {description}
            </Alert.Description>
          ) : null}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Alert.Cancel asChild>
              <Button variant="secondary" disabled={busy}>
                {cancelLabel}
              </Button>
            </Alert.Cancel>
            <Button
              variant={tone === "danger" ? "danger" : "primary"}
              loading={busy}
              onClick={() => void run()}
            >
              {confirmLabel}
            </Button>
          </div>
        </Alert.Content>
      </Alert.Portal>
    </Alert.Root>
  );
}
