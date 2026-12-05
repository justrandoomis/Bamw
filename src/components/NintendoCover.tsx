/**
 * The single way a Nintendo cover reaches the screen.
 *
 * Two jobs, both of which used to be improvised per component:
 *
 * 1. **Ask {@link resolveNintendoImage} which picture to show** — so the same
 *    product cannot show a box cover in a listing, a screenshot in the cart and
 *    a banner in the toast.
 * 2. **Frame the artwork, not the file** — supplier feeds ship box art as a
 *    small box floating in a large white rectangle. For the box roles that
 *    margin is now removed in the image pipeline (`/api/img?trim=1`), so what
 *    arrives is already the artwork; for the remaining roles the crop rectangle
 *    from `imageTrim` is applied in CSS as before. Either way, an image the
 *    detector was not confident about is shown untouched.
 *
 * The frame is a fixed ratio per usage, so a row of covers is a row of equal
 * rectangles regardless of what the sources were. Inside it, the artwork is
 * fitted whole (`contain` semantics) — never stretched, never letterboxed by
 * margin that should have been trimmed away, never cropped through a logo.
 *
 * Includes AVIF (preferred), WebP (fallback), responsive srcSet, and GPU-safe rendering.
 */
import { useCallback, useEffect, useState } from "react";

import { SquareBackdrop } from "@/components/SquareCover";
import { useImageTrim } from "@/hooks/useImageTrim";
import { useSquareFraming } from "@/hooks/useSquareFraming";
import { resolveProductImage } from "@/lib/productImages";
import { getProductCategory } from "@/lib/productSection";
import { cdnImage, buildSrcSet } from "@/lib/img";
import { trimToImageStyle } from "@/lib/imageTrim";
import { tr } from "@/i18n";
import {
  COVER_ASPECT_RATIO,
  NINTENDO_IMAGE_PLACEHOLDER,
  resolveNintendoImage,
  SQUARE_CARD_ASPECT_RATIO,
  usageWantsTrim,
  type NintendoImageUsage,
} from "@/lib/nintendoImages";

export interface NintendoCoverProps {
  product: Record<string, unknown> | null | undefined;
  usage?: NintendoImageUsage;
  /**
   * Frame ratio (width / height). Defaults to the retail cover ratio, or 1 for
   * `square-card`. Pass `null` to let the frame be sized entirely by its parent.
   */
  ratio?: number | null;
  /**
   * `contain` fits the whole artwork inside the frame (the default, and correct
   * for a cover). `cover` fills the frame and lets the artwork's long edge
   * overflow — only for windows that are a different shape by design, such as
   * the cartridge label.
   */
  fit?: "contain" | "cover";
  alt?: string;
  className?: string;
  /** Applied to the `<img>` itself; use for hover transforms. */
  imgClassName?: string;
  loading?: "lazy" | "eager";
  fetchPriority?: "high" | "low" | "auto";
  onClick?: (() => void) | undefined;
  /**
   * How wide the frame is drawn, for the srcset (`sizes`). Defaults to a
   * generous guess per usage; a surface that knows its own width says so, or
   * a phone downloads a picture sized for a frame larger than the one it has.
   */
  sizes?: string;
  /**
   * The frame is square (by `ratio={1}` or by a square parent) and holds a game
   * picture: a square picture fills it, any other shape is shown whole over a
   * blurred copy of itself — whatever `fit` says. Measured from the decoded
   * file; see `src/lib/squareCover.ts`.
   */
  squareFrame?: boolean;
  /**
   * The frame's shape (width / height), for a frame that crops (`fit="cover"`)
   * a picture of another shape: the public bucket's pictures are then cut to
   * it at the edge, at 400 / 640 px, so the hidden part is never sent. See
   * `crop` in `@/lib/img`.
   */
  crop?: number;
  /** Edge quality for that cropped picture (the public bucket's default is 80). */
  quality?: number;
}

