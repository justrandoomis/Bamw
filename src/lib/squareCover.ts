/**
 * Is this game picture square?
 *
 * «صلّح الألعاب اللي صورها مو مربعة» — the owner, about the cards, the game
 * page and the admin. A game's card picture is meant to be Nintendo's square
 * icon, and most are; the rest are 16:9 hero banners, tall box art or shop
 * photographs that were pasted into the square field. Drawn with
 * `object-fit: cover` a 16:9 banner loses both ends — usually the title — and
 * drawn with `contain` it floats in an empty grey square.
 *
 * So the frame asks the picture itself, once it has loaded: a square one fills
 * the square, anything else is shown whole over a blurred copy of itself (see
 * `src/components/SquareCover.tsx`). The answer comes from the decoded file's
 * `naturalWidth` / `naturalHeight`, never from the URL — a URL says where a
 * picture is, not what shape it is.
 *
 * Pure and tiny on purpose: every square frame on the site calls it, and the
 * test pins the boundary.
 */

/**
 * How far from 1:1 a picture may be and still count as square: 3% on the
 * longer side. eShop icons are exactly square; a re-encode or a one-pixel
 * trim can leave a few pixels either way, and cropping 3% of an icon cuts no
 * title. Past that the crop starts to eat lettering.
 */
export const SQUARE_TOLERANCE = 0.03;

/**
 * - `fill` — square: fill the frame edge to edge (`object-fit: cover`).
 * - `fit`  — not square: show the whole picture (`contain`) over its own blur.
 */
export type SquareFraming = "fill" | "fit";

const positive = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

/**
 * `true` when `width × height` is square within {@link SQUARE_TOLERANCE},
 * `false` when it is not, `null` when the size is not known (not loaded yet,
 * or a broken image that decoded to 0×0).
 */
export function isNearSquare(
  width: unknown,
  height: unknown,
  tolerance: number = SQUARE_TOLERANCE,
): boolean | null {
  if (!positive(width) || !positive(height)) return null;
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  /* A hair of slack so exactly-3% (e.g. 103 × 100) is not lost to rounding. */
  return long / short - 1 <= tolerance + 1e-9;
}

/** How a square frame should draw a picture of this size; `null` until known. */
export function squareFraming(width: unknown, height: unknown): SquareFraming | null {
  const square = isNearSquare(width, height);
  if (square === null) return null;
  return square ? "fill" : "fit";
}

/**
 * The `object-fit` class for a picture inside a square frame: `cover` once it
 * is known to be square, `contain` otherwise — including before it is known,
 * which for a square picture looks the same.
 */
export function squareFitClass(framing: SquareFraming | null): string {
  return framing === "fill" ? "object-cover" : "object-contain";
}
