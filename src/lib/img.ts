export interface CdnImageOptions {
  width?: number;
  format?: "avif" | "webp" | "auto";
  quality?: number;
  /**
   * Strip the empty field around a packshot before encoding.
   *
   * For surfaces that frame a **box** — the Front Box Cover and the card roles
   * built on it. Supplier feeds ship those as a small box adrift in a large
   * white rectangle, and that margin is in the file, so `object-fit: contain`
   * faithfully reproduces the problem.
   *
   * Deliberately opt-in. A case wrap, a banner and a screenshot reach their own
   * edges by design, and trimming one would cut into the picture. The server
   * refuses any crop it is not confident about, so the worst case is the image
   * exactly as it is today.
   */
  trim?: boolean;
}

/*
  Our own stored pictures, resized by Cloudflare at the edge.

  `/api/files` reads `w` but cannot resize in the Worker, so a card asking for
  360 px received the stored original — 194 KB on average, 2.7 MB at worst
  (measured 2026-11-30). Image Transformations is enabled on the banan.to zone
  (same day), and `/cdn-cgi/image/<options>/<path>` fetches the original from
  this origin, resizes it, picks AVIF/WebP from the browser's Accept, and keeps
  the result at the edge.

  Widths are bucketed to three sizes: every distinct (picture, options) pair is
  one "unique transformation", and the account's free allowance is 5,000 a
  month for ~1,300 stored product pictures.

  The smallest bucket is 480, not 400: cards offer a 240/480/800 srcset, and a
  phone card (~180 CSS px at 1.75x) picks the 480 candidate — which the 400
  bucket rounded UP to 800, so every card on a phone downloaded an 800 px
  picture (150–200 KB) to draw 315 px of it. Still three buckets.

  Production builds only (same answer on the server and in the browser, so no
  hydration mismatch); the dev server has no `/cdn-cgi`. Private folders are
  never routed through it — the edge would cache a member's file.
*/
const RESIZE_BUCKETS = [480, 800, 1600];
const PRIVATE_FILES = /^\/api\/files\/(chat|uploads|wallets|orders|support|receipts|documents)\//i;

function resizedOwnFile(path: string, options?: CdnImageOptions): string | null {
  if (!import.meta.env.PROD) return null;
  if (!options?.width || options.width <= 0) return null;
  if (!path.startsWith("/api/files/") || PRIVATE_FILES.test(path)) return null;
  if (!/\.(png|jpe?g|webp|avif)$/i.test(path.split("?")[0]!)) return null;
  const width = RESIZE_BUCKETS.find((b) => options.width! <= b) ?? RESIZE_BUCKETS[RESIZE_BUCKETS.length - 1]!;
  return `/cdn-cgi/image/width=${width},quality=82,format=auto,fit=scale-down,onerror=redirect${path.split("?")[0]}`;
}

/*
  Pictures in the shop's public bucket, resized by Cloudflare on their own host.

  `assets.banan.to` is the R2 bucket's domain on the banan.to zone, so
  `/cdn-cgi/image/` works there directly. These used to go through `/api/img`,
  whose resize runs on sharp — which does not load in the Worker — so every one
  came back as the stored original: the bundle and banner art under
  `Images/Pages/` is 3–4 MB of PNG/JPEG apiece, drawn ~240 px wide (Google
  PageSpeed, banan.to home, 2026-12-04: 13 MB of avoidable image bytes).
  `format=auto` picks AVIF/WebP from the browser's Accept, so the AVIF and WebP
  `<source>`s of a srcset share one URL per width and one cached copy.

  No `trim` here: the Worker never managed to apply it (same sharp), so the
  pictures the shop shows today are untrimmed, and the look stays as it is.

  Widths are bucketed, as for /api/files: each distinct URL is one billed
  "unique transformation".

  `onerror=redirect` on both: on the Images free plan, past 5,000 unique
  transformations a month new ones fail (error 9422); the redirect serves the
  original picture instead of a broken one. Same-host sources only, which
  both of these are.
*/
const ASSETS_HOST = "assets.banan.to";
const ASSET_BUCKETS = [240, 480, 800, 1600];
const ASSET_PICTURE = /\.(png|jpe?g|webp|avif|gif)$/i;

function resizedAssetsHostImage(url: URL, options?: CdnImageOptions): string | null {
  if (url.hostname !== ASSETS_HOST) return null;
  if (!ASSET_PICTURE.test(url.pathname)) return null;
  if (url.pathname.startsWith("/cdn-cgi/")) return url.toString();
  if (!options?.width || options.width <= 0) return url.toString();
  const width =
    ASSET_BUCKETS.find((b) => options.width! <= b) ?? ASSET_BUCKETS[ASSET_BUCKETS.length - 1]!;
  const quality = options.quality && options.quality > 0 ? Math.min(90, options.quality) : 80;
  return `https://${ASSETS_HOST}/cdn-cgi/image/width=${width},quality=${quality},format=auto,fit=scale-down,onerror=redirect${url.pathname}`;
}

/**
 * Route remote and catalog images through the Cloudflare edge proxy (`/api/img`)
 * with smart AVIF / WebP transformation, width constraints, and edge caching.
 */
export function cdnImage(src?: string | null, options?: CdnImageOptions): string {
  if (!src) return "";
  if (src.startsWith("data:") || src.startsWith("blob:")) return src;

  const params = new URLSearchParams();

  if (options?.width && options.width > 0) {
    params.set("w", String(options.width));
  }
  if (options?.format && options.format !== "auto") {
    params.set("format", options.format);
  }
  if (options?.quality && options.quality > 0) {
    params.set("q", String(options.quality));
  }
  if (options?.trim) {
    params.set("trim", "1");
  }

  const queryString = params.toString() ? `&${params.toString()}` : "";

  if (/^https?:\/\//i.test(src)) {
    try {
      const url = new URL(src);
      if (typeof window !== "undefined" && url.host === window.location.host) {
        const resized = resizedOwnFile(url.pathname, options);
        if (resized) return resized;
        return queryString ? `${url.pathname}?${params.toString()}` : src;
      }
      const ownAsset = resizedAssetsHostImage(url, options);
      if (ownAsset) return ownAsset;
      return `/api/img?u=${encodeURIComponent(src)}${queryString}`;
    } catch {
      return src;
    }
  }

  const resized = resizedOwnFile(src, options);
  if (resized) return resized;

  // Local images (e.g. /img/... or /uploads/...)
  if (queryString && src.startsWith("/")) {
    const sep = src.includes("?") ? "&" : "?";
    return `${src}${sep}${params.toString()}`;
  }

  return src;
}

/**
 * Build responsive srcSet for `<picture>` `<source>` elements.
 * Generates width descriptors (e.g., 240w, 480w, 800w, 1200w).
 */
export function buildSrcSet(
  src: string | undefined | null,
  format: "avif" | "webp",
  widths: number[] = [240, 480, 800],
  options?: Pick<CdnImageOptions, "trim">
): string {
  if (!src) return "";
  return widths
    // `trim` has to ride along: a srcSet whose candidates are untrimmed would
    // undo the crop the moment the browser picked a different width.
    .map((w) => `${cdnImage(src, { width: w, format, ...(options?.trim ? { trim: true } : {}) })} ${w}w`)
    .join(", ");
}
