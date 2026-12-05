import { describe, expect, it } from "vitest";

import { bucketWidth, edgeResizeWidth, withUpstreamWidth } from "./upstreamImageWidth";

const u = (s: string) => new URL(s);

describe("withUpstreamWidth", () => {
  it("appends a non-enlarging width after Cloudinary's own transformations", () => {
    const out = withUpstreamWidth(
      u(
        "https://assets.nintendo.com/image/upload/ar_1%3A1%2Cc_fill%2Cg_auto/f_auto/q_auto/dpr_1.5/store/software/switch/70070000014574/bbd1",
      ),
      360,
    );
    expect(out.pathname).toBe(
      "/image/upload/ar_1%3A1%2Cc_fill%2Cg_auto/f_auto/q_auto/dpr_1.5/dpr_1.0,c_limit,w_400,q_auto:eco/store/software/switch/70070000014574/bbd1",
    );
  });

  it("handles the EU private delivery with one combined segment", () => {
    const out = withUpstreamWidth(
      u("https://assets.nintendo.eu/image/private/f_auto,q_auto,w_500/glwu7gmarcjnuwvxvlut"),
      240,
    );
    expect(out.pathname).toBe(
      "/image/private/f_auto,q_auto,w_500/dpr_1.0,c_limit,w_240,q_auto:eco/glwu7gmarcjnuwvxvlut",
    );
  });

  it("never treats the public id as a transformation", () => {
    const out = withUpstreamWidth(u("https://assets.nintendo.eu/image/upload/abc_def"), 320);
    expect(out.pathname).toBe("/image/upload/dpr_1.0,c_limit,w_320,q_auto:eco/abc_def");
  });

  it("leaves other hosts and a zero width alone", () => {
    const a = "https://store-jp.nintendo.com/on/demandware.static/-/x/sq.jpg";
    expect(withUpstreamWidth(u(a), 360).toString()).toBe(a);
    const b = "https://assets.nintendo.eu/image/private/f_auto/abc";
    expect(withUpstreamWidth(u(b), 0).toString()).toBe(b);
  });

  it("buckets widths upward and caps them", () => {
    expect(bucketWidth(100)).toBe(160);
    expect(bucketWidth(360)).toBe(400);
    expect(bucketWidth(9999)).toBe(2400);
  });
});

describe("what /api/img lets the edge resize", () => {
  it("resizes the catalogue's own picture hosts, at a bucketed width", () => {
    const cover = new URL("https://www.nintendo.com/eu/media/images/x_image500w.jpg");
    expect(edgeResizeWidth(cover, 200)).toBe(240);
    expect(edgeResizeWidth(cover, 480)).toBe(480);
    expect(edgeResizeWidth(cover, 9000)).toBe(1600);
    expect(edgeResizeWidth(new URL("https://img-eshop.cdn.nintendo.net/i/a.jpg"), 300)).toBe(480);
  });

  it("does not transform a host outside the allowlist — anyone could send their own", () => {
    expect(edgeResizeWidth(new URL("https://attacker.example/huge.png"), 480)).toBeNull();
    expect(edgeResizeWidth(new URL("https://www.nintendo.com.attacker.example/a.jpg"), 480)).toBeNull();
  });

  it("leaves width-less requests and GIFs alone", () => {
    expect(edgeResizeWidth(new URL("https://www.nintendo.com/a.jpg"), 0)).toBeNull();
    expect(edgeResizeWidth(new URL("https://www.nintendo.com/a.gif"), 480)).toBeNull();
  });
});
