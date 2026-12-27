import { createFileRoute } from "@tanstack/react-router";

import { randomId } from "@/lib/crypto.server";
import { coverTextureFetchHeaders } from "@/lib/coverTexture";
import { body, guard, json } from "@/lib/http.server";
import { fetchRemoteImage, readLimitedBody } from "@/lib/security.server";
import { requireAdmin, requireUser } from "@/lib/session.server";
import { hasObject, writeBinary } from "@/lib/storage.server";
import { consumeRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import { processImageToWebP, isWebP } from "@/lib/imageProcessor";
import { isoBrandMime, ISO_BMFF_MIMES } from "@/lib/isoMedia";

const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/tiff": "tiff",
  "image/heic": "heic",
  "image/heif": "heif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  /*
    Voice notes, as a browser's MediaRecorder hands them over: WebM/Opus from
    Chrome and Android, Ogg/Opus from Firefox, MP4/AAC from Safari. Audio has
    its own extensions so a voice note is never mistaken for a video — `.webm`
    and `.mp4` are read as video everywhere else in the app.
  */
  "audio/webm": "weba",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
};

/** Largest voice note accepted: about ten minutes of Opus, several of AAC. */
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;

/*
  Size caps, checked on what arrived, before any conversion.

  A member's photo is prepared on the phone first (`imageForUpload.ts`) and a
  clip is refused by the chat over 50 MB, so these only stop what no screen of
  the shop would send: the 20 MB matches the JSON body reader's own limit,
  which the data-URL path already met. Staff upload catalogue art and 3D
  textures, so theirs are wider.
*/
const MAX_IMAGE_BYTES = { member: 20 * 1024 * 1024, admin: 60 * 1024 * 1024 };
const MAX_VIDEO_BYTES = { member: 50 * 1024 * 1024, admin: 200 * 1024 * 1024 };

/*
  Where a member may upload: their own folders, all filed under their id (or
  under a conversation of theirs). Everything else — the product, banner,
  card, guide and page folders — is the shop's public catalogue, served with a
  year-long public cache, and a member writing there was publishing under the
  shop's name. Those are staff-only now.

  The callers, so nothing a member does is refused: chat photos, clips and
  voice notes (`chat`), proof of a delivered account (`orders`), payment
  receipts (`receipts`), top-up proof (`wallets`), review photos (`reviews`),
  the profile picture (`avatars`, or no folder at all — `uploads`), trade-in
  and used-listing photos (`uploads`).
*/
const MEMBER_UPLOAD_ROOTS = new Set([
  "uploads",
  "chat",
  "orders",
  "receipts",
  "wallets",
  "reviews",
  "avatars",
  "support",
  "documents",
]);

/** Formats with a byte signature this route can check. */
const SIGNED_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/tiff",
  "image/avif",
  "image/heic",
  "image/heif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "audio/webm",
  "audio/ogg",
  "audio/opus",
]);

function isVideo(mime: string): boolean {
  return mime.startsWith("video/");
}

const MIN_REMOTE_IMAGE_BYTES = 16;

function matchesMagic(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 4) return false;

  if (mime === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mime === "image/jpeg" || mime === "image/jpg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/gif") {
    return new TextDecoder().decode(bytes.slice(0, 6)).match(/^GIF8[79]a$/) !== null;
  }
  if (mime === "image/webp") {
    return (
      new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" &&
      new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP"
    );
  }
  if (mime === "image/bmp") {
    return bytes[0] === 0x42 && bytes[1] === 0x4d;
  }
  if (mime === "image/tiff") {
    return (
      (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
    );
  }
  /*
    AVIF, HEIC, MP4 and QuickTime are all ISO base-media files and all four
    begin `....ftyp`. Testing only for that box made every one of them look
    like whichever candidate the sniffer happened to try first — AVIF — so a
    HEIC was called an AVIF and refused, and a video picked with no MIME type
    was called an image, pushed into the WebP converter, and refused as an
    unsupported *image*. A member sending a clip from their Files app got
    «unsupported_image_format» for a video the picker had just offered them.

    The brand at bytes 8..12 is what actually distinguishes them.
  */
  if (ISO_BMFF_MIMES.has(mime)) {
    const brand = isoBrandMime(bytes);
    // HEIC and HEIF are the same container; the brand table reports both as heic.
    return mime === "image/heif" ? brand === "image/heic" : brand === mime;
  }
  // WebM/Matroska EBML header — a WebM voice note is the same container.
  if (mime === "video/webm" || mime === "audio/webm") {
    return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  }
  // Ogg pages begin "OggS"; Opus from Firefox comes in one.
  if (mime === "audio/ogg" || mime === "audio/opus") {
    return new TextDecoder().decode(bytes.slice(0, 4)) === "OggS";
  }
  return true;
}

