import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { IconButton } from "./Button";
import { useBackToClose } from "./useBackToClose";

export type SheetSize = "md" | "lg" | "xl";

const WIDTH: Record<SheetSize, string> = {
  md: "md:max-w-[440px]",
  lg: "md:max-w-[600px]",
  xl: "md:max-w-[820px]",
};

/**
 * Where a record is edited without leaving the list: a bottom sheet on a
 * phone (the thumb is at the bottom), a drawer from the end side on a desk
 * (the left in Arabic — the list stays readable on the right).
 *
 * Focus is trapped inside and returns to the button that opened it; Esc, the
 * X, a tap on the dim area and the phone's «back» all close it. Put the
 * save/cancel buttons in `footer` — it stays put while the body scrolls.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = "md",
  closeOnBack = true,
  dismissible = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: SheetSize;
  /** Phone «back» closes the sheet (on by default). */
  closeOnBack?: boolean;
  /** False while saving: Esc and the dim area do nothing. */
  dismissible?: boolean;
}) {
  useBackToClose(open, () => onOpenChange(false), closeOnBack);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-[var(--adm-overlay)] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          dir="rtl"
          {...(description ? {} : { "aria-describedby": undefined })}
          /* Focus the sheet itself, not its first button: no ring on the X, no keyboard popping up. */
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          onEscapeKeyDown={(event) => {
            if (!dismissible) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (!dismissible) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (!dismissible) event.preventDefault();
          }}
          className={cn(
            "admin-flat fixed z-[71] flex flex-col bg-card text-foreground shadow-[var(--adm-float)] outline-none",
            /* Phone: a bottom sheet. */
            "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-2xl border-t border-border",
            "data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=open]:duration-300",
            "data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=closed]:duration-200",
            /* Desk: a drawer from the end side. */
            "md:inset-y-0 md:end-0 md:start-auto md:max-h-none md:w-full md:rounded-none md:border-s md:border-t-0",
            "md:data-[state=open]:slide-in-from-end md:data-[state=open]:slide-in-from-bottom-0",
            "md:data-[state=closed]:slide-out-to-end md:data-[state=closed]:slide-out-to-bottom-0",
            WIDTH[size],
          )}
        >
          <div
            className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-border md:hidden"
            aria-hidden="true"
          />
          <header className="flex shrink-0 items-start gap-2 border-b border-border py-2 pe-2 ps-4 md:py-3">
            <div className="min-w-0 flex-1 py-1.5">
              <Dialog.Title className="text-[17px] font-extrabold leading-snug text-foreground">
                {title}
              </Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                  {description}
                </Dialog.Description>
              ) : null}
            </div>
            <Dialog.Close asChild>
              <IconButton icon={X} label="إغلاق" />
            </Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
            {children}
          </div>
          {footer ? (
            <footer className="flex shrink-0 items-center gap-2 border-t border-border bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {footer}
            </footer>
          ) : (
            <div
              className="h-[env(safe-area-inset-bottom)] shrink-0 md:hidden"
              aria-hidden="true"
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
