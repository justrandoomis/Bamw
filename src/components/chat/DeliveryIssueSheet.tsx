import { m } from "motion/react";
import { useState } from "react";

import { CHAT_COPY, say } from "./chatCopy";
import { FADE, SHEET_SPRING } from "./chatMotion";

/**
 * «لدي مشكلة في التسليم»: what went wrong, in a sheet of the page's own — not
 * `window.prompt`, which cannot be styled, reads left to right in an Arabic
 * page and on iOS sits behind the keyboard.
 *
 * Its own chunk: it opens from one button of an order card. The text is its
 * own state, so typing in it re-renders this sheet and not the conversation.
 */
export default function DeliveryIssueSheet({
  isRtl,
  busy,
  onCancel,
  onSubmit,
}: {
  isRtl: boolean;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (reason: string) => void;
}) {
  const [text, setText] = useState("");
  return (
    <>
      <m.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={FADE}
        onClick={onCancel}
        className="absolute inset-0 z-40 bg-black/40"
      />
      <m.form
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={SHEET_SPRING}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(text);
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delivery-issue-title"
        dir={isRtl ? "rtl" : "ltr"}
        className="absolute inset-x-0 bottom-0 z-50 mx-auto flex w-full max-w-lg flex-col gap-3 rounded-t-[28px] border-t border-[var(--line)] bg-[var(--surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl"
      >
        <div className="mx-auto h-1.5 w-12 rounded-full bg-[var(--line-2)]" />
        <h2 id="delivery-issue-title" className="text-base font-bold text-[var(--ink)]">
          {say(CHAT_COPY.reportIssueTitle)}
        </h2>
        <p className="text-[12.5px] leading-relaxed text-[var(--muted-ink)]">
          {say(CHAT_COPY.reportIssueHint)}
        </p>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={3}
          maxLength={500}
          autoFocus
          dir="auto"
          className="w-full resize-none rounded-xl border border-[var(--line)] bg-card px-3 py-2 text-[16px] text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none sm:text-sm"
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 flex-1 rounded-xl border border-[var(--line)] bg-card text-sm font-bold text-[var(--ink)] transition-transform duration-150 active:scale-[0.97] cursor-pointer"
          >
            {say(CHAT_COPY.cancel)}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 flex-[2] rounded-xl bg-red-600 text-sm font-bold text-white transition-[background-color,transform] duration-150 hover:bg-red-700 active:scale-[0.97] disabled:opacity-50 cursor-pointer"
          >
            {say(CHAT_COPY.reportIssueSend)}
          </button>
        </div>
      </m.form>
    </>
  );
}
