// Only an opaque navigation key crosses into history.state. A fresh tab, a
// shared URL or a reload can never resolve it to the in-memory crop.
declare module "@tanstack/react-router" {
  interface HistoryState {
    coverVisit?: string;
  }
}

export type PhotoResult = { ids: string[]; thumbnail: HTMLCanvasElement };
let active: { key: string; result: PhotoResult } | undefined;
export function rememberPhoto(result: PhotoResult) {
  // getRandomValues is available even on a phone previewing a LAN dev server.
  const key = crypto.getRandomValues(new Uint32Array(4)).join("-");
  forgetPhoto();
  active = { key, result };
  return key;
}
export function readPhoto(key?: string) {
  return active && active.key === key ? active.result : undefined;
}
export function forgetPhoto() {
  if (active) active.result.thumbnail.width = 0;
  active = undefined;
}
