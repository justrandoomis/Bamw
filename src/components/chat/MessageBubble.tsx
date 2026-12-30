import {
  AlertCircle,
  Bot,
  Check,
  CheckCheck,
  Clock,
  MapPin,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  User,
  Wallet,
} from "lucide-react";
import React, { memo, Suspense, useLayoutEffect, useRef } from "react";

import { tr } from "@/i18n";
import { bubbleRow, bubbleSide, bubbleTail } from "@/lib/chatSides";
import type { Order } from "@/lib/types";
import { isVideoUrl } from "@/lib/uploads";

import { animateBubbleIn, revealText } from "./chatMotion";
import { CHAT_COPY, say } from "./chatCopy";
import {
  bubbleTextDir,
  isOfflineNotice,
  paymentSummary,
  type DisplayMessage,
} from "./chatMessages";
import { LazyAccountCard, LazyDigitalOrderCard, LazyRatingCard } from "./lazyParts";
import { VoiceNotePlayer } from "./VoiceNotePlayer";

/** The live queue as the server reports it (all optional). */
export type QueueMetrics = {
  position?: number;
  aheadCount?: number;
  estimatedWaitTime?: string;
  estimatedMinutesText?: string;
  totalWaiting?: number;
  adminStatus?: "available" | "busy" | "offline";
  deliveryStage?: string;
  activeOrderItemId?: string;
  activeDeliveryItemId?: string;
  workingHoursText?: string;
};

/**
 * What the order, account and rating cards read from the open order.
 *
 * Handed only to the bubbles that are such cards, so a change in the queue or
 * the order re-renders those cards and never the conversation's text.
 */
export interface BubbleCardContext {
  order: Order | null | undefined;
  queue: QueueMetrics | null;
  adminStatus: "available" | "busy" | "offline";
  workingHoursText?: string;
  canConfirmReceived: boolean;
  isConfirmingReceived: boolean;
  isReportingIssue: boolean;
  deliveryBusy: boolean;
}

/**
 * Everything a bubble can ask the screen to do. One object for the life of
 * the screen whose functions call the newest handlers, so passing it never
 * makes a bubble render again.
 */
export interface BubbleActions {
  retry: (message: DisplayMessage) => void;
  openImage: (src: string) => void;
  /** A picture or a card finished drawing and may have made the thread taller. */
  contentGrew: () => void;
  switchToBot: () => void;
  confirmReceived: () => void;
  reportIssue: () => void;
  openInvoice: () => void;
  attachProof: (itemId: string, deliveryItemId?: string) => void;
  nextAccount: (itemId: string) => void;
}

export interface MessageBubbleProps {
  msg: DisplayMessage;
  /** «اليوم», «أمس» or the date over the first message of a day; null inside a day. */
  dayText: string | null;
  startsRun: boolean;
  endsRun: boolean;
  /** Who is speaking, over the first shop-side bubble of a run. */
  speakerName?: string;
  speakerBot?: boolean;
  highlighted: boolean;
  /** Arrived while the member watched: it animates in, once. */
  enter: boolean;
  /** An assistant reply that just arrived: its text fades in. */
  reveal: boolean;
  isRtl: boolean;
  lang: string;
  currencySymbol: string;
  card?: BubbleCardContext;
  /** For a credentials card: the sign-in proof for its account is already in. */
  proofSent?: boolean;
  previousReview?: boolean;
  actions: BubbleActions;
}

let timeFormat: Intl.DateTimeFormat | null = null;
/** One formatter for every bubble: `toLocaleTimeString` built a new one per call. */
function timeOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  timeFormat ??= new Intl.DateTimeFormat("ar", { hour: "2-digit", minute: "2-digit" });
  return timeFormat.format(date);
}

/** The team's hours on an offline notice, in either of the two shapes it comes in. */
function offlineHoursOf(payload: Record<string, unknown> | undefined): string | null {
  if (!payload) return null;
  if (typeof payload["workingHoursText"] === "string") return payload["workingHoursText"];
  const notice = payload["offlineNotice"];
  if (notice && typeof notice === "object") {
    const hours = (notice as Record<string, unknown>)["workingHoursText"];
    if (typeof hours === "string") return hours;
  }
  return null;
}

