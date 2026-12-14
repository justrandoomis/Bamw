import React, { useEffect, type ReactNode } from "react";

/**
 * The customer file and the order preview open here: a bottom sheet a thumb
 * can reach on a phone, a panel beside the conversation on a desktop. A tap
 * outside or Escape closes it — the old side drawers only closed from their
 * own button, and filled a phone screen edge to edge.
 */
export function InboxSheet({
  onClose,
  label,
  className = "md:max-w-md",
  children,
}: {
  onClose: () => void;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/50 md:block"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        dir="rtl"
        onClick={(event) => event.stopPropagation()}
        className={`flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-card md:absolute md:inset-y-0 md:left-0 md:h-full md:max-h-none md:rounded-none md:border-y-0 md:border-l-0 ${className}`}
      >
        <div
          className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-border md:hidden"
          aria-hidden
        />
        {children}
      </div>
    </div>
  );
}
