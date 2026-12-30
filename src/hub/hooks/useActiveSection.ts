import { useEffect, useState } from "react";

/** Use current positions, including short sections, loader layout shifts and the page end. */
export function useActiveSection(ids: string[], offset = 128): string | null {
  const [active, setActive] = useState<string | null>(ids[0] ?? null);

  useEffect(() => {
    const sections = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => !!el);
    if (!sections.length) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const atBottom =
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const current = atBottom
        ? sections[sections.length - 1]
        : ([...sections].reverse().find((el) => el.getBoundingClientRect().top <= offset) ??
          sections[0]);
      setActive(current?.id ?? null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : undefined;
    sections.forEach((section) => observer?.observe(section));
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ids, offset]);

  return active && ids.includes(active) ? active : (ids[0] ?? null);
}