/** The picture's own proportions, when the message says them, so its space is held. */
function imageAspect(payload: Record<string, unknown> | undefined): React.CSSProperties | undefined {
  const width = Number(payload?.["width"]);
  const height = Number(payload?.["height"]);
  if (!(width > 0) || !(height > 0)) return undefined;
  return { aspectRatio: `${width} / ${height}` };
}

/** Where a card stands while its code arrives: about its size, so nothing jumps far. */
function CardPlaceholder() {
  return (
    <div
      aria-hidden="true"
      className="h-36 w-[min(28rem,calc(100vw-2.5rem))] max-w-[85%] animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--surface-2)]"
    />
  );
}

/** Tells the thread a lazily loaded card has been drawn (it may be taller than its placeholder). */
function Drawn({ onDrawn, children }: { onDrawn: () => void; children: React.ReactNode }) {
  useLayoutEffect(() => {
    onDrawn();
    // Once, when the real card replaces the placeholder.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <>{children}</>;
}

/**
 * One message of the conversation, with the day label and the speaker's name
 * that may stand over it.
 *
 * Memoised: a new message, a keystroke, the typing indicator or the hand-over
 * countdown re-render only what changed — they used to re-render every bubble
 * of the thread, three times per keystroke. Everything it is given is either
 * a plain value, the message itself (a new object only when that message
 * changed), the card context (cards only) or the one stable `actions` object.
 */
export const MessageBubble = memo(function MessageBubble({
  msg,
  dayText,
  startsRun,
  endsRun,
  speakerName,
  speakerBot,
  highlighted,
  enter,
  reveal,
  isRtl,
  lang,
  currencySymbol,
  card,
  proofSent,
  previousReview,
  actions,
}: MessageBubbleProps) {
  const isMine = msg.sender === "user";
  const isSystemNote =
    msg.senderRole === "system" &&
    !msg.type &&
    !isOfflineNotice(msg.payload as Record<string, unknown> | undefined);
  const isFailed = isMine && msg.status === "failed";
  const cardLocale = lang === "en" ? "en" : "ar";
  const currentOrder = card?.order ?? null;

  const rowRef = useRef<HTMLDivElement>(null);
  const speakerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  /*
    Only a message that arrived while the member watched moves, and only when
    it first appears. Opening a thread, loading older messages, or the server
    confirming a sent message (the bubble keeps its key) never animates.
  */
  useLayoutEffect(() => {
    if (!enter) return;
    animateBubbleIn(rowRef.current, isMine);
    if (speakerRef.current) animateBubbleIn(speakerRef.current, false);
    if (reveal) revealText(textRef.current);
    // On mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {dayText && (
        <div className="mb-1 mt-4 flex justify-center first:mt-1">
          <span className="rounded-full border border-[var(--line)] bg-[var(--surface-2)] px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--muted-ink)]">
            {dayText}
          </span>
        </div>
      )}
      {startsRun && speakerName && (
        <div
          ref={speakerRef}
          className={`mt-3 flex w-fit items-center gap-1 px-1 text-[10.5px] font-semibold text-[var(--muted-ink)] ${bubbleSide(false)}`}
        >
          {speakerBot ? (
            <Bot className="h-3 w-3" aria-hidden="true" />
          ) : (
            <User className="h-3 w-3" aria-hidden="true" />
          )}
          <span className="max-w-[12rem] truncate" dir="auto">
            {speakerName}
          </span>
        </div>
      )}
      <div
        ref={rowRef}
        id={`msg-${msg.id}`}
        /*
          Physical margins, and see src/lib/chatSides.ts for why: the sender
          on the right and the shop on the left, whatever the language. The
          row spans the thread and pins its one child; the highlight rings the
          bubble, not the whole width.
        */
        className={`${bubbleRow(isMine)} ${startsRun ? (speakerName ? "mt-1" : "mt-3") : "mt-0.5"} ${
          highlighted ? "animate-pulse [&>*]:rounded-2xl [&>*]:ring-2 [&>*]:ring-amber-500" : ""
        }`}
      >
        {msg.type === "digital_order_card" && msg.payload ? (
          <Suspense fallback={<CardPlaceholder />}>
            <Drawn onDrawn={actions.contentGrew}>
              <LazyDigitalOrderCard
                orderId={String(msg.payload["orderId"] ?? currentOrder?.id ?? "")}
                code={String(msg.payload["code"] ?? currentOrder?.code ?? "BN-ORDER")}
                items={
                  (msg.payload["items"] as any) ??
                  currentOrder?.items?.map((it) => ({
                    id: it.id,
                    productId: it.productId,
                    title: it.title,
                    unitPrice: it.unitPrice,
                    quantity: it.quantity,
                    image: it.image || "",
                    kind: it.kind,
                  })) ??
                  []
                }
                total={
                  typeof msg.payload["total"] === "number" ? msg.payload["total"] : currentOrder?.total
                }
                currency={String(
                  msg.payload["currency"] ?? currentOrder?.currency ?? (currencySymbol || tr("د.ع")),
                )}
                payment={paymentSummary(
                  currentOrder && (!msg.payload["orderId"] || msg.payload["orderId"] === currentOrder.id)
                    ? currentOrder
                    : null,
                  cardLocale,
                  typeof msg.payload["paymentStatus"] === "string"
                    ? msg.payload["paymentStatus"]
                    : undefined,
                )}
                status={currentOrder?.status ?? "processing"}
                createdAt={currentOrder?.createdAt ?? msg.createdAt}
                text={typeof msg.payload["text"] === "string" ? msg.payload["text"] : undefined}
                locale={cardLocale}
                queuePosition={card?.queue?.position || undefined}
                aheadCount={card?.queue?.aheadCount}
                adminStatus={card?.adminStatus ?? "available"}
                workingHoursText={card?.workingHoursText}
                canConfirmReceived={Boolean(card?.canConfirmReceived)}
                onConfirmReceived={actions.confirmReceived}
                isConfirmingReceived={Boolean(card?.isConfirmingReceived)}
                onReportIssue={actions.reportIssue}
                isReportingIssue={Boolean(card?.isReportingIssue)}
                onOpenInvoice={actions.openInvoice}
              />
            </Drawn>
          </Suspense>
        ) : (msg.type === "review_request" || msg.type === "review_submitted") && msg.payload ? (
          <Suspense fallback={<CardPlaceholder />}>
            <Drawn onDrawn={actions.contentGrew}>
              <LazyRatingCard
                orderId={String(msg.payload["orderId"] ?? currentOrder?.id ?? "")}
                orderCode={String(msg.payload["orderCode"] ?? currentOrder?.code ?? "")}
                items={
                  (msg.payload["items"] as any) ??
                  currentOrder?.items?.map((it) => ({
                    id: it.id,
                    productId: it.productId,
                    title: it.title,
                    image: it.image || "",
                  })) ??
                  []
                }
                event={msg.type === "review_submitted" ? msg.payload : undefined}
                previousReview={previousReview}
              />
            </Drawn>
          </Suspense>
        ) : msg.type === "order_completed" ? (
          <div
            dir="auto"
            className="max-w-[85%] rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-foreground shadow-xs space-y-1.5"
          >
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-xs">
              <Check className="w-4 h-4 text-emerald-500" />
              <span>
                {msg.text ||
                  (lang === "en"
                    ? "Order has been completed successfully ✅"
                    : tr("تم اكتمال الطلب بنجاح ✅"))}
              </span>
            </div>
            {typeof msg.payload?.["code"] === "string" && (
              <div className="text-[11px] font-mono text-muted-foreground">
                #{String(msg.payload["code"])}
              </div>
            )}
          </div>
        ) : msg.type === "account_card" && msg.payload ? (
          <Suspense fallback={<CardPlaceholder />}>
            <Drawn onDrawn={actions.contentGrew}>
              <LazyAccountCard
                kind={String(msg.payload["kind"] ?? "")}
                body={msg.payload["body"] as Record<string, unknown>}
                locale={cardLocale}
                {...(currentOrder && String(msg.payload["kind"] ?? "") === "item_credentials"
                  ? {
                      delivery: {
                        onAttachProof: actions.attachProof,
                        onNext: actions.nextAccount,
                        proofSent: Boolean(proofSent),
                        busy: Boolean(card?.deliveryBusy),
                      },
                    }
                  : {})}
              />
            </Drawn>
          </Suspense>
        ) : msg.type === "audio" && msg.payload ? (
          <div
            className={`relative rounded-2xl px-2.5 py-2 shadow-xs ${startsRun ? bubbleTail(isMine) : ""} ${
              isMine
                ? "bg-[var(--ink)] text-[var(--surface-2)]"
                : "border border-[var(--surface-4)] bg-card text-[var(--ink)]"
            } ${msg.status === "sending" ? "opacity-70" : ""}`}
          >
            <VoiceNotePlayer
              src={String(msg.payload["audioUrl"] ?? "")}
              durationMs={Number(msg.payload["durationMs"]) || undefined}
              tone={isMine ? "inverse" : "default"}
            />
            {msg.status === "sending" && (
              <span className="mt-1 block text-[10px] font-bold opacity-80">
                {tr("جاري الإرسال…")}{" "}
                {typeof msg.uploadProgress === "number" ? `${msg.uploadProgress}%` : ""}
              </span>
            )}
            {msg.status === "failed" && (
              <div className="mt-1.5 flex items-center gap-2 rounded-xl bg-red-500/15 px-2 py-1">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-[11px] font-bold leading-snug">
                  {msg.failureReason || tr("تعذر الإرسال")}
                </span>
                <button
                  type="button"
                  onClick={() => actions.retry(msg)}
                  className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-[12px] font-black underline-offset-2 hover:underline cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {say(CHAT_COPY.retry)}
                </button>
              </div>
            )}
          </div>
        ) : msg.type === "image" && msg.payload ? (
          <div className="relative w-64 max-w-[85%] overflow-hidden rounded-2xl border border-[var(--line)] bg-card p-1 shadow-xs">
            {isVideoUrl(String(msg.payload["imageUrl"] ?? "")) ? (
              <video
                src={String(msg.payload["imageUrl"] ?? "")}
                controls
                preload="metadata"
                playsInline
                className={`max-h-64 w-full rounded-[12px] bg-black ${
                  msg.status === "sending" ? "blur-[2px]" : ""
                }`}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (msg.status !== "sending") actions.openImage(String(msg.payload?.["imageUrl"] ?? ""));
                }}
                aria-label={tr("صورة من المحادثة")}
                className="block w-full cursor-zoom-in"
              >
                <img
                  src={String(msg.payload["imageUrl"] ?? "")}
                  alt={tr("مرفق")}
                  /*
                    Its space held when the size is known, decoded off the
                    main thread, and fetched only as it nears the screen.
                    The end is followed once it loads — but only for a reader
                    already there (see `contentGrew`).
                  */
                  style={imageAspect(msg.payload)}
                  loading="lazy"
                  decoding="async"
                  onLoad={actions.contentGrew}
                  className={`max-h-64 w-full rounded-[12px] object-cover ${
                    msg.status === "sending" ? "blur-[2px]" : ""
                  }`}
                />
              </button>
            )}
            {msg.status === "sending" && typeof msg.uploadProgress === "number" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 text-white backdrop-blur-xs">
                <div className="relative h-12 w-12 flex items-center justify-center">
                  <svg className="h-full w-full -rotate-90 transform" viewBox="0 0 36 36">
                    <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="3" />
                    <circle
                      cx="18"
                      cy="18"
                      r="15"
                      fill="none"
                      stroke="white"
                      strokeWidth="3"
                      strokeDasharray="94.2"
                      strokeDashoffset={94.2 - (94.2 * (msg.uploadProgress || 0)) / 100}
                      strokeLinecap="round"
                      className="transition-[stroke-dashoffset] duration-200"
                    />
                  </svg>
                  <span className="absolute text-[11px] font-black">{msg.uploadProgress}%</span>
                </div>
                <span className="mt-1 text-[10px] font-bold">{tr("جاري الرفع...")}</span>
              </div>
            )}
            {msg.status === "failed" && (
              <button
                onClick={() => actions.retry(msg)}
                className="absolute inset-0 flex min-h-11 flex-col items-center justify-center gap-1 bg-red-950/70 px-3 text-center text-white cursor-pointer"
              >
                <RotateCcw className="h-6 w-6" />
                <span className="text-xs font-bold">{tr("إعادة المحاولة")}</span>
                {/*
                  The reason, where the failure is. A retry that cannot
                  succeed — an unsupported format, a spent upload limit —
                  should say so rather than invite an eleventh identical try.
                */}
                {msg.failureReason && (
                  <span className="line-clamp-3 text-[10px] font-medium leading-tight opacity-90">
                    {msg.failureReason}
                  </span>
                )}
              </button>
            )}
          </div>
        ) : msg.type === "product" && msg.payload ? (
          <div className="group flex w-72 max-w-[85%] flex-col gap-3 rounded-2xl border border-[var(--surface-4)] bg-card p-4 shadow-xs transition-shadow hover:shadow-md">
            <div className="flex items-center gap-3" dir="rtl">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--surface-4)] bg-[var(--surface)]">
                {msg.payload["image"] ? (
                  <img
                    src={String(msg.payload["image"])}
                    alt=""
                    width={56}
                    height={56}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ShoppingBag className="h-7 w-7 text-[var(--ink)]" />
                )}
              </div>
              <div className="flex flex-1 flex-col justify-center text-start">
                <span className="mb-0.5 line-clamp-1 text-[15px] font-bold leading-tight text-[var(--ink)]">
                  {String(msg.payload["name"] ?? "")}
                </span>
                <span className="inline-block w-max rounded-md bg-[var(--surface)] px-2 py-0.5 text-[12px] text-[var(--muted-ink)]">
                  {tr("منتج مقترح")}
                </span>
              </div>
            </div>
            <div className="border-t border-[var(--surface-4)]/50 pt-2 text-start text-[13px] leading-relaxed text-[var(--ink)]/80">
              {msg.text}
            </div>
            <a
              href={`/product/${String(msg.payload["id"] ?? "")}`}
              className="mt-1 w-full rounded-xl bg-[var(--ink)] py-2 text-center text-[13px] font-bold text-[var(--page)] transition-colors hover:bg-[var(--ink-strong)]"
            >
              {tr("عرض التفاصيل")}
            </a>
          </div>
        ) : msg.type === "location" && msg.payload ? (
          <div className="group w-72 max-w-[85%] rounded-2xl border border-[var(--surface-4)] bg-card p-1.5 shadow-xs transition-shadow hover:shadow-md">
            {/* A still pin: an endless bounce in a message cost a frame on every tick, forever. */}
            <div className="relative mb-2 flex h-32 w-full items-center justify-center overflow-hidden rounded-[12px] bg-[var(--surface)] transition-colors group-hover:bg-[#F0EBE1]">
              <MapPin className="relative z-10 h-10 w-10 text-blue-500 drop-shadow-md" />
            </div>
            <div className="px-3 pb-3">
              <div className="mb-0.5 text-start text-[15px] font-bold text-[var(--ink)]">
                {String(msg.payload["name"] ?? "")}
              </div>
              <div className="mb-2 text-start text-[12px] leading-relaxed text-[var(--muted-ink)]">
                {msg.text}
              </div>
            </div>
          </div>
        ) : msg.type === "wallet" && msg.payload ? (
          <div
            className="relative w-64 max-w-[85%] overflow-hidden rounded-3xl p-5 shadow-lg"
            style={{ background: "linear-gradient(135deg, #4A2B25 0%, #2c1a15 100%)" }}
          >
            <div className="pointer-events-none absolute right-0 top-0 h-32 w-32 -translate-y-1/2 translate-x-1/4 rounded-full bg-card/5 blur-xl" />
            <div className="relative z-10 mb-5 flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-card/10 shadow-inner backdrop-blur-md">
                <Wallet className="h-5 w-5 text-[var(--peach)]" />
              </div>
              <span className="rounded-lg border border-white/5 bg-card/10 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--peach)] shadow-xs backdrop-blur-xs">
                {tr("تحويل رصيد")}
              </span>
            </div>
            <div className="relative z-10 flex flex-col items-end gap-1">
              <span className="text-[12px] font-medium tracking-wide text-white/70">
                {tr("المبلغ المحول")}
              </span>
              <div className="flex flex-row-reverse items-baseline gap-1.5" dir="ltr">
                <span className="text-3xl font-bold tracking-tight text-white drop-shadow-md">
                  {String(msg.payload["amount"] ?? "")}
                </span>
                <span className="text-sm font-bold tracking-wide text-[var(--peach)]">
                  {msg.payload["currency"] === "USD" ? "$" : tr("د.ع")}
                </span>
              </div>
            </div>
            <div className="relative z-10 mt-4 flex items-center justify-between border-t border-white/10 pt-3">
              <span className="font-mono text-[10px] tracking-wider text-white/50">
                REF: #{msg.id.slice(-5)}
              </span>
              <Check className="h-4 w-4 text-green-400 drop-shadow-xs" />
            </div>
          </div>
        ) : isOfflineNotice(msg.payload as Record<string, unknown> | undefined) ? (
          <div
            dir="auto"
            className="max-w-[85%] rounded-2xl border border-amber-500/30 bg-amber-500/10 dark:bg-amber-950/30 p-4 text-[14px] text-[var(--ink)] shadow-xs space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-1">
                <div className="leading-relaxed whitespace-pre-wrap font-medium">{msg.text}</div>
                {(() => {
                  const hours = offlineHoursOf(msg.payload);
                  return hours && !msg.text.includes(hours) ? (
                    <div className="text-[12px] font-bold text-amber-800 dark:text-amber-300">
                      {say(CHAT_COPY.workingHours)}: <bdi>{hours}</bdi>
                    </div>
                  ) : null;
                })()}
              </div>
            </div>
            <button
              type="button"
              onClick={actions.switchToBot}
              className="w-full min-h-11 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--ink)] text-[var(--page)] font-bold text-xs hover:bg-[var(--ink-strong)] transition-colors shadow-xs active:scale-[0.98] cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>{tr("الانتقال إلى الرد الآلي")}</span>
            </button>
          </div>
        ) : isSystemNote ? (
          /*
            The system's own notes — «تم فتح محادثة الدعم», a handover — are
            about the conversation, not part of it: a small centred line, not a
            bubble from someone.
          */
          <div
            dir="auto"
            className="mx-auto! my-1 max-w-[90%] rounded-full bg-[var(--surface-2)] px-3 py-1 text-center text-[11.5px] font-medium leading-snug text-[var(--muted-ink)]"
          >
            {msg.text}
          </div>
        ) : (
          <div
            /*
              `items-end`/`items-start` are logical as well, so the timestamp
              under an Arabic bubble used to sit under the far corner of the
              bubble it belongs to. The children pin themselves physically.
            */
            className="flex max-w-[80%] flex-col gap-1 sm:max-w-[85%]"
          >
            <div
              /*
                Right to left in Arabic, whatever the first word is; text with
                no Arabic at all — an email, a password, a code — is left to
                right, or its dots and @ move ends.
              */
              dir={bubbleTextDir(msg.text, isRtl)}
              className={`overflow-hidden break-words whitespace-pre-wrap rounded-2xl px-3 py-2 text-[13.5px] font-medium leading-[1.45] shadow-xs sm:px-4 sm:py-2.5 sm:text-[14.5px] ${bubbleSide(
                isMine,
              )} ${startsRun ? bubbleTail(isMine) : ""} ${
                isMine
                  ? "bg-[var(--ink)] text-[var(--surface-2)]"
                  : "border border-[var(--line)] bg-card text-[var(--ink)]"
              } ${isFailed ? "ring-2 ring-red-500/70" : ""}`}
            >
              {/*
                An assistant reply that just arrived fades in as one piece
                (see `reveal`). It was revealed word by word with a blur
                filter on every word — the most expensive thing on the screen.
              */}
              {reveal ? (
                <span ref={textRef} className="block">
                  {msg.text}
                </span>
              ) : (
                msg.text
              )}
            </div>

            {/*
              The time, on both sides and once per run: one line under the
              last message of a run says when the run happened.
            */}
            {endsRun && (
              <div
                className={`flex w-fit items-center gap-1 px-1 text-[10px] text-[var(--muted-ink)] ${bubbleSide(
                  isMine,
                )}`}
              >
                {msg.createdAt && <span>{timeOf(msg.createdAt)}</span>}
                {isMine && msg.status === "sending" && (
                  <Clock className="h-3 w-3 animate-spin text-[var(--muted-ink)] motion-reduce:animate-none" />
                )}
                {isMine && msg.status === "sent" && (
                  <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                )}
              </div>
            )}
            {/*
              A failed message says so on itself, with a retry a thumb can hit.
            */}
            {isFailed && (
              <div
                role="alert"
                className={`flex max-w-full items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 ps-2 text-[11.5px] font-semibold text-red-700 dark:text-red-300 ${bubbleSide(
                  true,
                )}`}
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 py-1.5 leading-snug [overflow-wrap:anywhere]">
                  {msg.failureReason || say(CHAT_COPY.sendFailed)}
                </span>
                <button
                  type="button"
                  onClick={() => actions.retry(msg)}
                  className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl px-3 font-black hover:bg-red-500/10 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {say(CHAT_COPY.retry)}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
});
