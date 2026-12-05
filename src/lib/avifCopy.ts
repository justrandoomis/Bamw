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
 * `scripts/avif-webp-copies.mjs` writes a WebP of each AVIF under a NEW key in
 * a folder of its own: `products/<id>/<name>.avif` →
 * `avif-webp/products/<id>/<name>.webp`. It never overwrites or deletes.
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
 * ## Why a folder of its own
 *
 * `/api/files` has an on-demand recovery for a missing picture under
 * `products/`, `covers/`, `cartridges/` or `images/`: it fetches the product's
 * remote picture and WRITES it under the missing key. A copy path inside
 * `products/` reaching a Worker that predates this file — mid-deploy, or a local
 * build whose `/cdn-cgi` is forwarded to the live site — would have the
 * product's remote banner stored as the "copy" of a different picture, for
 * good. Nothing recovers or uploads into `avif-webp/`, so that cannot happen;
 * the worst an old Worker does there is answer 404.
 */

const COPY_FOLDER = "avif-webp/";
const PREFIXES = ["/api/files/", "files/", ""] as const;
/*
  Public catalogue folders ONLY. `/api/files` answers a copy path that has no
  copy with the AVIF it stands for, so a copy path for a private folder
  (`avif-webp/chat/…`, `avif-webp/wallets/…`) would read a member's file past
  the sign-in check, which looks at the path as asked. Every AVIF the catalogue
  holds is under `products/` (2026-12-05).
*/
const PUBLIC_MEDIA = "(?:products|covers|cartridges|images)";
const AVIF_NAME = new RegExp(
  `^(${PUBLIC_MEDIA}\/(?:[a-z0-9_-]{1,160}\/)*)([a-z0-9_-]{1,96})\.avif$`,
  "i",
);
const COPY_PATH = new RegExp(
  `^avif-webp\/(${PUBLIC_MEDIA}\/(?:[a-z0-9_-]{1,160}\/)*)([a-z0-9_-]{1,96})\.webp$`,
  "i",
);
/** The same private folders `/api/files` asks a sign-in for. */
export const PRIVATE_FILE_FOLDER = /^(chat|uploads|wallets|orders|support|receipts|documents)\//i;

/**
 * Where the WebP copy of an AVIF lives, in the same form as `path`:
 * `/api/files/products/p/b.avif` → `/api/files/avif-webp/products/p/b.webp`,
 * `files/products/p/b.avif` (an R2 key) → `files/avif-webp/products/p/b.webp`,
 * `products/p/b.avif` (the file route's path) → `avif-webp/products/p/b.webp`.
 * Anything that is not an AVIF in a public catalogue folder, or is already a
 * copy, → null.
 */
export function avifWebpCopyPath(path: string): string | null {
  for (const prefix of PREFIXES) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    if (rest.startsWith(COPY_FOLDER) || rest.startsWith("/")) return null;
    const match = AVIF_NAME.exec(rest);
    if (!match) return null;
    return `${prefix}${COPY_FOLDER}${match[1]}${match[2]}.webp`;
  }
  return null;
}

/**
 * The reverse, for the file route's own path form: `avif-webp/products/p/b.webp`
 * → `products/p/b.avif`; null when `path` is not a copy path of a public
 * catalogue folder.
 */
export function avifOriginalOfCopy(path: string): string | null {
  const match = COPY_PATH.exec(path);
  if (!match) return null;
  const original = `${match[1]}${match[2]}.avif`;
  return PRIVATE_FILE_FOLDER.test(original) ? null : original;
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
