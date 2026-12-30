import { Fragment, memo, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";

import { proofAlreadySent, type DisplayMessage } from "./chatMessages";
import { MessageBubble, type BubbleActions, type BubbleCardContext } from "./MessageBubble";
import { bubbleKey, dayKey, dayLabel, speakerFor } from "./threadLayout";

export interface MessageListProps {
  messages: readonly DisplayMessage[];
  /** Which conversation this is; a different one starts with nothing animated. */
  threadKey: string;
  /** The conversation's first page is in: from now on, a new message animates. */
  settled: boolean;
  highlightedId: string | null;
  isHumanChat: boolean;
  lang: string;
  isRtl: boolean;
  currencySymbol: string;
  /** Assistant replies that arrived while the member watched (a ref's Set, never replaced). */
  freshBotIds: ReadonlySet<string>;
  card: BubbleCardContext | undefined;
  /** Sign-in proofs sent from this screen, by delivery item or order item. */
  proofSentItems: Readonly<Record<string, boolean>>;
  actions: BubbleActions;
  /**
   * Something that belongs to a moment of the conversation but is not a
   * message: drawn after the bubble with this key (or after the last one if
   * that bubble is not here). Must be memoised, like everything else.
   */
  aside?: { after: string; node: ReactNode } | undefined;
}

const CARD_TYPES = new Set(["digital_order_card", "review_request", "review_submitted", "account_card"]);

/**
 * The conversation's bubbles.
 *
 * Memoised, and so is every bubble: typing, the typing indicator, the
 * countdown and the composer re-render the screen without touching this
 * list, and a new message renders the new bubble (plus the one before it
 * when it stops ending a run) — not the whole thread.
 */
export const MessageList = memo(function MessageList({
  messages,
  threadKey,
  settled,
  highlightedId,
  isHumanChat,
  lang,
  isRtl,
  currencySymbol,
  freshBotIds,
  card,
  proofSentItems,
  actions,
  aside,
}: MessageListProps) {
  /*
    Which bubbles animate in: those that appear at the end of a conversation
    whose first page was already on screen. Decided once per bubble and kept,
    so the answer never flips; the opening page, an older page put above, and
    a bubble whose id the server swapped (same key) never animate.
  */
  const enterRef = useRef<{ thread: string; settled: boolean; decided: Map<string, boolean> }>({
    thread: threadKey,
    settled: false,
    decided: new Map(),
  });
  const rows = useMemo(() => {
    const state = enterRef.current;
    if (state.thread !== threadKey) {
      state.thread = threadKey;
      state.settled = false;
      state.decided = new Map();
    }
    const decided = state.decided;
    const armed = enterRef.current.settled;
    let lastKnown = -1;
    // Keep past decisions in the conversation, with actions only on the latest submission.
    const latestReview = new Map<string, string>();
    messages.forEach((m, i) => {
      if (m.type === "review_submitted" && m.payload?.["orderId"]) {
        latestReview.set(String(m.payload["orderId"]), m.id);
      }
      if (decided.has(bubbleKey(m))) lastKnown = i;
    });
    const days = messages.map(dayKey);
    return messages.map((msg, index) => {
      const key = bubbleKey(msg);
      const lastReviewId =
        msg.type === "review_request" || msg.type === "review_submitted"
          ? latestReview.get(String(msg.payload?.["orderId"]))
          : undefined;
      if (!decided.has(key)) decided.set(key, armed && index > lastKnown);
      const isMine = msg.sender === "user";
      const previous = messages[index - 1];
      const next = messages[index + 1];
      const day = days[index];
      const startsDay = day !== null && day !== (index > 0 ? days[index - 1] : null);
      const nextDay = index + 1 < messages.length ? days[index + 1] : null;
      const sameDayAsNext = nextDay === null || nextDay === day;
      /*
        The assistant, a person and the system are different speakers even
        though none of them is the member: a change of speaker on the shop's
        side starts a new run, under its own name.
      */
      const startsRun =
        !previous ||
        previous.sender !== msg.sender ||
        startsDay ||
        (!isMine && previous.senderRole !== msg.senderRole);
      const endsRun =
        !next ||
        next.sender !== msg.sender ||
        !sameDayAsNext ||
        (!isMine && next.senderRole !== msg.senderRole);
      const isSystemNote = msg.senderRole === "system" && !msg.type;
      const speaker = isMine || isSystemNote ? null : speakerFor(msg, isHumanChat);
      return {
        key,
        msg,
        dayText: startsDay && msg.createdAt ? dayLabel(msg.createdAt, lang) : null,
        startsRun,
        endsRun,
        previousReview: Boolean(lastReviewId && lastReviewId !== msg.id),
        speakerName: speaker?.name,
        speakerBot: speaker?.bot,
        enter: decided.get(key) === true,
      };
    });
  }, [messages, isHumanChat, lang, threadKey]);

  /*
    Armed after the render that showed the settled page, never during it: the
    opening page itself must not animate. A conversation that is loading again
    (another thread was picked) disarms it until its page is in.
  */
  useLayoutEffect(() => {
    enterRef.current.settled = settled;
  }, [settled, threadKey, rows]);

  let asideKey = aside?.after;
  if (asideKey && !rows.some((row) => row.key === asideKey)) asideKey = rows[rows.length - 1]?.key;

  return (
    <>
      {rows.map((row) => {
        const isCard = Boolean(row.msg.type && CARD_TYPES.has(row.msg.type));
        let proofSent: boolean | undefined;
        if (
          isCard &&
          card?.order &&
          row.msg.type === "account_card" &&
          String(row.msg.payload?.["kind"] ?? "") === "item_credentials"
        ) {
          /*
            From the server, so a reload does not ask again for a proof
            already sent: the stage of the account in hand, or the proof
            message in the thread. This visit's upload counts too.
          */
          const body = (row.msg.payload?.["body"] as Record<string, unknown>) ?? {};
          const deliveryItemId =
            typeof body["deliveryItemId"] === "string" ? body["deliveryItemId"] : undefined;
          const itemId = typeof body["itemId"] === "string" ? body["itemId"] : undefined;
          proofSent = proofAlreadySent({
            itemId,
            deliveryItemId,
            sentThisVisit: Boolean(proofSentItems[String(deliveryItemId ?? itemId ?? "")]),
            metrics: card.queue,
            messages,
          });
        }
        return (
          <Fragment key={row.key}>
            <MessageBubble
              msg={row.msg}
              dayText={row.dayText}
              startsRun={row.startsRun}
              endsRun={row.endsRun}
              speakerName={row.speakerName}
              speakerBot={row.speakerBot}
              highlighted={highlightedId === row.msg.id}
              enter={row.enter}
              reveal={row.enter && freshBotIds.has(row.msg.id)}
              isRtl={isRtl}
              lang={lang}
              currencySymbol={currencySymbol}
              card={isCard ? card : undefined}
              proofSent={proofSent}
              previousReview={row.previousReview}
              actions={actions}
            />
            {asideKey === row.key && aside?.node}
          </Fragment>
        );
      })}
    </>
  );
});
