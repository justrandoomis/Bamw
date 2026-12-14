/**
 * @vitest-environment node
 *
 * The chat's Durable Object stream, as each side of a conversation sees it.
 *
 *  - The assistant's reply carries its reasoning trace (`body.support`) for
 *    staff. Every HTTP read strips it for a member, but the stream sent the
 *    stored row to everyone, so the trace reached the member's browser anyway.
 *  - The stream said nothing between events. Phones and proxies close an SSE
 *    connection that has been silent for a minute or two, and whatever was
 *    broadcast before the browser reconnected was never seen.
 *  - `thread.updated` carried `{threadId, status}`, and the store chat reads
 *    `payload.thread` — so it never heard a conversation close or reopen.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./d1.server", () => ({ cfEnv: () => ({}) }));

const { ChatRealtimeDO, KEEPALIVE_MS, chatRealtime } = await import("./chat-realtime.server");

async function open(dobj: InstanceType<typeof ChatRealtimeDO>, viewer?: string) {
  const res = await dobj.fetch(
    new Request(`http://do/subscribe${viewer ? `?viewer=${viewer}` : ""}`),
  );
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const frames: string[] = [];
  return {
    frames,
    /** Read whatever is queued without waiting for more. */
    async drain() {
      for (;;) {
        const next = await Promise.race([
          reader.read(),
          new Promise<null>((r) => setTimeout(() => r(null), 0)),
        ]);
        if (!next || next.done) return frames;
        frames.push(decoder.decode(next.value));
      }
    },
    cancel: () => reader.cancel(),
  };
}

const broadcast = (dobj: InstanceType<typeof ChatRealtimeDO>, body: unknown) =>
  dobj.fetch(new Request("http://do/broadcast", { method: "POST", body: JSON.stringify(body) }));

afterEach(() => {
  vi.useRealTimers();
});

describe("a broadcast with a member copy", () => {
  it("sends staff the full event and the member the copy", async () => {
    const dobj = new ChatRealtimeDO({}, {});
    const member = await open(dobj, "member");
    const staff = await open(dobj, "admin");
    const full = {
      type: "message.created",
      payload: { message: { id: "m1", body: { text: "hi", support: { trace: "x" } } } },
    };
    const safe = {
      type: "message.created",
      payload: { message: { id: "m1", body: { text: "hi" } } },
    };
    await broadcast(dobj, { __fanout: 1, event: full, member: safe });

    const memberFrames = (await member.drain()).join("");
    const staffFrames = (await staff.drain()).join("");
    expect(memberFrames).toContain("event: message.created");
    expect(memberFrames).not.toContain("support");
    expect(staffFrames).toContain('"support"');
    await member.cancel();
    await staff.cancel();
  });

  it("treats a subscriber that names no viewer as a member", async () => {
    const dobj = new ChatRealtimeDO({}, {});
    const anonymous = await open(dobj);
    await broadcast(dobj, {
      __fanout: 1,
      event: { type: "x", payload: { secret: true } },
      member: null,
    });
    expect((await anonymous.drain()).join("")).toBe("");
    await anonymous.cancel();
  });

  it("still sends a plain event to everyone", async () => {
    const dobj = new ChatRealtimeDO({}, {});
    const member = await open(dobj, "member");
    await broadcast(dobj, { type: "read.update", payload: { threadId: "t" } });
    expect((await member.drain()).join("")).toContain("event: read.update");
    await member.cancel();
  });
});

describe("an idle stream", () => {
  it("is pinged while someone listens, and the timer stops when they leave", async () => {
    vi.useFakeTimers();
    const dobj = new ChatRealtimeDO({}, {});
    const member = await open(dobj, "member");
    vi.advanceTimersByTime(KEEPALIVE_MS);
    vi.useRealTimers();
    expect((await member.drain()).join("")).toContain("event: ping");
    await member.cancel();
    expect((dobj as unknown as { keepalive: unknown }).keepalive).toBeNull();
  });
});

describe("thread.updated", () => {
  it("carries both shapes, and a member-safe thread for members", async () => {
    const seen: { member: any[]; admin: any[] } = { member: [], admin: [] };
    const offM = chatRealtime.subscribe("thr_x", (e) => seen.member.push(e), "member");
    const offA = chatRealtime.subscribe("thr_x", (e) => seen.admin.push(e), "admin");
    await chatRealtime.broadcastThread({
      id: "thr_x",
      userId: "usr_1",
      userName: "x",
      subject: "s",
      status: "closed",
      mode: "RESOLVED",
      inactivityReminders: ["internal"],
      lastMessageAt: "2026-12-14T00:00:00.000Z",
      createdAt: "2026-12-14T00:00:00.000Z",
    });
    offM();
    offA();
    const [m] = seen.member;
    const [a] = seen.admin;
    expect(m.payload).toMatchObject({ threadId: "thr_x", status: "closed", mode: "RESOLVED" });
    expect(m.payload.thread).toMatchObject({ id: "thr_x", status: "closed" });
    expect(m.payload.thread.inactivityReminders).toBeUndefined();
    expect(a.payload.thread.inactivityReminders).toEqual(["internal"]);
  });
});
