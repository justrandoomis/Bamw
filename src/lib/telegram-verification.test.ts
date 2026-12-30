import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { watchTelegramVerification } from "./telegram-verification";

vi.mock("./api", () => ({ api: { telegramLinkStatus: vi.fn() } }));
const status = vi.mocked(api.telegramLinkStatus);

describe("watching Telegram ownership proof", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    status.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["verified", "expired", "unknown", "failed"] as const)(
    "recovers after interruption and stops on %s",
    async (end) => {
      status.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ status: end });
      const done = vi.fn();
      const cancel = watchTelegramVerification("session", done);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(status).toHaveBeenCalledTimes(2);
      expect(done).toHaveBeenCalledExactlyOnceWith(end);
      cancel();
    },
  );

  it("keeps both browser and Mini App below the limit for a full session", async () => {
    status.mockResolvedValue({ status: "contact_required" });
    const cancel = watchTelegramVerification("session", vi.fn());
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    cancel();
    expect(status.mock.calls.length * 2).toBeLessThan(120);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never overlaps checks and ignores late replies after unmount", async () => {
    let resolve!: (result: { status: "verified" }) => void;
    status.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const done = vi.fn();
    const cancel = watchTelegramVerification("session", done);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(status).toHaveBeenCalledOnce();
    cancel();
    resolve({ status: "verified" });
    await vi.advanceTimersByTimeAsync(1);
    expect(done).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
