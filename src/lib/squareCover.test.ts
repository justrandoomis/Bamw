import { describe, expect, it } from "vitest";

import { isNearSquare, SQUARE_TOLERANCE, squareFraming } from "./squareCover";

/**
 * The one decision every square frame on the site takes: fill the square, or
 * show the picture whole over its blur. Pinned at the boundary, because a
 * tolerance that drifts either way is a crop through a title or a square icon
 * drawn with bars.
 */
describe("is this game picture square?", () => {
  it("an eShop icon is square", () => {
    expect(isNearSquare(1024, 1024)).toBe(true);
    expect(squareFraming(1024, 1024)).toBe("fill");
  });

  it("a few pixels either way is still square (re-encode, one-pixel trim)", () => {
    expect(isNearSquare(1000, 1020)).toBe(true);
    expect(isNearSquare(1020, 1000)).toBe(true);
    expect(isNearSquare(103, 100)).toBe(true); // exactly the 3% edge
    expect(isNearSquare(100, 103)).toBe(true);
  });

  it("past 3% it is not square, in either direction", () => {
    expect(SQUARE_TOLERANCE).toBe(0.03);
    expect(isNearSquare(1040, 1000)).toBe(false);
    expect(isNearSquare(1000, 1040)).toBe(false);
  });

  it("a 16:9 hero banner is shown whole, not cropped", () => {
    expect(isNearSquare(1920, 1080)).toBe(false);
    expect(squareFraming(1920, 1080)).toBe("fit");
  });

  it("a tall box cover is shown whole too", () => {
    expect(squareFraming(720, 1000)).toBe("fit");
  });

  it("an unknown size is not guessed: not loaded yet, or decoded to 0×0", () => {
    expect(isNearSquare(0, 0)).toBeNull();
    expect(isNearSquare(512, 0)).toBeNull();
    expect(isNearSquare(Number.NaN, 512)).toBeNull();
    expect(isNearSquare(undefined, undefined)).toBeNull();
    expect(squareFraming(0, 0)).toBeNull();
  });
});
