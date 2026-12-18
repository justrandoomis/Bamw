/**
 * Where each game sits in a bundle's picture.
 *
 * «شيل حد الثلاث ألعاب»: a bundle's picture is all of its games, two or
 * fourteen, so the window is divided for the number there is. Nintendo's game
 * pictures are square with the title drawn into them, and the window is not a
 * grid of squares for most counts — cropping to fill it cuts titles, and
 * leaving the rest empty leaves holes. So each count has its own arrangement,
 * chosen from every way of cutting the window into tiles (2026-12-16 search,
 * up to 14 games) for tiles that come out near square and as large as possible.
 *
 * Notation: a list is laid side by side, a list inside it is stacked, one
 * inside that side by side again. A number is that many equal tiles.
 * `[1, [2]]` is one large tile beside two stacked ones.
 *
 * Pure: the component draws what this returns, and the tests measure it.
 */

/** `wide` is the 16:10 art window; `square` is for square thumbnails. */
export type BundleArtShape = "wide" | "square";

export const BUNDLE_ART_ASPECT: Record<BundleArtShape, number> = { wide: 16 / 10, square: 1 };

/** Fractions of the frame, measured from the side reading starts on. */
export interface BundleArtTile {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Cut = (number | Cut)[];

const CUTS: Record<BundleArtShape, Record<number, Cut>> = {
  wide: {
    2: [2],
    3: [1, [2]],
    4: [1, [1, [2]]],
    5: [1, [[2], [2]]],
    6: [[2], [[2], [2]]],
    7: [[[3], [4]]],
    8: [[3], [[2], [3]]],
    9: [[1, [2]], [[3], [1, [2]]]],
    10: [[2], [2], [[2], [2], [2]]],
    11: [[2], [[3], [[2], [[2], [2]]]]],
    12: [[1, [2]], [[3], [[2], [[2], [2]]]]],
    13: [[[4], [[2], [[3], [4]]]]],
    14: [[[4], [5], [5]]],
  },
  square: {
    2: [2],
    3: [[1, [2]]],
    4: [[[2], [2]]],
    5: [[[2], [3]]],
    6: [[[3], [1, [2]]]],
    7: [[[2], [1, [[2], [2]]]]],
    8: [[2], [[2], [2], [2]]],
    9: [[[3], [3], [3]]],
    10: [[[3], [3], [4]]],
    11: [[[4], [[2], [2], [3]]]],
    12: [[3], [[3], [3], [1, [2]]]],
    13: [[[4], [[1, [2]], [[2], [2], [2]]]]],
    14: [[[3], [[2], [[3], [[2], [[2], [2]]]]]]],
  },
};

/** Past the table: full rows, as many as bring the tiles closest to square. */
function rowsFor(count: number, aspect: number): Cut {
  let best: number[] = [count];
  let bestError = Infinity;
  for (let rows = 1; rows <= count; rows++) {
    const short = Math.floor(count / rows);
    const longer = count - short * rows;
    /* The shorter rows first: the larger tiles sit on top. */
    const row = Array.from({ length: rows }, (_, i) => short + (i >= rows - longer ? 1 : 0));
    const error = Math.abs(Math.log(aspect * row.reduce((sum, n) => sum + 1 / n, 0)));
    if (error < bestError) [best, bestError] = [row, error];
  }
  return [best.map((n) => [n])];
}

/** Every child as a list of its own, with `3` spelled out as three tiles. */
const childrenOf = (cut: Cut): (Cut | null)[] =>
  cut.flatMap((part) =>
    typeof part === "number" ? Array.from({ length: part }, () => null) : [part],
  );

/** The shape (width / height) a cut has when every tile in it is square. */
function shapeOf(cut: Cut | null, sideBySide: boolean): number {
  if (!cut) return 1;
  const shapes = childrenOf(cut).map((child) => shapeOf(child, !sideBySide));
  return sideBySide
    ? shapes.reduce((sum, s) => sum + s, 0)
    : 1 / shapes.reduce((sum, s) => sum + 1 / s, 0);
}

function place(cut: Cut | null, sideBySide: boolean, box: BundleArtTile, out: BundleArtTile[]) {
  if (!cut) {
    out.push(box);
    return;
  }
  const children = childrenOf(cut);
  const weights = children.map((child) => {
    const shape = shapeOf(child, !sideBySide);
    return sideBySide ? shape : 1 / shape;
  });
  const total = weights.reduce((sum, w) => sum + w, 0);
  let at = 0;
  children.forEach((child, index) => {
    const share = weights[index]! / total;
    const next = sideBySide
      ? { x: box.x + at * box.w, y: box.y, w: share * box.w, h: box.h }
      : { x: box.x, y: box.y + at * box.h, w: box.w, h: share * box.h };
    place(child, !sideBySide, next, out);
    at += share;
  });
}

const memo = new Map<string, BundleArtTile[]>();

/** One tile per game, in the games' order. Together they cover the frame exactly. */
export function bundleArtLayout(count: number, shape: BundleArtShape = "wide"): BundleArtTile[] {
  const n = Math.max(0, Math.floor(count) || 0);
  if (n === 0) return [];
  const key = `${shape}${n}`;
  const known = memo.get(key);
  if (known) return known;
  const tiles: BundleArtTile[] = [];
  const cut = n === 1 ? null : (CUTS[shape][n] ?? rowsFor(n, BUNDLE_ART_ASPECT[shape]));
  place(cut, true, { x: 0, y: 0, w: 1, h: 1 }, tiles);
  memo.set(key, tiles);
  return tiles;
}

/**
 * How much of a picture's side may be lost to fill its tile: 13% in all, so
 * 6.5% at each end — the margin Nintendo leaves around a title. Past that the
 * picture is shown whole over a blurred copy of itself instead.
 */
export const MAX_CROP = 0.13;

/** May a picture of this shape fill a tile of that shape without cutting its title? */
export function fillsTile(pictureAspect: number, tileAspect: number): boolean {
  const ratio = pictureAspect / tileAspect;
  return Math.min(ratio, 1 / ratio) >= 1 - MAX_CROP;
}
