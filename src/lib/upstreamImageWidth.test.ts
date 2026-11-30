import { describe, expect, it } from "vitest";

import { bucketWidth, withUpstreamWidth } from "./upstreamImageWidth";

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
      "/image/upload/ar_1%3A1%2Cc_fill%2Cg_auto/f_auto/q_auto/dpr_1.5/c_limit,w_400/store/software/switch/70070000014574/bbd1",
    );
  });

  it("handles the EU private delivery with one combined segment", () => {
    const out = withUpstreamWidth(
      u("https://assets.nintendo.eu/image/private/f_auto,q_auto,w_500/glwu7gmarcjnuwvxvlut"),
      240,
    );
    expect(out.pathname).toBe("/image/private/f_auto,q_auto,w_500/c_limit,w_240/glwu7gmarcjnuwvxvlut");
  });

  it("never treats the public id as a transformation", () => {
    const out = withUpstreamWidth(u("https://assets.nintendo.eu/image/upload/abc_def"), 320);
    expect(out.pathname).toBe("/image/upload/c_limit,w_320/abc_def");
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
