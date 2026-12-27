/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Route as filesRoute } from "./files/$";
import { Route as uploadRoute } from "./upload";
import { processImageToWebP } from "@/lib/imageProcessor";

const files = new Map<string, { bytes: Uint8Array; mime: string }>();
let viewer: { id: string; isAdmin?: boolean } | null;
let settings: { rafidainQR?: string; zainCashQR?: string };
const legacy = "/api/files/wallets/f_a123456789abcdef.png";
const receipt = "/api/files/wallets/usr_member/f_a123456789abcdef.png";
const png = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  ),
  (byte) => byte.charCodeAt(0),
);

vi.mock("@/lib/session.server", () => ({
  getSessionUser: async () => viewer,
  requireUser: async () => {
    if (!viewer) throw new Response(null, { status: 401 });
    return viewer;
  },
  requireAdmin: async () => {
    if (!viewer?.isAdmin) throw new Response(null, { status: 403 });
    return viewer;
  },
}));
vi.mock("@/lib/db.server", () => ({ getStoreSettings: async () => settings }));
vi.mock("@/lib/rate-limit.server", () => ({
  consumeRateLimit: async () => ({ allowed: true }),
  rateLimitResponse: () => new Response(null, { status: 429 }),
}));
vi.mock("@/lib/storage.server", () => ({
  hasObject: async (key: string) => files.has(key),
  writeBinary: async (key: string, bytes: Uint8Array, mime: string) => {
    files.set(key, { bytes, mime });
  },
  readBinaryStream: async (key: string) => files.get(key),
}));
vi.mock("@/lib/imageProcessor", () => ({
  processImageToWebP: vi.fn(async () => null),
  isWebP: () => false,
}));

async function get(url: string) {
  const { GET } = filesRoute.options.server!.handlers as unknown as {
    GET: (ctx: { request: Request; params: { _splat: string } }) => Promise<Response>;
  };
  return GET({
    request: new Request(new URL(url, "https://banan.to")),
    params: { _splat: url.slice("/api/files/".length) },
  });
}

async function upload() {
  const { POST } = uploadRoute.options.server!.handlers as unknown as {
    POST: (ctx: { request: Request }) => Promise<Response>;
  };
  const body = new FormData();
  body.set("folder", "assets");
  body.set("imageType", "payment-qr");
  body.set("file", new File([png], "code.png", { type: "image/png" }));
  return POST({ request: new Request("https://banan.to/api/upload", { method: "POST", body }) });
}

beforeEach(() => {
  files.clear();
  vi.clearAllMocks();
  settings = {};
  viewer = null;
});

describe("payment QR images", () => {
  it.each(["rafidainQR", "zainCashQR"] as const)(
    "serves only the configured flat legacy %s image and stops when unconfigured",
    async (setting) => {
      files.set(legacy.slice(5), { bytes: png, mime: "image/png" });
      const other = legacy.replace("f_a", "f_b");
      files.set(other.slice(5), { bytes: png, mime: "image/png" });
      settings[setting] = legacy;
      const result = await get(legacy);
      expect(result.status).toBe(200);
      expect(result.headers.get("cache-control")).toContain("no-store");
      expect(new Uint8Array(await result.arrayBuffer())).toEqual(png);
      expect((await get(other)).status).toBe(404);
      settings = {};
      expect((await get(legacy)).status).toBe(404);
    },
  );

  it("keeps a member's receipt private even when its URL is selected as the QR", async () => {
    files.set(receipt.slice(5), { bytes: png, mime: "image/png" });
    settings.rafidainQR = receipt;
    expect((await get(receipt)).status).toBe(404);
    viewer = { id: "usr_other" };
    expect((await get(receipt)).status).toBe(404);
    viewer = { id: "usr_member" };
    expect((await get(receipt)).status).toBe(200);
  });

  it("refuses missing or non-image legacy content", async () => {
    settings.rafidainQR = legacy;
    expect((await get(legacy)).status).toBe(404);
    files.set(legacy.slice(5), { bytes: png, mime: "text/html" });
    expect((await get(legacy)).status).toBe(404);
  });

  it("accepts staff assets only and serves the exact uploaded bytes at the returned URL", async () => {
    viewer = { id: "usr_member" };
    expect((await upload()).status).toBe(403);
    expect(files.size).toBe(0);
    viewer = { id: "usr_admin", isAdmin: true };
    const response = await upload();
    expect(response.status).toBe(200);
    const { url } = (await response.json()) as { url: string };
    expect(url).toMatch(/^\/api\/files\/assets\/.+\.png$/);
    expect(processImageToWebP).not.toHaveBeenCalled();
    viewer = null;
    const qr = await get(url);
    expect(qr.status).toBe(200);
    expect(qr.headers.get("content-type")).toBe("image/png");
    expect(qr.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await qr.arrayBuffer())).toEqual(png);
  });
});
