/**
 * @vitest-environment node
 */
/**
 * «تم تغيير كلمة مرور حسابك» — told on Telegram when the member linked it, and
 * by email when email is switched on and the address can receive mail. It
 * says that the password changed and what to do if that was not them; it never
 * carries the password, the stored hash, or anything a reader could use.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const PASSWORD = "the-new-secret-42";
const HASH = "pbkdf2-sha256:60000:c2FsdHNhbHRzYWx0:ZGlnZXN0ZGlnZXN0ZGlnZXN0";

const state = vi.hoisted(() => ({
  user: undefined as Record<string, unknown> | undefined,
  chatId: undefined as string | undefined,
  emailOn: true,
  telegramSends: [] as unknown[][],
  emails: [] as Record<string, unknown>[],
  telegramFails: false,
}));

vi.mock("./db.server", () => ({
  findUserById: vi.fn(async () => state.user),
}));

vi.mock("./telegram-notifications.server", () => ({
  getUserTelegramChatId: vi.fn(async () => state.chatId),
}));

vi.mock("./telegram.server", () => ({
  escapeHtml: (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;"),
  telegramPublicOrigin: () => "https://banan.to",
  sendTelegramMessage: vi.fn(async (...args: unknown[]) => {
    if (state.telegramFails) throw new Error("telegram down");
    state.telegramSends.push(args);
    return { ok: true };
  }),
}));

vi.mock("@/services/email/resend", () => ({
  emailConfigured: () => state.emailOn,
  isDeliverableEmail: (email: string) => Boolean(email) && !email.endsWith(".banana.local"),
  escapeEmailHtml: (value: string) => value.replace(/</g, "&lt;"),
  sendEmail: vi.fn(async (message: Record<string, unknown>) => {
    state.emails.push(message);
    return { success: true };
  }),
}));

const { sendPasswordChangedNotice } = await import("./password-notice.server");

beforeEach(() => {
  state.user = {
    id: "usr_1",
    name: "Ali",
    email: "ali@example.com",
    passwordHash: HASH,
  };
  state.chatId = "777";
  state.emailOn = true;
  state.telegramSends = [];
  state.emails = [];
  state.telegramFails = false;
});

describe("the password notice", () => {
  it("reaches Telegram and email, and carries neither the password nor its hash", async () => {
    const result = await sendPasswordChangedNotice("usr_1");
    expect(result).toEqual({ telegram: true, email: true });

    expect(state.telegramSends).toHaveLength(1);
    expect(state.telegramSends[0]![0]).toBe("777");
    expect(String(state.telegramSends[0]![1])).toContain("تم تغيير كلمة مرور حسابك");

    expect(state.emails).toHaveLength(1);
    const email = state.emails[0]!;
    expect(email["to"]).toBe("ali@example.com");
    expect(String(email["subject"])).toContain("تم تغيير كلمة مرور حسابك");
    expect(String(email["idempotencyKey"])).toMatch(/^password-changed-usr_1-[0-9a-f]{16}$/);

    const everything = JSON.stringify([state.telegramSends, state.emails]);
    expect(everything).not.toContain(PASSWORD);
    expect(everything).not.toContain(HASH);
    expect(everything).not.toContain("c2FsdHNhbHRzYWx0");
    expect(everything).not.toContain("ZGlnZXN0ZGlnZXN0ZGlnZXN0");
  });

  it("says a first password was added, and a reset was a reset", async () => {
    await sendPasswordChangedNotice("usr_1", { kind: "created" });
    await sendPasswordChangedNotice("usr_1", { kind: "reset" });
    expect(String(state.telegramSends[0]![1])).toContain("تمت إضافة كلمة مرور إلى حسابك");
    expect(String(state.telegramSends[1]![1])).toContain("تمت إعادة تعيين كلمة مرور حسابك");
  });

  it("skips what the member does not have: no Telegram link, no real address, email off", async () => {
    state.chatId = undefined;
    state.user = { ...state.user, email: "9647701234567@phone.banana.local" };
    expect(await sendPasswordChangedNotice("usr_1")).toEqual({ telegram: false, email: false });

    state.user = { ...state.user, email: "ali@example.com" };
    state.emailOn = false;
    expect(await sendPasswordChangedNotice("usr_1")).toEqual({ telegram: false, email: false });
    expect(state.telegramSends).toHaveLength(0);
    expect(state.emails).toHaveLength(0);
  });

  it("never throws: a Telegram outage still lets the email go", async () => {
    state.telegramFails = true;
    await expect(sendPasswordChangedNotice("usr_1")).resolves.toEqual({
      telegram: false,
      email: true,
    });
    state.user = undefined;
    await expect(sendPasswordChangedNotice("usr_missing")).resolves.toEqual({
      telegram: false,
      email: false,
    });
  });
});