/**
 * Which resolver owns this product's picture.
 *
 * A gift card is not a Nintendo box, and `productImages.ts` says so in its
 * first line: hardware, accessories, amiibo, gift cards, used items and
 * bundles are served from there, not from the box-art roles. Every tile in the
 * shop renders through this component, though, and this component asked
 * `resolveNintendoImage` for all of them — so a gift card on the home page was
 * resolved as `front-box`, which is `cartridgeImage` and does not contain
 * `coverImage` at all.
 *
 * That is why the owner could not change a card's picture. The Card Artwork
 * control writes `coverImage` and `mainImage`; the tile read `cartridgeImage`,
 * which no gift-card control writes. On the live catalogue every card's
 * `cartridgeImage` held a *previous* upload of the same artwork — a
 * `giftcard-main-…` file with a different hash from the current one — so the
 * picture looked right and never moved, however many times it was replaced.
 *
 * Scoped to gift cards deliberately. Measured against the live catalogue: this
 * changes seven of the eight cards, which is the point, and one hardware
 * product, which is not — so hardware, amiibo, accessories, used stock and
 * bundles keep the resolver they have until somebody reports a problem with
 * them. A banner is left alone either way: a card's region banner is a
 * different picture from its artwork, and the roles that carry it are the ones
 * that already work.
 */
const ARTWORK_USAGES: ReadonlySet<string> = new Set([
  "square-card",
  "front-box",
  "front-cover",
  "detail-cover",
  "listing-card",
  "bundle-card",
  "cart",
  "toast",
]);

function resolveCoverFor(
  product: Record<string, unknown> | null | undefined,
  usage: NintendoImageUsage,
): ReturnType<typeof resolveNintendoImage> {
  if (product && typeof product === "object" && ARTWORK_USAGES.has(usage)) {
    if (getProductCategory(product) === "gift_card") {
      const context = usage === "detail-cover" ? "hero" : "listing";
      const resolved = resolveProductImage(product, context);
      return {
        url: resolved.url,
        isPlaceholder: resolved.isPlaceholder,
        fallbackUrls: resolved.fallbackUrls,
      } as ReturnType<typeof resolveNintendoImage>;
    }
  }
  return resolveNintendoImage(product, usage);
}

/**
 * Resolves the artwork plus its crop box, measuring the file only when nothing
 * already knows the answer.
 */
export function useNintendoCover(
  product: Record<string, unknown> | null | undefined,
  usage: NintendoImageUsage,
  activeRawUrlOverride?: string,
  edge?: { crop?: number; quality?: number },
) {
  const resolved = resolveCoverFor(product, usage);
  const rawUrl = activeRawUrlOverride || resolved.url;
  const targetWidth = edge?.crop
    ? 640
    : usage === "square-card"
      ? 360
      : usage === "front-box" ||
          usage === "listing-card" ||
          usage === "bundle-card" ||
          usage === "cart" ||
          usage === "toast"
        ? 480
        : 800;
  /*
    Box roles are trimmed by the image pipeline, so what arrives here is already
    the artwork with no surrounding field — see `usageWantsTrim`. That is why
    the CSS crop below is skipped for them: applying it on top of a trimmed
    image would crop a second time, into the artwork.

    The measurement is still run for the roles that are *not* trimmed server
    side, so nothing that relied on it loses its crop.
  */
  const serverTrimmed = usageWantsTrim(usage);
  const proxied = cdnImage(rawUrl, {
    width: targetWidth,
    ...(serverTrimmed ? { trim: true } : {}),
    ...(edge?.crop ? { crop: edge.crop } : {}),
    ...(edge?.quality ? { quality: edge.quality } : {}),
  });
  const { trim, naturalAspect } = useImageTrim(
    proxied,
    serverTrimmed ? undefined : resolved.trim,
    !resolved.isPlaceholder && !serverTrimmed,
  );
  return { resolved, src: proxied, rawUrl, trim, naturalAspect, serverTrimmed };
}

