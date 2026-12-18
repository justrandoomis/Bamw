import { useCallback, useEffect, useRef, type RefObject } from "react";

/**
 * A reader at the end of the conversation stays there.
 *
 * The keyboard opening, the composer growing, the suggestion chips arriving
 * and the typing dots all change how much of the thread fits, and none of them
 * is a scroll: the browser keeps the old position and the newest lines end up
 * behind the composer. That is where «يكتب الآن» went — with the keyboard open
 * it was 352 px below the last visible line. This watches the box and what is
 * inside it, and follows the end whenever either changes size.
 *
 * Only for a reader who is at the end (`atEnd`). Someone reading an older
 * message is never moved, and loading older messages above (`hold`) keeps
 * their place; `settle` tells it that a change of size has been dealt with.
 */
export function useStayAtEnd({
  box,
  content,
  atEnd,
  hold,
  follow,
}: {
  box: RefObject<HTMLElement | null>;
  content: RefObject<HTMLElement | null>;
  atEnd: RefObject<boolean>;
  hold: RefObject<boolean>;
  /** Go to the end: at once when the box changed, smoothly when the thread grew. */
  follow: (behavior: ScrollBehavior) => void;
}): { settle: () => void } {
  const size = useRef({ box: 0, content: 0 });

  const settle = useCallback(() => {
    const el = box.current;
    if (el) size.current = { box: el.clientHeight, content: el.scrollHeight };
  }, [box]);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    settle();
    const observer = new ResizeObserver(() => {
      const before = size.current;
      settle();
      const boxChanged = before.box !== size.current.box;
      if (!boxChanged && before.content === size.current.content) return;
      if (!atEnd.current || hold.current) return;
      follow(boxChanged ? "auto" : "smooth");
    });
    observer.observe(el);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, [box, content, atEnd, hold, follow, settle]);

  return { settle };
}
