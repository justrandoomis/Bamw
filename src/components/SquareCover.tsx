/**
 * The square frame for a game picture.
 *
 * A fixed 1:1 box. A square picture fills it; any other shape is shown whole —
 * `object-fit: contain`, never stretched, never cropped through its title —
 * centred over a blurred, darkened copy of itself that fills the square, so a
 * 16:9 banner reads as a framed picture rather than a strip floating in grey.
 * The decision is {@link squareFraming}, taken from the decoded file's own
 * size once it has loaded (see `src/lib/squareCover.ts`).
 *
 * Cheap by construction:
 *
 * - the box is square from the first paint (`aspect-square` or the caller's
 *   own square parent), so nothing moves when the answer arrives;
 * - until it arrives the picture is drawn `contain`, which for a square picture
 *   looks exactly like `cover` — so the usual case never changes at all;
 * - the backdrop is one CSS background, painted only for a picture that is not
 *   square, from the URL the browser already decoded (`currentSrc`): no second
 *   request, no extra `<img>`, no library.
 *
 * `NintendoCover` draws the same backdrop through `squareFrame`; this file is
 * for the surfaces that draw a plain URL (the games-db shelf, the product
 * gallery, the admin).
 */
import { AlertTriangle } from "lucide-react";
import { useEffect } from "react";

import { useSquareFraming } from "@/hooks/useSquareFraming";
import { tr } from "@/i18n";
import { squareFitClass, type SquareFraming } from "@/lib/squareCover";
import { cn } from "@/lib/utils";

/** What the admin badge says. Arabic is the key; en/ku/tr live in the i18n tables. */
export const NOT_SQUARE_LABEL = "الصورة ليست مربعة";

/**
 * The blurred, darkened copy behind a picture that is not square. Renders
 * nothing until it has a URL, so a square picture never pays for it.
 */
export function SquareBackdrop({ src, className }: { src: string; className?: string }) {
  if (!src) return null;
  return (
    <span
      aria-hidden="true"
      data-square-backdrop=""
      className={cn(
        "pointer-events-none absolute inset-0 scale-125 bg-cover bg-center blur-xl brightness-[0.55] saturate-150",
        className,
      )}
      style={{ backgroundImage: `url(${JSON.stringify(src)})` }}
    />
  );
}

/** «الصورة ليست مربعة» — for the admin, so staff can see which pictures to replace. */
export function NotSquareBadge({ className }: { className?: string }) {
  return (
    <span
      data-not-square-badge=""
      className={cn(
        "inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10.5px] font-bold leading-tight text-amber-700 dark:text-amber-300",
        className,
      )}
    >
      <AlertTriangle aria-hidden="true" className="h-3 w-3 shrink-0" />
      {tr(NOT_SQUARE_LABEL)}
    </span>
  );
}

export interface SquareImageProps {
  src: string;
  alt?: string;
  srcSet?: string;
  sizes?: string;
  loading?: "lazy" | "eager";
  fetchPriority?: "high" | "low" | "auto";
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  crossOrigin?: "anonymous" | "use-credentials" | "";
  onError?: React.ReactEventHandler<HTMLImageElement>;
  /** The frame. It is `aspect-square` already; size it with a width. */
  className?: string;
  imgClassName?: string;
  /** Told when the picture has been measured (and `null` again when it changes). */
  onFramingChange?: (framing: SquareFraming | null) => void;
  /** Draw {@link NotSquareBadge} along the foot of the frame when the picture is not square. */
  notSquareBadge?: boolean;
  children?: React.ReactNode;
}

/** A plain picture URL in the square frame. */
export function SquareImage({
  src,
  alt = "",
  srcSet,
  sizes,
  loading = "lazy",
  fetchPriority,
  referrerPolicy,
  crossOrigin,
  onError,
  className,
  imgClassName,
  onFramingChange,
  notSquareBadge = false,
  children,
}: SquareImageProps) {
  const { framing, backdropSrc, ref, onLoad } = useSquareFraming(src);

  useEffect(() => {
    onFramingChange?.(framing);
  }, [framing, onFramingChange]);

  return (
    <div
      data-square-frame={framing ?? "pending"}
      className={cn("relative aspect-square overflow-hidden", className)}
    >
      <SquareBackdrop src={backdropSrc} />
      <img
        key={src}
        ref={ref}
        src={src}
        alt={alt}
        decoding="async"
        loading={loading}
        {...(srcSet ? { srcSet } : {})}
        {...(sizes ? { sizes } : {})}
        {...(fetchPriority ? { fetchPriority } : {})}
        {...(referrerPolicy ? { referrerPolicy } : {})}
        {...(crossOrigin !== undefined ? { crossOrigin } : {})}
        onLoad={onLoad}
        onError={onError}
        className={cn("absolute inset-0 h-full w-full", squareFitClass(framing), imgClassName)}
      />
      {notSquareBadge && framing === "fit" ? (
        <NotSquareBadge className="absolute inset-x-1 bottom-1 justify-center bg-amber-100/95 text-[9.5px] text-amber-800 shadow-sm dark:bg-amber-950/90" />
      ) : null}
      {children}
    </div>
  );
}
