import { CATEGORIES, type CategoryId } from "@/lib/problems/types";
import { tr } from "@/i18n";

export type CategoryFilterValue = CategoryId | "all" | "featured";

export function CategoryFilter({
  value,
  onChange,
  counts,
  featured,
}: {
  value: CategoryFilterValue;
  onChange: (value: CategoryFilterValue) => void;
  counts: Record<CategoryId, number>;
  featured: number;
}) {
  const options: Array<{ id: CategoryFilterValue; label: string }> = [
    { id: "all", label: "الكل" },
    ...(featured ? [{ id: "featured" as const, label: "المشاكل الأكثر شيوعًا" }] : []),
    ...CATEGORIES.filter((category) => counts[category.id] > 0),
  ];
  return (
    <div
      role="group"
      aria-label={tr("تصفية المشاكل حسب الفئة")}
      className="bn-scrollbar-none -mx-4 flex gap-1.5 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className="min-h-11 shrink-0 rounded-full border border-border bg-card px-3 text-sm font-semibold text-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
        >
          {tr(option.label)}
        </button>
      ))}
    </div>
  );
}
