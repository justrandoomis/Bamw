import { createFileRoute } from "@tanstack/react-router";

import { guard } from "@/lib/http.server";
import { detectTrimCrop } from "@/lib/imageTrim.server";
import { fetchRemoteImage, readLimitedBody, safeRemoteImageUrl } from "@/lib/security.server";
import { consumeRateLimit, rateLimitResponse } from "@/lib/rate-limit.server";
import { joinShared } from "@/lib/shared-wait.server";
import { edgeResizeWidth, withUpstreamWidth } from "@/lib/upstreamImageWidth";

const MAX_BYTES = 12 * 1024 * 1024;
// SVG is deliberately excluded: it is an active document, so echoing one
// back from our own origin would be a script-execution primitive on
// banan.to for any attacker-supplied URL.
const ALLOWED = /^image\/(?:png|jpeg|webp|gif|avif)$/i;

interface CachedImageEntry {
  buffer: Uint8Array;
  mime: string;
  timestamp: number;
}

// In-memory LRU cache for ultra-fast instant delivery of game covers
const memoryCache = new Map<string, CachedImageEntry>();
const inFlightRequests = new Map<string, Promise<{ buffer: Uint8Array; mime: string } | null>>();
const MAX_CACHE_ENTRIES = 350;

function getCached(key: string): CachedImageEntry | undefined {
  const entry = memoryCache.get(key);
  if (entry) {
    // Refresh LRU order
    memoryCache.delete(key);
    memoryCache.set(key, entry);
    return entry;
  }
  return undefined;
}

function setCached(key: string, buffer: Uint8Array, mime: string) {
  if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, { buffer, mime, timestamp: Date.now() });
}

function detectMime(buffer: Uint8Array, fallbackUrl: string, headerMime?: string | null): string {
  if (headerMime && ALLOWED.test(headerMime)) {
    return headerMime;
  }

  // Sniff magic bytes
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 && // R
    buffer[1] === 0x49 && // I
    buffer[2] === 0x46 && // F
    buffer[3] === 0x46 && // F
    buffer[8] === 0x57 && // W
    buffer[9] === 0x45 && // E
    buffer[10] === 0x42 && // B
    buffer[11] === 0x50 // P
  ) {
    return "image/webp";
  }
  if (buffer.length >= 8 && buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70) {
    return "image/avif";
  }
  if (buffer.length >= 4 && buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    return "image/gif";
  }

  // Fallback to URL extension
  const clean = (fallbackUrl.split("?")[0] || "").toLowerCase();
  if (clean.endsWith(".avif")) return "image/avif";
  if (clean.endsWith(".webp")) return "image/webp";
  if (clean.endsWith(".png")) return "image/png";
  if (clean.endsWith(".gif")) return "image/gif";

  return "image/jpeg";
}

/* `cf.image` exists only in the Workers runtime; elsewhere it is ignored. */
const ON_CLOUDFLARE =
  typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";

/* A resized picture is kept at the edge, so each URL + width is transformed once. */
const EDGE_CACHE_TTL = 30 * 24 * 60 * 60;
const EDGE_QUALITY = 80;

/**
 * High-performance edge image proxy & dynamic format optimizer.
 * Handles AVIF (preferred), WebP (fallback), width constraints, and immutable caching.
 */
