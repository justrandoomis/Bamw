/**
 * Ordered-step editor used by instruction fields (how to redeem, setup guide…).
 *
 * The stored value stays a plain string array so imports and the details page
 * can share it; this component only handles adding, editing, reordering and
 * removing lines.
 */

import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";

import { Button, IconButton, TextInput } from "@/components/admin/kit";

export function StepsEditor({
  steps,
  onChange,
  placeholder = "اكتب الخطوة…",
  addLabel = "إضافة خطوة",
}: {
  steps: string[];
  onChange: (steps: string[]) => void;
  placeholder?: string;
  addLabel?: string;
}) {
  const update = (index: number, value: string) =>
    onChange(steps.map((step, i) => (i === index ? value : step)));

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved ?? "");
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {steps.length === 0 && (
        <p className="text-[13px] text-muted-foreground">
          لا خطوات بعد. أضف الخطوة الأولى أو استوردها من القالب.
        </p>
      )}

      {steps.map((step, index) => (
        <div key={index} className="flex items-center gap-1.5">
          <span className="adm-num grid h-7 w-7 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-bold text-muted-foreground">
            {index + 1}
          </span>
          <TextInput
            value={step}
            dir="auto"
            placeholder={placeholder}
            aria-label={`الخطوة ${index + 1}`}
            onChange={(e) => update(index, e.target.value)}
          />
          <div className="flex shrink-0">
            <IconButton
              icon={ArrowUp}
              label="أعلى"
              onClick={() => move(index, -1)}
              disabled={index === 0}
              className="disabled:opacity-30"
            />
            <IconButton
              icon={ArrowDown}
              label="أسفل"
              onClick={() => move(index, 1)}
              disabled={index === steps.length - 1}
              className="disabled:opacity-30"
            />
            <IconButton
              icon={X}
              label="حذف"
              onClick={() => onChange(steps.filter((_, i) => i !== index))}
              className="text-[var(--adm-danger-ink)]"
            />
          </div>
        </div>
      ))}

      <Button size="sm" variant="secondary" icon={Plus} onClick={() => onChange([...steps, ""])}>
        {addLabel}
      </Button>
    </div>
  );
}

export default StepsEditor;
