/**
 * The side card of the product editor: what a customer will see, and whether
 * it can be shown at all.
 *
 * Everything an admin used to scroll to the bottom of the form for — the
 * price, the profit, the stock, the hide switch — sits here beside every tab,
 * so changing a price on the «Pricing» tab and checking the margin is one
 * glance, not two screens. The publish checklist runs the server's own
 * `checkPublishable`, so it says exactly what the save will refuse.
 */
import { useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Eye, EyeOff, ImageOff } from "lucide-react";
import { NotSquareBadge, SquareImage } from "@/components/SquareCover";
import { cdnImage } from "@/lib/img";
import { getNintendoMedia } from "@/lib/nintendoImages";
import type { SquareFraming } from "@/lib/squareCover";
import { checkPublishable } from "@/lib/publishGate";
import { cn } from "@/lib/utils";
import { fmtIqd, Toggle } from "./ui";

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
  const gate = checkPublishable(form);
  const hidden = form.isHidden === true;
  const title = form.titleEn || form.title || "";

  return (
    <aside className="space-y-3 lg:sticky lg:top-24">
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex gap-3 p-3">
          {squareUrl ? (
            <button
              type="button"
              onClick={() => onGoTo("media")}
              className="relative w-20 shrink-0 self-start overflow-hidden rounded-xl bg-muted"
              title="الصور"
            >
              <SquareImage
                src={cdnImage(squareUrl, { width: 360, trim: true })}
                loading="eager"
                className="w-full"
                onFramingChange={setFraming}
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onGoTo("media")}
              className="relative aspect-[3/4] w-20 shrink-0 overflow-hidden rounded-xl bg-muted"
              title="الصور"
            >
              {cover ? (
                <img src={cdnImage(cover)} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                  <ImageOff className="h-5 w-5" />
                </span>
              )}
            </button>
          )}
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-sm font-bold leading-snug text-foreground" dir="auto">
              {title || <span className="text-muted-foreground">بدون اسم</span>}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                {sectionLabel}
              </span>
              {isGame && form.platform ? (
                <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-bold text-red-600 dark:text-red-400">
                  {PLATFORM_LABEL[form.platform] || form.platform}
                </span>
              ) : null}
              {squareUrl && framing === "fit" ? (
                <button type="button" onClick={() => onGoTo("media")} title="الصور">
                  <NotSquareBadge />
                </button>
              ) : null}
            </div>
            {!isNew && form.id ? (
              <a
                href={`/product/${encodeURIComponent(form.id)}`}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-muted-foreground hover:text-foreground"
              >
                <ExternalLink className="h-3 w-3" /> عرض في المتجر
              </a>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onGoTo("pricing")}
          className="block w-full border-t border-border/70 p-3 text-start hover:bg-muted/30"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-bold text-muted-foreground">سعر البيع</span>
            <span className="text-lg font-black tabular-nums text-foreground">
              {price > 0 ? fmtIqd(price) : "—"}
            </span>
          </div>
          {discount !== null ? (
            <div className="mt-0.5 flex items-center justify-end gap-2 text-[11px]">
              <span className="text-muted-foreground line-through tabular-nums">
                {fmtIqd(original)}
              </span>
              <span className="rounded-full bg-rose-500/10 px-1.5 font-bold text-rose-600 dark:text-rose-400">
                -{discount}%
              </span>
            </div>
          ) : null}
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
            <Stat label="التكلفة" value={cost > 0 ? fmtIqd(cost) : "—"} />
            <Stat
              label="الربح"
              value={cost > 0 && price > 0 ? fmtIqd(profit) : "—"}
              tone={cost > 0 && price > 0 ? (profit > 0 ? "good" : "bad") : undefined}
            />
            <Stat
              label="المخزون"
              value={form.isInfiniteStock ? "∞" : String(Number(form.stock) || 0)}
              tone={!form.isInfiniteStock && !(Number(form.stock) > 0) ? "warn" : undefined}
            />
          </div>
          {margin !== null ? (
            <p className="mt-1.5 text-center text-[10px] text-muted-foreground">
              هامش الربح {margin}%
            </p>
          ) : null}
        </button>
      </div>

      <div className="rounded-2xl border border-border bg-card p-3">
        <Toggle
          checked={!hidden}
          onChange={(visible) => onChange("isHidden", !visible)}
          label={hidden ? "مخفي عن الزبائن" : "ظاهر للزبائن"}
          description={
            hidden ? "يظهر في لوحة الإدارة فقط. فعّله واحفظ لنشره." : "يراه الجميع في المتجر."
          }
        />
        <div className="mt-3 space-y-1.5">
          {gate.ok ? (
            <p className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" /> جاهز للنشر
            </p>
          ) : (
            <>
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                {hidden ? "قبل النشر يلزم:" : "ينقص هذا المنتج:"}
              </p>
              <ul className="space-y-1 ps-5 text-[11px] text-muted-foreground">
                {gate.missing.map((m) => (
                  <li key={m} className="list-disc">
                    {m}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <p className="mt-2 flex items-center gap-1 text-[10px] text-muted-foreground">
          {hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          التغيير يُطبَّق عند الحفظ
        </p>
      </div>
    </aside>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "good" | "bad" | "warn";
}) {
  return (
    <div className="rounded-xl bg-muted/50 px-1.5 py-1.5">
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div
        className={cn(
          "truncate text-[11px] font-bold tabular-nums text-foreground",
          tone === "good" && "text-emerald-600 dark:text-emerald-400",
          tone === "bad" && "text-red-600 dark:text-red-400",
          tone === "warn" && "text-amber-600 dark:text-amber-400",
        )}
      >
        {value}
      </div>
    </div>
  );
}
