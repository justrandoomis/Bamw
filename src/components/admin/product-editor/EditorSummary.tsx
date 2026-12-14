/**
 * The product editor's summary: what a customer will see, and whether it can
 * be shown at all.
 *
 * On a desk it is the side column, beside every tab — the picture, the price,
 * the profit, the stock and the visibility switch — so changing a price and
 * checking the margin is one glance. On a phone the visibility part
 * (`VisibilityCard`) sits on the first tab instead, where the thumb is.
 *
 * The publish checklist runs the server's own `checkPublishable`, so it says
 * exactly what the save will refuse, and each missing item opens the tab
 * where it is filled in.
 */
import { ChevronLeft, ExternalLink, ImageOff } from "lucide-react";
import { useState } from "react";

import { Field, Money, Panel, StatusBadge, Switch } from "@/components/admin/kit";
import { NotSquareBadge, SquareImage } from "@/components/SquareCover";
import { cdnImage } from "@/lib/img";
import { getNintendoMedia } from "@/lib/nintendoImages";
import { checkPublishable } from "@/lib/publishGate";
import type { SquareFraming } from "@/lib/squareCover";
import { cn } from "@/lib/utils";

import { Facts } from "./ui";

const PLATFORM_LABEL: Record<string, string> = {
  switch1: "Switch 1",
  switch2: "Switch 2",
  both: "Switch 1 + 2",
};

export function pickCover(form: Record<string, any>): string {
  return (
    form.cartridgeImage ||
    form.coverImage ||
    form.mainImage ||
    form.nintendoCardImage ||
    form.image ||
    ""
  );
}

/** Which tab fixes a line of the publish checklist. */
function tabForMissing(item: string): string {
  if (item.includes("سعر")) return "pricing";
  if (item.includes("صورة")) return "media";
  return "basics";
}