/**
 * The type to store a file as, judged by its bytes as well as its label.
 *
 * The declared type was taken on trust: the magic-byte check only ran when the
 * browser sent no type at all. A file labelled `image/png` was stored and
 * served as one whatever it held. Now a labelled type with a known signature
 * must match it. When it does not, the bytes decide — a phone that calls a
 * PNG `image/jpeg` still gets its photo through — and when they match nothing
 * the shop accepts, the upload is refused.
 *
 * Exported for the test that pins it.
 */
export function verifiedUploadMime(bytes: Uint8Array, declared: string): string | null {
  const label = declared === "image/jpg" ? "image/jpeg" : declared;
  if (!SIGNED_MIMES.has(label)) return label;
  if (matchesMagic(bytes, label)) return label;
  // Audio is only ever re-judged as audio: a "voice note" that is really a video is not one.
  if (label.startsWith("audio/")) return null;
  const sniffed = sniffUploadMime(bytes);
  if (!sniffed) return null;
  /*
    An MP4 labelled QuickTime or the other way round is the same clip to every
    player the shop serves it to; keep the extension the phone asked for.
  */
  if (ISO_BMFF_MIMES.has(label) && label.startsWith("video/") && sniffed.startsWith("video/")) {
    return label;
  }
  return sniffed;
}

/**
 * The type of a file whose own `type` was empty.
 *
 * iOS "Files" and several Android file managers hand a file over with no MIME
 * type at all, and the caller then fell back to `image/jpeg` — so a video
 * arrived at the image converter. Videos are named here so that fallback is
 * reached only for something that really is neither.
 */
function sniffUploadMime(bytes: Uint8Array): string | undefined {
  for (const candidate of [
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "image/bmp",
    "image/tiff",
    "video/webm",
  ]) {
    if (matchesMagic(bytes, candidate)) return candidate;
  }
  return isoBrandMime(bytes);
}

import {
  fetchRemoteImageWithRetry,
  sniffImageMimeType,
  ingestRemoteImage,
} from "@/lib/mediaIngest.server";

type RemoteImage = { ok: true; bytes: Uint8Array; mime: string } | { ok: false; error: string };

async function downloadRemoteImage(sourceUrl: string): Promise<RemoteImage> {
  const result = await fetchRemoteImageWithRetry(sourceUrl, { maxAttempts: 4 });
  if (!result.ok || !result.bytes) {
    return { ok: false, error: result.error || "remote_fetch_failed" };
  }
  return { ok: true, bytes: result.bytes, mime: result.mime || "image/jpeg" };
}

/**
 * Handles fast, unbounded uploads directly to Cloudflare R2:
 * - Direct streaming & multipart upload without payload caps
 * - Automated WebP transformation with fine detail preservation
 * - 3D Texture mode with zero crop & ultra-high fidelity
 * - Content-hash deduplication
 * - Read-after-write verification
 */
