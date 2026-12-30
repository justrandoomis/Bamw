import { useState } from "react";
import type { GameVideo } from "@/hub/types";
import { cdnImage } from "@/lib/img";
import { youtubeThumbnail } from "@/lib/hub";
import { useHub } from "./hubContext";
import { videoSource } from "./videoSource";

/** Keep editor posters. Try HD only for the large player, with a reliable fallback. */
export function VideoPoster({ video, compact = false }: { video: GameVideo; compact?: boolean }) {
  const { game } = useHub();
  const [attempt, setAttempt] = useState(0);
  const source = videoSource(video);
  const standard = source.type === "youtube" ? youtubeThumbnail(source.id) : undefined;
  const poster = video.thumbnailUrl ?? standard;
  const hd =
    !compact && standard && poster === standard
      ? standard.replace("hqdefault.jpg", "maxresdefault.jpg")
      : undefined;
  const fallback = game.images?.[0]?.url ?? game.keyArtUrl ?? game.detailCoverUrl;
  const candidates = [...new Set([hd, poster, fallback].filter(Boolean))];
  const url = candidates[attempt];
  if (!url) return null;

  return (
    <img
      key={url}
      src={cdnImage(url, { width: compact ? 320 : 1280, quality: compact ? 78 : 90 })}
      alt=""
      loading="lazy"
      decoding="async"
      fetchPriority="low"
      className="absolute inset-0 size-full object-cover"
      onError={() => setAttempt(attempt + 1)}
      onLoad={({ currentTarget }) => {
        // Some unavailable YouTube sizes return a 120px placeholder with HTTP 200.
        if (url === hd && currentTarget.naturalWidth < 480) setAttempt(attempt + 1);
      }}
    />
  );
}
