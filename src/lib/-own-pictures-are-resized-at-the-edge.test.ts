import { afterEach, describe, expect, it, vi } from "vitest";

import { cdnImage } from "./img";

afterEach(() => vi.unstubAllEnvs());

describe("own pictures go through the edge resizer in production", () => {
  it("buckets the width and drops the ignored ?w", () => {
    vi.stubEnv("PROD", true);
    expect(cdnImage("/api/files/products/p1/cover.png", { width: 360 })).toBe(
      "/cdn-cgi/image/width=400,quality=82,format=auto,fit=scale-down/api/files/products/p1/cover.png",
    );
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
});
