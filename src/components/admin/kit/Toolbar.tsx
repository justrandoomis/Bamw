import { Check, LayoutGrid, List, Search, SlidersHorizontal, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Button } from "./Button";
import { SelectInput } from "./Form";
import { Segmented } from "./Segmented";
import { Sheet } from "./Sheet";
import { useIsTableWidth } from "./useMediaQuery";

export interface FilterOption {
  id: string;
  label: string;
  /** How many rows this filter would show — from the server, over everything. */
  count?: number;
}

export interface ToolbarFilters {
  options: FilterOption[];
  /** Ids of the filters that are on. */
  value: string[];
  onChange: (next: string[]) => void;
  /** Only one at a time (a status), instead of any combination (flags). */
  single?: boolean;
  /** Heading in the phone's filter sheet: «الحالة». */
  label?: string;
}

export interface ToolbarSort {
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}

export type ViewMode = "list" | "grid";

/**
 * Above a list: search, filters, sort and the view switch — in that order.
 *
 * On a desk everything sits in one row and the filters are chips. On a phone
 * the row is the search field and a «تصفية» button; filters, sort and any
 * `extra` controls move into a bottom sheet, and the button shows how many
 * are on. Nothing here scrolls sideways.
 */
export function Toolbar({
  search,
  filters,
  sort,
  view,
  extra,
  actions,
  summary,
  className,
}: {
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    /** Screen-reader name; defaults to the placeholder. */
    label?: string;
  };
  filters?: ToolbarFilters;
  sort?: ToolbarSort;
  view?: { value: ViewMode; onChange: (value: ViewMode) => void };
  /** More filter controls (a category select…). Inline on a desk, in the sheet on a phone. */
  extra?: ReactNode;
  /** Buttons at the end of the row (export…). Keep to one or two. */
  actions?: ReactNode;
  /** «٤٢ نتيجة» — under the row. */
  summary?: ReactNode;
  className?: string;
}) {
  const wide = useIsTableWidth();
  const [sheetOpen, setSheetOpen] = useState(false);
  const activeCount = filters?.value.length ?? 0;
  const hasSheetContent = Boolean(filters || sort || extra);

  const toggle = (id: string) => {
    if (!filters) return;
    const on = filters.value.includes(id);
    if (filters.single) filters.onChange(on ? [] : [id]);
    else filters.onChange(on ? filters.value.filter((v) => v !== id) : [...filters.value, id]);
  };

  const searchField = search ? (
    <div className="relative min-w-0 flex-1 md:max-w-[340px]">
      <Search
        className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        type="search"
        value={search.value}
        onChange={(event) => search.onChange(event.target.value)}
        placeholder={search.placeholder ?? "بحث…"}
        aria-label={search.label ?? search.placeholder ?? "بحث"}
        enterKeyHint="search"
        className="h-11 w-full rounded-lg border border-input bg-card pe-10 ps-9 text-[15px] text-foreground placeholder:text-muted-foreground/70 focus:border-[var(--ring)] focus:outline-none focus:ring-[3px] focus:ring-[color-mix(in_oklab,var(--ring)_22%,transparent)] lg:h-10 lg:text-[14px] [&::-webkit-search-cancel-button]:hidden"
      />
      {search.value ? (
        <button
          type="button"
          onClick={() => search.onChange("")}
          aria-label="مسح البحث"
          className="absolute end-0.5 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:text-foreground lg:h-9 lg:w-9"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  ) : null;

  const chips = filters ? (
    <div role="group" aria-label={filters.label ?? "تصفية"} className="flex flex-wrap gap-2">
      {filters.options.map((option) => (
        <FilterChip
          key={option.id}
          option={option}
          active={filters.value.includes(option.id)}
          onToggle={() => toggle(option.id)}
        />
      ))}
    </div>
  ) : null;

  const sortSelect = sort ? (
    <label className="flex items-center gap-2">
      <span className="shrink-0 text-[13px] font-semibold text-muted-foreground">الترتيب</span>
      <SelectInput
        value={sort.value}
        onChange={(event) => sort.onChange(event.target.value)}
        className="min-w-[150px]"
      >
        {sort.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </SelectInput>
    </label>
  ) : null;

  const viewToggle = view ? (
    <Segmented
      label="طريقة العرض"
      value={view.value}
      onChange={view.onChange}
      options={[
        {
          value: "list",
          label: <List className="h-4 w-4" aria-hidden="true" />,
          ariaLabel: "قائمة",
        },
        {
          value: "grid",
          label: <LayoutGrid className="h-4 w-4" aria-hidden="true" />,
          ariaLabel: "شبكة",
        },
      ]}
    />
  ) : null;

  if (wide) {
    return (
      <div className={cn("mb-4 space-y-2", className)}>
        <div className="flex flex-wrap items-center gap-2">
          {searchField}
          {chips}
          {extra}
          <div className="ms-auto flex items-center gap-2">
            {sortSelect}
            {viewToggle}
            {actions}
          </div>
        </div>
        {summary ? <p className="text-[13px] text-muted-foreground">{summary}</p> : null}
      </div>
    );
  }

  return (
    <div className={cn("mb-3 space-y-2", className)}>
      <div className="flex items-center gap-2">
        {searchField}
        {hasSheetContent ? (
          <Button
            variant="secondary"
            icon={SlidersHorizontal}
            onClick={() => setSheetOpen(true)}
            aria-label={activeCount ? `تصفية، ${activeCount} مفعّلة` : "تصفية وترتيب"}
            className={cn(activeCount > 0 && "border-foreground/40")}
          >
            {search ? null : "تصفية"}
            {activeCount ? (
              <span className="adm-num grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1 text-[11px] font-bold text-background">
                {activeCount}
              </span>
            ) : null}
          </Button>
        ) : null}
        {viewToggle}
      </div>
      {/* On a phone the actions get their own row, so the search keeps its width. */}
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      {summary ? <p className="text-[13px] text-muted-foreground">{summary}</p> : null}

      {hasSheetContent ? (
        <Sheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          title="تصفية وترتيب"
          footer={
            <>
              {activeCount ? (
                <Button variant="ghost" onClick={() => filters?.onChange([])}>
                  مسح الكل
                </Button>
              ) : null}
              <Button variant="secondary" block onClick={() => setSheetOpen(false)}>
                عرض النتائج
              </Button>
            </>
          }
        >
          <div className="space-y-6">
            {filters ? (
              <div className="space-y-2.5">
                <p className="text-[14px] font-bold">{filters.label ?? "تصفية"}</p>
                {chips}
              </div>
            ) : null}
            {extra ? <div className="space-y-3">{extra}</div> : null}
            {sortSelect ? (
              <div className="[&_label]:flex-col [&_label]:items-stretch">{sortSelect}</div>
            ) : null}
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}

export function FilterChip({
  option,
  active,
  onToggle,
}: {
  option: FilterOption;
  active: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[14px] font-bold transition-colors lg:h-8 lg:px-3 lg:text-[13px]",
        active
          ? "border-transparent bg-foreground text-background"
          : "border-border bg-card text-foreground hover:bg-[var(--adm-hover)]",
      )}
    >
      {active ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
      {option.label}
      {option.count !== undefined ? (
        <span
          className={cn(
            "adm-num text-[12px] font-semibold tabular-nums",
            active ? "opacity-80" : "text-muted-foreground",
          )}
        >
          {option.count.toLocaleString("en-US")}
        </span>
      ) : null}
    </button>
  );
}
