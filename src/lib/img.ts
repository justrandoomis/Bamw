import { avifWebpCopyPath } from "./avifCopy";
import { proxiedImageWidth } from "./upstreamImageWidth";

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
  /**
   * The frame's shape (width / height) for a picture drawn with
   * `object-fit: cover`: the edge cuts it to that shape, centred — the part
   * the frame shows — instead of sending the parts the frame hides.
   *
   * The public bucket's pictures only (`assets.banan.to`), at
   * {@link CROP_BUCKETS} widths; anywhere else it is ignored and the picture
   * comes as it always has.
   */
  crop?: number;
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

  A 240 bucket and quality 60 (2026-12-05), once the shop moved to the paid
  Images plan (past 5,000 a month it bills instead of failing). A card's art is
  113–126 CSS px on a phone, 197–221 device px on Google's 1.75x test phone,
  and was sent the 480 px copy: PageSpeed's "larger than it needs to be" on
  every card. Quality 82 → 60 takes a further third off (Mario Party
  Superstars at 240 px: 30.5 → 19.9 KB; Mario Kart 8 at 480: 74 → 49 KB) with
  no difference to the eye at the drawn size, even at twice it. A 2x–3x phone
  still asks for 480 for a card, as before.

  Production builds only (same answer on the server and in the browser, so no
  hydration mismatch); the dev server has no `/cdn-cgi`. Private folders are
  never routed through it — the edge would cache a member's file.
*/
const RESIZE_BUCKETS = [240, 480, 800, 1600];
const OWN_FILE_QUALITY = 60;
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
  return `/cdn-cgi/image/width=${width},quality=${OWN_FILE_QUALITY},format=auto,fit=scale-down,onerror=redirect${source}`;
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

/*
  A cropped picture: a frame of a fixed shape that draws its picture with
  `object-fit: cover` — the home page's bundle cards (16:10) show a square
  piece of art, so 37% of every pixel sent was hidden. Cropped at the edge
  the card gets exactly the pixels it shows: the bundle art went from
  104 KB (480×480, quality 80) to 31 KB (400×250, quality 50) with no change
  a phone can see (Google PageSpeed, banan.to home, 2026-12-05).

  Two widths serve a phone card: 400 for Google's 1.75x test phone and
  1x/1.5x screens, 640 for 2x–3x phones. A width set of its own, not
  ASSET_BUCKETS: each crop is a new transformation anyway, and 400 is the
  size the card needs on the test phone (368 px), where 480 would be cut down
  again by the browser.
*/
const CROP_BUCKETS = [400, 640, 960];

function cropBucket(width: number): number {
  return CROP_BUCKETS.find((b) => width <= b) ?? CROP_BUCKETS[CROP_BUCKETS.length - 1]!;
}

function wantsCrop(options?: CdnImageOptions): options is CdnImageOptions & { crop: number } {
  return Boolean(options?.crop && Number.isFinite(options.crop) && options.crop > 0);
}

function resizedAssetsHostImage(url: URL, options?: CdnImageOptions): string | null {
  if (url.hostname !== ASSETS_HOST) return null;
  if (!ASSET_PICTURE.test(url.pathname)) return null;
  if (url.pathname.startsWith("/cdn-cgi/")) return url.toString();
  if (!options?.width || options.width <= 0) return url.toString();
  const quality = options.quality && options.quality > 0 ? Math.min(90, options.quality) : 80;
  if (wantsCrop(options)) {
    const width = cropBucket(options.width);
    const height = Math.round(width / options.crop);
    return `https://${ASSETS_HOST}/cdn-cgi/image/width=${width},height=${height},fit=cover,quality=${quality},format=auto,onerror=redirect${url.pathname}`;
  }
  const width = assetsBucket(options.width);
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
function deliveredWidth(src: string, width: number, crop?: number): number {
  if (!(width > 0)) return width;
  if (/^https?:\/\//i.test(src)) {
    try {
      const url = new URL(src);
      if (typeof window !== "undefined" && url.host === window.location.host) {
        return canResizeOwnFile(url.pathname, { width }) ? ownFileBucket(width) : width;
      }
      if (url.hostname === ASSETS_HOST && ASSET_PICTURE.test(url.pathname)) {
        if (url.pathname.startsWith("/cdn-cgi/")) return width;
        return wantsCrop({ crop }) ? cropBucket(width) : assetsBucket(width);
      }
      return proxiedImageWidth(url, width) ?? width;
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
      if (remote) return proxiedImageWidth(new URL(remote), asked) ?? asked;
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
  options?: Pick<CdnImageOptions, "trim" | "crop" | "quality">
): string {
  if (!src) return "";
  const seen = new Set<number>();
  const candidates: string[] = [];
  for (const w of widths) {
    const delivered = deliveredWidth(src, w, options?.crop);
    if (seen.has(delivered)) continue;
    seen.add(delivered);
    // `trim` (and a crop) have to ride along: a srcSet whose candidates are
    // untrimmed would undo the crop the moment the browser picked another width.
    candidates.push(
      `${cdnImage(src, {
        width: w,
        format,
        ...(options?.trim ? { trim: true } : {}),
        ...(wantsCrop(options) ? { crop: options.crop } : {}),
        ...(options?.quality ? { quality: options.quality } : {}),
      })} ${delivered}w`,
    );
  }
  return candidates.join(", ");
}
