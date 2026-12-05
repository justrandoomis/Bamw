import { afterEach, describe, expect, it, vi } from "vitest";

import { cdnImage } from "./img";

afterEach(() => vi.unstubAllEnvs());

describe("own pictures go through the edge resizer in production", () => {
  it("buckets the width and drops the ignored ?w", () => {
    vi.stubEnv("PROD", true);
    expect(cdnImage("/api/files/products/p1/cover.png", { width: 360 })).toBe(
      "/cdn-cgi/image/width=480,quality=82,format=auto,fit=scale-down,onerror=redirect/api/files/products/p1/cover.png",
    );
    // A phone card's 480 candidate stays 480 — it used to round up to 800.
    expect(cdnImage("/api/files/products/p1/cover.png", { width: 480 })).toContain("width=480,");
    expect(cdnImage("/api/files/products/p1/a.webp", { width: 1200 })).toContain("width=1600,");
  });

  it("never routes a member's private file through the edge", () => {
    vi.stubEnv("PROD", true);
    expect(cdnImage("/api/files/chat/thr_1/x.png", { width: 360 })).not.toContain("/cdn-cgi/");
  });

  it("leaves dev builds and width-less calls alone", () => {
    vi.stubEnv("PROD", false);
    expect(cdnImage("/api/files/products/p1/cover.png", { width: 360 })).not.toContain("/cdn-cgi/");
    vi.stubEnv("PROD", true);
    expect(cdnImage("/api/files/products/p1/cover.png")).toBe("/api/files/products/p1/cover.png");
  });

  it("resizes the public bucket's pictures on their own host, without the Worker", () => {
    expect(
      cdnImage("https://assets.banan.to/Images/Pages/20260916_pub_0aeceab2a09d4f98.png", {
        width: 800,
        format: "avif",
        trim: true,
      }),
    ).toBe(
      "https://assets.banan.to/cdn-cgi/image/width=800,quality=80,format=auto,fit=scale-down,onerror=redirect/Images/Pages/20260916_pub_0aeceab2a09d4f98.png",
    );
    expect(cdnImage("https://assets.banan.to/Images/Pages/a.jpg", { width: 300 })).toContain(
      "/cdn-cgi/image/width=480,",
    );
    // No width asked: the original, straight from the bucket — no proxy hop.
    expect(cdnImage("https://assets.banan.to/Images/Pages/a.jpg")).toBe(
      "https://assets.banan.to/Images/Pages/a.jpg",
    );
    // Other hosts still go through the proxy.
    expect(cdnImage("https://www.nintendo.com/x.jpg", { width: 240 })).toContain("/api/img?u=");
  });
});

describe("a card on a phone", () => {
  it("gets the 320 px copy where 320 is enough, and 480 above it", () => {
    vi.stubEnv("PROD", true);
    expect(cdnImage("/api/files/products/p1/square-card.webp", { width: 240 })).toContain("width=320,");
    expect(cdnImage("/api/files/products/p1/square-card.webp", { width: 321 })).toContain("width=480,");
  });
});
