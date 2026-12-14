import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Button } from "./Button";
import { EmptyState } from "./EmptyState";
import { Checkbox } from "./Form";
import { LoadingLabel, Skeleton } from "./Skeleton";
import { StickyFooter, StickyFooterSpacer } from "./StickyFooter";
import { useIsTableWidth } from "./useMediaQuery";

export interface DataColumn<Row> {
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  /** Numbers: aligned to the end and tabular. */
  numeric?: boolean;
  align?: "start" | "center" | "end";
  /** Tailwind width class for the column: "w-[120px]". */
  width?: string;
  /** Sortable by this key (the page owns the order; see `sort`). */
  sortKey?: string;
  /** Drop the column on narrower tables. */
  hideBelow?: "lg" | "xl";
}

/** What a row becomes on a phone: one card, read top to bottom. */
export interface DataCard {
  /** The name of the thing: a product, a member, an order code. */
  title: ReactNode;
  /** One line under it: the member's phone, the order's customer. */
  subtitle?: ReactNode;
  /** Small grey facts: «قبل 5 د · 3 منتجات». */
  meta?: ReactNode;
  /** A picture or an avatar at the start. 40px square. */
  leading?: ReactNode;
  /** The number that matters (a total, a price) at the end. */
  trailing?: ReactNode;
  /** A StatusBadge under the trailing number. */
  badge?: ReactNode;
}

export interface DataSort {
  key: string;
  direction: "asc" | "desc";
}

export interface DataListProps<Row> {
  rows: Row[];
  rowKey: (row: Row) => string;
  columns: DataColumn<Row>[];
  card: (row: Row) => DataCard;
  /** Names the table/list for screen readers: «الطلبات». */
  label: string;
  onRowClick?: (row: Row) => void;
  /** The row whose sheet is open — highlighted. */
  activeKey?: string | null;
  selection?: {
    selected: ReadonlySet<string>;
    onChange: (next: Set<string>) => void;
    /** The bulk actions for the selected keys — buttons. */
    actions: (keys: string[]) => ReactNode;
  };
  sort?: DataSort;
  onSortChange?: (key: string) => void;
  /** First load: skeleton rows. With rows already on screen: a thin progress line. */
  loading?: boolean;
  skeletonRows?: number;
  /** Shown when not loading and there are no rows. Defaults to «لا نتائج». */
  empty?: ReactNode;
  /** «عرض المزيد» under the list. */
  loadMore?: { hasMore: boolean; loading?: boolean; onLoadMore: () => void };
  /** Numbered pages instead of «load more». */
  pagination?: {
    page: number;
    pageCount?: number;
    hasMore?: boolean;
    onPageChange: (page: number) => void;
  };
  className?: string;
}

const alignClass = (column: { numeric?: boolean; align?: string }) =>
  column.numeric || column.align === "end"
    ? "text-end"
    : column.align === "center"
      ? "text-center"
      : "text-start";

const hideClass = (column: { hideBelow?: "lg" | "xl" }) =>
  column.hideBelow === "lg"
    ? "hidden lg:table-cell"
    : column.hideBelow === "xl"
      ? "hidden xl:table-cell"
      : "";

/**
 * One list, two shapes: a real table from `md` up (sticky header, sortable
 * columns, row selection) and stacked cards on a phone, from the same rows.
 * The page keeps the data, the order and the selection; this only draws.
 */
