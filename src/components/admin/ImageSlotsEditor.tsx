import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { Button, CONTROL } from "@/components/admin/kit";
import type { ContentImage } from "@/lib/content";
import { cn } from "@/lib/utils";

import { ImageUploadField } from "./ImageUploadField";

/** 44 px square icon button; the aria-label is written at each call site. */
const SLOT_ICON =
  "grid h-11 w-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--adm-hover)] disabled:opacity-30 lg:h-9 lg:w-9";

/**
 * The picture slots of one step, section or problem.
 *
 * ## Why a slot exists before its picture
 *
 * The shop owner uploads these screenshots by hand, and a guide has fifty-six
 * steps. An editor that offers "add an image" everywhere gives no clue which
 * screenshot is missing; a slot carries `hint` — "أضف صورة الخطوة ٣ — شاشة
 * اختيار المستخدم" — so the empty box says what belongs in it.
 *
 * The customer's side is the mirror image: a slot with no `url` renders
 * nothing at all there. Not a placeholder, not a broken image, not a gap. So
 * the manual can ship complete and fill in over time without ever looking
 * half-built to a buyer.
 *
 * `alt` is the one field worth insisting on. A screenshot of a menu is the
 * whole content of a step for somebody using a screen reader, and an empty
 * alt makes that step blank for them.
 */
export function ImageSlotsEditor({
  images,
  onChange,
  folder = "guides",
  label = "صور الخطوة",
  quick = false,
}: {
  images: ContentImage[] | undefined;
  onChange: (images: ContentImage[]) => void;
  folder?: string;
  label?: string;
  /** Offer the first upload directly, even when no slot has been defined. */
  quick?: boolean;
}) {
  const slots = [...(images ?? [])].sort((a, b) => a.sort_order - b.sort_order);

  if (quick && !slots.length) slots.push({ id: "first", url: "", alt: "", sort_order: 1 });

  const write = (next: ContentImage[]) =>
    onChange(next.map((slot, index) => ({ ...slot, sort_order: index + 1 })));

  const update = (id: string, patch: Partial<ContentImage>) =>
    write(slots.map((slot) => (slot.id === id ? { ...slot, ...patch } : slot)));

  // A file upload may finish while its author is editing a different field.
  // Apply it to the latest draft and slot order, never the snapshot at pick time.
  const latest = useRef(update);
  useEffect(() => {
    latest.current = update;
  });

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= slots.length) return;
    const next = [...slots];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    write(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-bold text-foreground">{label}</span>
        {(!quick || Boolean(slots[0]?.url)) && (
          <Button
            size="sm"
            variant="secondary"
            icon={Plus}
            onClick={() =>
              write([
                ...slots,
                {
                  id: `img_${Date.now().toString(36)}`,
                  url: "",
                  hint: "",
                  alt: "",
                  caption: "",
                  sort_order: slots.length + 1,
                },
              ])
            }
          >
            {quick ? "صورة أخرى" : "إضافة خانة صورة"}
          </Button>
        )}
      </div>

      {slots.length === 0 && (
        <p className="text-[13px] text-muted-foreground">
          لا خانات صور هنا. أضف خانة ثم ارفع الصورة.
        </p>
      )}

      {slots.map((slot, index) => (
        <div
          key={slot.id}
          className={quick ? "space-y-2" : "space-y-3 rounded-lg border border-border p-3"}
        >
          {(!quick || slots.length > 1) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-bold text-muted-foreground">
                خانة {index + 1}
                {slot.url ? "" : " — فارغة، لا تظهر للمستخدم"}
              </span>
              <div className="flex shrink-0 items-center">
                <button
                  type="button"
                  onClick={() => move(index, -1)}
                  disabled={index === 0}
                  aria-label="أعلى"
                  className={SLOT_ICON}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => move(index, 1)}
                  disabled={index === slots.length - 1}
                  aria-label="أسفل"
                  className={SLOT_ICON}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => write(slots.filter((entry) => entry.id !== slot.id))}
                  aria-label="حذف الخانة"
                  className={cn(SLOT_ICON, "text-[var(--adm-danger-ink)]")}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/*
            The note to whoever uploads. Stored, shown here, and never rendered
            to a customer — it is an instruction, not a caption.
          */}
          {!quick && (
            <input
              type="text"
              value={slot.hint ?? ""}
              onChange={(event) => update(slot.id, { hint: event.target.value })}
              placeholder="ما الصورة المطلوبة هنا؟ (للأدمن فقط)"
              aria-label="ما الصورة المطلوبة هنا؟"
              className={cn(CONTROL, "h-11 border-dashed px-3 text-[13px] lg:h-10")}
            />
          )}

          <ImageUploadField
            label=""
            value={slot.url}
            onChange={(url) => latest.current(slot.id, { url })}
            folder={folder}
            aspect="auto"
            helperText={
              slot.hint || (quick ? "أخفِ أي بيانات شخصية قبل رفع الصورة." : "ارفع صورة الخطوة")
            }
          />

          {(!quick || slot.url) && (
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={slot.alt}
                onChange={(event) => update(slot.id, { alt: event.target.value })}
                placeholder="وصف الصورة لقارئ الشاشة (مطلوب)"
                aria-label="وصف الصورة لقارئ الشاشة"
                aria-invalid={slot.url && !slot.alt.trim() ? true : undefined}
                className={cn(
                  CONTROL,
                  "h-11 px-3 text-[13.5px] lg:h-10",
                  slot.url && !slot.alt.trim() && "border-[var(--adm-warning-ink)]",
                )}
              />
              <input
                type="text"
                value={slot.caption ?? ""}
                onChange={(event) => update(slot.id, { caption: event.target.value })}
                placeholder="تعليق تحت الصورة (اختياري)"
                aria-label="تعليق تحت الصورة"
                className={cn(CONTROL, "h-11 px-3 text-[13.5px] lg:h-10")}
              />
            </div>
          )}

          {slot.url && !slot.alt.trim() && (
            <p className="text-[12.5px] text-[var(--adm-warning-ink)]">
              أضف وصفاً للصورة — بدونه تكون الخطوة فارغة تماماً لمن يستخدم قارئ شاشة.
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
