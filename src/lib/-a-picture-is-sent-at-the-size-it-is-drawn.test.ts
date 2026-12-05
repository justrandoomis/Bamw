/**
 * A picture is sent at the size it is drawn, without spending the shop's
 * monthly allowance of edge transformations where it does not have to.
 *
 * Google PageSpeed, banan.to on a phone, 2026-12-05: «Improve image delivery»
 * listed 1.2 MB on the home page. Three of the causes, and what fixes them:
 *
 * - Nintendo's Cloudinary pictures were resized twice — by Cloudinary through
 *   the URL, then again by Cloudflare (one billed transformation per picture
 *   and width) — and a `dpr_1.5` already in some URLs made «w_320» a 480 px
 *   screenshot. Cloudinary alone now sends the exact width, in the encoding
 *   the browser asked for, at `q_auto:eco`.
 * - The home page's bundle art is square, drawn in a 16:10 window: 37% of
 *   every pixel sent was hidden. The edge now cuts it to the window.
 * - A card's `sizes` said more than the card is, so Google's 1.75x phone took
 *   the 480 px picture for a 197 px square.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildSrcSet, cdnImage } from "./img";
import { edgeResizeWidth, proxiedImageWidth, withUpstreamWidth } from "./upstreamImageWidth";

afterEach(() => vi.unstubAllEnvs());

const labels = (srcset: string) => srcset.split(", ").map((c) => c.split(" ").pop());
const urls = (srcset: string) => srcset.split(", ").map((c) => c.split(" ")[0]!);

const EU_SQUARE = "https://assets.nintendo.eu/image/private/f_auto,q_auto,w_500/awuadpqpthkggthjs5p4";
const US_SHOT =
  "https://assets.nintendo.com/image/upload/ar_16:9,b_auto:border,c_lpad/b_white/f_auto/q_auto/dpr_1.5/ncom/en_US/games/switch/m/mario-kart-8-deluxe-switch/screenshot-gallery/screenshot06";
const BUNDLE_ART = "https://assets.banan.to/Images/Pages/20260916_pub_0aeceab2a09d4f98.png";

describe("Nintendo's Cloudinary pictures", () => {
  it("are never handed to the edge resizer, which bills each picture and width", () => {
    expect(edgeResizeWidth(new URL(EU_SQUARE), 240)).toBeNull();
    expect(edgeResizeWidth(new URL(US_SHOT), 320)).toBeNull();
    // Hosts that cannot resize themselves still are.
    expect(edgeResizeWidth(new URL("https://www.nintendo.com/eu/media/a_image500w.jpg"), 240)).toBe(240);
  });

  it("are asked for the exact width, undoing a dpr the URL already carries", () => {
    const out = withUpstreamWidth(new URL(US_SHOT), 320, "avif").pathname;
    expect(out).toContain("/dpr_1.5/dpr_1.0,c_limit,w_320,f_avif,q_auto:eco/ncom/");
    expect(proxiedImageWidth(new URL(US_SHOT), 320)).toBe(320);
  });

  it("name the encoding in the URL, so a cached AVIF never reaches a WebP browser", () => {
    const avif = withUpstreamWidth(new URL(EU_SQUARE), 240, "avif").toString();
    const webp = withUpstreamWidth(new URL(EU_SQUARE), 240, "webp").toString();
    const any = withUpstreamWidth(new URL(EU_SQUARE), 240).toString();
    expect(avif).toContain(",f_avif,");
    expect(webp).toContain(",f_webp,");
    expect(any).not.toMatch(/,f_(avif|webp),/);
    expect(new Set([avif, webp, any]).size).toBe(3);
  });

  it("are listed in a card's srcset by the width bucket asked of Cloudinary", () => {
    expect(labels(buildSrcSet(EU_SQUARE, "avif"))).toEqual(["240w", "480w", "800w"]);
  });
});

describe("a cropped frame (the home page's bundle card)", () => {
  it("gets the window's shape from the edge, at 400 and 640", () => {
    const set = buildSrcSet(BUNDLE_ART, "avif", [400, 640], { crop: 16 / 10, quality: 50 });
    expect(labels(set)).toEqual(["400w", "640w"]);
    expect(urls(set)[0]).toBe(
      "https://assets.banan.to/cdn-cgi/image/width=400,height=250,fit=cover,quality=50,format=auto,onerror=redirect/Images/Pages/20260916_pub_0aeceab2a09d4f98.png",
    );
    expect(urls(set)[1]).toContain("width=640,height=400,fit=cover,");
  });

  it("leaves every other surface's picture exactly as it was", () => {
    expect(cdnImage(BUNDLE_ART, { width: 480 })).toBe(
      "https://assets.banan.to/cdn-cgi/image/width=480,quality=80,format=auto,fit=scale-down,onerror=redirect/Images/Pages/20260916_pub_0aeceab2a09d4f98.png",
    );
  });

  it("is ignored for our own files — a crop there would be a new transformation per product", () => {
    vi.stubEnv("PROD", true);
    const own = "/api/files/products/p1/square-card-1.webp";
    expect(cdnImage(own, { width: 400, crop: 1.6 })).toBe(cdnImage(own, { width: 400 }));
  });
});
