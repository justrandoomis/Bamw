import { Search, X } from "lucide-react";
import { useRef } from "react";
import { serviceText } from "@/lib/service-text";

export function ServiceSearch({
  value,
  onChange,
  label,
  lang,
  count,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  lang: string;
  count: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex min-h-13 items-center gap-2 rounded-2xl border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-primary">
      <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type="text"
        inputMode="search"
        autoComplete="off"
        aria-label={label}
        ref={input}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-12 min-w-0 flex-1 border-0 bg-transparent text-base text-foreground shadow-none outline-none placeholder:text-sm placeholder:text-muted-foreground"
      />
      <span role="status" className="text-sm font-bold tabular-nums text-muted-foreground">
        <span className="sr-only">
          {serviceText(lang, "النتائج", "Results", "Sonuçlar", "ئەنجامەکان")}{" "}
        </span>
        {count}
      </span>
      {value && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
          aria-label={serviceText(
            lang,
            "مسح البحث",
            "Clear search",
            "Aramayı temizle",
            "سڕینەوەی گەڕان",
          )}
          className="grid size-11 shrink-0 place-items-center rounded-xl hover:bg-muted"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
