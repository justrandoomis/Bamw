import { useEffect, useRef } from "react";
import { Search, X } from "lucide-react";
import { tr, useI18n } from "@/i18n";

export function SearchPanel({
  value,
  onChange,
  resultCount,
}: {
  value: string;
  onChange: (value: string) => void;
  resultCount: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const lang = useI18n((state) => state.lang);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      const active = document.activeElement;
      if (
        event.defaultPrevented ||
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        active?.matches("input, textarea, select") ||
        (active instanceof HTMLElement && active.isContentEditable)
      )
        return;
      event.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  return (
    <div role="search" className="relative flex items-center">
      <Search
        className="pointer-events-none absolute start-4 size-5 text-muted-foreground"
        aria-hidden
      />
      <input
        ref={inputRef}
        id="problem-search"
        type="search"
        inputMode="search"
        autoComplete="off"
        aria-label={tr("ابحث عن مشكلتك")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={
          {
            ar: "اسم المشكلة أو رمز الخطأ",
            en: "Problem or error code",
            ku: "کێشە یان کۆدی هەڵە",
            tr: "Sorun veya hata kodu",
          }[lang]
        }
        className="h-13 min-w-0 flex-1 rounded-2xl border border-border bg-card px-12 text-base placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
          aria-label={tr("مسح البحث")}
          className="absolute end-1 grid size-11 place-items-center rounded-full text-muted-foreground hover:text-foreground"
        >
          <X className="size-5" aria-hidden />
        </button>
      ) : (
        <kbd
          aria-hidden
          className="absolute end-4 hidden rounded-md border border-border px-2 text-sm text-muted-foreground sm:block"
        >
          /
        </kbd>
      )}
      <p aria-live="polite" className="sr-only">
        {resultCount === 0
          ? tr("لم نجد نتائج مطابقة")
          : `${tr("وجدنا")} ${resultCount} ${tr("حلول")}`}
      </p>
    </div>
  );
}
