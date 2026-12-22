/**
 * A bundle's picture: all of its games, drawn live from their own covers.
 *
 * There is no picture file to make, store or forget to renew — change the
 * games and the picture has changed. Where each game sits comes from
 * `bundleArtLayout`; this draws the tiles.
 *
 * A cover is never cut through its title: it fills its tile only when the two
 * are nearly the same shape, and is otherwise shown whole over a blurred copy
 * of itself, as the square cards do (see SquareCover). A game with no picture,
 * or one that fails to load, keeps its tile and says its name.
 *
 * The pictures are the very files the game cards ask for (same widths, same
 * options), so a bundle adds no new resized copies to the month's count.
 */
import { useMemo, useCallback, useState, type CSSProperties } from "react";
import { Gamepad2 } from "lucide-react";

import type { BundleArtGame } from "@/lib/bundleArt";
import {
  BUNDLE_ART_ASPECT,
  bundleArtLayout,
  fillsTile,
  type BundleArtShape,
  type BundleArtTile,
} from "@/lib/bundleArtLayout";
import { buildSrcSet, cdnImage } from "@/lib/img";
import { cn } from "@/lib/utils";

/**
 * How wide the frame is drawn: CSS lengths, each with the media condition it
 * holds under, the last with none — `[["(min-width: 640px)", "242px"], ["210px"]]`.
 * Every tile's `sizes` is worked out from it.
 */
export type FrameWidths = ([media: string, width: string] | [width: string])[];

export interface BundleArtProps {
  games: BundleArtGame[];
  /** The frame's shape; the component keeps it, so nothing moves when pictures land. */
  shape?: BundleArtShape;
  widths: FrameWidths;
  /** What a screen reader hears. Leave out where the games are named beside it. */
  label?: string;
  /** The page's main picture: loaded at once, its largest tile ahead of everything else. */
  hero?: boolean;
  /** The line between tiles, in px. */
  gap?: number;
  className?: string;
  /** On the tiles together, for a hover that moves the picture as one. */
  tilesClassName?: string;
}

/** Fades the two edges of a fitted picture that stop short of its tile. */
function fadeInto(ratio: number): CSSProperties {
  const band = (1 - Math.min(ratio, 1 / ratio)) / 2;
  const [from, to] = [percent(band), percent(band + 0.04)];
  const [back, end] = [percent(0.96 - band), percent(1 - band)];
  const maskImage = `linear-gradient(${ratio > 1 ? "to bottom" : "to right"}, transparent ${from}, #000 ${to}, #000 ${back}, transparent ${end})`;
  return { maskImage, WebkitMaskImage: maskImage };
}

const percent = (fraction: number) => `${Number((fraction * 100).toFixed(4))}%`;

export function BundleArt({
  games,
  shape = "wide",
  widths,
  label,
  hero = false,
  gap = 2,
  className,
  tilesClassName,
}: BundleArtProps) {
  const tiles = useMemo(() => bundleArtLayout(games.length, shape), [games.length, shape]);
  const aspect = BUNDLE_ART_ASPECT[shape];
  const largest = tiles.reduce((best, t, i) => (t.w > tiles[best]!.w + 1e-6 ? i : best), 0);

  return (
    <div
      data-bundle-art={games.length}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={cn("relative w-full overflow-hidden bg-card", className)}
      style={{ aspectRatio: String(aspect) }}
    >
      {/* Half a line beyond the frame on every side, so lines fall only between tiles. */}
      <div className={cn("absolute", tilesClassName)} style={{ inset: -gap / 2 }}>
        {games.map((game, index) => (
          <Tile
            key={`${game.id}:${game.pictures[0] ?? ""}`}
            game={game}
            tile={tiles[index]!}
            frameAspect={aspect}
            widths={widths}
            gap={gap}
            eager={hero}
            first={hero && index === largest}
          />
        ))}
      </div>
    </div>
  );
}

