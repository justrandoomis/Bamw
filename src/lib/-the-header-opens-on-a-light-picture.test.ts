/**
 * The category header opens on a picture the edge can shrink.
 *
 * The first header picture is the category page's largest paint. The pool
 * mixes the shop's own JPEGs (resized at the edge to ~20–55 KB), AVIF
 * originals the edge cannot resize, and pictures on other sites that reach
 * the page unresized (640 KB for one) — and which of them came first was
 * random, so the page's paint swung between 1.2 s and 10 s on one shelf.
 */
import { describe, expect, it } from "vitest";

import { isEdgeResizablePicture, leadWithLightPicture } from "./categoryBanners";

const OWN_JPEG = "/api/files/products/prd_1/banner-0-abc.jpg";
const OWN_AVIF = "/api/files/products/prd_2/bannerImages-1-def.avif";
const ELSEWHERE = "https://www.example.com/files/gallery/shot.jpg";
const ASSETS_PNG = "https://assets.banan.to/Images/Pages/art.png";

describe("which pictures the edge can resize", () => {
  it.each([
    [OWN_JPEG, true],
    ["https://banan.to/api/files/products/prd_1/banner.webp", true],
    [ASSETS_PNG, true],
    [OWN_AVIF, false],
    [ELSEWHERE, false],
    ["/api/files/uploads/member/receipt.jpg", false],
    ["not a url at all", false],
  ])("%s → %s", (url, expected) => {
    expect(isEdgeResizablePicture(url)).toBe(expected);
  });
});

describe("the pool's first place", () => {
  it("goes to the first resizable picture, and nothing else moves or goes", () => {
    const pool = [ELSEWHERE, OWN_AVIF, OWN_JPEG, ASSETS_PNG];
    expect(leadWithLightPicture(pool)).toEqual([OWN_JPEG, ELSEWHERE, OWN_AVIF, ASSETS_PNG]);
    // The caller's array is left as it was.
    expect(pool).toEqual([ELSEWHERE, OWN_AVIF, OWN_JPEG, ASSETS_PNG]);
  });

  it("is left alone when it is already light, or when nothing is", () => {
    expect(leadWithLightPicture([OWN_JPEG, ELSEWHERE])).toEqual([OWN_JPEG, ELSEWHERE]);
    expect(leadWithLightPicture([ELSEWHERE, OWN_AVIF])).toEqual([ELSEWHERE, OWN_AVIF]);
    expect(leadWithLightPicture([])).toEqual([]);
  });
});
