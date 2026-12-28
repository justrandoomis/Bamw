import { expect, it, vi, afterEach } from "vitest";
import sharp from "sharp";
import { decodePhoto, PHOTO_LIMITS, photoSize } from "./photo";
import { getCoverIndex } from "./visual";
import { rememberPhoto, readPhoto, forgetPhoto } from "./photoSession";
import { COVER_MAX_BYTES } from "./cover";

afterEach(() => vi.unstubAllGlobals());
it.each(["jpeg", "png", "webp", "avif"] as const)(
  "reads %s dimensions before decoding",
  async (format) => {
    const file = await sharp({
      create: { width: 231, height: 321, channels: 3, background: "#234" },
    })
      .toFormat(format)
      .toBuffer();
    expect(photoSize(file, "image/" + format)).toEqual({ width: 231, height: 321 });
    expect(() => photoSize(file, "image/svg+xml")).toThrow();
    expect(() => photoSize(file.subarray(0, 11), "")).toThrow();
  },
);
it("rejects forged, oversized and decompression-heavy images before passing them to the browser", async () => {
  const file = await sharp({ create: { width: 128, height: 128, channels: 3, background: "#234" } })
    .png()
    .toBuffer();
  file.writeUInt32BE(9000, 16);
  file.writeUInt32BE(9000, 20);
  expect(() => photoSize(file, "image/png")).toThrow();
  expect(() => photoSize(new Uint8Array(60), "image/webp")).toThrow();
  const decode = vi.fn();
  vi.stubGlobal("createImageBitmap", decode);
  await expect(
    decodePhoto({ size: PHOTO_LIMITS.bytes + 1 } as File, new AbortController().signal),
  ).rejects.toThrow();
  expect(decode).not.toHaveBeenCalled();
});
it("keeps one temporary visit on browsers without randomUUID and releases its thumbnail", () => {
  vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
  const makePhoto = () => ({ ids: ["p1"], thumbnail: { width: 28 } as HTMLCanvasElement });
  const photo = makePhoto();
  const first = rememberPhoto(photo);
  expect(readPhoto(first)).toBe(photo);
  expect(readPhoto()).toBeUndefined();
  const next = rememberPhoto(makePhoto());
  expect(readPhoto(first)).toBeUndefined();
  expect(photo.thumbnail.width).toBe(0);
  forgetPhoto();
  expect(readPhoto(next)).toBeUndefined();
});
it("never uses a cached public index on error, invalid schema or overflow", async () => {
  const index = { version: "f".repeat(64), algorithm: 1, entries: [["a", 0, "a".repeat(80)]] };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(index))
    .mockResolvedValueOnce(new Response(null, { status: 304 }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ...index, entries: [] }))
    .mockResolvedValueOnce(
      new Response("x", { headers: { "Content-Length": String(COVER_MAX_BYTES + 1) } }),
    )
    .mockResolvedValueOnce(new Response(new Uint8Array(COVER_MAX_BYTES + 1)));
  vi.stubGlobal("fetch", fetch);
  const load = () => getCoverIndex(new AbortController().signal);
  const first = await load();
  expect(await load()).toBe(first);
  expect(fetch.mock.calls[1][1].headers["If-None-Match"]).toBe('"' + index.version + '"');
  for (let i = 0; i < 4; i++) await expect(load()).rejects.toThrow();
});
