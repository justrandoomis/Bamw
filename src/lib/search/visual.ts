import { COVER_MAX_BYTES, validateCoverIndex, type CoverIndex } from "./cover";
let cached: CoverIndex | undefined;

// Always check visibility with the server, including on a warm tab. An outage
// must never cause the last catalogue to be used as a fallback.
export async function getCoverIndex(signal: AbortSignal) {
  const previous = cached;
  const response = await fetch("/api/search-covers", {
    cache: "no-store",
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: previous ? { "If-None-Match": '"' + previous.version + '"' } : {},
  });
  if (previous && response.status === 304) return previous;
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > COVER_MAX_BYTES
  ) {
    await response.body?.cancel();
    throw new Error("index");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    raw = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > COVER_MAX_BYTES) {
      await reader.cancel();
      throw new Error("index");
    }
    raw += decoder.decode(value, { stream: true });
  }
  signal.throwIfAborted();
  const index = validateCoverIndex(JSON.parse(raw + decoder.decode()));
  cached = index;
  return index;
}

export async function compareCrop(
  index: CoverIndex,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
) {
  const bitmap =
    typeof OffscreenCanvas !== "undefined" && typeof createImageBitmap === "function"
      ? await createImageBitmap(canvas).catch(() => undefined)
      : undefined;
  let worker: Worker | undefined;
  try {
    signal.throwIfAborted();
    const task = new Worker(new URL("./cover.worker.ts", import.meta.url), { type: "module" });
    worker = task;
    return await new Promise<string[]>((resolve, reject) => {
      const fail = () => reject(new Error("match"));
      signal.addEventListener("abort", fail, { once: true });
      function sendPixels() {
        const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height);
        if (!pixels) return fail();
        task.postMessage({ index, pixels }, [pixels.data.buffer]);
      }
      let retry = !!bitmap;
      task.onmessage = ({ data }) => {
        if (Array.isArray(data)) resolve(data);
        else if (retry) {
          retry = false;
          sendPixels();
        } else fail();
      };
      task.onerror = fail;
      if (bitmap) task.postMessage({ index, bitmap }, [bitmap]);
      else sendPixels();
    });
  } finally {
    worker?.terminate();
    bitmap?.close();
  }
}
