/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerCatalogueRead, invalidatePublicPayloadCache } from "./data";

const config = { mode: "available" };
const loadConfig = vi.fn(async () => config);
const status = vi.fn(async (_config: unknown) => ({ isAvailable: true }));
const settings = vi.fn(async () => ({}));
const put = vi.fn(async (_key: Request, _copy: Response) => {});
const match = vi.fn(async () => undefined);
let admin = false;
let loadedRevision = 42;
let waitUntil: ((work: Promise<unknown>) => void) | undefined;

vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  getGlobalStartContext: () => ({ ctx: { waitUntil } }),
}));
vi.mock("@/lib/session.server", () => ({
  getSessionUser: async () => (admin ? { id: "staff", isAdmin: true } : null),
  requireAdmin: vi.fn(),
}));
vi.mock("@/lib/db.server", () => ({
  getCatalogVersion: async () => 42,
  storeDocRevision: () => loadedRevision,
  getStoreCacheVersion: () => 1,
  isStoreDegraded: () => false,
  getAdminAvailabilityConfig: () => loadConfig(),
  getAdminAvailabilityStatus: (value: unknown) => status(value),
  getStoreSettings: () => settings(),
  getStore: async () => ({
    products: [{ id: "game", title: "Game", cost: 90, price: 100, status: "active" }],
    categories: [],
    bundles: [],
  }),
}));

const read = () => answerCatalogueRead(new Request("https://banan.to/api/data?slim=1"));
beforeEach(() => {
  vi.clearAllMocks();
  invalidatePublicPayloadCache();
  admin = false;
  loadedRevision = 42;
  waitUntil = undefined;
  vi.stubGlobal("caches", { default: { match, put } });
});
afterEach(() => vi.unstubAllGlobals());

describe("catalogue read ordering", () => {
  it.each(["worker", "no context", "closed context"])(
    "hands the write to a worker or waits for completion (%s)",
    async (mode) => {
      const tasks: Promise<unknown>[] = [];
      if (mode === "worker") waitUntil = (work) => { tasks.push(work); };
      if (mode === "closed context") waitUntil = () => { throw new Error("closed"); };
      let release!: () => void;
      const pending = new Promise<void>((resolve) => { release = resolve; });
      put.mockImplementationOnce(() => pending);
      let delivered = false;
      const reading = read().then((response) => {
        delivered = true;
        return response;
      });
      try {
        await vi.waitFor(() => expect(put).toHaveBeenCalledOnce());
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(delivered).toBe(mode === "worker");
        expect(tasks).toHaveLength(mode === "worker" ? 1 : 0);
      } finally {
        release();
      }
      await Promise.all(tasks);
      const response = await reading;
      expect(response.status).toBe(200);
      const [key, cached] = put.mock.calls[0]!;
      expect(key.url).toContain("/42/slim/");
      expect(cached.headers.get("cache-control")).toContain("max-age=86400");
      const text = await response.text();
      expect(await cached.text()).toBe(text);
      expect(text).not.toContain('"cost"');
      expect(text).not.toContain('"adminAvailabilityConfig"');
    },
  );

  it("loads public settings without waiting for presence", async () => {
    let release!: () => void;
    status.mockReturnValueOnce(new Promise((resolve) => {
      release = () => resolve({ isAvailable: true });
    }));
    const reading = read();
    try {
      await vi.waitFor(() => expect(settings).toHaveBeenCalledOnce());
    } finally {
      release();
    }
    expect((await reading).status).toBe(200);
    expect(status).toHaveBeenCalledWith(config);
  });

  it("serves the same public projection in a staff browser when explicitly shopping", async () => {
    admin = true;
    const response = await answerCatalogueRead(new Request("https://banan.to/api/data?slim=1&shopper=1"));
    const body = await response.json();
    expect(response.headers.get("cache-control")).toContain("public");
    expect(body).not.toHaveProperty("adminAvailabilityConfig");
    expect(body.products[0]).not.toHaveProperty("cost");
    expect(settings).toHaveBeenCalledOnce();
  });

  it("uses one configuration read for staff and never caches a private answer", async () => {
    admin = true;
    const response = await read();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ adminAvailabilityConfig: config });
    expect(loadConfig).toHaveBeenCalledOnce();
    expect(status).toHaveBeenCalledWith(config);
    expect(settings).not.toHaveBeenCalled();
    expect(match).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("does not retain a catalogue snapshot from another revision", async () => {
    loadedRevision = 41;
    const response = await read();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.has("etag")).toBe(false);
    expect(put).not.toHaveBeenCalled();
  });
});
