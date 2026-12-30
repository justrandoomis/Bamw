import type { GameVideo } from "@/hub/types";

/** The catalogue normalizes playable YouTube links to the embed URL. */
export function videoSource(video: GameVideo) {
  const url = video.embedUrl;
  const id = /^https:\/\/www\.youtube\.com\/embed\/([\w-]+)$/.exec(url)?.[1];
  if (id) {
    return { type: "youtube" as const, id, url: "https://www.youtube.com/watch?v=" + id };
  }
  const safe = /^(?:https?:\/\/|\/(?!\/))/i.test(url) ? url : undefined;
  if (safe && /\.(?:mp4|m4v|webm)(?:[?#]|$)/i.test(safe)) {
    return { type: "file" as const, url: safe };
  }
  return { type: "link" as const, url: safe };
}