export const Route = createFileRoute("/api/upload")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        guard(async () => {
          const user = await requireUser(request);
          if (!user.isAdmin) {
            const throttle = await consumeRateLimit(request, "upload", 120, 60 * 60, user.id);
            if (!throttle.allowed) return rateLimitResponse(throttle.retryAfter);
          }

          const contentType = request.headers.get("content-type") || "";

          let bytes: Uint8Array;
          let mime: string;
          let targetFolder = "uploads";
          let productId = "";
          let imageType = "image";
          let threadId = "";

          if (contentType.includes("multipart/form-data")) {
            const formData = await request.formData();
            const file = formData.get("file");
            const formFolder = formData.get("folder");
            const formProductId = formData.get("productId");
            const formImageType = formData.get("imageType");
            const formThreadId = formData.get("threadId");
            if (typeof formThreadId === "string") threadId = formThreadId.trim();

            if (typeof formFolder === "string") targetFolder = formFolder;
            if (typeof formProductId === "string")
              productId = formProductId.replace(/[^a-zA-Z0-9_-]/g, "");
            if (typeof formImageType === "string")
              imageType = formImageType.replace(/[^a-zA-Z0-9_-]/g, "");

            if (!file || !(file instanceof File)) {
              return json({ error: "missing_file" }, { status: 400 });
            }

            /* `audio/webm;codecs=opus` is `audio/webm`: parameters never pick an extension. */
            mime = (
              file.type ||
              sniffUploadMime(new Uint8Array(await file.slice(0, 32).arrayBuffer())) ||
              "image/jpeg"
            )
              .split(";")[0]!
              .trim()
              .toLowerCase();
            const buffer = await file.arrayBuffer();
            bytes = new Uint8Array(buffer);
          } else {
            const {
              dataUrl,
              sourceUrl,
              folder,
              productId: jsonProdId,
              imageType: jsonImgType,
            } = await body<{
              dataUrl?: string;
              sourceUrl?: string;
              folder?: string;
              productId?: string;
              imageType?: string;
            }>(request);

            if (folder) targetFolder = folder;
            if (jsonProdId) productId = jsonProdId.replace(/[^a-zA-Z0-9_-]/g, "");
            if (jsonImgType) imageType = jsonImgType.replace(/[^a-zA-Z0-9_-]/g, "");

            if (typeof sourceUrl === "string" && sourceUrl.trim()) {
              await requireAdmin(request);
              const isHigh =
                imageType === "3d-texture" ||
                imageType === "coverHiResImage" ||
                imageType.includes("3d") ||
                imageType === "texture" ||
                imageType === "wrap";

              const result = await ingestRemoteImage({
                sourceUrl: sourceUrl.trim(),
                productId: productId || "general",
                field: imageType || "image",
                expectedType:
                  imageType === "wrap" ? "wrap" : imageType === "gallery" ? "gallery" : "general",
                highQuality: isHigh,
              });

              if (!result.ok || !result.storedUrl) {
                return json(
                  {
                    error: result.error || "تعذر تنزيل الصورة من المصدر الخارجي",
                    httpStatus: result.httpStatus,
                    attempts: result.attempts,
                    sourceHost: result.sourceHost,
                  },
                  { status: 422 },
                );
              }

              return json({
                success: true,
                url: result.storedUrl,
                storedUrl: result.storedUrl,
                objectKey: result.storedUrl.replace("/api/files/", "files/"),
                mime: result.mime || "image/webp",
                size: result.sizeBytes || 0,
                hash: result.sha256 || "",
                status: result.status,
              });
            } else {
              const match = /^data:([\w/+.-]+);base64,(.+)$/.exec(dataUrl ?? "");
              if (!match) return json({ error: "invalid_data_url" }, { status: 400 });

              mime = match[1]!;
              const base64 = match[2]!;

              try {
                bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
              } catch {
                return json({ error: "invalid_base64" }, { status: 400 });
              }
            }
          }

          /* The bytes, not the label, decide what this file is. */
          const verifiedMime = verifiedUploadMime(bytes, mime);
          if (!verifiedMime) {
            return json(
              {
                error: "invalid_image",
                message: "محتوى الملف لا يطابق نوعه. أرسله بصيغة JPG أو PNG.",
              },
              { status: 415 },
            );
          }
          mime = verifiedMime;

          /*
            Only types the shop stores and serves. Anything else got the
            extension `.bin` and was stored with whatever content type it
            claimed. (Images are judged after conversion, below.)
          */
          if (!mime.startsWith("image/") && !MIME_EXT[mime]) {
            return json({ error: "unsupported_file_type" }, { status: 415 });
          }
          const role = user.isAdmin ? "admin" : "member";
          if (mime.startsWith("image/") && bytes.length > MAX_IMAGE_BYTES[role]) {
            return json(
              { error: "file_too_large", message: "الصورة كبيرة جداً. أرسل صورة أصغر." },
              { status: 413 },
            );
          }
          if (isVideo(mime) && bytes.length > MAX_VIDEO_BYTES[role]) {
            return json(
              { error: "file_too_large", message: "المقطع كبير جداً. أرسل مقطعاً أقصر." },
              { status: 413 },
            );
          }

          const rawFolder = targetFolder.replace(/[^a-z0-9/_-]/gi, "");
          const rootMatch =
            /^(uploads|products|cartridges|covers|banners|cards|hardware|amiibo|accessories|bundles|used|giftcards|guides|wallets|chat|avatars|orders|support|receipts|documents|reviews|categories|music|audio|assets|pages)/i.exec(
              rawFolder,
            );
          if (!rootMatch) {
            return json({ error: "invalid_upload_folder" }, { status: 400 });
          }

          const root = rootMatch[1]!.toLowerCase();
          if (!user.isAdmin && !MEMBER_UPLOAD_ROOTS.has(root)) {
            return json({ error: "forbidden_upload_folder" }, { status: 403 });
          }

          const isHighQuality =
            imageType === "3d-texture" ||
            imageType === "coverHiResImage" ||
            imageType.includes("3d") ||
            imageType === "texture";

          const shouldSmartCrop = imageType === "front";

          // Keep QR edges lossless. The original still passes type and size checks.
          const paymentQr = user.isAdmin && root === "assets" && imageType === "payment-qr";
          if (mime.startsWith("image/") && !paymentQr) {
            const converted = await processImageToWebP(bytes, mime, {
              highQuality: isHighQuality,
              preserveDimensions: true,
              smartCrop: shouldSmartCrop,
            });

            if (converted) {
              bytes = converted.bytes;
              mime = "image/webp";
            }
          }

          /* Audio only as a chat voice note, and not an hour of it. */
          if (mime.startsWith("audio/")) {
            if (root !== "chat" || !MIME_EXT[mime]) {
              return json({ error: "unsupported_audio" }, { status: 415 });
            }
            if (bytes.length > MAX_AUDIO_BYTES) {
              return json(
                { error: "audio_too_large", message: "الرسالة الصوتية طويلة جدًا" },
                { status: 413 },
              );
            }
          }

          /*
            What an admin sends into a conversation is filed under that
            conversation, where its member may read it (see /api/files). In
            the admin's own folder it reached the member as a 404.
          */
          let conversationId = "";
          if (user.isAdmin && root === "chat" && /^thr_[a-z0-9]{6,40}$/i.test(threadId)) {
            const { getThread } = await import("@/lib/db.server");
            if (!(await getThread(threadId))) {
              return json({ error: "thread_not_found" }, { status: 404 });
            }
            conversationId = threadId;
          }

          // Compute SHA-256 hash for deduplication and structured naming
          const hashBuffer = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
          const hashArray = Array.from(new Uint8Array(hashBuffer));
          const hashHex = hashArray
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("")
            .substring(0, 16);

          /*
            Never store a file the rest of the app will refuse.

            The WebP conversion is best-effort, and it fails outright for HEIC
            and HEIF — sharp has no decoder in the Worker and the jsquash
            fallback handles only JPEG, PNG and WebP. When it failed the
            original mime survived and the file was stored as `.heic`. The
            upload answered 200 with a URL, and the very next call, `POST
            /api/chat`, ran `isOwnUploadUrl` on it, which allows only formats a
            browser can actually display — and returned `400 invalid_image`.

            So the member's photo uploaded successfully and then failed to
            send, with no reason given. That is "فشل في ارسال الصورة", and it
            is every iPhone photo picked through Files rather than the camera
            roll, because iOS only transcodes HEIC on the way out of the latter.

            Refusing here says so plainly and at the step that can explain it.
            Storing it would leave an object in R2 that nothing can reference.
          */
          /*
            AVIF is on this list because every current browser renders it, the
            file server's own path rule already allows the extension, and a
            phone that hands one over has nothing else to give. HEIC and HEIF
            stay off it: nothing in this stack can decode them and nothing a
            member owns can display them.

            `isOwnUploadUrl` in lib/uploads.ts holds the matching list for what
            a member may then reference in a message. The two must agree — when
            they did not, a file uploaded 200 and the very next call refused it
            with `invalid_image`, which is the two-step failure this block was
            written about.
          */
          const SERVABLE_IMAGE = /^(png|jpg|jpeg|webp|gif|avif)$/i;
          let key: string;
          const ext = MIME_EXT[mime] || (mime === "image/webp" ? "webp" : "bin");
          if (mime.startsWith("image/") && !SERVABLE_IMAGE.test(ext)) {
            return json(
              {
                error: "unsupported_image_format",
                message:
                  "تعذر تحويل هذه الصورة. جرّب اختيارها من الاستوديو مباشرة، أو أرسلها بصيغة JPG أو PNG.",
                format: ext,
              },
              { status: 415 },
            );
          }

          const isProductCatalogFolder =
            /^(products|covers|cartridges|banners|cards|hardware|amiibo|accessories|bundles|used|giftcards|categories)$/i.test(
              root,
            );

          if (isProductCatalogFolder) {
            const targetProdId = productId || "general";
            if (imageType === "gallery" || imageType === "screenshots") {
              key = `files/products/${targetProdId}/gallery/${hashHex}.${ext}`;
            } else {
              const prefix = imageType ? `${imageType}-` : "";
              key = `files/products/${targetProdId}/${prefix}${hashHex}.${ext}`;
            }
          } else if (conversationId) {
            key = `files/chat/${conversationId}/${hashHex}.${ext}`;
          } else {
            const safeFolder = `${root}/${user.id}`;
            key = `files/${safeFolder}/${hashHex}.${ext}`;
          }

          const isPrivateFolder =
            /^(chat|uploads|wallets|orders|support|receipts|documents)\//i.test(`${root}/`);
          const cacheControl = isPrivateFolder
            ? "private, no-store"
            : "public, max-age=31536000, immutable";

          // Deduplication: if exact content hash object already exists in R2, reuse it immediately
          const alreadyExists = await hasObject(key);
          if (!alreadyExists) {
            await writeBinary(key, bytes, mime, { cacheControl });

            // Read-after-write verification
            const verified = await hasObject(key);
            if (!verified) {
              return json({ error: "upload_storage_verification_failed" }, { status: 500 });
            }
          }

          const publicUrl = `/api/files/${key.slice("files/".length)}`;

          return json({
            success: true,
            url: publicUrl,
            objectKey: key,
            mime,
            size: bytes.length,
            hash: hashHex,
            deduplicated: alreadyExists,
          });
        }),
    },
  },
});