export function DataList<Row>({
  rows,
  rowKey,
  columns,
  card,
  label,
  onRowClick,
  activeKey,
  selection,
  sort,
  onSortChange,
  loading = false,
  skeletonRows = 6,
  empty,
  loadMore,
  pagination,
  className,
}: DataListProps<Row>) {
  const wide = useIsTableWidth();
  const firstLoad = loading && rows.length === 0;
  const refreshing = loading && rows.length > 0;
  const keys = rows.map(rowKey);
  const selectedCount = selection ? keys.filter((k) => selection.selected.has(k)).length : 0;
  const allSelected = selection ? keys.length > 0 && selectedCount === keys.length : false;

  const toggleOne = (key: string) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    selection.onChange(next);
  };
  const toggleAll = () => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (allSelected) keys.forEach((k) => next.delete(k));
    else keys.forEach((k) => next.add(k));
    selection.onChange(next);
  };

  const onRowKey = (event: KeyboardEvent, row: Row) => {
    if (!onRowClick) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onRowClick(row);
    }
  };

  let body: ReactNode;
  if (!loading && rows.length === 0) {
    body = (
      <div className="rounded-xl border border-border bg-card">
        {empty ?? <EmptyState compact title="لا نتائج" description="جرّب بحثاً أو تصفية أخرى." />}
      </div>
    );
  } else if (wide) {
    body = (
      <div className="relative overflow-clip rounded-xl border border-border bg-card">
        {refreshing ? <ProgressLine /> : null}
        <table
          className="w-full border-collapse text-[14px]"
          aria-label={label}
          aria-busy={loading || undefined}
        >
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="border-b border-border">
              {selection ? (
                <th scope="col" className="w-10 ps-2">
                  <Checkbox
                    checked={allSelected}
                    indeterminate={selectedCount > 0 && !allSelected}
                    onChange={toggleAll}
                    label="تحديد الكل في هذه الصفحة"
                  />
                </th>
              ) : null}
              {columns.map((column) => {
                const sorted = sort?.key === column.sortKey;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={
                      column.sortKey && sorted
                        ? sort!.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                    className={cn(
                      "h-10 whitespace-nowrap px-3 text-[12.5px] font-bold text-muted-foreground",
                      alignClass(column),
                      hideClass(column),
                      column.width,
                    )}
                  >
                    {column.sortKey && onSortChange ? (
                      <button
                        type="button"
                        onClick={() => onSortChange(column.sortKey!)}
                        className={cn(
                          "-mx-1.5 inline-flex h-8 items-center gap-1 rounded-md px-1.5 hover:bg-[var(--adm-hover)] hover:text-foreground",
                          sorted && "text-foreground",
                        )}
                      >
                        {column.header}
                        {sorted ? (
                          sort!.direction === "asc" ? (
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )
                        ) : (
                          <ChevronsUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {firstLoad
              ? Array.from({ length: skeletonRows }, (_, i) => (
                  <tr key={i}>
                    {selection ? <td className="ps-2" /> : null}
                    {columns.map((column, c) => (
                      <td key={column.key} className={cn("h-12 px-3", hideClass(column))}>
                        <Skeleton
                          className={cn(
                            "h-3.5",
                            c === 0 ? "w-3/4" : "w-1/2",
                            column.numeric && "ms-auto",
                          )}
                        />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => {
                  const key = rowKey(row);
                  const selected = selection?.selected.has(key) ?? false;
                  return (
                    <tr
                      key={key}
                      tabIndex={onRowClick ? 0 : undefined}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      onKeyDown={(event) => onRowKey(event, row)}
                      aria-selected={selection ? selected : undefined}
                      className={cn(
                        "transition-colors",
                        onRowClick &&
                          "cursor-pointer hover:bg-[var(--adm-hover)] focus-visible:bg-[var(--adm-hover)]",
                        (selected || activeKey === key) && "bg-[var(--adm-selected)]",
                      )}
                    >
                      {selection ? (
                        <td className="w-10 ps-2">
                          <Checkbox
                            checked={selected}
                            onChange={() => toggleOne(key)}
                            label="تحديد"
                          />
                        </td>
                      ) : null}
                      {columns.map((column) => (
                        <td
                          key={column.key}
                          className={cn(
                            "h-12 px-3 py-2 align-middle text-foreground",
                            alignClass(column),
                            hideClass(column),
                            column.numeric && "adm-num whitespace-nowrap tabular-nums",
                          )}
                        >
                          {column.cell(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
          </tbody>
        </table>
        {firstLoad ? <LoadingLabel /> : null}
      </div>
    );
  } else {
    body = (
      <div className="relative">
        {refreshing ? <ProgressLine /> : null}
        <ul
          aria-label={label}
          aria-busy={loading || undefined}
          className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card"
        >
          {firstLoad
            ? Array.from({ length: skeletonRows }, (_, i) => (
                <li key={i} className="flex items-center gap-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-4 w-16" />
                </li>
              ))
            : rows.map((row) => {
                const key = rowKey(row);
                const spec = card(row);
                const selected = selection?.selected.has(key) ?? false;
                const content = (
                  <>
                    {spec.leading ? <span className="shrink-0">{spec.leading}</span> : null}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-bold leading-snug text-foreground">
                        {spec.title}
                      </span>
                      {spec.subtitle ? (
                        <span className="block truncate text-[13.5px] text-muted-foreground">
                          {spec.subtitle}
                        </span>
                      ) : null}
                      {spec.meta ? (
                        <span className="mt-0.5 block truncate text-[12.5px] text-muted-foreground">
                          {spec.meta}
                        </span>
                      ) : null}
                    </span>
                    {spec.trailing || spec.badge ? (
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        {spec.trailing ? (
                          <span className="adm-num text-[14.5px] font-bold text-foreground tabular-nums">
                            {spec.trailing}
                          </span>
                        ) : null}
                        {spec.badge}
                      </span>
                    ) : null}
                    {onRowClick ? (
                      <ChevronLeft
                        className="h-4 w-4 shrink-0 text-muted-foreground/70"
                        aria-hidden="true"
                      />
                    ) : null}
                  </>
                );
                return (
                  <li
                    key={key}
                    className={cn(
                      "flex items-center",
                      (selected || activeKey === key) && "bg-[var(--adm-selected)]",
                    )}
                  >
                    {selection ? (
                      <span className="ps-1.5">
                        <Checkbox
                          checked={selected}
                          onChange={() => toggleOne(key)}
                          label="تحديد"
                        />
                      </span>
                    ) : null}
                    {onRowClick ? (
                      <button
                        type="button"
                        onClick={() => onRowClick(row)}
                        className={cn(
                          "flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-3 pe-3 text-start transition-colors active:bg-[var(--adm-hover)]",
                          selection ? "ps-1" : "ps-4",
                        )}
                      >
                        {content}
                      </button>
                    ) : (
                      <div
                        className={cn(
                          "flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-3 pe-4",
                          selection ? "ps-1" : "ps-4",
                        )}
                      >
                        {content}
                      </div>
                    )}
                  </li>
                );
              })}
        </ul>
        {firstLoad ? <LoadingLabel /> : null}
      </div>
    );
  }

  return (
    <div className={cn("space-y-3", className)}>
      {body}

      {loadMore?.hasMore && rows.length > 0 ? (
        <Button variant="secondary" block onClick={loadMore.onLoadMore} loading={loadMore.loading}>
          عرض المزيد
        </Button>
      ) : null}

      {pagination && rows.length > 0 ? (
        <nav aria-label="الصفحات" className="flex items-center justify-between gap-2">
          <Button
            variant="secondary"
            icon={ChevronRight}
            disabled={pagination.page <= 1 || loading}
            onClick={() => pagination.onPageChange(pagination.page - 1)}
          >
            السابق
          </Button>
          <span
            className="adm-num text-[13.5px] font-semibold text-muted-foreground tabular-nums"
            aria-live="polite"
          >
            صفحة {pagination.page}
            {pagination.pageCount ? ` من ${pagination.pageCount}` : ""}
          </span>
          <Button
            variant="secondary"
            disabled={
              loading ||
              (pagination.pageCount !== undefined
                ? pagination.page >= pagination.pageCount
                : !pagination.hasMore)
            }
            onClick={() => pagination.onPageChange(pagination.page + 1)}
          >
            التالي
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
        </nav>
      ) : null}

      {selection && selection.selected.size > 0 ? (
        <>
          <StickyFooterSpacer />
          <StickyFooter label="إجراءات على المحدد" className="z-50">
            <span className="adm-num shrink-0 text-[14px] font-bold tabular-nums">
              {selection.selected.size} محدد
            </span>
            <div className="flex min-w-0 flex-1 items-center justify-end gap-2 overflow-x-auto no-scrollbar">
              {selection.actions([...selection.selected])}
              <Button variant="ghost" onClick={() => selection.onChange(new Set())}>
                إلغاء التحديد
              </Button>
            </div>
          </StickyFooter>
        </>
      ) : null}
    </div>
  );
}

function ProgressLine() {
  return (
    <div
      className="absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden rounded-t-xl"
      role="status"
      aria-label="جارٍ التحديث"
    >
      <div className="absolute inset-y-0 left-0 w-1/3 bg-foreground/50 motion-safe:animate-[adm-progress_1.1s_ease-in-out_infinite]" />
    </div>
  );
}
