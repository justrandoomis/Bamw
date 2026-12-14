import { type ProductSort } from "@/lib/productSort";

/**
 * A column header that sorts the products table.
 *
 * The arrow points the way the column is currently ordered and is only drawn on
 * the active column, so it reads as state rather than as an affordance on every
 * header. `aria-sort` carries the same information to a screen reader, which the
 * arrow glyph alone does not.
 */
export function SortHeader({
  label,
  field,
  sort,
  onSort,
}: {
  label: string;
  field: ProductSort["field"];
  sort: ProductSort;
  onSort: (field: ProductSort["field"]) => void;
}) {
  const active = sort.field === field;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
      className={`inline-flex items-center gap-1 rounded transition-colors hover:text-primary ${
        active ? "text-primary" : "text-foreground"
      }`}
    >
      <span>{label}</span>
      <span aria-hidden className="text-[10px] leading-none opacity-80">
        {active ? (sort.direction === "asc" ? "\u25B2" : "\u25BC") : "\u21C5"}
      </span>
    </button>
  );
}

export function XCircle({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6" />
      <path d="m9 9 6 6" />
    </svg>
  );
}
