/**
 * Ask an image host that can resize to send the width we need.
 *
 * `/api/img` takes a `w` but cannot honour it in the Worker: its resize runs
 * through sharp, which does not load there, so a card asking for 360 px got the
 * full upstream file. Some of the hosts the catalogue points at resize on their
 * own side, for free, through the URL — Nintendo's Cloudinary hosts
 * (`assets.nintendo.com`, `assets.nintendo.eu`; checked 2026-11-30: 1080 → 600,
 * 500 → 240). Nintendo Japan's store ignores `sw`, so it is not listed.
 *
 * The width is a transformation segment after `/image/upload/` or
 * `/image/private/`. `c_limit` never enlarges and never crops; it is appended
 * AFTER the URL's own transformations, so an existing `ar_1:1,c_fill` crop still
 * decides the shape.
 *
 * Every other host is returned unchanged — the worst case is today's behaviour.
 */
const CLOUDINARY_HOSTS = new Set(["assets.nintendo.com", "assets.nintendo.eu"]);
const TRANSFORM_SEGMENT = /^[a-z]{1,4}_[^/]*$/;
const WIDTH_BUCKETS = [160, 240, 320, 400, 480, 640, 800, 1200, 1600, 2400];

/** Round up to a fixed set, so one cover is not fetched at 37 widths. */
export function bucketWidth(width: number): number {
  for (const bucket of WIDTH_BUCKETS) if (width <= bucket) return bucket;
  return WIDTH_BUCKETS[WIDTH_BUCKETS.length - 1]!;
}

/** A Cloudinary delivery URL whose transformations we can append to. */
export function resizesUpstream(url: URL): boolean {
  if (!CLOUDINARY_HOSTS.has(url.hostname.toLowerCase())) return false;
  const parts = url.pathname.split("/");
  // ["", "image", "upload"|"private", ...transforms, ...publicId]
  return parts[1] === "image" && (parts[2] === "upload" || parts[2] === "private");
}

/**
 * The same picture, asked of its own host at `width` (bucketed).
 *
 * `dpr_1.0` because some of Nintendo's URLs carry `dpr_1.5` in an earlier
 * component, and Cloudinary multiplies every later width by it: «w_320» came
 * back 480 px wide (/product/mario-kart-8-deluxe-switch gallery, 2026-12-05).
 *
 * `format` names the encoding in the URL (`f_avif` / `f_webp`) instead of
 * leaving it to the `Accept` header: the Worker's fetch is cached by URL, so a
 * URL whose answer depended on `Accept` could hand an AVIF to a browser that
 * asked for WebP. Without a format the URL's own `f_auto` decides, as before.
 *
 * `q_auto:eco`: Cloudinary's own "smaller file, same look" setting. A 240 px
 * square went from 16.5 KB (`q_auto`) to 13.1 KB, under what Google's
 * PageSpeed counts as well compressed for its size (checked 2026-12-05).
 */
export function withUpstreamWidth(url: URL, width: number, format?: "avif" | "webp"): URL {
  if (!Number.isFinite(width) || width <= 0) return url;
  if (!resizesUpstream(url)) return url;
  const w = bucketWidth(width);
  const parts = url.pathname.split("/");
  let end = 3;
  while (end < parts.length - 1 && TRANSFORM_SEGMENT.test(decodeURIComponent(parts[end]!))) end++;
  const segment = `dpr_1.0,c_limit,w_${w}${format ? `,f_${format}` : ""},q_auto:eco`;
  const next = new URL(url.toString());
  next.pathname = [...parts.slice(0, end), segment, ...parts.slice(end)].join("/");
  return next;
}

/*
  Which pictures /api/img may hand to Cloudflare's Image Transformations.

  Every distinct (picture, width, format) the edge resizes is billed, and
  /api/img accepts any public image URL — so resizing whatever it was given
  would let anyone send their own pictures through the shop's allowance. Only
  the hosts the catalogue actually draws from are resized (counted in
  /api/data on 2026-12-04: these carry all but a few dozen of its ~3,000
  picture links); any other host gets the plain fetch, exactly as before.
*/
export const EDGE_RESIZE_HOSTS: ReadonlySet<string> = new Set([
  "www.nintendo.com",
  "img-eshop.cdn.nintendo.net",
  "atum-img-lp1.cdn.nintendo.net",
  "store-jp.nintendo.com",
  "assets.nintendo.com",
  "assets.nintendo.eu",
  "assets.banan.to",
  "images.launchbox-app.com",
  "gamesdb-images.launchbox.gg",
]);

/* Few widths: the srcset widths the cards ask for (240 / 480 / 800), and 1600. */
const EDGE_WIDTHS = [240, 480, 800, 1600];

/**
 * The width to have the edge resize `url` to, or null for "fetch it as it is":
 * no width asked, a host outside {@link EDGE_RESIZE_HOSTS}, a GIF — or a
 * Cloudinary picture, which its own host already sends at the width asked
 * ({@link withUpstreamWidth}). Resizing that one again only spent one of the
 * month's 5,000 transformations per picture and width, for no smaller file.
 */
export function edgeResizeWidth(url: URL, width: number): number | null {
  if (!Number.isFinite(width) || width <= 0) return null;
  if (!EDGE_RESIZE_HOSTS.has(url.hostname.toLowerCase())) return null;
  if (resizesUpstream(url)) return null;
  if (/\.gif$/i.test(url.pathname)) return null;
  return EDGE_WIDTHS.find((w) => width <= w) ?? EDGE_WIDTHS[EDGE_WIDTHS.length - 1]!;
}

/**
 * The width of the picture `/api/img` returns for `url` asked at `width`, or
 * null when it is passed through at whatever size its host stores.
 */
export function proxiedImageWidth(url: URL, width: number): number | null {
  if (!Number.isFinite(width) || width <= 0) return null;
  if (resizesUpstream(url)) return bucketWidth(width);
  return edgeResizeWidth(url, width);
}
