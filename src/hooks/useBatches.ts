import { useEffect, useMemo, useRef, useState } from "react";

/**
 * The cards are already in memory. Reveal a batch a few cards before the
 * edge so a quick swipe never has to wait for a spinner or a timer.
 */
export function useBatches<T>(
  items: T[],
  size = 8,
  axis: "horizontal" | "vertical" = "horizontal",
) {
  const [count, setCount] = useState(size);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const hasMore = count < items.length;

  useEffect(() => {
    setCount(size);
  }, [items.length, size]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    // A viewport rootMargin cannot expand the clip of a nested scroller.
    // Use its own scrollport, with equal lead distance in LTR and RTL.
    const horizontal = axis === "horizontal";
    const root = horizontal ? el.parentElement : null;
    const ahead = horizontal ? 420 : 720;
    let active = true;
    const advance = () => {
      if (!active) return;
      active = false;
      setCount((current) => Math.min(current + size, items.length));
    };

    if (typeof IntersectionObserver === "undefined") {
      const target = root ?? window;
      const check = () => {
        const edge = el.getBoundingClientRect();
        const bounds = root?.getBoundingClientRect();
        if (bounds
          ? edge.left <= bounds.right + ahead && edge.right >= bounds.left - ahead
          : edge.top <= window.innerHeight + ahead && edge.bottom >= -ahead
        ) advance();
      };
      target.addEventListener("scroll", check, { passive: true });
      window.addEventListener("resize", check);
      check();
      return () => {
        active = false;
        target.removeEventListener("scroll", check);
        window.removeEventListener("resize", check);
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) advance();
      },
      { root, rootMargin: horizontal ? `0px ${ahead}px` : `${ahead}px 0px` },
    );
    observer.observe(el);
    return () => {
      active = false;
      observer.disconnect();
    };
    // Recheck after each batch, even on a display wider than a whole batch.
  }, [axis, count, hasMore, items.length, size]);

  const visible = useMemo(() => items.slice(0, count), [items, count]);
  return { visible, hasMore, sentinelRef };
}
