// @vitest-environment jsdom
/**
 * «يكتب الآن» is the newest thing in the conversation, and stays in view.
 *
 * The owner saw it «underneath previous messages»: with the keyboard open the
 * list got shorter, nothing followed its end, and the dots were 352 px below
 * the last visible line. It also left in the middle of a long sentence (said
 * once, forgotten after six seconds), never left at all in the admin's inbox,
 * and stood on the admin's own side there.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/i18n";
import { MessageList } from "./MessageList";
import type { BubbleActions } from "./MessageBubble";
import { TypingIndicator } from "./TypingIndicator";
import {
  createTypingBeacon,
  TYPING_EXPIRES_MS,
  TYPING_REPEAT_MS,
  TYPING_STOP_AFTER_MS,
  usePeerTyping,
} from "./typingSignal";
import { useStayAtEnd } from "./useStayAtEnd";

beforeEach(() => useI18n.setState({ lang: "ar" }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("saying that this side is typing", () => {
  it("is repeated while keys are pressed, before the other side forgets it", () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const beacon = createTypingBeacon(send);
    for (let ms = 0; ms < 12_000; ms += 400) {
      beacon.key("thr_1");
      vi.advanceTimersByTime(400);
    }
    const said = send.mock.calls.filter(([, typing]) => typing).length;
    expect(said).toBeGreaterThanOrEqual(4);
    expect(said).toBeLessThanOrEqual(5);
    expect(send).not.toHaveBeenCalledWith("thr_1", false);
    // Two beats fit inside the other side's patience, so one lost beat does not show.
    expect(TYPING_REPEAT_MS * 2).toBeLessThan(TYPING_EXPIRES_MS);
  });

  it("is taken back after a pause, once, and on sending", () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const beacon = createTypingBeacon(send);
    beacon.key("thr_1");
    vi.advanceTimersByTime(TYPING_STOP_AFTER_MS);
    expect(send.mock.calls).toEqual([
      ["thr_1", true],
      ["thr_1", false],
    ]);
    beacon.stop();
    expect(send).toHaveBeenCalledTimes(2);
    beacon.key("thr_1");
    beacon.stop();
    vi.advanceTimersByTime(10_000);
    expect(send.mock.calls.slice(2)).toEqual([
      ["thr_1", true],
      ["thr_1", false],
    ]);
  });

  it("is taken back from the conversation it was said in when another is opened", () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const beacon = createTypingBeacon(send);
    beacon.key("thr_1");
    beacon.key("thr_2");
    expect(send.mock.calls).toEqual([
      ["thr_1", true],
      ["thr_1", false],
      ["thr_2", true],
    ]);
    beacon.stop();
  });
});

describe("hearing that the other side is typing", () => {
  it("ends by itself when the stop never arrives, and lasts while it is repeated", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => usePeerTyping());
    act(() => result.current[1](true));
    act(() => void vi.advanceTimersByTime(TYPING_EXPIRES_MS - 1_000));
    act(() => result.current[1](true));
    act(() => void vi.advanceTimersByTime(TYPING_EXPIRES_MS - 1));
    expect(result.current[0]).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current[0]).toBe(false);
  });

  it("uses that expiry on both screens", () => {
    for (const file of ["ChatView.tsx", "admin/inbox/AdminInboxView.tsx"]) {
      const source = readFileSync(resolve(process.cwd(), "src/components", file), "utf8");
      expect(source, file).toContain("= usePeerTyping()");
    }
  });
});

describe("where it stands", () => {
  it("keeps the same header track and live region across typing changes", () => {
    const {container,rerender}=render(<TypingIndicator label="Typing" active={false}/>);
    const row=container.querySelector('[data-typing="header"]')!;
    expect(row.getAttribute("role")).toBe("status");
    expect(row.className).toContain("opacity-0");
    rerender(<TypingIndicator label="Typing" active/>);
    expect(container.querySelector('[role="status"]')).toBe(row);
    expect(row.className).toContain("[grid-area:1/1]");
    expect(row.className).toContain("opacity-100");
  });

  it("has a single header indicator and no typing-triggered scroll in either chat",()=>{
    for(const file of ["ChatView.tsx","admin/inbox/ActiveConversation.tsx"]){
      const source=readFileSync(resolve("src/components",file),"utf8");
      expect(source.match(/<TypingIndicator /g)).toHaveLength(1);
      expect(source).not.toContain("isCustomerTyping && atBottom.current");
    }
  });

  it("is the last row: the card asking how to be notified stays with its own message", () => {
    const say = (id: string, sender: "user" | "ai") => ({
      id,
      sender,
      senderRole: sender === "user" ? ("user" as const) : ("admin" as const),
      text: id,
      createdAt: "2026-12-16T10:00:00Z",
    });
    const list = (ids: ["user" | "ai", string][], after: string) => (
      <MessageList
        messages={ids.map(([sender, id]) => say(id, sender))}
        threadKey="t"
        settled
        highlightedId={null}
        isHumanChat
        lang="ar"
        isRtl
        currencySymbol=""
        freshBotIds={new Set()}
        card={undefined}
        proofSentItems={{}}
        actions={{} as BubbleActions}
        aside={{ after, node: <p>CARD</p> }}
      />
    );
    const order = (text: string) => text.replace(/[^A-Z]+/g, " ").trim();
    const { container, rerender } = render(list([["user", "MINE"]], "MINE"));
    expect(order(container.textContent!)).toBe("MINE CARD");
    rerender(
      list(
        [
          ["user", "MINE"],
          ["ai", "REPLY"],
        ],
        "MINE",
      ),
    );
    expect(order(container.textContent!)).toBe("MINE CARD REPLY");
    // Its message is gone from the page (a fresh load): the end of the list, never lost.
    rerender(list([["ai", "REPLY"]], "MINE"));
    expect(order(container.textContent!)).toBe("REPLY CARD");
  });
});

describe("a reader at the end stays at the end", () => {
  let fire: () => void = () => {};
  const setup = (atEnd: boolean, hold = false) => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          fire = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const box = { clientHeight: 600, scrollHeight: 2000 };
    const follow = vi.fn();
    const { result } = renderHook(() =>
      useStayAtEnd({
        box: { current: box as HTMLElement },
        content: { current: null },
        atEnd: { current: atEnd },
        hold: { current: hold },
        follow,
      }),
    );
    return { box, follow, settle: result.current.settle };
  };

  it("at once when the keyboard takes part of the screen, smoothly when the thread grows", () => {
    const { box, follow } = setup(true);
    box.clientHeight = 280;
    fire();
    expect(follow).toHaveBeenLastCalledWith("auto");
    box.scrollHeight = 2044;
    fire();
    expect(follow).toHaveBeenLastCalledWith("smooth");
    fire();
    expect(follow).toHaveBeenCalledTimes(2);
  });

  it("but a reader of older messages is never moved", () => {
    const { box, follow } = setup(false);
    box.scrollHeight = 2044;
    fire();
    box.clientHeight = 280;
    fire();
    expect(follow).not.toHaveBeenCalled();
  });

  it("nor is anyone while older messages are put above, or after their place was kept", () => {
    const held = setup(true, true);
    held.box.scrollHeight = 3000;
    fire();
    expect(held.follow).not.toHaveBeenCalled();

    const { box, follow, settle } = setup(true);
    box.scrollHeight = 3000;
    settle();
    fire();
    expect(follow).not.toHaveBeenCalled();
  });
});
