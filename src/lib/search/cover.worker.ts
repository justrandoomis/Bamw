import { matchCovers, type CoverIndex } from "./cover";
type Job = { index: CoverIndex; bitmap?: ImageBitmap; pixels?: ImageData };
self.onmessage = ({ data }: { data: Job }) => {
  try {
    let pixels = data.pixels;
    if (data.bitmap) {
      const { width, height } = data.bitmap;
      const context = new OffscreenCanvas(width, height).getContext("2d");
      if (!context) throw new Error();
      context.drawImage(data.bitmap, 0, 0);
      pixels = context.getImageData(0, 0, width, height);
    }
    if (!pixels) throw new Error();
    self.postMessage(matchCovers(data.index, pixels.data, pixels.width, pixels.height));
  } catch {
    self.postMessage(null);
  } finally {
    data.bitmap?.close();
  }
};
