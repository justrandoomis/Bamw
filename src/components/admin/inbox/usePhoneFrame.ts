import { useEffect, useState, type CSSProperties } from "react";

const PHONE_QUERY = "(max-width: 767px)";

export function useIsPhone(): boolean {
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(PHONE_QUERY);
    const update = () => setIsPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return isPhone;
}

/**
 * A conversation on a phone fills the screen the keyboard leaves.
 *
 * iOS does not shrink the page when the keyboard opens; it slides the visual
 * viewport over it, so a bottom-pinned reply box ends up under the keyboard
 * and the page jumps to find it. Sizing the conversation to
 * `visualViewport.height` and following its `offsetTop` keeps the reply box
 * sitting on top of the keyboard, with the header still in view.
 */
export function usePhoneFrame(active: boolean): CSSProperties | undefined {
  const [frame, setFrame] = useState<{ height: number; top: number } | null>(null);

  useEffect(() => {
    if (!active) {
      setFrame(null);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() =>
        setFrame((current) => {
          const next = { height: Math.round(vv.height), top: Math.round(vv.offsetTop) };
          return current && current.height === next.height && current.top === next.top
            ? current
            : next;
        }),
      );
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [active]);

  if (!active) return undefined;
  if (!frame) return { height: "100dvh" };
  return { height: frame.height, transform: `translateY(${frame.top}px)` };
}
