import { ArrowDown, ArrowUp } from "lucide-react";
import { IconButton, Switch } from "../../kit";
import { moveRow } from "@/lib/service-editor";

export function OrderControls<T extends { sort_order: number }>({
  rows,
  item,
  label,
  onChange,
}: {
  rows: T[];
  item: T;
  label: string;
  onChange: (rows: T[]) => void;
}) {
  const index = rows.indexOf(item);
  if (index < 0 || rows.length < 2) return null;
  return (
    <div className="flex shrink-0 items-center gap-1" role="group" aria-label={"ترتيب " + label}>
      <IconButton
        icon={ArrowUp}
        label={"تقديم " + label}
        disabled={!index}
        onClick={() => onChange(moveRow(rows, index, index - 1))}
      />
      <span
        dir="ltr"
        className="min-w-6 text-center text-xs font-bold tabular-nums text-muted-foreground"
      >
        {index + 1}
      </span>
      <IconButton
        icon={ArrowDown}
        label={"تأخير " + label}
        disabled={index === rows.length - 1}
        onClick={() => onChange(moveRow(rows, index, index + 1))}
      />
    </div>
  );
}

export function PublishRow<T extends { sort_order: number; published?: boolean }>({
  rows,
  item,
  label,
  onChange,
  onPublish,
}: {
  rows: T[];
  item: T;
  label: string;
  onChange: (rows: T[]) => void;
  onPublish: (on: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2">
      <label className="flex items-center gap-2 text-sm font-semibold">
        <Switch checked={item.published !== false} onChange={onPublish} />
        {item.published === false ? "مخفي عن الزبائن" : "ظاهر للزبائن"}
      </label>
      <OrderControls rows={rows} item={item} label={label} onChange={onChange} />
    </div>
  );
}
