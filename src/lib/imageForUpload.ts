/**
 * Make a photo from a phone small enough to actually arrive.
 *
 * ## Why
 *
 * A member proving a wallet top-up photographs a receipt, and a current phone
 * hands the page an 8–15 MB, 48-megapixel JPEG — or an HEIC. The wallet modal
 * then base64-encoded the whole thing into a JSON body, which inflates it by a
 * third, and the server's body reader refuses anything over 20 MB. So a
 * perfectly ordinary receipt photo failed with "فشل رفع الصورة، يرجى المحاولة
 * مرة أخرى", and trying again did the same thing for the same reason.
 *
 * None of that size is worth anything. A receipt is read, not enlarged.
 *
 * ## What it does
 *
 * Decodes the picture with the browser's own decoder, draws it down to at most
 * {@link MAX_DIMENSION} on its long side, and re-encodes it. A 48 MP photo
 * becomes a few hundred kilobytes, which uploads in a second on a phone
 * connection instead of timing out on one.
 *
 * Re-encoding is also what makes an iPhone photo work at all. HEIC has no
 * decoder in the Worker — sharp is unavailable there and the WebAssembly
 * fallback handles only JPEG, PNG and WebP — but Safari, which is where HEIC
 * comes from, decodes it natively. Doing it here means the file that leaves
 * the device is already a format everything downstream can read.
 *
 * ## What it never does
 *
 * Fail. Every path returns a `File`: if the browser cannot decode the picture,
 * if canvas is unavailable, if the encode produces nothing or produces
 * something larger than the original, the original file is returned unchanged
 * and the server decides. A helper meant to stop uploads failing must not
 * become a new reason they fail.
 */

/** Long side, in pixels. Generous for a receipt; unremarkable for a screen. */
const MAX_DIMENSION = 2000;

/** Below this, re-encoding costs more than it saves. */
const SKIP_BELOW_BYTES = 400 * 1024;

/** Encoder quality. High enough that a printed serial number stays readable. */
const QUALITY = 0.85;

/** Formats a browser can hand back, best first. */
const OUTPUT_TYPES = ["image/webp", "image/jpeg"] as const;

/** A format the whole pipeline can already read, so there is nothing to gain. */
function isAlreadyFine(file: File): boolean {
  return file.size <= SKIP_BELOW_BYTES && /^image\/(jpeg|png|webp|gif)$/i.test(file.type || "");
}

async function decode(
  file: File,
): Promise<{ width: number; height: number; source: CanvasImageSource } | null> {
  /*
    `createImageBitmap` is the fast path and, on Safari, the one that decodes
    HEIC. The `<img>` fallback is for browsers that lack it or refuse a
    particular file.
  */
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { width: bitmap.width, height: bitmap.height, source: bitmap };
    } catch {
      /* Fall through to the element decoder. */
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode_failed"));
      el.src = url;
    });
    return { width: image.naturalWidth, height: image.naturalHeight, source: image };
  } catch {
    return null;
  } finally {
    /*
      Revoked after decoding either way. An object URL held for the life of the
      page is a copy of the photo kept in memory for no reason.
    */
    URL.revokeObjectURL(url);
  }
}

function encode(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), type, QUALITY);
    } catch {
      resolve(null);
    }
  });
}

/**
 * The same picture, small enough to upload — or the original, unchanged.
 */
/**
 * Names that say "picture" when the browser would not.
 *
 * iOS «Files» and several Android file managers hand a file over with an empty
 * `type`. That file used to be returned untouched — so the one conversion in
 * the whole system, the browser's own, was skipped for exactly the HEICs that
 * most need it, and the server refused them a minute later after the entire
 * photo had been uploaded.
 */
const IMAGE_NAME = /\.(hei[cf]|avif|jpe?g|png|webp|bmp|tiff?)$/i;

/** Formats the rest of the shop can store and a browser can display. */
const SERVABLE_TYPE = /^image\/(jpeg|png|webp|gif|avif)$/i;

function looksLikeImage(file: File): boolean {
  const type = (file.type || "").toLowerCase();
  if (type.startsWith("video/")) return false;
  if (type.startsWith("image/")) return true;
  return type === "" && IMAGE_NAME.test(file.name || "");
}

/**
 * The same picture, prepared, and whether it can actually be sent.
 *
 * `prepareImageForUpload` promises never to fail, which is right for it and
 * wrong for the chat: a photo it hands back unchanged may be an HEIC, and the
 * member then waits out a full upload to be told in English that it was not
 * supported. This runs the same pipeline and says which happened, so the chat
 * can refuse in Arabic before a byte leaves the phone.
 *
 * A video is not this function's business and is returned as servable —
 * nothing here decodes one, and the upload path stores it untouched.
 */
