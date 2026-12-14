/**
 * The chat's server functions, beside the route.
 *
 *  - `sendMessage` had no caller since the inbox moved to `POST /api/chat`, and
 *    was still a public endpoint that stored any `kind` and `body` it was given
 *    — a way round every check the route makes. It is gone.
 *  - `getThreadMessages` never redacted, so a member calling it read the
 *    assistant's reasoning trace that the route strips.
 *  - `getAdminThreads` ran the inactivity sweep on every poll, alongside the
 *    minute cron's — two sweeps at once posted the same notice twice — and
 *    read every conversation the shop has ever had.
 *  - The admin inbox's OTP box sends the code to the order's own conversation,
 *    not to whichever thread is on screen.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const fns = source("src/lib/support.functions.ts");

describe("support.functions", () => {
  it("has no message-sending server function", () => {
    expect(fns).not.toMatch(/export const sendMessage\b/);
  });

  it("redacts messages for anyone who is not staff", () => {
    const handler = fns.slice(
      fns.indexOf("export const getThreadMessages"),
      fns.indexOf("export const markThreadAsRead"),
    );
    expect(handler).toContain(
      "isAdmin ? result.messages : result.messages.map(redactMessageForMember)",
    );
  });

  it("lists the inbox without sweeping, and without the whole history", () => {
    const handler = fns.slice(
      fns.indexOf("export const getAdminThreads"),
      fns.indexOf("export const skipQueueThread"),
    );
    expect(handler).not.toContain("processInactivityAndQueue");
    expect(handler).not.toContain("listThreads()");
    expect(handler).toContain("listAdminInboxThreads()");
  });
});

describe("the inbox's OTP box", () => {
  it("names the order's own conversation, never just the one on screen", () => {
    const view = source("src/components/admin/inbox/ActiveConversation.tsx");
    const send = view.slice(
      view.indexOf("const sendOtp ="),
      view.indexOf('action: "send_verification_code"'),
    );
    expect(send).not.toContain("threadId: thread?.id,");
    expect(send).toContain("linkedOrder.threadId");
  });
});

describe("the chat route", () => {
  const chat = source("src/routes/api/chat.ts");

  it("never echoes the database's error to the browser", () => {
    expect(chat).not.toContain("d1_error:");
  });

  it("has no unbounded read of a whole conversation", () => {
    expect(chat).not.toMatch(/\bgetMessages\(/);
  });
});
