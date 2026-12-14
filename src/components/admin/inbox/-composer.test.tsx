/**
 * @vitest-environment jsdom
 */
/**
 * The reply box, exercised rather than read.
 *
 * The bug that started this: the half-written reply belonged to the inbox,
 * not to a conversation, so switching customers carried it into the next
 * one — one Enter away from the wrong person.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { sendTyping: vi.fn(async () => undefined), replySuggestions: vi.fn() },
  uploadFileWithProgress: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { Composer } from "./ActiveConversation";

const box = () => screen.getByLabelText("الرد على العميل") as HTMLTextAreaElement;

function renderComposer(threadId: string, onSend = vi.fn()) {
  const props = {
    threadId,
    customerName: "أحمد علي",
    orderCode: "BN-7",
    isUploading: false,
    isSending: false,
    onSend,
    onUpload: vi.fn(),
    onOpenQuickReplies: vi.fn(),
  };
  const view = render(<Composer {...props} />);
  return {
    onSend,
    switchTo: (id: string) => view.rerender(<Composer {...props} threadId={id} />),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  // A desktop: a fine pointer, so Enter sends.
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as never;
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the reply box", () => {
  it("keeps each conversation's draft to itself", () => {
    const { switchTo } = renderComposer("thr_a");
    fireEvent.change(box(), { target: { value: "رد لأحمد" } });
    switchTo("thr_b");
    expect(box().value).toBe("");
    switchTo("thr_a");
    expect(box().value).toBe("رد لأحمد");
  });

  it("sends on Enter, makes a new line on Shift+Enter, and clears the draft", () => {
    const { onSend } = renderComposer("thr_a");
    fireEvent.change(box(), { target: { value: "مرحبا" } });
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith({ text: "مرحبا" });
    expect(box().value).toBe("");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(window.sessionStorage.getItem("bn-admin-draft:thr_a")).toBeNull();
  });

  it("on a phone, Enter is a new line and the button sends", () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("coarse"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as never;
    const { onSend } = renderComposer("thr_a");
    fireEvent.change(box(), { target: { value: "مرحبا" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("إرسال"));
    expect(onSend).toHaveBeenCalledWith({ text: "مرحبا" });
  });

  it("«/» finds a ready reply and Enter puts it in, filled in", () => {
    const { onSend } = renderComposer("thr_a");
    fireEvent.change(box(), { target: { value: "/ترحيب" } });
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    expect(box().value).toContain("أهلاً أحمد");
    expect(box().value).not.toContain("{الاسم}");
  });

  it("Escape closes the ready replies and drops the «/»", () => {
    renderComposer("thr_a");
    fireEvent.change(box(), { target: { value: "/" } });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box().value).toBe("");
  });
});
