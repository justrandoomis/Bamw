import { useEffect, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { useReducedMotion } from "@/hooks/useReducedMotion";

import { useSlideshowPaused } from "@/hooks/useSlideshowPaused";
import { usePageSettled } from "@/hooks/usePageSettled";
import { cdnImage } from "@/lib/img";

/*
  Full-bleed and under a 40% tint: a phone needs ~800 px of it, not the stored
  original (230 KB JPEG for one Nintendo banner, the category page's largest
  paint). Wider screens get the 1600 px copy.
*/
const BANNER_SIZES = "100vw";
const bannerSrcSet = (url: string) =>
  `${cdnImage(url, { width: 800 })} 800w, ${cdnImage(url, { width: 1600 })} 1600w`;

/**
 * The rotating artwork behind a category header.
 *
 * It is its own component for one reason: it ticks. Living inside the category
 * page, its `currentBannerIndex` was page state, so every flip re-rendered the
 * whole route — including the grid of 1,714 product cards — four times every
 * ten seconds, whether or not the member was scrolling at the time. Moving the
 * state down here means a flip re-renders one image.
 *
 * Two more faults went with it:
 *
 * - Every banner URL in the category was preloaded at once, thousands of
 *   `new Image()` requests fired in one pass, and each `onload` wrote to a
 *   `loadedBannerIndices` map that NOTHING in the render ever read. So the
 *   page paid a full re-render per image for a value it did not use. The map
 *   is gone; the pool is bounded upstream, and only the next picture is
 *   fetched ahead.
 * - The image carried `decoding="sync"`, which tells the browser to decode a
 *   full-width photograph on the main thread before it will paint anything
 *   else. That is the stutter the owner saw "when the banner flips".
 */
export interface CategoryBannerSlideshowProps {
  banners: string[];
  /** ms between flips. */
  interval?: number;
  /**
   * The first picture is the page's largest paint and is in the server's
   * HTML: ask for it ahead of everything else. Later flips are not.
   */
  priority?: boolean;
}

export function CategoryBannerSlideshow({
  banners,
  interval = 2500,
  priority = false,
}: CategoryBannerSlideshowProps) {
  const [index, setIndex] = useState(0);

  const frame = useRef<HTMLDivElement>(null);
  const paused = useSlideshowPaused(frame);
  const reduceMotion = useReducedMotion();

  /*
    The first picture holds until the page has settled (usePageSettled): no
    flip and no download of the next picture while the page is still
    arriving — the next one competed with the first screen's pictures, and a
    full-width slide every 2.5 s kept the first screen changing.
  */
  const settled = usePageSettled();

  // A new pool (new category) starts again at its first picture.
  const poolRef = useRef(banners);
  if (poolRef.current !== banners) {
    poolRef.current = banners;
    if (index !== 0) setIndex(0);
  }

  /*
    Fetch ONLY the picture that comes next, and only when it is next. The
    browser caches it, so by the time the flip happens it is already decoded
    and the swap costs nothing.
  */
  useEffect(() => {
    if (banners.length <= 1 || !settled || reduceMotion || paused) return;
    const next = banners[(index + 1) % banners.length];
    if (!next) return;
    const img = new Image();
    img.decoding = "async";
    // The same candidates as the slide itself, so the browser picks the same file.
    img.sizes = BANNER_SIZES;
    img.srcset = bannerSrcSet(next);
    img.src = cdnImage(next, { width: 800 });
  }, [banners, index, settled, reduceMotion, paused]);

  useEffect(() => {
    if (banners.length <= 1 || !settled || reduceMotion || paused) return;
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % banners.length);
    }, interval);
    return () => clearInterval(timer);
  }, [banners, interval, reduceMotion, settled, paused]);

  if (banners.length === 0) {
    return (
      <div ref={frame} className="absolute inset-0 opacity-10 pointer-events-none">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-white/20 to-transparent" />
      </div>
    );
  }

  const current = banners[index] || banners[0] || "";

  return (
    <div ref={frame} className="relative w-full h-full">
      <AnimatePresence initial={false}>
        <m.img
          key={index}
          src={cdnImage(current, { width: 800 })}
          srcSet={bannerSrcSet(current)}
          sizes={BANNER_SIZES}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover"
          /*
            The preference gates the SLIDE as well as the timer. Freezing the
            interval and still translating a full-bleed photograph across the
            screen for the one flip that does happen is half a fix — and it is
            the half the member actually sees.
          */
          initial={reduceMotion ? { opacity: 0 } : { x: "-100%" }}
          animate={reduceMotion ? { opacity: 1 } : { x: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { x: "100%" }}
          transition={reduceMotion ? { duration: 0.2 } : { duration: 0.8, ease: "easeInOut" }}
          loading="eager"
          {...(priority && index === 0 ? { fetchPriority: "high" as const } : {})}
          decoding="async"
          draggable={false}
        />
      </AnimatePresence>
      {/* Clean dark tint for text contrast only, without bottom blur gradient */}
      <div className="absolute inset-0 bg-black/40 z-10 pointer-events-none" />
    </div>
  );
}

export default CategoryBannerSlideshow;
