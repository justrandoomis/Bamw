/**
 * @vitest-environment jsdom
 *
 * The chat's live stream has no replay: whatever the shop said while it was
 * down was never shown. These pin the catching up — on reconnecting, on
 * coming back to the tab, and on a slow re-read while the stream is down —
 * and that a hidden tab never polls, because the shop's database reads are
 * metered.
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DOWN_POLL_MS, RECONNECTING_HINT_AFTER_MS, useChatResync } from "./useChatResync";
import { SILENT_STREAM_MS, useChatRealtime } from "./useChatRealtime";

let visibility: DocumentVisibilityState = "visible";
beforeEach(() => {
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const setVisibility = (next: DocumentVisibilityState) => {
  visibility = next;
  document.dispatchEvent(new Event("visibilitychange"));
};

describe("useChatResync", () => {
  it("re-reads while the stream is down, only while the tab is visible", () => {
    vi.useFakeTimers();
    const resync = vi.fn();
    renderHook(() => useChatResync({ threadId: "thr_1", isConnected: false, resync }));

    act(() => vi.advanceTimersByTime(DOWN_POLL_MS));
    expect(resync).toHaveBeenCalledTimes(1);

    act(() => setVisibility("hidden"));
    act(() => vi.advanceTimersByTime(DOWN_POLL_MS * 3));
    expect(resync).toHaveBeenCalledTimes(1);
  });

  it("does not poll at all while the stream is up", () => {
    vi.useFakeTimers();
    const resync = vi.fn();
    renderHook(() => useChatResync({ threadId: "thr_1", isConnected: true, resync }));
    act(() => vi.advanceTimersByTime(DOWN_POLL_MS * 5));
    expect(resync).not.toHaveBeenCalled();
  });

  it("re-reads when the member comes back to the tab", () => {
    vi.useFakeTimers();
    const resync = vi.fn();
    renderHook(() => useChatResync({ threadId: "thr_1", isConnected: true, resync }));
    act(() => setVisibility("hidden"));
    act(() => vi.advanceTimersByTime(10_000));
    act(() => setVisibility("visible"));
    expect(resync).toHaveBeenCalledTimes(1);
  });

  it("says it is reconnecting only after the stream has been down a while", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useChatResync({ threadId: "thr_1", isConnected: false, resync: () => {} }),
    );
    expect(result.current.showReconnecting).toBe(false);
    act(() => vi.advanceTimersByTime(RECONNECTING_HINT_AFTER_MS));
    expect(result.current.showReconnecting).toBe(true);
  });
});

describe("useChatRealtime", () => {
  class FakeEventSource {
    static instances: FakeEventSource[] = [];
    static CLOSED = 2;
    readyState = 0;
    onopen: (() => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    listeners = new Map<string, (event: MessageEvent) => void>();
    constructor(public url: string) {
      FakeEventSource.instances.push(this);
    }
    addEventListener(name: string, listener: (event: MessageEvent) => void) {
      this.listeners.set(name, listener);
    }
    emit(name: string, data: unknown = {}) {
      this.listeners.get(name)?.(new MessageEvent(name, { data: JSON.stringify(data) }));
    }
    close() {
      this.readyState = FakeEventSource.CLOSED;
    }
  }

  it("tells the caller when the stream comes back, so it can re-read what was missed", () => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    const onReconnected = vi.fn();
    renderHook(() =>
      useChatRealtime({ threadId: "thr_1", surface: "user", onMessageCreated: () => {}, onReconnected }),
    );
    const first = FakeEventSource.instances[0]!;
    act(() => first.onopen?.());
    expect(onReconnected).not.toHaveBeenCalled();

    act(() => first.onerror?.(new Event("error")));
    act(() => vi.advanceTimersByTime(3_000));
    const second = FakeEventSource.instances[1]!;
    act(() => second.onopen?.());
    expect(onReconnected).toHaveBeenCalledTimes(1);
  });

  it("reconnects at once when the member returns to a tab whose stream died", () => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    renderHook(() =>
      useChatRealtime({ threadId: "thr_1", surface: "user", onMessageCreated: () => {} }),
    );
    const first = FakeEventSource.instances[0]!;
    act(() => first.onopen?.());
    // iOS closes the stream of a locked phone without always saying so.
    first.readyState = FakeEventSource.CLOSED;
    act(() => setVisibility("hidden"));
    act(() => setVisibility("visible"));
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it("drops a stream whose heartbeat stopped, and catches up on the new one", () => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    const onReconnected = vi.fn();
    renderHook(() =>
      useChatRealtime({ threadId: "thr_1", surface: "user", onMessageCreated: () => {}, onReconnected }),
    );
    const first = FakeEventSource.instances[0]!;
    act(() => first.onopen?.());
    act(() => first.emit("ping"));
    act(() => vi.advanceTimersByTime(SILENT_STREAM_MS + 15_000 + 3_000));
    expect(FakeEventSource.instances.length).toBeGreaterThanOrEqual(2);
    act(() => FakeEventSource.instances.at(-1)!.onopen?.());
    expect(onReconnected).toHaveBeenCalledTimes(1);
  });

  it("never cuts off a quiet stream from a server that sends no heartbeat", () => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    renderHook(() =>
      useChatRealtime({ threadId: "thr_1", surface: "user", onMessageCreated: () => {} }),
    );
    act(() => FakeEventSource.instances[0]!.onopen?.());
    act(() => vi.advanceTimersByTime(SILENT_STREAM_MS * 4));
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it("takes the thread from either shape of thread.updated", () => {
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    const onThreadUpdated = vi.fn();
    renderHook(() =>
      useChatRealtime({ threadId: "thr_1", surface: "user", onMessageCreated: () => {}, onThreadUpdated }),
    );
    const es = FakeEventSource.instances[0]!;
    act(() => es.emit("thread.updated", { payload: { id: "thr_1", mode: "WAITING_FOR_ADMIN", thread: { id: "thr_1", mode: "WAITING_FOR_ADMIN" } } }));
    act(() => es.emit("thread.updated", { payload: { id: "thr_1", chatType: "GENERAL_SUPPORT" } }));
    act(() => es.emit("thread.updated", { payload: { thread: { id: "thr_other", mode: "ADMIN_ONLY" } } }));
    expect(onThreadUpdated.mock.calls.map(([t]) => t)).toEqual([
      { id: "thr_1", mode: "WAITING_FOR_ADMIN" },
      { id: "thr_1", chatType: "GENERAL_SUPPORT" },
    ]);
  });
});
