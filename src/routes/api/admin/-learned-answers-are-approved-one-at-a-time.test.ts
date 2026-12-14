/**
 * @vitest-environment node
 *
 * «إجابات البوت»: every change names the answer it changes.
 *
 * Through the real handler and a real SQLite database. The old endpoint took
 * the whole list from the screen and wrote it back, so an admin approving one
 * answer on a screen opened before the nightly learning run erased everything
 * that run had learned. Now each action is applied to the list as it is.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteD1, type FakeD1 } from "@/test/sqlite-d1";

const db: FakeD1 = createSqliteD1();
(globalThis as Record<string, unknown>)["__KB_API_D1__"] = db;

vi.mock("@/lib/env.server", () => ({
  env: () => undefined,
  getEnv: () => ({ bananto: (globalThis as Record<string, unknown>)["__KB_API_D1__"] }),
  getBinding: () => undefined,
  publishEnv: () => undefined,
}));

const session = vi.hoisted(() => ({ admin: true }));
vi.mock("@/lib/session.server", () => {
  const denied = () =>
    new Response(JSON.stringify({ error: "forbidden" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  return {
    getSessionUser: vi.fn(async () => ({ id: "usr_admin", isAdmin: session.admin })),
    requireUser: vi.fn(async () => ({ id: "usr_admin" })),
    requireAdmin: vi.fn(async () => {
      if (!session.admin) throw denied();
      return { id: "usr_admin", name: "سارة", isAdmin: true };
    }),
  };
});

type Handler = (ctx: { request: Request }) => Promise<Response>;
let GET: Handler;
let POST: Handler;
type Db = typeof import("@/lib/db.server");
let store: Db;

const post = async (payload: Record<string, unknown>) => {
  const res = await POST({
    request: new Request("https://banan.to/api/admin/knowledge-base", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  });
  return { status: res.status, data: (await res.json()) as Record<string, any> };
};
const get = async (query = "") => {
  const res = await GET({
    request: new Request(`https://banan.to/api/admin/knowledge-base${query}`),
  });
  return { status: res.status, data: (await res.json()) as Record<string, any> };
};

async function list() {
  store.invalidateStoreCache();
  return ((await store.getStoreSettings())["kbArticles"] ?? []) as Record<string, any>[];
}
async function seed(rows: Record<string, unknown>[]) {
  await store.updateStore((doc) => ({
    ...doc,
    settings: { ...(doc.settings ?? {}), kbArticles: rows },
  }));
}

beforeAll(async () => {
  const { ensureSchema } = await import("@/lib/d1.server");
  await ensureSchema();
  store = await import("@/lib/db.server");
  const handlers = (await import("./knowledge-base")).Route.options.server!.handlers as {
    GET: Handler;
    POST: Handler;
  };
  GET = handlers.GET;
  POST = handlers.POST;
});

beforeEach(async () => {
  session.admin = true;
  await seed([
    {
      id: "p1",
      title: "اللعبة تطلب انترنت",
      match: "تطلب انترنت",
      steps: "شغل وضع الطيران",
      status: "pending_review",
      origin: "mined",
      usageCount: 3,
    },
    {
      id: "p2",
      title: "التحميل واقف",
      match: "التحميل واقف",
      steps: "اوقفه وشغله",
      status: "pending_review",
      origin: "mined",
      usageCount: 1,
    },
    { id: "a1", title: "الجهاز الرئيسي", match: "بريمري", steps: "اكتب لنا", status: "approved" },
    { id: "old", title: "صف قديم بلا حالة", match: "قديم", steps: "خطوة" },
  ]);
});

describe("the answers endpoint", () => {
  it("is for admins only", async () => {
    session.admin = false;
    expect((await get()).status).toBe(403);
    expect((await post({ action: "approve", id: "p1" })).status).toBe(403);
    expect((await list()).find((row) => row.id === "p1")!.status).toBe("pending_review");
  });

  it("lists with counts by state; the badge asks for the counts only", async () => {
    const { data } = await get();
    expect(data.counts).toEqual({ pending: 2, approved: 2, disabled: 0, total: 4 });
    expect(data.articles).toHaveLength(4);
    expect(data.mining).toMatchObject({ history: true });
    const summary = await get("?summary=1");
    expect(summary.data).toEqual({ counts: data.counts });
  });

  it("approve, reject and delete change only the named answer", async () => {
    const approved = await post({ action: "approve", id: "p1" });
    expect(approved.status).toBe(200);
    expect(approved.data.counts).toMatchObject({ pending: 1, approved: 3 });
    let rows = await list();
    expect(rows.find((row) => row.id === "p1")).toMatchObject({
      status: "approved",
      reviewedBy: "سارة",
    });
    expect(rows.find((row) => row.id === "p2")!.status).toBe("pending_review");

    await post({ action: "reject", id: "p2" });
    await post({ action: "delete", id: "old" });
    rows = await list();
    expect(rows.map((row) => [row.id, row.status ?? null])).toEqual([
      ["p1", "approved"],
      ["p2", "disabled"],
      ["a1", "approved"],
    ]);
    expect((await post({ action: "approve", id: "nope" })).status).toBe(404);
  });

  it("an answer learned after the screen was opened survives an approval", async () => {
    // The screen has p1/p2/a1/old. Meanwhile the learning job adds one.
    await store.updateStore((doc) => ({
      ...doc,
      settings: {
        ...(doc.settings ?? {}),
        kbArticles: [
          ...(((doc.settings as Record<string, unknown>)["kbArticles"] as unknown[]) ?? []),
          { id: "p3", title: "جديد", match: "جديد", steps: "x", status: "pending_review" },
        ],
      },
    }));
    await post({ action: "approve", id: "p2" });
    const rows = await list();
    expect(rows.map((row) => row.id)).toEqual(["p1", "p2", "a1", "old", "p3"]);
  });

  it("the old whole-list save is gone", async () => {
    const replaced = await post({ articles: [] });
    expect(replaced.status).toBe(400);
    expect(
      await post({ action: "save", article: { id: "p1", title: "x", steps: "y" } }),
    ).toMatchObject({
      status: 400,
    });
    expect(await list()).toHaveLength(4);
  });

  it("edit then approve keeps the admin's words; secrets are refused and nothing is written", async () => {
    const edited = await post({
      action: "update",
      id: "p1",
      approve: true,
      article: {
        title: "خطأ 2124-4508 عند الدخول",
        match: "يطلع خطأ 2124-4508\nما يقبل الدخول",
        steps: "مرحباً، اضغط 2 ثم ادخل الرقم 1234 من القائمة\nأعد تشغيل الجهاز",
        escalate: false,
      },
    });
    expect(edited.status).toBe(200);
    const row = (await list()).find((item) => item.id === "p1")!;
    expect(row).toMatchObject({
      status: "approved",
      title: "خطأ 2124-4508 عند الدخول",
      steps: "مرحباً، اضغط 2 ثم ادخل الرقم 1234 من القائمة\nأعد تشغيل الجهاز",
    });

    const refused = await post({
      action: "update",
      id: "p2",
      article: { title: "x", steps: "الباسورد: Banana 2024 xyz! وادخل" },
    });
    expect(refused).toMatchObject({ status: 400, data: { field: "steps" } });
    expect((await list()).find((item) => item.id === "p2")!.steps).toBe("اوقفه وشغله");
  });

  it("an answer written by hand goes live at once", async () => {
    const created = await post({
      action: "create",
      article: { title: "طرق الدفع", match: "شلون ادفع", steps: "زين كاش\nآسيا حوالة" },
    });
    expect(created.status).toBe(200);
    const rows = await list();
    expect(rows[0]).toMatchObject({ title: "طرق الدفع", status: "approved", origin: "admin" });
    expect(rows).toHaveLength(5);
  });

  it("bulk approve, reject and delete", async () => {
    expect(
      (await post({ action: "bulk", op: "approve", ids: ["p1", "p2"] })).data.counts,
    ).toMatchObject({
      pending: 0,
      approved: 4,
    });
    await post({ action: "bulk", op: "reject", ids: ["a1"] });
    await post({ action: "bulk", op: "delete", ids: ["old", "p2"] });
    expect((await list()).map((row) => [row.id, row.status])).toEqual([
      ["p1", "approved"],
      ["a1", "disabled"],
    ]);
    expect((await post({ action: "bulk", op: "approve", ids: [] })).status).toBe(400);
  });

  it("«تعلّم الآن» runs the learning job and answers with the right names", async () => {
    const { status, data } = await post({ action: "mine" });
    expect(status).toBe(200);
    expect(data).toMatchObject({ ok: true, busy: false, done: true, added: 0, merged: 0 });
    expect(data.counts).toMatchObject({ pending: 2, total: 4 });
    expect(data.mining).toMatchObject({ inProgress: false, history: false });
  });
});
