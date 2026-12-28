// Enforce limits before asking a native decoder to allocate an image surface.
export const PHOTO_LIMITS = {
  bytes: 16 * 1024 * 1024,
  pixels: 32_000_000,
  edge: 10000,
  preview: 1600,
};
const bad = (): never => {
  throw new Error("image");
};

export function photoSize(bytes: Uint8Array, type: string) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (pos: number) => String.fromCharCode(...bytes.subarray(pos, pos + 4));
  function check(width: number, height: number, accepted: string[]) {
    if (type && !accepted.includes(type.toLowerCase())) return bad();
    if (!(
      width >= 32 &&
      height >= 32 &&
      width * height <= PHOTO_LIMITS.pixels &&
      Math.max(width, height) <= PHOTO_LIMITS.edge
    ))
      return bad();
    return { width, height };
  }
  if (
    v.getUint32(0) === 0x89504e47 &&
    v.getUint32(4) === 0x0d0a1a0a &&
    v.getUint32(8) === 13 &&
    tag(12) === "IHDR"
  ) {
    return check(v.getUint32(16), v.getUint32(20), ["image/png"]);
  }
  if (v.getUint16(0) === 0xffd8) {
    let p = 2;
    while (p < bytes.length && bytes[p++] === 255) {
      while (bytes[p] === 255) p++;
      const marker = bytes[p++];
      const size = v.getUint16(p);
      if (size < 2 || marker === 218 || marker === 217) return bad();
      if ([192, 193, 194].includes(marker) && size >= 8)
        return check(v.getUint16(p + 5), v.getUint16(p + 3), ["image/jpeg", "image/jpg"]);
      p += size;
    }
  }
  if (tag(0) === "RIFF" && tag(8) === "WEBP") {
    const webp = ["image/webp"];
    if (tag(12) === "VP8X" && !(bytes[20] & 2))
      return check(
        (v.getUint32(23, true) & 0xffffff) + 1,
        (v.getUint32(26, true) & 0xffffff) + 1,
        webp,
      );
    if (tag(12) === "VP8 " && v.getUint16(23) === 0x9d01 && bytes[25] === 42)
      return check(v.getUint16(26, true) & 16383, v.getUint16(28, true) & 16383, webp);
    if (tag(12) === "VP8L" && bytes[20] === 47) {
      const bits = v.getUint32(21, true);
      return check(1 + (bits & 16383), 1 + ((bits >>> 14) & 16383), webp);
    }
  }
  // Still HEIF/AVIF. Inspect all image spatial extents, including tiled images.
  if (tag(4) === "ftyp" && ["avif", "heic", "heix", "mif1"].includes(tag(8))) {
    let largest: { width: number; height: number } | undefined;
    function boxes(start: number, end: number, depth: number) {
      if (depth > 4) return bad();
      for (let p = start; p + 8 <= end;) {
        const size = v.getUint32(p),
          name = tag(p + 4);
        if (size < 8 || p + size > end) return bad();
        if (name === "ispe" && size >= 20) {
          const width = v.getUint32(p + 12),
            height = v.getUint32(p + 16);
          const dimensions = check(
            width,
            height,
            tag(8) === "avif" ? ["image/avif"] : ["image/heif", "image/heic"],
          );
          if (!largest || width * height > largest.width * largest.height) largest = dimensions;
        }
        if (["meta", "iprp", "ipco"].includes(name))
          boxes(p + (name === "meta" ? 12 : 8), p + size, depth + 1);
        p += size;
      }
    }
    boxes(0, bytes.length, 0);
    if (largest) return largest;
  }
  return bad();
}

export function previewCanvas(source: CanvasImageSource, width: number, height: number) {
  const factor = Math.min(1, PHOTO_LIMITS.preview / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * factor);
  canvas.height = Math.round(height * factor);
  const ctx = canvas.getContext("2d");
  if (!ctx) return bad();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function decodePhoto(file: File, signal: AbortSignal) {
  if (file.size > PHOTO_LIMITS.bytes || !file.size) return bad();
  const { width, height } = photoSize(new Uint8Array(await file.arrayBuffer()), file.type);
  signal.throwIfAborted();
  if (typeof createImageBitmap === "function") {
    const factor = Math.min(1, PHOTO_LIMITS.preview / Math.max(width, height));
    // Supply only one side so EXIF quarter turns cannot distort the aspect ratio.
    const bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
      ...(factor < 1
        ? { resizeWidth: Math.round(width * factor), resizeQuality: "high" as const }
        : {}),
    }).catch(() => null);
    if (bitmap) {
      try {
        signal.throwIfAborted();
        return previewCanvas(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    }
  }
  signal.throwIfAborted();
  const url = URL.createObjectURL(file);
  const img = new Image();
  const cancel = () => {
    img.removeAttribute("src");
    URL.revokeObjectURL(url);
  };
  try {
    signal.addEventListener("abort", cancel, { once: true });
    img.src = url;
    await img.decode();
    signal.throwIfAborted();
    return previewCanvas(img, img.naturalWidth, img.naturalHeight);
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}
