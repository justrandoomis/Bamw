import { useCallback, useState } from "react";

import { squareFraming, type SquareFraming } from "@/lib/squareCover";

interface Measured {
  key: string;
  framing: SquareFraming | null;
  /** The URL the browser actually drew (`currentSrc`), for the blurred backdrop. */
  src: string;
}

/**
 * Measures an `<img>` once it has decoded and says how a square frame should
 * draw it (see `src/lib/squareCover.ts`).
 *
 * Two ways in, because one is not enough:
 *
 * - `onLoad`, for a picture that arrives after React is running;
 * - the `ref`, for one that had already arrived — a server-rendered card whose
 *   file loaded before hydration fires no `load` React can hear, and would
 *   otherwise stay unmeasured for ever.
 *
 * `resetKey` is the picture's identity (its URL). The measurement is kept with
 * the key it was taken for, so a card handed a new picture reads `null` until
 * the new one is measured, with no effect that could race the ref.
 */
export function useSquareFraming(resetKey: string) {
  const [measured, setMeasured] = useState<Measured | null>(null);

  const measure = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img || !img.complete || !(img.naturalWidth > 0)) return;
      const framing = squareFraming(img.naturalWidth, img.naturalHeight);
      const src = img.currentSrc || img.src;
      setMeasured((prev) =>
        prev && prev.key === resetKey && prev.framing === framing && prev.src === src
          ? prev
          : { key: resetKey, framing, src },
      );
    },
    [resetKey],
  );

  const onLoad = useCallback(
    (event: React.SyntheticEvent<HTMLImageElement>) => measure(event.currentTarget),
    [measure],
  );

  const current = measured && measured.key === resetKey ? measured : null;
  return {
    /** `fill`, `fit`, or `null` while the picture has not been measured. */
    framing: current?.framing ?? null,
    /** What to paint behind a `fit` picture; empty until measured. */
    backdropSrc: current?.framing === "fit" ? current.src : "",
    ref: measure,
    onLoad,
  };
}
