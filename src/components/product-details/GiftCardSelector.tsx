import { Check, ChevronDown } from "lucide-react";
import { useId, useRef, useState } from "react";

import { tr, trOptionName, useTranslation } from "@/i18n";
import type { OptionItem, VariantItem } from "@/lib/productImport/productView";

const PREVIEW_COUNT = 6;

// Older eShop imports repeat the denomination as a description, even on the
// region itself. Keep real redemption instructions and restrictions.
function detail(item?: OptionItem | VariantItem) {
  const text = item?.description?.trim();
  if (!text || text === item?.name) return "";
  if (
    /^(?:(?:japan|usa?|united states) )?nintendo eshop (?:japan |usa? |united states )?balance\s*:?\s*[$¥][\d,.]+$/i.test(
      text,
    )
  ) {
    return "";
  }
  return trOptionName(text);
}

export function GiftCardSelector({
  region,
  variants,
  selected,
  onSelect,
  formatPrice,
}: {
  region?: OptionItem;
  variants: VariantItem[];
  selected?: VariantItem;
  onSelect: (name: string) => void;
  formatPrice: (price: number) => string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? variants : variants.slice(0, PREVIEW_COUNT);
  // Keep the chosen value in the last preview slot, even after collapsing
  // a long list or opening on a denomination outside the first six.
  if (!expanded && selected && !visible.some((row) => row.name === selected.name)) {
    visible[PREVIEW_COUNT - 1] = selected;
  }
  const notes = [...new Set([detail(region), detail(selected)].filter(Boolean))];

  return (
    <div ref={panel} className="mt-4 min-w-0 scroll-mt-24">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-sm font-extrabold text-foreground">
          {tr("اختر فئة البطاقة")}
        </h2>
        {region && (
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-bold">
            <span className="text-muted-foreground">{t("product.region")}</span>
            <bdi className="capitalize text-foreground">
              {/^(?:🇯🇵\s*)?japan$/i.test(region.name.trim())
                ? tr("اليابان")
                : trOptionName(region.name)}
            </bdi>
          </span>
        )}
      </div>
      <div
        id={id + "-values"}
        role="radiogroup"
        aria-labelledby={id}
        className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-3"
      >
        {visible.map((row) => {
          const checked = row.name === selected?.name;
          return (
            <label key={row.id || row.name} className="relative min-w-0 cursor-pointer">
              <input
                type="radio"
                name={id}
                value={row.id || row.name}
                checked={checked}
                onChange={() => onSelect(row.name)}
                className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer touch-manipulation opacity-0"
              />
              <span
                className={`flex h-full min-h-16 flex-col items-center justify-center gap-0.5 rounded-2xl border px-1 py-2 text-center tabular-nums transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-foreground ${
                  checked
                    ? "border-[var(--brand-red)] bg-[var(--brand-red)]/10 ring-1 ring-inset ring-[var(--brand-red)]"
                    : "border-border bg-muted/40 peer-hover:bg-muted"
                }`}
              >
                <span className="flex max-w-full items-center justify-center gap-1 text-[15px] font-black leading-5 text-foreground">
                  <span className="sr-only">{t("giftCard.value")} </span>
                  <bdi dir="ltr">{trOptionName(row.name)}</bdi>
                  {checked && (
                    <Check
                      aria-hidden="true"
                      strokeWidth={3}
                      className="size-3.5 shrink-0 text-[var(--brand-red)]"
                    />
                  )}
                </span>
                {row.price != null && row.price > 0 && (
                  <span
                    className="flex flex-wrap items-baseline justify-center gap-x-1 text-[12px] font-bold leading-4 text-foreground/80"
                    dir="ltr"
                  >
                    {Number(row.originalPrice) > row.price && (
                      <del className="text-[11px] font-medium text-muted-foreground">
                        <span className="sr-only"> {t("product.originalPrice")} </span>
                        {formatPrice(Number(row.originalPrice))}
                      </del>
                    )}
                    <span className="sr-only"> {tr("السعر")} </span>
                    <bdi dir="ltr">{formatPrice(row.price)}</bdi>
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {variants.length > PREVIEW_COUNT && (
        <button
          type="button"
          aria-controls={id + "-values"}
          aria-expanded={expanded}
          onClick={() => {
            if (expanded && panel.current && panel.current.getBoundingClientRect().top < 0) {
              panel.current.scrollIntoView?.({ block: "start", behavior: "instant" });
            }
            setExpanded(!expanded);
          }}
          className="mt-1 flex min-h-11 w-full touch-manipulation items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold text-foreground hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-foreground"
        >
          {expanded ? t("common.showLess") : tr("عرض كل الفئات")}
          {!expanded && (
            <bdi className="tabular-nums text-muted-foreground">({variants.length})</bdi>
          )}
          <ChevronDown aria-hidden="true" className={expanded ? "size-4 rotate-180" : "size-4"} />
        </button>
      )}
      {notes.length > 0 && (
        <div role="status" className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {notes.map((note) => (
            <p key={note} dir="auto">
              {note}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