export const Route = createFileRoute("/api/img")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const url = new URL(request.url);
          const remote = url.searchParams.get("u") ?? "";
          const targetWidth = Math.min(2400, Math.max(0, parseInt(url.searchParams.get("w") || "0", 10)));
          const formatParam = (url.searchParams.get("format") || "").toLowerCase();
          const targetQuality = Math.min(100, Math.max(40, parseInt(url.searchParams.get("q") || "85", 10)));
          /*
            Remove the empty field around a packshot before anything else.

            Opt-in per call site rather than always-on: a full case wrap, a
            banner and a screenshot all legitimately reach their own edges, and
            trimming those would cut into the picture. Only the surfaces that
            frame a box ask for it.

            This is what repairs the covers already in production. They are
            stored with the supplier's white margin baked in, and this session
            cannot rewrite R2 or D1 — but every catalogue image is read through
            this proxy, so the very next request serves the box tight to frame.
          */
          const wantsTrim = url.searchParams.get("trim") === "1";

          const safeUrl = safeRemoteImageUrl(remote);
          if (!safeUrl) return new Response("Bad request", { status: 400 });

          const acceptHeader = request.headers.get("accept") || "";
          const prefersAvif = formatParam === "avif" || (!formatParam && acceptHeader.includes("image/avif"));
          const prefersWebp = formatParam === "webp" || (!formatParam && acceptHeader.includes("image/webp"));
          /*
            What the browser can draw is part of the key: a picture asked for
            without `format` is answered by its Accept, and the copy kept for an
            AVIF browser must not be handed to one that only reads WebP.
          */
          const encoding = prefersAvif ? "avif" : prefersWebp ? "webp" : "any";
          const cacheKey = `${safeUrl.toString()}_w${targetWidth}_f${formatParam}_q${targetQuality}_t${wantsTrim ? 1 : 0}_a${encoding}`;
          const cached = getCached(cacheKey);
          if (cached) {
            return new Response(cached.buffer as unknown as BodyInit, {
              headers: {
                "content-type": cached.mime,
                "cache-control": "public, max-age=31536000, immutable",
                "x-image-proxy": "memory-hit",
                "x-content-type-options": "nosniff",
                "content-security-policy": "default-src 'none'; sandbox",
                vary: "Accept",
              },
            });
          }

          const throttle = await consumeRateLimit(
            request,
            "image-proxy",
            5000,
            60 * 60,
            safeUrl.hostname,
          );
          if (!throttle.allowed) return rateLimitResponse(throttle.retryAfter);

          /*
            De-duplicate concurrent upstream fetches — but never trust another
            request's fetch to finish. If the visitor who started it left, the
            fetch was cancelled with their request and the shared promise can
            stay pending; every later request for that cover then hung. Joiners
            wait a bounded time and then fetch for themselves
            (see src/lib/shared-wait.server.ts).
          */
          const startFetch = (): Promise<{ buffer: Uint8Array; mime: string } | null> => {
            const holder: { promise?: Promise<{ buffer: Uint8Array; mime: string } | null> } = {};
            const own: Promise<{ buffer: Uint8Array; mime: string } | null> = (holder.promise = (async () => {
              // Hosts that resize through the URL are asked for the width
              // (and the encoding the browser reads) here — sharp, below, does
              // not load in the Worker.
              const upstream = withUpstreamWidth(
                safeUrl,
                targetWidth,
                prefersAvif ? "avif" : prefersWebp ? "webp" : undefined,
              ).toString();
              const upstreamInit = {
                headers: {
                  /*
                    Only what the browser itself reads: a host that picks the
                    encoding from Accept (Cloudinary's `f_auto`) would otherwise
                    send AVIF to a browser that asked for WebP.
                  */
                  accept: prefersAvif
                    ? "image/avif,image/webp,image/*,*/*;q=0.8"
                    : prefersWebp
                      ? "image/webp,image/*,*/*;q=0.8"
                      : "image/jpeg,image/png,image/*;q=0.8,*/*;q=0.5",
                  "User-Agent":
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                },
              };
              /*
                The resize this route promises, done by Cloudflare.

                sharp never loads in the Worker, so every cover asked for at
                240 px came back as the host's 500 px JPEG (Nintendo EU
                packshots: 40–130 KB each, a dozen on the home page). A fetch
                with `cf.image` runs the zone's Image Transformations on the
                way in — for the catalogue's own picture hosts only (see
                EDGE_RESIZE_HOSTS: anything else would be resizing strangers'
                pictures on the shop's bill). A `trim=1` request is resized
                too, untrimmed: the crop needs sharp, which never loaded here,
                so the shop has never shown it and the look does not change.
                Not for GIFs, nor for Nintendo's Cloudinary hosts, which
                already sent the width asked for (see edgeResizeWidth). A
                refusal falls straight back to the plain fetch — the worst case
                is today's answer. The resized answer is cached at the edge
                (cacheTtl), so each URL and width is transformed once.
              */
              const edgeWidth = ON_CLOUDFLARE ? edgeResizeWidth(safeUrl, targetWidth) : null;
              let res =
                edgeWidth
                  ? await fetchRemoteImage(upstream, {
                      ...upstreamInit,
                      cf: {
                        cacheEverything: true,
                        cacheTtl: EDGE_CACHE_TTL,
                        image: {
                          width: edgeWidth,
                          // Fixed, not the caller's `q`: every distinct quality
                          // would be another billed transformation.
                          quality: EDGE_QUALITY,
                          fit: "scale-down",
                          ...(prefersAvif ? { format: "avif" } : prefersWebp ? { format: "webp" } : {}),
                        },
                      },
                    } as RequestInit).catch(() => undefined)
                  : undefined;
              const resized = Boolean(
                res?.ok && ALLOWED.test(res.headers.get("content-type") || ""),
              );
              if (!resized) res = await fetchRemoteImage(upstream, upstreamInit);
              if (!res?.ok) return null;
              const rawBuffer = await readLimitedBody(res, MAX_BYTES);
              if (!rawBuffer) return null;

              let finalBuffer: Uint8Array = rawBuffer;
              let mime = detectMime(rawBuffer, safeUrl.toString(), res.headers.get("content-type"));

              // Perform fast Sharp dynamic optimization (skipped when the edge already did)
              if (!resized) try {
                const sharpModule = await import("sharp");
                const sharp = sharpModule.default || sharpModule;
                if (typeof sharp === "function" && mime !== "image/gif") {
                  let pipeline = sharp(rawBuffer, { failOnError: false } as any).rotate();

                  if (wantsTrim) {
                    // Before the resize: the crop is measured in source pixels,
                    // and cropping first also means the discarded margin is
                    // never encoded.
                    const trimmed = await detectTrimCrop(rawBuffer, sharp as any);
                    if (trimmed) pipeline = pipeline.extract(trimmed.crop);
                  }

                  if (targetWidth > 0) {
                    pipeline = pipeline.resize({ width: targetWidth, fit: "inside", withoutEnlargement: true });
                  }

                  if (prefersAvif) {
                    // Effort 2 gives 10x faster encoding than effort 4 with virtually identical file size
                    const avifBuf = await pipeline.avif({ quality: targetQuality, effort: 2 }).toBuffer();
                    finalBuffer = new Uint8Array(avifBuf);
                    mime = "image/avif";
                  } else if (prefersWebp || !formatParam) {
                    // Fast webp conversion with smart subsampling
                    const webpBuf = await pipeline.webp({ quality: targetQuality, effort: 2, smartSubsample: true }).toBuffer();
                    finalBuffer = new Uint8Array(webpBuf);
                    mime = "image/webp";
                  } else if (targetWidth > 0 || wantsTrim) {
                    // A trim with no resize and no format change still has to
                    // be encoded, or the crop is silently discarded.
                    const outBuf = await pipeline.toBuffer();
                    finalBuffer = new Uint8Array(outBuf);
                  }
                }
              } catch {
                // Silently fallback to raw upstream image
              }

              setCached(cacheKey, finalBuffer, mime);
              return { buffer: finalBuffer, mime };
            })().finally(() => {
              if (inFlightRequests.get(cacheKey) === holder.promise) inFlightRequests.delete(cacheKey);
            }));
            inFlightRequests.set(cacheKey, own);
            return own;
          };

          const existing = inFlightRequests.get(cacheKey);
          const processed = await (existing
            ? joinShared(existing, {
                label: "img-proxy",
                waitMs: 10_000,
                restart: () => {
                  if (inFlightRequests.get(cacheKey) === existing) inFlightRequests.delete(cacheKey);
                  return startFetch();
                },
              })
            : startFetch());
          if (!processed) {
            // Graceful fallback: redirect directly to upstream URL so client fetches it natively
            return Response.redirect(safeUrl.toString(), 302);
          }

          const isImmutable = url.searchParams.has("v") || url.searchParams.has("h") || safeUrl.pathname.includes("/v/");
          const cacheControl = isImmutable
            ? "public, max-age=31536000, immutable"
            : "public, max-age=2592000, stale-while-revalidate=31536000";

          return new Response(processed.buffer as unknown as BodyInit, {
            headers: {
              "content-type": processed.mime,
              "cache-control": cacheControl,
              "x-image-proxy": "edge-optimizer",
              "x-content-type-options": "nosniff",
              "content-security-policy": "default-src 'none'; sandbox",
              vary: "Accept",
            },
          });
        }),
    },
  },
});
