/**
 * @vitest-environment jsdom
 *
 * Speed of the conversation on a cheap phone, and who the member is told
 * answered them.
 *
 * Every incoming message, every keystroke and every tick of the hand-over
 * countdown used to re-render every bubble of the thread (314 renders for one
 * new message in a 300-message thread; 942 for one keystroke). The list and
 * its bubbles are memoised now: a new message draws itself and, when it ends
 * the previous bubble's run, that one bubble (its time moves down) — never
 * the rest. Each bubble's render is counted where it draws its row.
 *
 * Staff replies are signed «فريق بنانا ستور», never by the person (owner,
 * 2026-12-15); the assistant stays «الدعم الآلي».
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rowsDrawn = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/lib/chatSides", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/chatSides")>();
  return {
    ...real,
    bubbleRow: (mine: boolean) => {
      rowsDrawn.count += 1;
      return real.bubbleRow(mine);
    },
  };
});

import { useI18n } from "@/i18n";

import type { DisplayMessage } from "./chatMessages";
import type { BubbleActions } from "./MessageBubble";
import { MessageList, type MessageListProps } from "./MessageList";
import { speakerFor } from "./threadLayout";

const actions: BubbleActions = {
  retry: () => {},
  openImage: () => {},
  contentGrew: () => {},
  switchToBot: () => {},
  confirmReceived: () => {},
  reportIssue: () => {},
  openInvoice: () => {},
  attachProof: () => {},
  nextAccount: () => {},
};

const at = (minute: number) => new Date(Date.UTC(2026, 11, 15, 9, minute)).toISOString();
function thread(count: number): DisplayMessage[] {
  return Array.from({ length: count }, (_, i) =>
    i % 2 === 0
      ? { id: `m${i}`, sender: "user" as const, senderRole: "user" as const, text: `سؤال ${i}`, createdAt: at(i), status: "sent" as const }
      : {
          id: `m${i}`,
          sender: "ai" as const,
          senderRole: "admin" as const,
          senderName: i % 3 ? "حيدر" : "سارة",
          text: `جواب ${i}`,
          createdAt: at(i),
          status: "sent" as const,
        },
  );
}

const fresh = new Set<string>();
const props = (messages: DisplayMessage[]): MessageListProps => ({
  messages,
  threadKey: "thr_1",
  settled: true,
  highlightedId: null,
  isHumanChat: true,
  lang: "ar",
  isRtl: true,
  currencySymbol: "د.ع",
  freshBotIds: fresh,
  card: undefined,
  proofSentItems: {},
  actions,
});

beforeEach(() => {
  rowsDrawn.count = 0;
  useI18n.setState({ lang: "ar" });
});
afterEach(() => cleanup());

describe("a new message in a long conversation", () => {
  it("draws the new bubble and, at most, the one before it — not the thread", () => {
    const messages = thread(40);
    const { rerender } = render(<MessageList {...props(messages)} />);
    expect(rowsDrawn.count).toBe(40);

    rowsDrawn.count = 0;
    const reply: DisplayMessage = {
      id: "live1",
      sender: "ai",
      senderRole: "admin",
      text: "تم",
      createdAt: at(41),
      status: "sent",
    };
    // The last message (m39) is the shop's: the reply joins its run, so m39 loses its time.
    rerender(<MessageList {...props([...messages, reply])} />);
    expect(rowsDrawn.count).toBe(2);

    rowsDrawn.count = 0;
    const mine: DisplayMessage = {
      id: "client-1",
      clientMessageId: "client-1",
      sender: "user",
      senderRole: "user",
      text: "شكراً",
      createdAt: at(42),
      status: "sending",
    };
    // A new speaker: the run before it is unchanged, so only the new bubble draws.
    rerender(<MessageList {...props([...messages, reply, mine])} />);
    expect(rowsDrawn.count).toBe(1);
  });

  it("draws nothing again when the screen re-renders around it (a keystroke, the typing dots)", () => {
    const messages = thread(40);
    const { rerender } = render(<MessageList {...props(messages)} />);
    rowsDrawn.count = 0;
    rerender(<MessageList {...props(messages)} />);
    rerender(<MessageList {...props(messages)} />);
    expect(rowsDrawn.count).toBe(0);
  });

  it("keeps a sent bubble when the server's copy replaces it (same key, one draw, no remount)", () => {
    const messages = thread(10);
    const sending: DisplayMessage = {
      id: "client-9",
      clientMessageId: "client-9",
      sender: "user",
      senderRole: "user",
      text: "مرحبا",
      createdAt: at(20),
      status: "sending",
    };
    const { rerender, container } = render(<MessageList {...props([...messages, sending])} />);
    const before = container.querySelector("#msg-client-9");
    expect(before).not.toBeNull();

    rowsDrawn.count = 0;
    const stored: DisplayMessage = { ...sending, id: "msg_stored_9", status: "sent" };
    rerender(<MessageList {...props([...messages, stored])} />);
    expect(rowsDrawn.count).toBe(1);
    // The very same element, now under the stored id: nothing was torn down and re-animated.
    expect(container.querySelector("#msg-msg_stored_9")).toBe(before);
  });
});

describe("who answered", () => {
  it("signs every staff reply «فريق بنانا ستور», whoever wrote it", () => {
    render(<MessageList {...props(thread(6))} />);
    expect(screen.getAllByText("فريق بنانا ستور").length).toBeGreaterThan(0);
    expect(screen.queryByText("حيدر")).toBeNull();
    expect(screen.queryByText("سارة")).toBeNull();
  });

  it("is the team for staff and the assistant for the assistant, in Arabic and English", () => {
    expect(speakerFor({ sender: "ai", senderRole: "admin" }, true)).toEqual({ name: "فريق بنانا ستور", bot: false });
    expect(speakerFor({ sender: "ai", senderRole: "assistant" }, true)).toEqual({ name: "الدعم الآلي", bot: true });
    expect(speakerFor({ sender: "ai", senderRole: "system" }, true)).toBeNull();
    useI18n.setState({ lang: "en" });
    expect(speakerFor({ sender: "ai", senderRole: "admin" }, true)?.name).toBe("Bananto team");
  });
});
