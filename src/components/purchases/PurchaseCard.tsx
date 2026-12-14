import { Gamepad2, KeyRound } from "lucide-react";

import { SquareImage } from "@/components/SquareCover";
import { tr } from "@/i18n";
import { cdnImage } from "@/lib/img";
import { PURCHASE_KIND_LABEL, purchaseChip, type PurchaseItem } from "@/lib/purchases";
import { cn } from "@/lib/utils";

import { CHIP_TONE, purchaseDate, purchaseTitle } from "./purchaseFormat";

export default function PurchaseCard({
  item,
  onOpen,
  onShowAccount,
}: {
  item: PurchaseItem;
  onOpen: () => void;
  onShowAccount: () => void;
}) {
  const chip = purchaseChip(item);
  const title = purchaseTitle(item);
  const cover = item.image ? cdnImage(item.image, { width: 320 }) : "";

  return (
    <article
      data-purchase-card={item.key}
      className="flex h-full flex-col overflow-hidden rounded-[1.5rem] border border-border/60 bg-card shadow-sm"
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex flex-1 flex-col text-start active:opacity-90"
        aria-label={`${title} — ${tr(chip.label)}`}
      >
        <div className="relative w-full">
          {cover ? (
            <SquareImage src={cover} alt="" className="w-full bg-muted" />
          ) : (
            <div className="flex aspect-square w-full items-center justify-center bg-muted">
              <Gamepad2 className="h-10 w-10 text-muted-foreground/60" aria-hidden />
            </div>
          )}
          {item.platform ? (
            <span
              dir="ltr"
              className="absolute top-2 start-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-black text-white backdrop-blur"
            >
              {item.platform}
            </span>
          ) : null}
          {item.quantity > 1 ? (
            <span
              dir="ltr"
              className="absolute top-2 end-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-black text-white"
            >
              ×{item.quantity}
            </span>
          ) : null}
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-3">
          <h3 className="line-clamp-2 text-[13px] leading-snug font-black text-foreground">
            {title}
          </h3>
          <p className="truncate text-[11px] font-bold text-muted-foreground">
            {tr(PURCHASE_KIND_LABEL[item.kind])} ·{" "}
            {purchaseDate(item.orderedAt, { year: "numeric", month: "numeric", day: "numeric" })}
          </p>
          <span
            className={cn(
              "mt-auto inline-flex w-fit items-center rounded-full px-2.5 py-1 text-[11px] font-black",
              CHIP_TONE[chip.tone],
            )}
          >
            {tr(chip.label)}
          </span>
        </div>
      </button>
      {item.hasAccountData ? (
        <button
          type="button"
          onClick={onShowAccount}
          className="flex min-h-11 items-center justify-center gap-1.5 border-t border-border/60 text-[12px] font-black text-[var(--brand-red)] active:bg-muted"
        >
          <KeyRound className="h-4 w-4" aria-hidden />
          {item.kind === "code" ? tr("عرض الكود") : tr("بيانات الحساب")}
        </button>
      ) : null}
    </article>
  );
}
