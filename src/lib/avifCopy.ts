/**
 * The resizable copy of a stored AVIF picture.
 *
 * ## Why
 *
 * Cloudflare's image resizer does not read AVIF. Asked for
 * `/cdn-cgi/image/width=800,…/api/files/products/…/banner-0-<hash>.avif` it
 * answers 415 «ERROR 9520: Original image has unsupported format», and with
 * `onerror=redirect` the phone quietly downloads the stored original instead —
 * a 1920×931, 179 KB picture for the category page's header (PageSpeed,
 * 2026-12-05). 232 of the catalogue's pictures are AVIF (counted in /api/data
 * the same day), almost all banners that the importer fetched from Nintendo's
 * Cloudinary host with `Accept: image/avif`.
 *
 * ## The copy, and why the page can always point at it
 *
 * `scripts/avif-webp-copies.mjs` writes a WebP of each AVIF beside it, under a
 * NEW key: `<name>.avif` → `<name>-avif.webp`. It never overwrites or deletes.
 *
 * The page asks the resizer for the copy's path, never for the AVIF. Whether
 * the copy exists yet is decided by `/api/files`, not by the page:
 *
 *   - copy written: the resizer reads a WebP and serves a resized picture;
 *   - copy not written (yet, or ever): `/api/files` answers the copy's path
 *     with the AVIF's own bytes, the resizer refuses them as it does today, and
 *     `onerror=redirect` sends the browser to that same path — which serves the
 *     AVIF. Exactly today's picture, so never a broken one.
 *
 * No product field records that a copy exists, so there is nothing to keep in
 * step and nothing a failed run can leave half-true.
 *
 * Stored names end in a 16-hex-digit content hash (`/api/upload`,
 * `mediaIngest.server.ts`), so no existing file ends in `-avif.webp`: «v» and
 * «i» are not hex digits. The suffix is unambiguous.
 */

const AVIF_NAME = /^(.*\/)?([a-z0-9_-]{1,91})\.avif$/i;
const COPY_NAME = /^(.*\/)?([a-z0-9_-]{1,91})-avif\.webp$/i;

/** `…/banner-0-<hash>.avif` → `…/banner-0-<hash>-avif.webp`; anything else → null. */
export function avifWebpCopyPath(path: string): string | null {
  const match = AVIF_NAME.exec(path);
  if (!match) return null;
  return `${match[1] ?? ""}${match[2]}-avif.webp`;
}

/** The reverse: the AVIF a copy path stands for, or null when `path` is not a copy path. */
export function avifOriginalOfCopy(path: string): string | null {
  const match = COPY_NAME.exec(path);
  if (!match) return null;
  return `${match[1] ?? ""}${match[2]}.avif`;
}

/**
 * `Accept` for a download the shop will STORE, not show: everything but AVIF.
 *
 * The importer used to ask for `image/avif` first, so Nintendo's Cloudinary
 * host (`f_auto`) answered every banner with an AVIF, the Worker had no AVIF
 * decoder to turn it into WebP, and the AVIF was stored as it came — a picture
 * the edge resizer can never shrink. Without `image/avif` in the list the same
 * URL answers with WebP, which the importer keeps and the resizer reads.
 *
 * Only for bytes that end up in R2. `/api/img`, which hands its answer straight
 * to a browser, keeps asking for AVIF.
 */
export const STORED_IMAGE_ACCEPT = "image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5";