/** Visible or hidden, and what is still missing before it can be shown. */
export function VisibilityCard({
  form,
  onChange,
  onGoTo,
  className,
}: {
  form: Record<string, any>;
  onChange: (field: string, value: unknown) => void;
  onGoTo: (tab: string) => void;
  className?: string;
}) {
  const hidden = form.isHidden === true;
  const gate = checkPublishable(form);
  return (
    <Panel className={className}>
      <Field
        label="ظاهر للزبائن"
        inline
        hint={hidden ? "مخفي الآن: يراه فريق الإدارة فقط." : "يراه الجميع في المتجر."}
      >
        <Switch checked={!hidden} onChange={(visible) => onChange("isHidden", !visible)} />
      </Field>
      <div className="mt-3 border-t border-border pt-3">
        {gate.ok ? (
          <StatusBadge tone="success" dot>
            جاهز للنشر
          </StatusBadge>
        ) : (
          <>
            <p className="text-[13px] font-bold text-[var(--adm-warning-ink)]">
              {hidden ? "قبل النشر يلزم:" : "ينقص هذا المنتج:"}
            </p>
            <ul className="mt-1 -mx-2">
              {gate.missing.map((item) => (
                <li key={item}>
                  <button
                    type="button"
                    onClick={() => onGoTo(tabForMissing(item))}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-start text-[14px] text-foreground hover:bg-[var(--adm-hover)] lg:min-h-9 lg:text-[13.5px]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--adm-warning)]"
                      />
                      {item}
                    </span>
                    <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-2 text-[12.5px] text-muted-foreground">يُطبَّق التغيير عند الحفظ.</p>
      </div>
    </Panel>
  );
}

export function EditorSummary({
  form,
  isNew,
  isGame,
  sectionLabel,
  onChange,
  onGoTo,
}: {
  form: Record<string, any>;
  isNew: boolean;
  isGame: boolean;
  sectionLabel: string;
  onChange: (field: string, value: unknown) => void;
  onGoTo: (tab: string) => void;
}) {
  const cover = pickCover(form);
  /*
    A game's face in the shop is its square card picture — every card and the
    top of the game page draw it — so that is the picture shown here, in the
    same square frame, with a warning when it is not square. A game without
    one keeps the box cover it showed before.
  */
  const squareCard = isGame ? getNintendoMedia(form, "square-card") : null;
  const squareUrl = squareCard && !squareCard.isPlaceholder ? squareCard.url : "";
  const [framing, setFraming] = useState<SquareFraming | null>(null);
  const price = Number(form.price) || 0;
  const original = Number(form.originalPrice) || 0;
  const cost = Number(form.cost) || 0;
  const profit = price - cost;
  const margin = price > 0 && cost > 0 ? Math.round((profit / price) * 100) : null;
  const discount = original > price && price > 0 ? Math.round((1 - price / original) * 100) : null;
  const title = form.titleEn || form.title || "";
  const stockOut = !form.isInfiniteStock && !(Number(form.stock) > 0);

  return (
    <aside className="space-y-3" aria-label="ملخص المنتج">
      <Panel flush>
        <div className="flex gap-3 p-3">
          <button
            type="button"
            onClick={() => onGoTo("media")}
            className={cn(
              "relative w-20 shrink-0 self-start overflow-hidden rounded-lg border border-border bg-muted",
              !squareUrl && "aspect-[3/4]",
            )}
            aria-label="الصور"
            title="الصور"
          >
            {squareUrl ? (
              <SquareImage
                src={cdnImage(squareUrl, { width: 360, trim: true })}
                loading="eager"
                className="w-full"
                onFramingChange={setFraming}
              />
            ) : cover ? (
              <img src={cdnImage(cover)} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                <ImageOff className="h-5 w-5" aria-hidden="true" />
              </span>
            )}
          </button>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[14.5px] font-bold leading-snug text-foreground" dir="auto">
              {title || <span className="text-muted-foreground">بدون اسم</span>}
            </p>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {sectionLabel}
              {isGame && form.platform ? ` · ${PLATFORM_LABEL[form.platform] || form.platform}` : ""}
            </p>
            {squareUrl && framing === "fit" ? (
              <button type="button" onClick={() => onGoTo("media")} className="mt-1" title="الصور">
                <NotSquareBadge />
              </button>
            ) : null}
            {!isNew && form.id ? (
              <a
                href={`/product/${encodeURIComponent(form.id)}`}
                target="_blank"
                rel="noreferrer"
                className="mt-1.5 inline-flex min-h-8 items-center gap-1 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> عرض في المتجر
              </a>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onGoTo("pricing")}
          className="block w-full space-y-2 border-t border-border p-3 text-start hover:bg-[var(--adm-hover)]"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-semibold text-muted-foreground">سعر البيع</span>
            {price > 0 ? (
              <Money value={price} className="text-[20px] font-extrabold text-foreground" />
            ) : (
              <span className="text-[13px] font-bold text-[var(--adm-warning-ink)]">بلا سعر</span>
            )}
          </div>
          {discount !== null ? (
            <div className="flex items-center justify-end gap-2 text-[12.5px]">
              <Money value={original} className="text-muted-foreground line-through" />
              <StatusBadge tone="brand">
                <span dir="ltr">-{discount}%</span>
              </StatusBadge>
            </div>
          ) : null}
          <Facts
            items={[
              { label: "التكلفة", value: cost > 0 ? <Money value={cost} /> : "—" },
              {
                label: "الربح",
                value: cost > 0 && price > 0 ? <Money value={profit} /> : "—",
                tone: cost > 0 && price > 0 ? (profit > 0 ? "good" : "bad") : undefined,
              },
              {
                label: "المخزون",
                value: form.isInfiniteStock ? "∞" : String(Number(form.stock) || 0),
                tone: stockOut ? "warn" : undefined,
              },
            ]}
          />
          {margin !== null ? (
            <p className="text-center text-[12.5px] text-muted-foreground">هامش الربح {margin}%</p>
          ) : null}
        </button>
      </Panel>

      <VisibilityCard form={form} onChange={onChange} onGoTo={onGoTo} />
    </aside>
  );
}
