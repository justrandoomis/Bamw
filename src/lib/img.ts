import { avifWebpCopyPath } from "./avifCopy";
import { edgeResizeWidth } from "./upstreamImageWidth";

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

  Widths are bucketed to a few sizes: every distinct (picture, options) pair is
  one "unique transformation", and the account's free allowance is 5,000 a
  month for ~1,300 stored product pictures.

  The smallest bucket is 480, not 400: cards offer a 240/480/800 srcset, and a
  phone card (~180 CSS px at 1.75x) picks the 480 candidate — which the 400
  bucket rounded UP to 800, so every card on a phone downloaded an 800 px
  picture (150–200 KB) to draw 315 px of it. Still three buckets.

  A 320 bucket below it (2026-12-05): a card's art is a third of a phone's
  width, about 140 CSS px, so Lighthouse's 1.75x phone needs ~245 px and was
  sent 480 (26–54 KB) where 320 is 15–26 KB. A 3x phone still needs ~420 px and
  still gets 480. The card's sizes stopped asking for 800 the same day, so in a
  steady month the squares use the 320 and 480 copies instead of the 480 and
  800 ones: the bucket count rises, the transformations a month do not.

  Production builds only (same answer on the server and in the browser, so no
  hydration mismatch); the dev server has no `/cdn-cgi`. Private folders are
  never routed through it — the edge would cache a member's file.
*/
const RESIZE_BUCKETS = [320, 480, 800, 1600];
const PRIVATE_FILES = /^\/api\/files\/(chat|uploads|wallets|orders|support|receipts|documents)\//i;

/** The width bucket a requested width lands in, for our own files. */
function ownFileBucket(width: number): number {
  return RESIZE_BUCKETS.find((b) => width <= b) ?? RESIZE_BUCKETS[RESIZE_BUCKETS.length - 1]!;
}

function canResizeOwnFile(path: string, options?: CdnImageOptions): boolean {
  if (!import.meta.env.PROD) return false;
  if (!options?.width || options.width <= 0) return false;
  if (!path.startsWith("/api/files/") || PRIVATE_FILES.test(path)) return false;
  return /\.(png|jpe?g|webp|avif)$/i.test(path.split("?")[0]!);
}

function resizedOwnFile(path: string, options?: CdnImageOptions): string | null {
  if (!canResizeOwnFile(path, options)) return null;
  const width = ownFileBucket(options!.width!);
  const clean = path.split("?")[0]!;
  /*
    The resizer cannot read AVIF (error 9520), so it is handed the AVIF's WebP
    copy instead. `/api/files` answers that path with the AVIF itself until the
    copy is written, so the worst case is today's picture — see avifCopy.ts.
  */
  const source = avifWebpCopyPath(clean) ?? clean;
  return `/cdn-cgi/image/width=${width},quality=82,format=auto,fit=scale-down,onerror=redirect${source}`;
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

function assetsBucket(width: number): number {
  return ASSET_BUCKETS.find((b) => width <= b) ?? ASSET_BUCKETS[ASSET_BUCKETS.length - 1]!;
}

function resizedAssetsHostImage(url: URL, options?: CdnImageOptions): string | null {
  if (url.hostname !== ASSETS_HOST) return null;
  if (!ASSET_PICTURE.test(url.pathname)) return null;
  if (url.pathname.startsWith("/cdn-cgi/")) return url.toString();
  if (!options?.width || options.width <= 0) return url.toString();
  const width = assetsBucket(options.width);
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
 * The width, in pixels, of the picture `cdnImage(src, { width })` actually
 * delivers — or `width` itself when nothing resizes it to a known size.
 *
 * Every resizer behind `cdnImage` rounds the request up to a bucket: our own
 * files to {@link RESIZE_BUCKETS}, the public bucket's host to
 * {@link ASSET_BUCKETS}, and `/api/img` to its edge widths for the hosts it
 * resizes. A srcset that labels a candidate by the width it ASKED for rather
 * than the one it GETS misleads the browser's choice.
 */
function deliveredWidth(src: string, width: number): number {
  if (!(width > 0)) return width;
  if (/^https?:\/\//i.test(src)) {
    try {
      const url = new URL(src);
      if (typeof window !== "undefined" && url.host === window.location.host) {
        return canResizeOwnFile(url.pathname, { width }) ? ownFileBucket(width) : width;
      }
      if (url.hostname === ASSETS_HOST && ASSET_PICTURE.test(url.pathname)) {
        return url.pathname.startsWith("/cdn-cgi/") ? width : assetsBucket(width);
      }
      return edgeResizeWidth(url, width) ?? width;
    } catch {
      return width;
    }
  }
  if (canResizeOwnFile(src, { width })) return ownFileBucket(width);
  /* An already-proxied remote picture: `/api/img?u=<remote>` (see SmartImage callers). */
  if (src.startsWith("/api/img?")) {
    try {
      const query = new URLSearchParams(src.slice("/api/img?".length));
      const remote = query.get("u");
      /*
        A width already in the URL wins: `cdnImage` appends another `w`, and
        the route reads the first one.
      */
      const fixed = Number(query.get("w") || 0);
      const asked = fixed > 0 ? fixed : width;
      if (remote) return edgeResizeWidth(new URL(remote), asked) ?? asked;
    } catch {
      return width;
    }
  }
  return width;
}

/**
 * Build responsive srcSet for `<picture>` `<source>` elements.
 *
 * Each candidate is labelled with the width of the picture it really returns
 * (see {@link deliveredWidth}), and candidates that return the same width are
 * listed once, smallest request first.
 *
 * The labels used to be the requested widths. Two things went wrong with that:
 *
 * - A gallery tile asked for 320/640/960/1280. `/api/img` resizes to
 *   240/480/800/1600, so «960w» was really a 1280 px, 108 KB screenshot and
 *   «640w» an 800 px, 43 KB one. A phone needing ~720 px took the «960w» one
 *   (/product/mario-kart-8-deluxe-switch, 2026-12-05: 1280×720 drawn 322×181).
 * - Our own files list «240w» for a picture that is 480 px wide, so the
 *   browser could never tell the 240 and 480 candidates apart.
 *
 * The URLs are unchanged — only the labels — so this adds no new
 * transformation to the month's count.
 */
export function buildSrcSet(
  src: string | undefined | null,
  format: "avif" | "webp",
  widths: number[] = [240, 480, 800],
  options?: Pick<CdnImageOptions, "trim">
): string {
  if (!src) return "";
  const seen = new Set<number>();
  const candidates: string[] = [];
  for (const w of widths) {
    const delivered = deliveredWidth(src, w);
    if (seen.has(delivered)) continue;
    seen.add(delivered);
    // `trim` has to ride along: a srcSet whose candidates are untrimmed would
    // undo the crop the moment the browser picked a different width.
    candidates.push(
      `${cdnImage(src, { width: w, format, ...(options?.trim ? { trim: true } : {}) })} ${delivered}w`,
    );
  }
  return candidates.join(", ");
}
