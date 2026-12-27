/** @vitest-environment node */
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { createSqliteD1 } from "@/test/sqlite-d1";

// Only the purchase snapshot and supplier metadata are available. A preview
// must work without any delivery, credential, queue or preparation tables.
const db = createSqliteD1([
  `CREATE TABLE order_items (id TEXT, order_id TEXT, product_id TEXT, product_title TEXT, created_at TEXT);
   CREATE TABLE product_admin_metadata (product_id TEXT PRIMARY KEY, supplier_name_zh_cn TEXT);
   INSERT INTO order_items VALUES
     ('a', 'one', '1', 'Game', '2026-01-01'),
     ('b', 'one', '2', 'Second', '2026-01-02'),
     ('c', 'other', '1', 'Other order', '2026-01-03');
   INSERT INTO product_admin_metadata VALUES ('1', '游戏');`,
]);

vi.mock("@/lib/env.server", () => ({
  getEnv: () => ({ bananto: db }),
  env: () => undefined,
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));

const requireAdmin = vi.fn(async () => ({ id: "admin", isAdmin: true }));
vi.mock("@/lib/session.server", () => ({ requireAdmin }));

const { Route } = await import("./admin.orders");
type Handler = (ctx: { request: Request }) => Promise<Response>;
const { GET } = Route.options.server!.handlers as unknown as { GET: Handler };
const preview = () =>
  GET({
    request: new Request("https://example.test/api/admin/orders?deliveryPreview=1&orderId=one"),
  });

beforeEach(() => db.reset());
afterAll(() => db.close());

it.each([401, 403])("refuses the preview before reading any names (%i)", async (status) => {
  requireAdmin.mockRejectedValueOnce(new Response(null, { status }));
  expect((await preview()).status).toBe(status);
  expect(db.log).toHaveLength(0);
});

it("reads only the requested order's private copy targets in a single query", async () => {
  const response = await preview();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({
    orderId: "one",
    items: [
      { id: "a", productId: "1", productTitle: "Game", supplierNameZhCn: "游戏" },
      { id: "b", productId: "2", productTitle: "Second", supplierNameZhCn: "" },
    ],
  });
  expect(db.log).toEqual([expect.stringMatching(/^SELECT /i)]);
});
