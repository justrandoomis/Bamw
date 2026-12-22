/** @vitest-environment node */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendTelegramMessage, sendTelegramPhoto } from "./telegram.server";
import { sendEmail } from "../services/email/resend";

vi.mock("./env.server", () => ({
  env: (name: string) => ({
    TELEGRAM_BOT_TOKEN: "synthetic-private-token-canary",
    RESEND_API_KEY: "synthetic-email-canary",
    EMAIL_FROM: "staging@example.invalid",
  } as Record<string, string>)[name],
}));

const transport = vi.fn<typeof fetch>();
beforeEach(() => {
  transport.mockReset();
  vi.stubGlobal("fetch", transport);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  const logs = JSON.stringify([vi.mocked(console.error).mock.calls, vi.mocked(console.warn).mock.calls]);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(logs).not.toMatch(/canary|example\.invalid|\/bot/i);
});

it("keeps Telegram request URLs out of network errors for messages and photos", async () => {
  transport.mockImplementation(async url => { throw new Error(String(url)); });
  expect((await sendTelegramMessage(1, "canary")).error).toBe("NETWORK_ERROR");
  expect((await sendTelegramPhoto(1, new Uint8Array([1]), {})).error).toBe("NETWORK_ERROR");
  expect(transport).toHaveBeenCalledTimes(2);
});

it("retries a rejected Telegram keyboard without logging provider text", async () => {
  transport.mockResolvedValueOnce(Response.json({ ok: false, description: "BUTTON_INVALID canary" }, {status: 400}))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  const sent = await sendTelegramMessage(1, "notice", {reply_markup: {inline_keyboard: []}});
  expect(sent.ok).toBe(true);
  expect(JSON.parse(String(transport.mock.calls[1]?.[1]?.body))).not.toHaveProperty("reply_markup");
});

it("preserves the Resend idempotency key across rate limits without logging private details", async () => {
  transport.mockResolvedValueOnce(Response.json({ message: "canary" }, {status: 429}))
    .mockResolvedValueOnce(Response.json({ id: "accepted" }));
  const message = {to:"member@example.invalid", subject:"order", text:"canary", idempotencyKey:"order-1"};
  expect((await sendEmail(message)).errorCode).toBe("EMAIL_RATE_LIMITED");
  expect((await sendEmail(message)).success).toBe(true);
  expect(transport.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key")))
    .toEqual(["order-1","order-1"]);
});
