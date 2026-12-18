import {nudgeDue} from "./nudgeMemory";
/**
 * @vitest-environment jsdom
 *
 * «نخبرك عندما نرد؟»
 *
 * The chat asks how the member wants to hear back, and the rules held here:
 *
 *   - never on load — only after a message the member watched go out comes
 *     back confirmed (a permission prompt on load is the one browsers learn
 *     to auto-block, and the member does not yet know why we ask);
 *   - the best channel first: the browser, one tap, its permission prompt
 *     coming from that tap; then Telegram if it is not linked; then email;
 *   - «لاحقاً» is remembered, and a channel already reaching the member hides
 *     the card altogether — so a linked member inside Telegram never sees it.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const status = {
  get reach(){return {level:telegramReachable?"instant":"none",telegram:telegramReachable?"on":"off",browser:"off",email:"muted"}},
  push: {
    enabled: true,
    publicKey:
      "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    devices: 0,
  },
  email: { configured: true, enabled: true, address: "a•••@example.com" },
  preferences: { orders: true, messages: true, promotions: true },
  channels: { browser: true, email: true, telegram: true },
};
let telegramReachable = false;

const apiFetch = vi.fn(async (url: string, init?: RequestInit) => {
  if (url === "/api/notifications" && !init) return status;
  return { ok: true, subscribed: true };
});
const updateProfile = vi.fn(async (_patch: unknown) => ({ user: {} }));

vi.mock("@/lib/api", () => ({
  api: {
    fetch: (url: string, init?: RequestInit) => apiFetch(url, init),
    telegramStatus: async () => ({
      linked: telegramReachable,
      reachable: telegramReachable,
      telegram_username: null,
      linked_at: null,
      bot_username: "Bananto_store_bot",
    }),
    telegramLink: async () => ({
      ok: true,
      bot_username: "Bananto_store_bot",
      deep_link: "https://t.me/Bananto_store_bot?start=tok_abc123",
      expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    }),
    updateProfile: (patch: unknown) => updateProfile(patch),
  },
}));

const { default: ReplyNotifyCard } = await import("./ReplyNotifyCard");
const ask = await import("./replyNotifyAsk");
const { useI18n } = await import("@/i18n");

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ReplyNotifyCard />
    </QueryClientProvider>,
  );
}

const SLOW = { timeout: 4000 };

beforeEach(() => {
  useI18n.setState({ lang: "ar" });
  localStorage.clear();
  telegramReachable = false;
  apiFetch.mockClear();
  updateProfile.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as { PushManager?: unknown }).PushManager;
  delete (window as { Notification?: unknown }).Notification;
});

describe("when the chat asks", () => {
  type M = { id: string; clientMessageId?: string; sender: string; status?: string };
  const history: M[] = [
    { id: "m1", sender: "user", status: "sent" },
    { id: "m2", sender: "ai", status: "sent" },
  ];

  it("is not on load, however much history the thread opens with", () => {
    const { result } = renderHook(({ messages }) => ask.useMemberJustSent(messages, "thr_1"), {
      initialProps: { messages: history },
    });
    expect(result.current).toBe(false);
  });

  it("is once a message the member watched go out comes back confirmed", () => {
    const { result, rerender } = renderHook(
      ({ messages }) => ask.useMemberJustSent(messages, "thr_1"),
      { initialProps: { messages: history } },
    );
    rerender({
      messages: [
        ...history,
        { id: "c1", clientMessageId: "c1", sender: "user", status: "sending" },
      ],
    });
    expect(result.current).toBe(false);
    rerender({
      messages: [
        ...history,
        { id: "srv_9", clientMessageId: "c1", sender: "user", status: "sent" },
      ],
    });
    expect(result.current).toBe(true);
  });

  it("is also when the live echo replaces the sending bubble under its server id", () => {
    const { result, rerender } = renderHook(
      ({ messages }) => ask.useMemberJustSent(messages, "thr_1"),
      { initialProps: { messages: history } },
    );
    rerender({
      messages: [
        ...history,
        { id: "c4", clientMessageId: "c4", sender: "user", status: "sending" },
      ],
    });
    expect(result.current).toBe(false);
    rerender({ messages: [...history, { id: "srv_10", sender: "user", status: "sent" }] });
    expect(result.current).toBe(true);
  });

  it("is not for a message that failed to send", () => {
    const { result, rerender } = renderHook(
      ({ messages }) => ask.useMemberJustSent(messages, "thr_1"),
      { initialProps: { messages: history } },
    );
    rerender({ messages: [...history, { id: "c2", sender: "user", status: "sending" }] });
    rerender({ messages: [...history, { id: "c2", sender: "user", status: "failed" }] });
    expect(result.current).toBe(false);
  });

  it("starts over in another conversation", () => {
    const { result, rerender } = renderHook(
      ({ messages, thread }) => ask.useMemberJustSent(messages, thread),
      { initialProps: { messages: history, thread: "thr_1" } },
    );
    rerender({ messages: [{ id: "c3", sender: "user", status: "sending" }], thread: "thr_1" });
    rerender({ messages: [{ id: "c3", sender: "user", status: "sent" }], thread: "thr_1" });
    expect(result.current).toBe(true);
    rerender({ messages: history, thread: "thr_2" });
    expect(result.current).toBe(false);
  });

  it("is wired into the chat that way, and the card is loaded only then", () => {
    const chat = readFileSync("src/components/ChatView.tsx", "utf8");
    expect(chat).toContain(
      'lazyWithRetry(() => import("@/components/notifications/ReplyNotifyCard"))',
    );
    expect(chat).toContain("useMemberJustSent(serverMessages, threadId)");
    expect(chat).toContain("askHowToNotify && notifyAnchor");
    expect(chat).not.toMatch(/^import ReplyNotifyCard/m);
    const orderChat = readFileSync("src/components/OrderChat.tsx", "utf8");
    expect(orderChat).toContain('lazy(() => import("@/components/notifications/ReplyNotifyCard"))');
    expect(orderChat).toContain("if (!isAdmin) setAskHowToNotify(true);");
  });
});

describe("«لاحقاً»", () => {
  it("keeps the card away for two weeks on this device", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    const now = Date.UTC(2026, 11, 13);
    expect(ask.askSnoozed(storage, now)).toBe(false);
    ask.snoozeAsk(storage, now);
    expect(ask.askSnoozed(storage, now + 13 * 86_400_000)).toBe(true);
    expect(ask.askSnoozed(storage, now + 15 * 86_400_000)).toBe(false);
    ask.finishAsk(storage);
    expect(ask.askSnoozed(storage, now + 400 * 86_400_000)).toBe(true);
  });
});

describe("the card", () => {
  it("offers Telegram, then email, on a browser without push — and «لاحقاً» puts it away", async () => {
    mount();
    expect(
      await screen.findByText("نخبرك عندما نرد؟", {}, SLOW),
    ).toBeTruthy();
    const buttons = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(buttons[0]).toContain("تفعيل عبر تلغرام");
    expect(buttons[1]).toContain("تفعيل البريد لتسليم الطلبات وشحن المحفظة فقط");
    expect(buttons.some((text) => text.includes("إشعارات على هذا الجهاز"))).toBe(false);

    fireEvent.click(screen.getByText("لاحقاً"));
    expect(screen.queryByText("نخبرك عندما نرد؟")).toBeNull();
    expect(nudgeDue("chat")).toBe(false);
  });

  it("is not shown at all to a member Telegram already reaches", async () => {
    telegramReachable = true;
    const { container } = mount();
    await waitFor(() => expect(apiFetch).toHaveBeenCalled(), SLOW);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(container.querySelector("[data-notify-nudge]")).toBeNull();
  });

  it("asks nothing of the server once it was put away", async () => {
    ask.snoozeAsk();
    const { container } = mount();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(container.innerHTML).toBe("");
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("records the email choice and thanks the member", async () => {
    mount();
    fireEvent.click(await screen.findByText("تفعيل البريد لتسليم الطلبات وشحن المحفظة فقط", {}, SLOW));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile.mock.calls[0]![0]).toEqual({
      settings: { notifications: { channels: { email: true } } },
    });
    expect(updateProfile).toHaveBeenCalledTimes(1);
  });

  it("leads with Telegram where push works, and asks permission from the tap itself", async () => {
    const order: string[] = [];
    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/x",
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: {} }),
    };
    const registration = {
      pushManager: {
        getSubscription: vi.fn(async () => null),
        subscribe: vi.fn(async () => {
          order.push("subscribe");
          return subscription;
        }),
      },
    };
    (window as { PushManager?: unknown }).PushManager = function PushManager() {};
    (window as { Notification?: unknown }).Notification = {
      permission: "default",
      requestPermission: vi.fn(async () => {
        order.push("permission");
        return "granted";
      }),
    };
    vi.stubGlobal("navigator", {
      ...navigator,
      userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36",
      serviceWorker: { getRegistration: vi.fn(async () => registration) },
    });

    mount();
    const browser = await screen.findByText("إشعارات على هذا الجهاز", {}, SLOW);
    expect(screen.getAllByRole("button")[0]!.textContent).toContain("تفعيل عبر تلغرام");
    fireEvent.click(browser);
    await screen.findByText("تم. سيصلك الخبر على هذا الجهاز.", {}, SLOW);
    expect(order).toEqual(["permission", "subscribe"]);
    const saved = apiFetch.mock.calls.find(([, init]) =>
      String(init?.body ?? "").includes('"subscribe"'),
    );
    expect(saved).toBeTruthy();
  });
});
