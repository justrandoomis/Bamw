/**
 * A srcset candidate is labelled with the width of the picture it returns.
 *
 * The labels used to be the widths ASKED for. `/api/img` resizes to
 * 240/480/800/1600, so a gallery tile's «960w» was a 1280 px, 108 KB
 * screenshot and «640w» an 800 px, 43 KB one; a phone needing ~720 px took
 * the 108 KB one to draw a 322 px tile (/product/mario-kart-8-deluxe-switch,
 * 2026-12-05). The URLs are untouched — only the labels.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildSrcSet, cdnImage } from "./img";

afterEach(() => vi.unstubAllEnvs());

const labels = (srcset: string) => srcset.split(", ").map((c) => c.split(" ").pop());
const urls = (srcset: string) => srcset.split(", ").map((c) => c.split(" ")[0]);

const SCREENSHOT =
  "https://assets.nintendo.com/image/upload/ar_16:9,b_auto:border,c_lpad/b_white/f_auto/q_auto/dpr_1.5/ncom/en_US/games/switch/m/mario-kart-8-deluxe-switch/screenshot-gallery/screenshot01";
const EDGE_SCREENSHOT = "https://www.nintendo.com/eu/media/images/10_share_images/x/screenshot01.jpg";

describe("buildSrcSet", () => {
  it("labels a proxied screenshot by the edge width, once per width", () => {
    const set = buildSrcSet(cdnImage(EDGE_SCREENSHOT), "avif", [320, 640, 960, 1280]);
    expect(labels(set)).toEqual(["480w", "800w", "1600w"]);
    // w=960 is kept, w=1280 (the same 1600 px) dropped.
    expect(urls(set).map((u) => new URLSearchParams(u.split("?")[1]).getAll("w").pop())).toEqual([
      "320",
      "640",
      "960",
    ]);
  });

  it("labels a Cloudinary screenshot by the width Cloudinary sends", () => {
    // Its own host resizes it to the asked width's bucket (see withUpstreamWidth).
    const set = buildSrcSet(cdnImage(SCREENSHOT), "avif", [320, 640, 960, 1280]);
    expect(labels(set)).toEqual(["320w", "640w", "1200w", "1600w"]);
  });

  it("labels our own files by their bucket, and lists a bucket once", () => {
    vi.stubEnv("PROD", true);
    const set = buildSrcSet("/api/files/products/p1/square-card-1.webp", "avif", [240, 480, 800]);
    expect(labels(set)).toEqual(["240w", "480w", "800w"]);
    expect(urls(set)[0]).toContain("/cdn-cgi/image/width=240,");
    // 360 and 480 are the same 480 px picture: listed once.
    expect(labels(buildSrcSet("/api/files/products/p1/a.webp", "avif", [360, 480, 800]))).toEqual([
      "480w",
      "800w",
    ]);
  });

  it("labels the public bucket's pictures by its buckets", () => {
    const set = buildSrcSet("https://assets.banan.to/Images/Pages/a.png", "webp", [200, 480, 900]);
    expect(labels(set)).toEqual(["240w", "480w", "1600w"]);
  });

  it("keeps the asked-for width where nothing resizes to a known size", () => {
    const set = buildSrcSet("https://example.com/a.jpg", "webp", [240, 480]);
    expect(labels(set)).toEqual(["240w", "480w"]);
  });

  it("honours a width the proxied URL already carries", () => {
    const thumb = cdnImage(EDGE_SCREENSHOT, { width: 160 });
    expect(labels(buildSrcSet(thumb, "avif", [320, 640, 960, 1280]))).toEqual(["240w"]);
    const cloudinaryThumb = cdnImage(SCREENSHOT, { width: 160 });
    expect(labels(buildSrcSet(cloudinaryThumb, "avif", [320, 640, 960, 1280]))).toEqual(["160w"]);
  });

  it("still carries the trim through every candidate", () => {
    const set = buildSrcSet("https://www.nintendo.com/x.jpg", "avif", [240, 480], { trim: true });
    expect(urls(set).every((u) => u.includes("trim=1"))).toBe(true);
  });
});