function Tile({
  game,
  tile,
  frameAspect,
  widths,
  gap,
  eager,
  first,
}: {
  game: BundleArtGame;
  tile: BundleArtTile;
  frameAspect: number;
  widths: FrameWidths;
  gap: number;
  eager: boolean;
  first: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const [seen, setSeen] = useState<{ aspect: number; src: string } | null>(null);
  const tileAspect = (tile.w * frameAspect) / tile.h;
  const picture = game.pictures[Math.floor(attempt / 2)];
  const raw = attempt % 2 === 1;

  /*
    Square until measured, which Nintendo's card pictures are. Only a picture
    that needs its backdrop, or turns out to be another shape, draws twice.
  */
  const measure = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img?.complete || !(img.naturalWidth > 0)) return;
      const aspect = img.naturalWidth / img.naturalHeight;
      if (Math.abs(aspect - 1) < 0.03 && fillsTile(1, tileAspect)) return;
      const src = img.currentSrc || img.src;
      setSeen((prev) => (prev?.src === src && prev.aspect === aspect ? prev : { aspect, src }));
    },
    [tileAspect],
  );

  const fills = fillsTile(seen?.aspect ?? 1, tileAspect);
  const style: CSSProperties = {
    insetInlineStart: percent(tile.x),
    top: percent(tile.y),
    width: percent(tile.w),
    height: percent(tile.h),
    padding: gap / 2,
  };

  /*
    The copy behind is stretched to the tile, so the colours at the picture's
    edges run on to the tile's, and the picture's own edge is faded into them:
    the art reads as one piece rather than a photo on a blurred band.
  */
  const fade = !fills && seen ? fadeInto(seen.aspect / tileAspect) : undefined;

  /* A filled tile draws the picture at its longer side, a fitted one at its shorter. */
  const side = (fills ? Math.max : Math.min)(tile.w, tile.h / frameAspect);
  const sizes = widths
    .map((entry) => {
      const [media, width] = entry.length === 2 ? entry : [null, entry[0]];
      const drawn = `calc(${width} * ${Number(side.toFixed(3))})`;
      return media ? `${media} ${drawn}` : drawn;
    })
    .join(", ");
  const inline = picture?.startsWith("data:");
  const sources = picture && !inline && !raw ? (["avif", "webp"] as const) : [];

  return (
    <div className="absolute" style={style} data-bundle-tile={game.id}>
      <div className="@container relative h-full w-full overflow-hidden bg-muted">
        {picture ? (
          <>
            {!fills && seen ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 scale-110 bg-[length:100%_100%] blur-[5cqi]"
                style={{ backgroundImage: `url(${JSON.stringify(seen.src)})` }}
              />
            ) : null}
            <picture key={attempt}>
              {sources.map((format) => (
                <source
                  key={format}
                  type={`image/${format}`}
                  srcSet={buildSrcSet(picture, format, [240, 480, 800], { trim: true })}
                  sizes={sizes}
                />
              ))}
              <img
                ref={measure}
                src={raw ? picture : cdnImage(picture, { width: 360, trim: true })}
                alt=""
                decoding="async"
                loading={eager ? "eager" : "lazy"}
                {...(first ? { fetchPriority: "high" as const } : {})}
                onLoad={(event) => measure(event.currentTarget)}
                onError={() => {
                  setSeen(null);
                  setAttempt(
                    attempt +
                      (!raw && (inline || cdnImage(picture, { width: 360, trim: true }) === picture)
                        ? 2
                        : 1),
                  );
                }}
                className={cn(
                  "absolute inset-0 h-full w-full",
                  fills ? "object-cover" : "object-contain",
                )}
                style={fade}
              />
            </picture>
          </>
        ) : (
          <NameTile name={game.name} />
        )}
      </div>
    </div>
  );
}

/** A game with no picture: its name, as large as its tile allows. */
function NameTile({ name }: { name: string }) {
  return (
    <span
      data-bundle-name=""
      className="absolute inset-0 flex flex-col items-center justify-center gap-[4cqi] bg-[color-mix(in_oklab,var(--brand-red)_9%,var(--card))] p-[6cqi] text-center text-foreground"
    >
      <Gamepad2
        className="h-[22cqi] w-[22cqi] shrink-0 text-[var(--brand-red)]"
        aria-hidden="true"
      />
      <span
        dir="auto"
        className="line-clamp-3 hidden max-w-full text-[clamp(7px,11cqi,20px)] font-black leading-[1.15] [overflow-wrap:anywhere] @[2.5rem]:block"
      >
        {name}
      </span>
    </span>
  );
}

export default BundleArt;
