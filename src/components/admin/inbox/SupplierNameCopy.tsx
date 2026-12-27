import { useEffect, useRef, useState, type ReactNode } from "react";

let latestCopy = 0;

/**
 * Put text on the clipboard without saying anything about it.
 *
 * `navigator.clipboard` needs a secure context and is refused outright by some
 * mobile browsers inside a modal, which is exactly where this runs. The
 * textarea fallback is positioned off-screen rather than hidden: an element
 * with `display: none` cannot be selected, which is why the obvious version of
 * this trick silently does nothing on Safari.
 */
export async function copySilently(text: string): Promise<boolean> {
  if (!text) return false;
  const request = ++latestCopy;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // A late refusal must not overwrite a newer copy through the fallback.
    if (request !== latestCopy) return false;
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    try {
      area.select();
      area.setSelectionRange(0, text.length);
      return document.execCommand("copy");
    } finally {
      area.remove();
    }
  } catch {
    return false;
  }
}

export interface SupplierNameCopyProps {
  /** The Chinese name to copy. Empty means "not filled in yet". */
  supplierName: string;
  /** Called instead of copying when there is no Chinese name. */
  onMissing?: () => void;
  className?: string;
  /** The English title, which is what is shown. */
  children: ReactNode;
}

const feedbackText = {
  pending: "جارٍ النسخ…",
  copied: "✓ تم النسخ",
  failed: "تعذّر النسخ",
  missing: "الاسم الصيني غير متوفر",
};

/**
 * The strip title sits inside a selector button. Keep the copy target a span
 * and put feedback before the title so a long, truncated name cannot hide it.
 * Only the supplier name goes to the clipboard, never the displayed title.
 */
export function SupplierNameCopy({
  supplierName,
  onMissing,
  className,
  children,
}: SupplierNameCopyProps) {
  const [feedback, setFeedback] = useState<keyof typeof feedbackText | null>(null);
  const pending = useRef<Promise<boolean> | null>(null);
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    setFeedback(null);
    return () => {
      pending.current = null;
      clearTimeout(reset.current);
    };
  }, [supplierName]);

  async function copyName() {
    if (pending.current) return;
    clearTimeout(reset.current);
    const name = supplierName.trim();
    if (name) {
      // Start the write on the tap itself, while the browser grants clipboard access.
      setFeedback("pending");
      const write = copySilently(name);
      pending.current = write;
      const ok = await write;
      if (pending.current !== write) return;
      pending.current = null;
      setFeedback(ok ? "copied" : "failed");
    } else {
      onMissing?.();
      setFeedback("missing");
    }
    reset.current = setTimeout(() => setFeedback(null), 1800);
  }

  return (
    <span
      data-supplier-copy=""
      className={`touch-manipulation select-none ${className ?? ""}`}
      onClick={(event) => {
        event.stopPropagation();
        void copyName();
      }}
    >
      <span
        role="status"
        dir="rtl"
        className={`shrink-0 whitespace-nowrap text-[11px] font-bold empty:hidden ${
          feedback === "copied"
            ? "text-emerald-700 dark:text-emerald-300"
            : feedback === "pending"
              ? "text-muted-foreground"
              : "text-red-700 dark:text-red-300"
        }`}
      >
        {feedback && feedbackText[feedback]}
      </span>
      {children}
    </span>
  );
}
