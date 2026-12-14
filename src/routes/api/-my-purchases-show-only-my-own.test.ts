/**
 * @vitest-environment node
 *
 * «مشترياتي» against a real SQLite behind the D1 binding.
 *
 * What these pin:
 *  - the list holds the signed-in member's own items and nobody else's,
 *    cancelled orders left out;
 *  - the list carries no account data — no user name, password, code, PIN,
 *    stored ciphertext or cost — only whether account data exists;
 *  - a page is bounded whatever the request asks for, and the cursor walks
 *    the rest without repeating or skipping an order;
 *  - the account sheet returns the cards from the member's own order chat,
 *    matched to the line, and refuses another member's order — an admin's
 *    request on the store surface included.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

const db: FakeD1 = createSqliteD1();
(globalThis as Record<string, unknown>)["__TEST_D1__"] = db;

let viewer: { id: string; name: string; isAdmin?: boolean } | undefined;

vi.mock("@/lib/env.server", () => ({
  env: () => undefined,
  getEnv: () => ({ bananto: (globalThis as Record<string, unknown>)["__TEST_D1__"] }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));

vi.mock("@/lib/session.server", () => ({
  getSessionUser: vi.fn(async () => viewer),
  requireUser: vi.fn(async () => {
    if (!viewer) throw new Response("unauthorized", { status: 401 });
    return viewer;
  }),
}));

vi.mock("@/lib/rate-limit.server", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfter: 0, remaining: 1 })),
  rateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
}));

type Handler = (ctx: { request: Request }) => Promise<Response>;
let route: typeof import("./my-purchases");
const handlers = () =>
  route.Route.options.server!.handlers as unknown as { GET: Handler; POST: Handler };

const get = async (query = "") => {
  const res = await handlers().GET({
    request: new Request(`https://banan.to/api/my-purchases${query}`),
  });
  const text = await res.text();
  let body: any = {};
  try {
    body = JSON.parse(text || "{}");
  } catch {
    body = {};
  }
  return { status: res.status, text, body };
};
const post = async (payload: Record<string, unknown>) => {
  const res = await handlers().POST({
    request: new Request("https://banan.to/api/my-purchases", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
};

const member = { id: "usr_me", name: "أنا" };
const other = { id: "usr_other", name: "غيري" };
const admin = { id: "usr_admin", name: "المدير", isAdmin: true };

const SECRET_PASSWORD = "Hunter2-secret-pass";
const SECRET_EMAIL = "zelda.account@example.com";
const SECRET_CODE = "ESHOP-CODE-1234-5678";
const SECRET_CIPHER = "enc:v1:ciphertext-never-leaves";

function seedOrder(
  id: string,
  userId: string,
  createdAt: string,
  extra: Record<string, unknown> = {},
  items?: Record<string, unknown>[],
) {
  const doc = {
    id,
    code: `BN-${id}`,
    userId,
    userName: "x",
    items: items ?? [
      {
        id: `itm_${id}`,
        productId: "p_zelda",
        title: "زيلدا",
        kind: "account",
        quantity: 1,
        unitPrice: 30000,
        unitCost: 21000,
        deliveryEmail: SECRET_EMAIL,
        deliveryPasswordEnc: SECRET_CIPHER,
        credsSentAt: createdAt,
      },
    ],
    total: 30000,
    currency: "IQD",
    status: "processing",
    paymentStatus: "paid",
    needsAddress: false,
    threadId: `thr_${id}`,
    createdAt,
    updatedAt: createdAt,
    events: [],
    ...extra,
  };
  db.raw
    .prepare(
      `INSERT INTO orders (id, code, user_id, doc, status, payment_status, total, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'paid', 30000, ?, ?)`,
    )
    .run(id, doc.code, userId, JSON.stringify(doc), String(doc.status), createdAt, createdAt);
}

function seedMessage(
  threadId: string,
  id: string,
  kind: string,
  body: Record<string, unknown>,
  at: string,
) {
  const doc = { id, threadId, senderRole: "admin", senderName: "حيدر", kind, body, createdAt: at };
  db.raw
    .prepare(`INSERT INTO messages (id, thread_id, doc, created_at) VALUES (?, ?, ?, ?)`)
    .run(id, threadId, JSON.stringify(doc), at);
}

const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 3_600_000).toISOString();

beforeAll(async () => {
  const { ensureSchema } = await import("@/lib/d1.server");
  await ensureSchema();
  db.raw.exec(`CREATE TABLE IF NOT EXISTS order_delivery_items (
    id TEXT PRIMARY KEY, order_id TEXT NOT NULL, order_item_id TEXT, product_id TEXT,
    slot_number INTEGER, kind TEXT NOT NULL DEFAULT 'account', status TEXT NOT NULL DEFAULT 'draft',
    username TEXT, password_enc TEXT, archived_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.raw.exec(`CREATE TABLE IF NOT EXISTS order_delivery_issues (
    id TEXT PRIMARY KEY, order_id TEXT NOT NULL, delivery_item_id TEXT, opened_by_user_id TEXT NOT NULL,
    reason TEXT, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL)`);
  route = await import("./my-purchases");
});

beforeEach(() => {
  for (const table of [
    "messages",
    "orders",
    "order_delivery_items",
    "order_delivery_issues",
    "product_index",
  ]) {
    db.raw.exec(`DELETE FROM ${table}`);
  }
  viewer = member;
});

describe("the purchases list", () => {
  it("asks for a signed-in member", async () => {
    viewer = undefined;
    expect((await get()).status).toBe(401);
  });

  it("holds only the member's own items, without cancelled orders", async () => {
    seedOrder("mine", member.id, at(1));
    seedOrder("theirs", other.id, at(2));
    seedOrder("cancelled", member.id, at(3), { status: "cancelled" });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: any) => i.orderId)).toEqual(["mine"]);
    expect(res.body.nextCursor).toBeNull();
  });

  it("is the member's own list even when an admin asks", async () => {
    seedOrder("mine", member.id, at(1));
    viewer = admin;
    expect((await get()).body.items).toEqual([]);
  });

  it("carries no account data, ciphertext or cost — only that account data exists", async () => {
    seedOrder("mine", member.id, at(1));
    db.raw
      .prepare(
        `INSERT INTO order_delivery_items (id, order_id, order_item_id, status, username, password_enc, created_at, updated_at)
         VALUES ('d1', 'mine', 'itm_mine', 'sent', ?, ?, ?, ?)`,
      )
      .run(SECRET_EMAIL, SECRET_CIPHER, at(1), at(1));
    const res = await get();
    for (const secret of [SECRET_EMAIL, SECRET_PASSWORD, SECRET_CIPHER, "21000"]) {
      expect(res.text).not.toContain(secret);
    }
    const [item] = res.body.items;
    expect(item).toMatchObject({ delivery: "delivered", hasAccountData: true });
    for (const field of [
      "deliveryEmail",
      "deliveryPasswordEnc",
      "password",
      "unitCost",
      "username",
    ]) {
      expect(item).not.toHaveProperty(field);
    }
  });

  it("names the catalogue's English title when the product is still listed", async () => {
    seedOrder("mine", member.id, at(1));
    db.raw
      .prepare(
        `INSERT INTO product_index (id, title_en, platform, image) VALUES ('p_zelda', 'Zelda', 'switch', '')`,
      )
      .run();
    expect((await get()).body.items[0]).toMatchObject({ titleEn: "Zelda", platform: "Switch" });
  });

  it("bounds a page whatever is asked, and the cursor walks the rest once", async () => {
    for (let i = 0; i < 35; i += 1) seedOrder(`o${String(i).padStart(2, "0")}`, member.id, at(i));
    const first = await get("?limit=1000");
    expect(first.body.items).toHaveLength(30);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await get(`?before=${encodeURIComponent(first.body.nextCursor)}`);
    expect(second.body.items).toHaveLength(5);
    expect(second.body.nextCursor).toBeNull();
    const seen = [...first.body.items, ...second.body.items].map((i: any) => i.orderId);
    expect(new Set(seen).size).toBe(35);
    expect(seen[0]).toBe("o34");
    expect(seen[34]).toBe("o00");
  });

  it("reads a page in four statements, whatever its size", async () => {
    for (let i = 0; i < 12; i += 1) seedOrder(`o${i}`, member.id, at(i));
    db.reset();
    await get();
    const reads = db.log.filter((sql) => /^\s*select/i.test(sql));
    // the orders, their delivery slots, their open issues, the catalogue titles
    expect(reads.filter((sql) => /orders|order_delivery|product_index/.test(sql))).toHaveLength(4);
    expect(reads.every((sql) => /\bLIMIT\b|WHERE id IN/i.test(sql))).toBe(true);
  });

  it("keeps orders placed in the same instant on the right pages", async () => {
    for (let i = 0; i < 4; i += 1) seedOrder(`same${i}`, member.id, at(1));
    const first = await get("?limit=3");
    const second = await get(`?limit=3&before=${encodeURIComponent(first.body.nextCursor)}`);
    const seen = [...first.body.items, ...second.body.items].map((i: any) => i.orderId);
    expect(seen.sort()).toEqual(["same0", "same1", "same2", "same3"]);
  });

  it("ignores a cursor it did not write", async () => {
    seedOrder("mine", member.id, at(1));
    expect((await get("?before=junk")).body.items).toHaveLength(1);
  });
});

describe("the account sheet", () => {
  it("returns the cards posted for that line in the member's own order chat", async () => {
    seedOrder("mine", member.id, at(1), {}, [
      { id: "itm_a", productId: "p1", title: "زيلدا", kind: "account", quantity: 1, unitPrice: 1 },
      {
        id: "itm_b",
        productId: "p2",
        title: "بطاقة",
        kind: "digital_code",
        quantity: 1,
        unitPrice: 1,
      },
    ]);
    seedMessage(
      "thr_mine",
      "m1",
      "item_credentials",
      { itemId: "itm_a", title: "زيلدا", email: SECRET_EMAIL, password: SECRET_PASSWORD },
      at(2),
    );
    seedMessage(
      "thr_mine",
      "m2",
      "item_credentials",
      { itemId: "itm_b", title: "بطاقة", code: SECRET_CODE, pin: "4321" },
      at(3),
    );
    seedMessage("thr_mine", "m3", "text", { text: "مرحبا" }, at(4));

    const account = await post({ action: "account", orderId: "mine", itemId: "itm_a" });
    expect(account.status).toBe(200);
    expect(account.body.cards).toEqual([
      expect.objectContaining({ accountUser: SECRET_EMAIL, password: SECRET_PASSWORD }),
    ]);

    const code = await post({ action: "account", orderId: "mine", itemId: "itm_b" });
    expect(code.body.cards).toEqual([expect.objectContaining({ code: SECRET_CODE, pin: "4321" })]);
    expect(code.body.cards[0]).not.toHaveProperty("password");
  });

  it("never shows a stored ciphertext as a password", async () => {
    seedOrder("mine", member.id, at(1));
    seedMessage(
      "thr_mine",
      "m1",
      "item_credentials",
      { itemId: "itm_mine", email: SECRET_EMAIL, password: SECRET_CIPHER },
      at(2),
    );
    const res = await post({ action: "account", orderId: "mine", itemId: "itm_mine" });
    expect(JSON.stringify(res.body)).not.toContain(SECRET_CIPHER);
    expect(res.body.cards[0]).toMatchObject({ accountUser: SECRET_EMAIL, protectedPassword: true });
  });

  it("offers a legacy account's password through the reveal path, not in this answer", async () => {
    seedOrder("mine", member.id, at(1));
    const res = await post({ action: "account", orderId: "mine", itemId: "itm_mine" });
    expect(res.body).toEqual({
      cards: [],
      legacy: { accountUser: SECRET_EMAIL, passwordAvailable: true },
    });
  });

  it("refuses another member's order, and an admin's request for it", async () => {
    seedOrder("theirs", other.id, at(1));
    seedMessage(
      "thr_theirs",
      "m1",
      "item_credentials",
      { itemId: "itm_theirs", email: SECRET_EMAIL, password: SECRET_PASSWORD },
      at(2),
    );
    const asMember = await post({ action: "account", orderId: "theirs", itemId: "itm_theirs" });
    expect(asMember.status).toBe(404);
    expect(JSON.stringify(asMember.body)).not.toContain(SECRET_PASSWORD);
    viewer = admin;
    expect(
      (await post({ action: "account", orderId: "theirs", itemId: "itm_theirs" })).status,
    ).toBe(404);
  });

  it("refuses a line that is not on the order", async () => {
    seedOrder("mine", member.id, at(1));
    expect((await post({ action: "account", orderId: "mine", itemId: "itm_nope" })).status).toBe(
      404,
    );
  });
});