export function NintendoCover({
  product,
  usage = "front-cover",
  ratio,
  fit = "contain",
  alt = "",
  className = "",
  imgClassName = "",
  loading = "lazy",
  fetchPriority,
  onClick,
  sizes,
  squareFrame = false,
  crop,
  quality,
}: NintendoCoverProps) {
  const resolved = resolveCoverFor(product, usage);
  const candidateUrls = [resolved.url, ...(resolved.fallbackUrls || [])].filter(
    (u) => Boolean(u) && u !== NINTENDO_IMAGE_PLACEHOLDER,
  );

  const [candidateIndex, setCandidateIndex] = useState(0);
  const activeRawUrl = candidateUrls[candidateIndex] || resolved.url;

  const { src, rawUrl, trim, naturalAspect, serverTrimmed } = useNintendoCover(
    product,
    usage,
    activeRawUrl,
    crop ? { crop, ...(quality ? { quality } : {}) } : undefined,
  );

  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadedAspect, setLoadedAspect] = useState<number | null>(null);

  useEffect(() => {
    setCandidateIndex(0);
    setFailed(false);
    setLoaded(false);
    setLoadedAspect(null);
  }, [resolved.url, product]);

  /*
    Keyed by the picture actually being drawn, so a fallback URL after a 404 is
    measured afresh. Called unconditionally (hooks), used only for a square
    frame.
  */
  const square = useSquareFraming(squareFrame ? `${rawUrl}#${candidateIndex}` : "");
  const measureSquare = square.ref;

  const onLoad = useCallback(
    (event: React.SyntheticEvent<HTMLImageElement>) => {
      setLoaded(true);
      const img = event.currentTarget;
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        setLoadedAspect(img.naturalWidth / img.naturalHeight);
      }
      if (squareFrame) measureSquare(img);
    },
    [squareFrame, measureSquare],
  );

  const onError = useCallback(() => {
    if (candidateIndex < candidateUrls.length - 1) {
      setCandidateIndex((prev) => prev + 1);
      setLoaded(false);
    } else {
      setFailed(true);
    }
  }, [candidateIndex, candidateUrls.length]);

  const frameRatio =
    ratio === null
      ? null
      : (ratio ?? (usage === "square-card" ? SQUARE_CARD_ASPECT_RATIO : COVER_ASPECT_RATIO));

  const showPlaceholder = resolved.isPlaceholder || failed || candidateUrls.length === 0;
  const finalSrc = showPlaceholder ? NINTENDO_IMAGE_PLACEHOLDER : src;

  /*
    The square frame owns the fit: `cover` for a square picture, `contain` (the
    answer until it is measured, and identical for a square one) for any other
    shape, over its own blur. Not applied on top of a CSS trim crop, which
    positions the picture itself.
  */
  const squareMode = squareFrame && !showPlaceholder && !trim;

  const sourceAspect = naturalAspect ?? loadedAspect;
  const artworkAspect =
    trim && sourceAspect ? (sourceAspect * trim.width) / trim.height : sourceAspect;

  const windowStyle: React.CSSProperties = (() => {
    if (squareMode || !artworkAspect || !frameRatio || showPlaceholder) {
      return { width: "100%", height: "100%" };
    }
    const artworkIsWider = artworkAspect >= frameRatio;
    const fillWidth = fit === "cover" ? !artworkIsWider : artworkIsWider;
    return fillWidth
      ? { width: "100%", aspectRatio: String(artworkAspect) }
      : { height: "100%", aspectRatio: String(artworkAspect) };
  })();

  const srcSetOptions =
    serverTrimmed || crop
      ? {
          ...(serverTrimmed ? { trim: true } : {}),
          ...(crop ? { crop, ...(quality ? { quality } : {}) } : {}),
        }
      : undefined;
  // A cropped frame has widths of its own (see CROP_BUCKETS in `@/lib/img`).
  const srcSetWidths = crop ? [400, 640] : [240, 480, 800];
  const avifSrcSet =
    !showPlaceholder && rawUrl ? buildSrcSet(rawUrl, "avif", srcSetWidths, srcSetOptions) : "";
  const webpSrcSet =
    !showPlaceholder && rawUrl ? buildSrcSet(rawUrl, "webp", srcSetWidths, srcSetOptions) : "";
  const sizesAttr =
    sizes ??
    (usage === "square-card"
      ? "(max-width: 640px) 180px, 320px"
      : "(max-width: 640px) 240px, (max-width: 1024px) 480px, 800px");

  const imgStyle: React.CSSProperties =
    !showPlaceholder && trim
      ? trimToImageStyle(trim)
      : {
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: showPlaceholder
            ? "cover"
            : squareMode
              ? square.framing === "fill"
                ? "cover"
                : "contain"
              : fit,
        };

  return (
    <div
      /*
        `@container` so the caption below can ask how big THIS frame is. The
        same component draws a 40px avatar and a full-width hero, and a
        sentence in the 40px one would be a smear of clipped glyphs.
      */
      className={`@container relative flex items-center justify-center overflow-hidden bg-muted/20 ${className}`}
      style={frameRatio ? { aspectRatio: String(frameRatio) } : undefined}
      {...(squareMode ? { "data-square-frame": square.framing ?? "pending" } : {})}
      {...(onClick ? { onClick } : {})}
    >
      {/*
        «لم يتم إضافة الصورة بعد» — said, not implied.

        Nine hundred and ninety-seven products in the catalogue have no
        artwork, and until now each one showed the same dark "artwork pending"
        SVG with nothing to explain it: a shopper read it as a broken shop, and
        the owner asked for the words instead of a blank square.

        It keys off `showPlaceholder`, which is the same flag that decided to
        draw the placeholder at all — so a product whose image URL exists but
        404s gets the explanation too, rather than a silent grey box. Baking
        the text into the shared SVG would not work: that file is 360×500 and
        square surfaces centre-crop it, which would cut the sentence in half.
      */}
      {showPlaceholder && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 hidden bg-black/55 px-1.5 py-1 text-center text-[10px] font-bold leading-tight text-white/90 @[6rem]:block"
        >
          {tr("لم يتم إضافة الصورة بعد")}
        </span>
      )}
      {squareMode ? <SquareBackdrop src={square.backdropSrc} /> : null}
      <div className="relative overflow-hidden" style={windowStyle}>
        {!showPlaceholder && (avifSrcSet || webpSrcSet) ? (
          <picture className="contents">
            {avifSrcSet && <source type="image/avif" srcSet={avifSrcSet} sizes={sizesAttr} />}
            {webpSrcSet && <source type="image/webp" srcSet={webpSrcSet} sizes={sizesAttr} />}
            <img
              key={`${rawUrl}-${candidateIndex}`}
              src={finalSrc}
              alt={alt}
              loading={loading}
              decoding="async"
              {...(fetchPriority ? { fetchPriority } : {})}
              ref={squareMode ? measureSquare : undefined}
              onError={onError}
              onLoad={onLoad}
              className={`${imgClassName} ${loaded ? "opacity-100" : "opacity-90 transition-opacity duration-200"}`}
              style={imgStyle}
            />
          </picture>
        ) : (
          <img
            key={`${rawUrl}-${candidateIndex}`}
            src={finalSrc}
            alt={alt}
            loading={loading}
            decoding="async"
            {...(fetchPriority ? { fetchPriority } : {})}
            ref={squareMode ? measureSquare : undefined}
            onError={onError}
            onLoad={onLoad}
            className={`${imgClassName} ${loaded ? "opacity-100" : "opacity-90 transition-opacity duration-200"}`}
            style={imgStyle}
          />
        )}
      </div>
    </div>
  );
}

export default NintendoCover;
