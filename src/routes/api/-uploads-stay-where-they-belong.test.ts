/**
 * @vitest-environment node
 *
 * What a member may upload, and where.
 *
 *  - Members could write into the shop's public catalogue folders — products,
 *    banners, cards, guides — served with a year-long public cache under the
 *    shop's own name. Those are staff-only now; every folder a member's screen
 *    actually uploads to still works (listed in the route).
 *  - The declared type was trusted: the byte check ran only when the browser
 *    sent no type at all, so anything labelled `image/png` was stored as one,
 *    and a type the shop does not serve was stored with whatever content type
 *    it claimed.
 *  - There was no size cap on a multipart upload.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let viewer: { id: string; isAdmin?: boolean } = { id: "usr_m1" };
const written: string[] = [];

vi.mock("@/lib/session.server", () => ({
  requireUser: vi.fn(async () => viewer),
  requireAdmin: vi.fn(async () => {
    if (!viewer.isAdmin) throw new Response("forbidden", { status: 403 });
    return viewer;
  }),
}));
vi.mock("@/lib/rate-limit.server", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfter: 0 })),
  rateLimitResponse: vi.fn(() => new Response("limited", { status: 429 })),
}));
vi.mock("@/lib/storage.server", () => ({
  hasObject: vi.fn(async (key: string) => written.includes(key)),
  writeBinary: vi.fn(async (key: string) => {
    written.push(key);
  }),
}));
vi.mock("@/lib/imageProcessor", () => ({
  processImageToWebP: vi.fn(async () => null),
  isWebP: () => false,
}));
vi.mock("@/lib/mediaIngest.server", () => ({
  fetchRemoteImageWithRetry: vi.fn(),
  sniffImageMimeType: vi.fn(),
  ingestRemoteImage: vi.fn(),
}));

let route: typeof import("./upload");
beforeAll(async () => {
  route = await import("./upload");
});
beforeEach(() => {
  written.length = 0;
  viewer = { id: "usr_m1" };
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const HTML = new TextEncoder().encode("<html><script>alert(1)</script></html>");
const dataUrl = (mime: string, bytes: Uint8Array) =>
  `data:${mime};base64,${btoa(String.fromCharCode(...bytes))}`;

const upload = async (payload: Record<string, unknown>) => {
  const handler = route.Route.options.server!.handlers as unknown as {
    POST: (ctx: { request: Request }) => Promise<Response>;
  };
  const res = await handler.POST({
    request: new Request("https://banan.to/api/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  });
  return { status: res.status, body: (await res.json()) as any };
};

describe("the shop's catalogue folders", () => {
  it("are refused to a member", async () => {
    for (const folder of ["products", "banners", "cards", "guides", "pages", "audio"]) {
      const res = await upload({ dataUrl: dataUrl("image/png", PNG), folder });
      expect(res.status, folder).toBe(403);
    }
    expect(written).toEqual([]);
  });

  it("are open to staff", async () => {
    viewer = { id: "usr_admin", isAdmin: true };
    const res = await upload({ dataUrl: dataUrl("image/png", PNG), folder: "products" });
    expect(res.status).toBe(200);
  });

  it("leave every folder a member's screen uses working", async () => {
    for (const folder of [
      "chat",
      "orders",
      "receipts",
      "wallets",
      "reviews",
      "avatars",
      "uploads",
      undefined,
    ]) {
      const res = await upload({ dataUrl: dataUrl("image/png", PNG), folder });
      expect(res.status, String(folder)).toBe(200);
      expect(res.body.url).toContain(`/${viewer.id}/`);
    }
  });
});

describe("what a file is", () => {
  it("is decided by its bytes, not its label", async () => {
    const res = await upload({ dataUrl: dataUrl("image/png", HTML), folder: "chat" });
    expect(res.status).toBe(415);
    expect(written).toEqual([]);
  });

  it("refuses a type the shop does not serve", async () => {
    const res = await upload({ dataUrl: dataUrl("text/html", HTML), folder: "chat" });
    expect(res.status).toBe(415);
  });

  it("follows the bytes when a phone mislabels a real picture", () => {
    expect(route.verifiedUploadMime(PNG, "image/jpeg")).toBe("image/png");
    expect(route.verifiedUploadMime(HTML, "image/jpeg")).toBeNull();
    expect(route.verifiedUploadMime(HTML, "audio/webm")).toBeNull();
  });
});

describe("size", () => {
  it("caps a member's picture", async () => {
    const big = new Uint8Array(21 * 1024 * 1024);
    big.set(PNG);
    const form = new FormData();
    form.append("file", new File([big], "big.png", { type: "image/png" }));
    form.append("folder", "chat");
    const handler = route.Route.options.server!.handlers as unknown as {
      POST: (ctx: { request: Request }) => Promise<Response>;
    };
    const res = await handler.POST({
      request: new Request("https://banan.to/api/upload", { method: "POST", body: form }),
    });
    expect(res.status).toBe(413);
  });
});