export async function prepareServableImage(file: File): Promise<{ file: File; servable: boolean }> {
  if (!file) return { file, servable: false };
  if ((file.type || "").toLowerCase().startsWith("video/")) return { file, servable: true };
  const prepared = await prepareImageForUpload(file);
  return { file: prepared, servable: SERVABLE_TYPE.test(prepared.type || "") };
}

export async function prepareImageForUpload(file: File): Promise<File> {
  try {
    if (!file || !looksLikeImage(file)) return file;
    /* An animation loses its animation on a canvas, so it is left alone. */
    if (/^image\/gif$/i.test(file.type)) return file;
    if (isAlreadyFine(file)) return file;
    if (typeof document === "undefined") return file;

    const decoded = await decode(file);
    if (!decoded || !decoded.width || !decoded.height) return file;

    const scale = Math.min(1, MAX_DIMENSION / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(decoded.source, 0, 0, width, height);

    for (const type of OUTPUT_TYPES) {
      const blob = await encode(canvas, type);
      /*
        `toBlob` falls back to PNG when it does not support the type asked for,
        and a PNG of a photograph is usually bigger than the JPEG it came from.
        Checking the type it actually produced, and the size, is what stops
        this making things worse.
      */
      if (!blob || blob.type !== type) continue;
      if (blob.size >= file.size && scale === 1) continue;

      const base = (file.name || "upload").replace(/\.[^./\\]+$/, "");
      const extension = type === "image/webp" ? "webp" : "jpg";
      return new File([blob], `${base}.${extension}`, { type, lastModified: Date.now() });
    }

    return file;
  } catch {
    /* The server is a better judge than a broken canvas. */
    return file;
  }
}

/** A picture the edge resizer cannot read, by type or, with no type, by name. */
const UNRESIZABLE_TYPE = /^image\/(avif|hei[cf])$/i;
const UNRESIZABLE_NAME = /\.(avif|hei[cf])$/i;

/** Long side for a catalogue picture: a full-width banner is 1920 px. */
const CATALOGUE_MAX_DIMENSION = 2560;
const CATALOGUE_QUALITY = 0.92;

/**
 * A product picture the shop's edge resizer can shrink — or the file unchanged.
 *
 * Cloudflare's resizer refuses AVIF («ERROR 9520: unsupported format»), and the
 * Worker has no AVIF decoder to convert one, so an admin who picked an `.avif`
 * stored a picture every phone then downloaded at full size: 232 of them in the
 * catalogue on 2026-12-05. The browser decodes AVIF (and Safari HEIC), so the
 * conversion happens here, to WebP, before the upload.
 *
 * Unlike {@link prepareImageForUpload} this keeps the WebP even when it is
 * larger than the AVIF: the AVIF is the bigger download in practice, because
 * nobody can resize it. Everything else — JPEG, PNG, WebP, GIF — is returned
 * untouched, so the server's own conversion decides as it always has. Never
 * fails: when the browser cannot decode or encode, the original goes up.
 */
export async function prepareCatalogueImage(file: File): Promise<File> {
  try {
    if (!file) return file;
    const type = (file.type || "").toLowerCase();
    const unresizable =
      UNRESIZABLE_TYPE.test(type) || (type === "" && UNRESIZABLE_NAME.test(file.name || ""));
    if (!unresizable || typeof document === "undefined") return file;

    const decoded = await decode(file);
    if (!decoded || !decoded.width || !decoded.height) return file;

    const scale = Math.min(1, CATALOGUE_MAX_DIMENSION / Math.max(decoded.width, decoded.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(decoded.width * scale));
    canvas.height = Math.max(1, Math.round(decoded.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);

    for (const out of OUTPUT_TYPES) {
      const blob = await new Promise<Blob | null>((resolve) => {
        try {
          canvas.toBlob((b) => resolve(b), out, CATALOGUE_QUALITY);
        } catch {
          resolve(null);
        }
      });
      if (!blob || blob.type !== out || blob.size === 0) continue;
      const base = (file.name || "upload").replace(/\.[^./\\]+$/, "");
      const extension = out === "image/webp" ? "webp" : "jpg";
      return new File([blob], `${base}.${extension}`, { type: out, lastModified: Date.now() });
    }
    return file;
  } catch {
    return file;
  }
}
