import { GuaranteePanel } from "@/components/orders/GuaranteePanel";
import { tr, useI18n } from "@/i18n";
import { toast } from "sonner";
import { prepareImageForUpload, prepareServableImage } from "@/lib/imageForUpload";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { microphoneErrorText, voiceFile } from "@/lib/voiceNotes";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, m } from "motion/react";
import {
  Clock,
  FileText,
  Headset,
  MapPin,
  MessageSquarePlus,
  Mic,
  Paperclip,
  Pause,
  Play,
  Search,
  Send,
  ShoppingBag,
  Trash2,
  Wallet,
  X,
  Sparkles,
  ArrowRight,
  BookOpen,
  ChevronDown,
} from "lucide-react";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from "react";

import Strands from "@/components/ui/Strands";
import { FlipWords } from "@/components/ui/flip-words";
import { SquigglyText } from "@/components/ui/squiggly-text";
import { useCurrency } from "@/context/CurrencyContext";
import { useAuth } from "@/hooks/useAuth";
import { useChatRealtime } from "@/hooks/useChatRealtime";
import { api, uploadFileWithProgress } from "@/lib/api";
import { useStoreData } from "@/hooks/useStoreData";
import { bubbleSide } from "@/lib/chatSides";
import { useMemberJustSent } from "@/components/notifications/replyNotifyAsk";
import { lazyWithRetry } from "@/lib/lazyRetry";
import type { SupportContext } from "@/lib/support";
import { getSmartCustomerSuggestions } from "@/lib/support/contextual-suggestions";
import { viewHistoryForSupport } from "@/lib/view-history";
import type { ChatMessage, Order, ChatType, Thread } from "@/lib/types";
import { accountCardTypeFor } from "@/lib/account-cards";
import { isEmptyMessage, readMessageRow } from "@/lib/chat-message-row";
import { DeliveryTracker } from "@/components/chat/DeliveryTracker";
import {
  appendUnique,
  asksForPerson,
  botChips,
  cardBubbles,
  mergeNewestPage,
  newestCursor,
  threadIsAhead,
  unreadThreadCount,
  uniqueById,
  type DisplayMessage,
} from "@/components/chat/chatMessages";
import { CHAT_COPY, say } from "@/components/chat/chatCopy";
import { useChatResync } from "@/hooks/useChatResync";
import { firstMessagePage } from "@/components/chat/firstMessagePage";
import { MessageList } from "@/components/chat/MessageList";
import { bubbleKey } from "@/components/chat/threadLayout";
import type { BubbleActions, BubbleCardContext, QueueMetrics } from "@/components/chat/MessageBubble";
import {
  FADE,
  POP_SPRING,
  SHEET_SPRING,
  prefersReducedMotion,
} from "@/components/chat/chatMotion";
import { HandoffCountdown, HANDOFF_SECONDS } from "@/components/chat/HandoffCountdown";
import { TypingIndicator } from "@/components/chat/TypingIndicator";
import { createTypingBeacon, usePeerTyping } from "@/components/chat/typingSignal";
import { useStayAtEnd } from "@/components/chat/useStayAtEnd";
import {
  LazyDeliveryIssueSheet,
  LazyHistoryDrawer,
  LazyImageViewer,
  LazyInvoiceModal,
  LazyLocationSheet,
  LazyOrderSheet,
  LazyProductSheet,
  LazyWalletSheet,
  preloadCards,
  preloadHistory,
  preloadSheets,
} from "@/components/chat/lazyParts";

/* The guests' in-page assistant: fetched when a guest first asks something. */
const loadGuestAssistant = () => import("@/lib/support");

/** Where a bottom-bar sheet stands while its code arrives. */
function SheetSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      <div className="h-6 w-32 animate-pulse rounded-lg bg-[var(--surface-3)]" />
      <div className="h-12 animate-pulse rounded-xl bg-[var(--surface-3)]" />
      <div className="h-20 animate-pulse rounded-xl bg-[var(--surface-3)]" />
      <div className="h-20 animate-pulse rounded-xl bg-[var(--surface-3)]" />
    </div>
  );
}

/* Loaded only when it is about to be shown, after the member's first message. */
const ReplyNotifyCard = lazyWithRetry(() => import("@/components/notifications/ReplyNotifyCard"));

export type { DisplayMessage, MessageStatus } from "@/components/chat/chatMessages";

/** A reason worth showing the member, from whatever a failed request threw. */
function failureText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * An assistant reply and the cards it carries.
 *
 * The product and picture cards are in `body.cards` and were drawn only for
 * guests; a signed-in member was told about a game with nothing to tap.
 */
function withCards(display: DisplayMessage): DisplayMessage[] {
  if (display.senderRole !== "assistant" || display.type) return [display];
  return [display, ...cardBubbles(display.id, display.payload, display.createdAt)];
}

/** An id the server will store with the message, so a retry cannot post it twice. */
function newClientMessageId(): string {
  return `client-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Reads the underlying wire fields off a rendered message.
 *
 * A `DisplayMessage` carries `sender`/`text`/`type`/`payload` — the server's
 * `kind`, `body` and `senderRole` live *inside* `payload`. Code that read
 * `message.kind` or `message.body` directly got `undefined` for every message,
 * so the checks built on them ("has the customer sent proof?", "have
 * credentials gone out?") were permanently false and the suggestion chips were
 * always the generic set.
 *
 * Everything is defensive: a malformed or truncated payload yields empty
 * values rather than throwing, because one bad row must never take the
 * conversation down.
 */
function readWireMessage(message: DisplayMessage): {
  kind: string;
  body: Record<string, unknown>;
  senderRole: "user" | "admin" | "assistant" | "system";
  text: string;
} {
  const payload =
    message && typeof message.payload === "object" && message.payload
      ? (message.payload as Record<string, unknown>)
      : {};
  const body =
    typeof payload["body"] === "object" && payload["body"]
      ? (payload["body"] as Record<string, unknown>)
      : {};
  /*
    The role and the kind travel on the message itself now; the payload is
    only the body, so looking there for `senderRole` always found nothing and
    the last sender was never the admin.
  */
  const rawRole =
    typeof message?.senderRole === "string"
      ? message.senderRole
      : typeof payload["senderRole"] === "string"
        ? String(payload["senderRole"])
        : "";
  const senderRole: "user" | "admin" | "assistant" | "system" =
    rawRole === "user" || rawRole === "admin" || rawRole === "assistant" || rawRole === "system"
      ? rawRole
      : message?.sender === "user"
        ? "user"
        : "assistant";
  const text =
    typeof body["text"] === "string"
      ? body["text"]
      : typeof message?.text === "string"
        ? message.text
        : "";
  return {
    kind:
      typeof message?.kind === "string"
        ? message.kind
        : typeof payload["kind"] === "string"
          ? String(payload["kind"])
          : String(message?.type ?? ""),
    body,
    senderRole,
    text,
  };
}

export default function ChatView({
  onBack,
  initialThreadId,
  initialOrderId,
}: {
  onBack?: () => void;
  initialThreadId?: string;
  initialOrderId?: string;
}) {
  const { currency, getCurrencyInfo } = useCurrency();
  const activeCurrencyInfo = getCurrencyInfo(currency);
  const queryClient = useQueryClient();
  const { user, isLoading: isAuthLoading } = useAuth();
  const isAdmin = Boolean(user?.isAdmin);

  const [inputText, setInputText] = useState("");
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [localMessages, setLocalMessages] = useState<DisplayMessage[]>([]);
  const [serverMessages, setServerMessages] = useState<DisplayMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  /* «الدعم يكتب…», with an expiry of its own (see typingSignal.ts). */
  const [isPeerTyping, notePeerTyping] = usePeerTyping();
  /** The assistant is working on a reply the member is waiting for. */
  const [isBotThinking, setIsBotThinking] = useState(false);
  /** A request for a person is on its way to the server. */
  const [isRequestingHuman, setIsRequestingHuman] = useState(false);
  /* «يكتب…» to the other side, repeated while keys are pressed (nothing here draws it). */
  const typingBeacon = useMemo(
    () => createTypingBeacon((id, typing) => void api.sendTyping(id, typing)),
    [],
  );
  useEffect(() => () => typingBeacon.stop(), [typingBeacon]);
  const [unreadCountBelow, setUnreadCountBelow] = useState(0);
  const [showScrollBottomPill, setShowScrollBottomPill] = useState(false);
  /* Reading older messages. State, because «يكتب الآن…» floats over the thread only then. */

  // Search state
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearchLoading, setIsSearchLoading] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);

  /** The chips the guest assistant offered with its last reply (guests have no thread). */
  const [guestChips, setGuestChips] = useState<string[]>([]);
  const [selectedNav, setSelectedNav] = useState<string | null>(null);
  const threadForOrder = useCallback((id?: string) => {
    if (!id || !user?.id) return undefined;
    return queryClient.getQueryData<{ orders: Order[] }>(["orders"])?.orders?.find(
      (order) => order.userId === user.id && (order.id === id || order.code === id),
    )?.threadId;
  }, [queryClient, user?.id]);
  const [threadId, setThreadId] = useState<string | undefined>(
    () => initialThreadId || threadForOrder(initialOrderId),
  );
  /**
   * The order named in the URL, until the member goes somewhere else.
   *
   * The prop stays in the URL for the whole visit, and it was read as a
   * fallback on every render — so «جديد», which empties the conversation, was
   * answered by the loader fetching the order's thread again and snapping the
   * member straight back into it. It is consumed once instead: any navigation
   * of the member's own clears it.
   */
  const [orderSeed, setOrderSeed] = useState<string | undefined>(initialOrderId);
  const previousSeed = useRef(initialOrderId);
  useEffect(() => {
    if (previousSeed.current === initialOrderId) return;
    previousSeed.current = initialOrderId;
    setOrderSeed(initialOrderId);
    if (initialOrderId) setThreadId(initialThreadId || threadForOrder(initialOrderId));
  }, [initialOrderId, initialThreadId, threadForOrder]);
  /*
    The open thread, readable from async code that outlived its render. A
    reply or an older page that lands after the member switched conversations
    is dropped by comparing against this, not against a captured value.
  */
  const threadIdRef = useRef<string | undefined>(threadId);
  threadIdRef.current = threadId;
  /*
    Set by a send that has just created its own thread. The loader then keeps
    the bubble already on screen instead of clearing the conversation — the
    first message to a new thread used to vanish the moment the thread existed.
  */
  const adoptedThreadRef = useRef<string | null>(null);
  const [isThreadLoading, setIsThreadLoading] = useState(false);
  /**
   * Set when the conversation could not be loaded, so the screen can say so
   * instead of looking like an empty chat. Bumping `threadReloadKey` re-runs
   * the fetch effect, which is what makes "إعادة المحاولة" a real round trip
   * to the backend rather than a re-render of stale state.
   */
  const [threadLoadError, setThreadLoadError] = useState<string | null>(null);
  const [threadReloadKey, setThreadReloadKey] = useState(0);
  const activeAbortControllerRef = useRef<AbortController | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  /*
    A real recorder. The microphone used to run a timer and then send the words
    «🎤 رسالة صوتية (0:07)» as text — nothing was ever recorded.
  */
  const voice = useVoiceRecorder();
  const recordingState: "idle" | "recording" | "paused" =
    voice.state === "idle" ? "idle" : voice.state === "paused" ? "paused" : "recording";
  const recordingTime = Math.floor(voice.elapsedMs / 1000);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesContentRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /*
    Whether the reader is at the end of the conversation, kept by the scroll
    handler. Auto-scroll used to ask "is the new-messages pill hidden?", which
    is also true for someone reading half-way up, so every arrival yanked them
    back down.
  */
  const nearBottomRef = useRef(true);
  /* A conversation just opened: its first page is jumped to, not scrolled through. */
  const jumpToEndRef = useRef(true);
  /* Until when a scroll we started ourselves is still moving. */
  const autoScrollUntilRef = useRef(0);
  /* An older page is being put above the conversation: never scroll for it. */
  const prependingRef = useRef(false);
  /* Bot replies that arrived while the member watched; only these are revealed word by word. */
  const freshBotIdsRef = useRef<Set<string>>(new Set());
  /* Local `blob:` previews, released once the stored copy replaces them (and on leaving). */
  const blobUrlsRef = useRef<Set<string>>(new Set());
  const serverMessagesRef = useRef<DisplayMessage[]>([]);
  serverMessagesRef.current = serverMessages;
  const composerRef = useRef<HTMLDivElement>(null);
  const [composerHeight, setComposerHeight] = useState(0);

  // --- live data from the store / account -------------------------------
  /*
    The shared slim catalogue, not `api.store()` on the same `["store"]` key.

    That was the FULL catalogue — several megabytes more to download and parse
    on the main thread when the chat tab opened — and, since one key keeps one
    fetcher, the last observer to render installed it for every later
    revalidation, so the rest of the storefront went on re-reading the full
    document too (the same fault category.$categoryId.tsx documents). The chat
    reads ids, names, prices, kinds, images, tags, publisher and genre from
    products, plus settings and admin presence — all in the slim payload.
  */
  const storeQuery = useStoreData();
  const ordersQuery = useQuery({
    queryKey: ["orders"],
    queryFn: () => api.orders(),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (Object.values(data?.guarantees ?? {}).some((view) => view?.state === "waiting")) {
        return 15_000;
      }
      // Resolving a report changes the confirmation controls without adding
      // a message. Refresh while the member is watching that order in chat.
      const active = data?.orders?.find((order) =>
        threadId
          ? order.threadId === threadId
          : orderSeed && (order.id === orderSeed || order.code === orderSeed),
      );
      return active?.status === "delivery_issue" || active?.status === "awaiting_customer_confirmation"
        ? 15_000
        : false;
    },
    enabled: Boolean(user),
  });
  const threadsQuery = useQuery({
    queryKey: ["threads"],
    queryFn: () => api.threads(),
    enabled: Boolean(user),
    refetchInterval: 12_000,
  });

  /*
    One empty list per query, not a new `[]` on every render: the memos and
    effects below depend on these, and a fresh empty array each time re-ran
    them on every keystroke while a list was still loading.
  */
  const productsData = storeQuery.data?.products;
  const ordersData = ordersQuery.data?.orders;
  const threadsData = threadsQuery.data?.threads;
  const products = useMemo(() => productsData ?? [], [productsData]);
  const settings = (storeQuery.data?.settings ?? {}) as Record<string, unknown>;
  const orders = useMemo(() => ordersData ?? [], [ordersData]);
  const threads = useMemo(() => threadsData ?? [], [threadsData]);

  /**
   * Open the conversation that belongs to an order arriving in the URL.
   *
   * The URL *seeds* the conversation; it does not own it. Both effects below
   * used to re-apply their parameter on every run, which meant that from
   * `/chat?orderId=…` the customer could not leave: picking another
   * conversation in the history drawer, or pressing "بدء محادثة جديدة", was
   * undone on the next render and snapped them straight back into the order
   * thread. Each parameter is therefore consumed exactly once, and after that
   * the customer's own navigation decides which conversation is open.
   */
  const consumedThreadParamRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initialThreadId) return;
    if (consumedThreadParamRef.current === initialThreadId) return;
    consumedThreadParamRef.current = initialThreadId;
    if (threadId !== initialThreadId) {
      setThreadId(initialThreadId);
    }
  }, [initialThreadId, threadId]);

  /**
   * Open a conversation because the member chose to: the URL's order no
   * longer has any say. Every button that changes the conversation goes
   * through here (or through {@link adoptThread} for one a send just made).
   */
  const goToThread = useCallback((id: string | undefined) => {
    setOrderSeed(undefined);
    setThreadId(id);
  }, []);

  /** Switch to a thread a send has just created, keeping what is on screen. */
  const adoptThread = useCallback((id: string) => {
    adoptedThreadRef.current = id;
    threadIdRef.current = id;
    setOrderSeed(undefined);
    setThreadId(id);
  }, []);

  /**
   * A signed-in member always talks in a real conversation.
   *
   * Only while nothing else has claimed the slot: a URL seed that has not been
   * applied yet owns the first conversation, and "بدء محادثة جديدة" means the
   * customer wants a blank one — re-opening their existing automated thread
   * would silently undo the button they just pressed.
   */
  const startedBlankChatRef = useRef(false);
  const openSupportThread = useMemo(() => threads.find(
    (thread) =>
      thread.chatType === "AUTOMATED_SUPPORT" && thread.status === "open" && !thread.orderId,
  ), [threads]);
  // Avoid flashing the empty greeting above a conversation during session restoration.
  const restoringChat = !threadId && !startedBlankChatRef.current && !orderSeed && !initialThreadId &&
    (isAuthLoading || Boolean(user && (threadsQuery.isLoading || openSupportThread)));

  useEffect(() => {
    if (!user || threadId) return;
    /*
      A URL that names a conversation owns the slot — including the render or
      two before its `setThreadId` lands. Gating on "has the seed resolved yet"
      instead looked equivalent but raced: with a warm query cache both effects
      run in the same commit, the seed sets its ref synchronously, and this
      fallback's `setThreadId` was simply the last write — so `/chat?
      initialOrderId=…` opened the automated conversation instead of the order.
    */
    if (orderSeed || initialThreadId) return;
    if (startedBlankChatRef.current) return;
    if (openSupportThread) {
      setIsThreadLoading(true);
      setThreadId(openSupportThread.id);
    }
  }, [user, threadId, orderSeed, initialThreadId, openSupportThread]);

  const purchased = useMemo(() => {
    const ids = new Set(
      orders.flatMap((order) => order.items.map((item) => String(item.productId))),
    );
    return products.filter((product) => ids.has(String(product.id)));
  }, [orders, products]);
  const isHumanChat = Boolean(threadId);

  const currentThread = useMemo(
    () => (threadId ? threads.find((t) => t.id === threadId) : null),
    [threads, threadId],
  );
  const isAutomatedThread = !threadId || currentThread?.chatType === "AUTOMATED_SUPPORT";

  // STRICT ORDER ISOLATION: Never let initialOrderId bleed into unrelated conversations
  const activeOrderId = useMemo(() => {
    if (currentThread) {
      return currentThread.orderId;
    }
    return orderSeed;
  }, [currentThread, orderSeed]);

  const currentOrder = useMemo(
    () =>
      activeOrderId ? orders.find((o) => o.id === activeOrderId || o.code === activeOrderId) : null,
    [activeOrderId, orders],
  );

  const isOrderMode = Boolean(
    activeOrderId ||
    currentThread?.chatType === "ORDER_SUPPORT" ||
    currentThread?.chatType === "DELIVERY" ||
    currentThread?.mode === "ORDER_PREPARATION",
  );

  /*
    No queue place is worked out here any more. It used to be this member's
    own open order threads, counted — which is not the shop's queue — and 1
    whenever nothing matched, so the tracker said «دورك الآن» with no data at
    all. The place comes from the server's queue metrics or is not shown.
  */
  const adminAvailability = (threadsQuery.data as any)?.adminAvailability;
  const adminPresenceOnline = (storeQuery.data as any)?.adminPresence?.online ?? true;
  const adminStatus: "available" | "busy" | "offline" = useMemo(() => {
    if (adminAvailability) return adminAvailability.isAvailable ? "available" : "offline";
    if (!adminPresenceOnline) return "offline";
    return "available";
  }, [adminAvailability, adminPresenceOnline]);

  const [selectedInvoiceOrder, setSelectedInvoiceOrder] = useState<Order | null>(null);
  /* A picture from the thread, opened at the size of the screen. */
  const [viewerSrc, setViewerSrc] = useState<string | null>(null);
  /* The viewer is loaded at the first picture opened, then stays mounted for its closing fade. */
  const [viewerUsed, setViewerUsed] = useState(false);

  /* ------------------------- live queue metrics ------------------------- */
  const [liveQueueMetrics, setLiveQueueMetrics] = useState<QueueMetrics | null>(null);

  /* The account being delivered right now, and its place in the order. */
  const activeItemIndex = liveQueueMetrics?.activeOrderItemId
    ? (currentOrder?.items ?? []).findIndex(
        (item) => item.id === liveQueueMetrics.activeOrderItemId,
      )
    : -1;
  const activeDeliveryItem =
    activeItemIndex >= 0 && currentOrder?.items
      ? { title: currentOrder.items[activeItemIndex]!.title, number: activeItemIndex + 1 }
      : null;

  /* ------------------------- human support countdown ------------------------- */
  /*
    While set, the hand-over strip counts down (HANDOFF_SECONDS) and then asks
    for a person. The strip keeps its own seconds; clearing this — cancel,
    another conversation, leaving — unmounts it and nothing is sent.
  */
  const [handoffPending, setHandoffPending] = useState(false);

  /* ------------------------- order delivery steps ------------------------- */
  const proofInputRef = useRef<HTMLInputElement | null>(null);
  const proofItemRef = useRef<{ itemId: string; deliveryItemId?: string } | null>(null);
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [proofSentItems, setProofSentItems] = useState<Record<string, boolean>>({});

  /**
   * Maps one wire row to the shape the bubbles render from.
   *
   * Returns `null` for a row that is not an object at all; everything else is
   * repaired by {@link normalizeWireMessage} first, so no branch below can
   * throw on a missing `body` or a string where an object was expected.
   */
  const mapServerMessage = useCallback((raw: ChatMessage): DisplayMessage | null => {
    if (!raw || typeof raw !== "object") return null;
    // Repair the shape first. Live rows arrive straight off the SSE stream and
    // never passed through the store's reader, so this is not redundant.
    const message = readMessageRow({ doc: raw, rowId: raw.id, threadId: raw.threadId });
    /*
      A row that could not be read at all comes back repaired but empty — no
      text, no attachment, no card — and rendering it would put a blank bubble
      in the conversation.
    */
    if (isEmptyMessage(message)) return null;
    const mine = message.senderRole === "user";
    const imageUrl =
      typeof message.body["imageUrl"] === "string" ? message.body["imageUrl"] : undefined;
    /*
      Who wrote it, carried on every bubble. Every row that was not the
      member's was mapped to a bare "ai", so the assistant, a person on the
      team and the system's own notes all looked the same — and the chips
      could never tell that the admin had just spoken.
    */
    const identity = {
      senderRole: message.senderRole,
      ...(message.senderName ? { senderName: message.senderName } : {}),
      kind: message.kind,
      ...(typeof message.body["clientMessageId"] === "string"
        ? { clientMessageId: message.body["clientMessageId"] as string }
        : {}),
    };

    if (message.body?.["type"] === "digital_order_card" || message.kind === "digital_order_card") {
      return {
        ...identity,
        id: message.id,
        sender: "ai",
        text: String(message.body?.["text"] ?? ""),
        type: "digital_order_card" as const,
        payload: message.body,
        createdAt: message.createdAt,
        status: "sent",
      };
    }

    const reviewSubmitted =
      message.kind === "review_submitted" || message.body?.["type"] === "review_submitted";
    if (reviewSubmitted || message.kind === "review_request" || message.body?.["type"] === "review_request") {
      return {
        ...identity,
        id: message.id,
        sender: mine ? "user" : "ai",
        text: String(message.body?.["text"] ?? "تقييم الطلب"),
        type: reviewSubmitted ? "review_submitted" : "review_request",
        payload: message.body,
        createdAt: message.createdAt,
        status: "sent",
      };
    }

    if (message.kind === "order_completed" || message.body?.["type"] === "order_completed") {
      return {
        ...identity,
        id: message.id,
        sender: mine ? "user" : "ai",
        text: String(message.body?.["text"] ?? "تم اكتمال الطلب بنجاح ✅"),
        type: "order_completed" as const,
        payload: message.body,
        createdAt: message.createdAt,
        status: "sent",
      };
    }

    const cardType = accountCardTypeFor(message.kind);
    if (cardType) {
      return {
        ...identity,
        id: message.id,
        sender: mine ? "user" : "ai",
        text: String(message.body?.["text"] ?? ""),
        type: "account_card" as const,
        payload: { kind: message.kind, body: message.body },
        createdAt: message.createdAt,
        status: "sent",
      };
    }
    const audioUrl =
      typeof message.body["audioUrl"] === "string" ? message.body["audioUrl"] : undefined;
    if (audioUrl) {
      return {
        ...identity,
        id: message.id,
        sender: mine ? "user" : "ai",
        text: "",
        type: "audio" as const,
        payload: { ...message.body, audioUrl },
        createdAt: message.createdAt,
        status: "sent",
      };
    }
    return {
      ...identity,
      id: message.id,
      sender: mine ? "user" : "ai",
      text: String(message.body?.["text"] ?? (imageUrl ? "مرفق" : "")),
      payload: message.body,
      createdAt: message.createdAt,
      status: "sent",
      ...(imageUrl ? { type: "image" as const, payload: { ...message.body, imageUrl } } : {}),
    };
  }, []);

  /**
   * Maps a whole page of rows.
   *
   * One unrenderable row must not cost the customer the conversation, so each
   * is mapped inside its own guard: a failure drops that single bubble and logs
   * its id, and the rest of the thread still paints. Nothing about the row's
   * contents is logged — a message body can hold credentials.
   */
  const mapServerMessages = useCallback(
    (rows: readonly ChatMessage[] | null | undefined): DisplayMessage[] => {
      if (!Array.isArray(rows)) return [];
      const mapped: DisplayMessage[] = [];
      rows.forEach((row, index) => {
        try {
          const display = mapServerMessage(row);
          if (!display) {
            // Log the id only — a message body can carry account credentials.
            console.warn("[chat:message_unreadable]", { id: row?.id ?? null, index });
            return;
          }
          mapped.push(...withCards(display));
        } catch (err) {
          console.warn(
            "[chat:message_skipped]",
            { id: (row as { id?: unknown } | null)?.id ?? null, index },
            err,
          );
        }
      });
      return mapped;
    },
    [mapServerMessage],
  );

  const reloadThread = useCallback(async () => {
    if (!threadId) return;
    const res = await api.threadMessages(threadId, { limit: 30 });
    setServerMessages(mapServerMessages(res.messages));
    setHasMore(res.hasMore ?? false);
    setNextCursor(res.nextCursor ?? null);
    // `null` is the server saying this thread has no queue: drop the old one.
    setLiveQueueMetrics((res as any).queueMetrics ?? null);
  }, [threadId, mapServerMessages]);

  /** Upload the member's sign-in screenshot and attach it to the order line. */
  const submitLoginProof = async (file: File) => {
    const target = proofItemRef.current;
    const itemId =
      target?.itemId || liveQueueMetrics?.activeOrderItemId || currentOrder?.items?.[0]?.id;
    const deliveryItemId = target?.deliveryItemId || liveQueueMetrics?.activeDeliveryItemId;
    const orderId = currentOrder?.id || currentThread?.orderId;
    if (!orderId) {
      toast.error(tr("تعذر تحديد الطلب لإرسال الإثبات"));
      return;
    }
    /* Used once: the next tap names its own item, or none. */
    proofItemRef.current = null;
    setDeliveryBusy(true);
    try {
      /*
        Prepared like every other photo the shop takes. A picture of a TV
        screen — how a Switch sign-in is usually shown — is a 10 MB camera
        JPEG or an iPhone HEIC, and sent as it was it failed the upload.
      */
      const prepared = await prepareImageForUpload(file);
      const { url } = await uploadFileWithProgress(prepared, "orders");
      await api.orderAction({
        orderId,
        action: "submit_login_proof",
        itemId: itemId || undefined,
        deliveryItemId: deliveryItemId || undefined,
        imageUrl: url,
      });
      const resolvedKey = deliveryItemId || itemId || "default";
      setProofSentItems((prev) => ({
        ...prev,
        [resolvedKey]: true,
      }));
      toast.success(tr("تم إرسال صورة إثبات تسجيل الدخول بنجاح! المشرف سيرسل لك كود OTP."));
      await reloadThread();
    } catch (err: any) {
      console.error("Failed to submit the sign-in proof", err);
      const code = String(err?.message || "");
      toast.error(
        /^DELIVERY_ITEM_NOT_SENT$|delivery_item_not_found/.test(code)
          ? tr("لا يوجد حساب بانتظار إثبات في هذا الطلب حاليًا")
          : /^[A-Z_]+$/.test(code) || !code
            ? tr("تعذر إرسال صورة الإثبات، حاول مرة أخرى")
            : code,
      );
    } finally {
      setDeliveryBusy(false);
    }
  };

  /** Open the photo picker for a sign-in proof — for one account, or the order's current one. */
  const pickLoginProof = (target?: { itemId: string; deliveryItemId?: string }) => {
    proofItemRef.current = target ?? null;
    proofInputRef.current?.click();
  };

  /** Ask for the next prepared account, or finish when the line is done. */
  const requestNextAccount = async (itemId: string) => {
    const orderId = currentOrder?.id;
    if (!orderId) return;
    setDeliveryBusy(true);
    try {
      const res = await api.orderAction({ orderId, action: "account_next", itemId });
      await reloadThread();
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      if (res?.released) {
        toast.success(tr("تم إرسال الحساب التالي"));
      } else {
        toast.message(tr("لا يوجد حساب جاهز بعد — سيصلك فور تجهيزه"));
      }
    } catch (err) {
      console.error("Failed to request the next account", err);
      toast.error(tr("تعذر طلب الحساب التالي"));
    } finally {
      setDeliveryBusy(false);
    }
  };

  const [isConfirmingReceipt, setIsConfirmingReceipt] = useState(false);
  const [isReportingDeliveryIssue, setIsReportingDeliveryIssue] = useState(false);

  const canConfirmOrderReceipt = useMemo(() => {
    return currentOrder?.status === "awaiting_customer_confirmation";
  }, [currentOrder]);

  const handleConfirmOrderReceipt = async () => {
    if (!currentOrder || isConfirmingReceipt) return;
    setIsConfirmingReceipt(true);
    try {
      const res = await api.orderAction({
        orderId: currentOrder.id,
        action: "confirm_received",
      });
      toast.success(tr("✅ تم استلام الطلب وتأكيده بنجاح!"));
      await reloadThread();
      /*
        `currentOrder` is derived from the orders query, not local state, so
        there is nothing to set — invalidating is what refreshes it. The old
        `setCurrentOrder(res.order)` call referenced a setter that does not
        exist and threw the moment a customer pressed "تم استلام الطلب".
      */
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: ["order", currentOrder.id] });
    } catch (err: any) {
      console.error("Failed to confirm order receipt", err);
      toast.error(err?.message || tr("فشل تأكيد استلام الطلب"));
    } finally {
      setIsConfirmingReceipt(false);
    }
  };

  /*
    A small sheet, not `window.prompt`: the browser's own box cannot be
    styled, reads left to right in an Arabic page, and on iOS sits behind the
    keyboard with the question cut off.
  */
  const [issueSheetOpen, setIssueSheetOpen] = useState(false);

  const handleReportDeliveryIssue = () => {
    if (!currentOrder || isReportingDeliveryIssue) return;
    setIssueSheetOpen(true);
  };

  const submitDeliveryIssue = async (reason: string) => {
    if (!currentOrder || isReportingDeliveryIssue) return;
    setIssueSheetOpen(false);
    setIsReportingDeliveryIssue(true);
    try {
      const res = await api.orderAction({
        orderId: currentOrder.id,
        action: "report_delivery_issue",
        reason: reason.trim() || undefined,
      });
      toast.success(tr("تم إيقاف الإكمال التلقائي وتحويل الطلب للمراجعة"));
      await reloadThread();
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: ["order", currentOrder.id] });
    } catch (err: any) {
      console.error("Failed to report delivery issue", err);
      toast.error(err?.message || tr("تعذر فتح بلاغ التسليم"));
    } finally {
      setIsReportingDeliveryIssue(false);
    }
  };

  const createThread = useMutation({
    mutationFn: (args?: string | { subject?: string; chatType?: ChatType; orderId?: string }) => {
      if (typeof args === "string") {
        return api.createThread(args);
      }
      return api.createThread(args?.subject, args?.chatType, args?.orderId);
    },
    // The caller opens the new thread: a send adopts it, a switch replaces the screen.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["threads"] });
    },
  });

  /*
    The server's word on this thread, folded into the list the screen reads.

    The header, the waiting strip and who answers all read the thread from the
    polled list, so a hand-over the bot made (now GENERAL_SUPPORT, waiting for
    an admin) showed only at the next poll. A send's answer and the live
    `thread.updated` both carry the thread; either is applied at once.
  */
  const patchThread = useCallback(
    (thread: Partial<Thread> & { id?: string }) => {
      if (!thread?.id) return;
      let found = false;
      queryClient.setQueryData<{ threads: Thread[] } & Record<string, unknown>>(
        ["threads"],
        (old) => {
          if (!old?.threads) return old;
          const threads = old.threads.map((t) => {
            if (t.id !== thread.id) return t;
            found = true;
            return { ...t, ...thread } as Thread;
          });
          return found ? { ...old, threads } : old;
        },
      );
      if (!found) void queryClient.invalidateQueries({ queryKey: ["threads"] });
    },
    [queryClient],
  );
  /** A send's answer may carry the thread it changed. */
  const absorbThread = (res: unknown) => {
    const thread = (res as { thread?: Partial<Thread> } | null)?.thread;
    if (thread && typeof thread === "object") patchThread(thread);
  };

  /* The composer's height, so the new-messages pill can sit above it. */
  useEffect(() => {
    const el = composerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setComposerHeight(el.offsetHeight));
    observer.observe(el);
    setComposerHeight(el.offsetHeight);
    return () => observer.disconnect();
  }, []);

  /** To the end of the conversation, and remember that the reader is there. */
  const scrollToEnd = useCallback((behavior: ScrollBehavior = "smooth") => {
    nearBottomRef.current = true;
    autoScrollUntilRef.current = Date.now() + 700;
    /*
      The end of the scroller itself. An empty marker used to be scrolled into
      view, which stops at the marker and left the last line 16 px short.
    */
    const box = messagesContainerRef.current;
    if (!box) return;
    if (behavior === "auto" || prefersReducedMotion()) box.scrollTop = box.scrollHeight;
    else box.scrollTo?.({ top: box.scrollHeight, behavior });
  }, []);

  /* The keyboard, the composer, the chips and the typing dots never push the newest line out of view. */
  const { settle: settleThreadSize } = useStayAtEnd({
    box: messagesContainerRef,
    content: messagesContentRef,
    atEnd: nearBottomRef,
    hold: prependingRef,
    follow: scrollToEnd,
  });

  /*
    Marking the open conversation read as messages arrive, at most once every
    ten seconds (with one trailing call), so a busy thread costs the database
    a write every ten seconds rather than one per message.
  */
  const markReadRef = useRef<{ last: number; timer: ReturnType<typeof setTimeout> | null }>({
    last: 0,
    timer: null,
  });
  const markOpenThreadRead = useCallback(() => {
    const id = threadIdRef.current;
    if (!id || typeof document === "undefined" || document.visibilityState !== "visible") return;
    const state = markReadRef.current;
    const wait = state.last + 10_000 - Date.now();
    if (wait <= 0) {
      state.last = Date.now();
      void api.markThreadRead(id).catch(() => {});
      return;
    }
    if (state.timer) return;
    state.timer = setTimeout(() => {
      state.timer = null;
      const current = threadIdRef.current;
      if (!current || document.visibilityState !== "visible") return;
      state.last = Date.now();
      void api.markThreadRead(current).catch(() => {});
    }, wait);
  }, []);

  /** Something new from the other side arrived: follow it, or say it is there. */
  const noteArrival = useCallback(
    (count: number) => {
      if (count <= 0) return;
      if (nearBottomRef.current) {
        setTimeout(() => scrollToEnd("smooth"), 50);
      } else {
        setUnreadCountBelow((c) => c + count);
        setShowScrollBottomPill(true);
      }
      markOpenThreadRead();
    },
    [scrollToEnd, markOpenThreadRead],
  );

  // Resolving an order to its thread and loading that thread's first page
  // are one request. Receiving the thread id must not restart the same load.
  const directThreadId = orderSeed ? initialThreadId : threadId;
  const viewerId = user?.id;
  useLayoutEffect(() => {
    // 1. Cancel previous pending fetch if any
    if (activeAbortControllerRef.current) {
      activeAbortControllerRef.current.abort();
      activeAbortControllerRef.current = null;
    }

    /*
      A thread a send has just created is this conversation, not another one:
      the member's first bubble (and its progress) is already on screen and
      must stay. Anything else is a different conversation and starts clean.
    */
    const targetId = directThreadId || threadForOrder(orderSeed);
    const adopting = Boolean(targetId) && adoptedThreadRef.current === targetId;
    adoptedThreadRef.current = null;
    const first = firstMessagePage(
      viewerId ? { id: viewerId, isAdmin } : undefined,
      targetId,
      orderSeed,
    );
    const cached = viewerId && !adopting ? queryClient.getQueryData(first.queryKey) : undefined;

    // 2. Immediately purge state to ensure no cross-conversation contamination
    if (!adopting) {
      setServerMessages(cached ? mapServerMessages(cached.messages) : []);
      setLocalMessages([]);
    }
    nearBottomRef.current = true;
    jumpToEndRef.current = true;
    freshBotIdsRef.current = new Set();
    setGuestChips([]);
    setIsBotThinking(false);
    notePeerTyping(false);
    setHasMore(cached?.hasMore ?? false);
    setNextCursor(cached?.nextCursor ?? null);
    setIsLoadingOlder(false);
    setLiveQueueMetrics(null);
    setIsSearching(false);
    setSearchQuery("");
    setSearchResults([]);
    setHighlightedMessageId(null);
    setUnreadCountBelow(0);
    setShowScrollBottomPill(false);
    setThreadLoadError(null);

    setHandoffPending(false);

    if (!targetId && !orderSeed) {
      setIsThreadLoading(false);
      return;
    }

    setIsThreadLoading(!adopting && !cached);
    if (!viewerId && isAuthLoading) return;
    const controller = new AbortController();
    activeAbortControllerRef.current = controller;

    void (async () => {
      try {
        const res = await queryClient.fetchQuery(first);
        if (controller.signal.aborted) return;

        if (res.thread?.id && orderSeed) {
          setThreadId(res.thread.id);
        }
        // Its kind and mode as they are now (a bot thread staff took over is GENERAL_SUPPORT).
        if (res.thread?.id) patchThread(res.thread);

        const page = mapServerMessages(res.messages);
        // A stream event or an optimistic send may have arrived during the read.
        setServerMessages((prev) => (prev.length ? mergeNewestPage(prev, page) : page));
        setHasMore(res.hasMore ?? false);
        setNextCursor(res.nextCursor ?? null);
        const id = res.thread?.id || targetId;
        if (id) {
          void api.markThreadRead(id).catch(() => {});
          // The queue requires several independent reads. Paint the messages
          // immediately, then fill the order tracker when those reads finish.
          if (res.thread?.orderId || orderSeed || res.thread?.chatType === "DELIVERY") {
            void api.fetch<{ queueMetrics: QueueMetrics | null }>(
              `/api/chat?action=queue&threadId=${encodeURIComponent(id)}`,
              { signal: controller.signal },
            ).then(({ queueMetrics }) => {
              if (!controller.signal.aborted) setLiveQueueMetrics(queueMetrics);
            }).catch(() => {});
          }
        }
      } catch (err: any) {
        if (err?.name === "AbortError" || controller.signal.aborted) {
          return; // Aborted request, ignore safely
        }
        console.error(
          `[chat:thread_load_failed] conversation_id=${targetId || "none"} order_id=${orderSeed || "none"} user_id=${viewerId || "guest"} HTTP_status=${err?.status || 500} D1_error=${err?.message || String(err)} endpoint=/api/chat`,
          err,
        );
        setThreadLoadError(String(err?.message || err) || "unknown_error");
      } finally {
        if (!controller.signal.aborted) {
          setIsThreadLoading(false);
        }
      }
    })();

    return () => {
      controller.abort();
      void queryClient.cancelQueries({ queryKey: first.queryKey, exact: true });
      if (activeAbortControllerRef.current === controller) {
        activeAbortControllerRef.current = null;
      }
    };
  }, [directThreadId, orderSeed, threadReloadKey, mapServerMessages, viewerId, isAdmin,
    isAuthLoading, threadForOrder, queryClient, notePeerTyping, patchThread]);

  useEffect(() => {
    if (!threadId || !viewerId) return;
    // Opening the stream already records presence. Refresh only visible chats.
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void api.sendPresence(threadId);
    }, 45_000);
    return () => clearInterval(interval);
  }, [threadId, viewerId]);

  /*
    The newest page again, folded into what is shown. Single-flight and spaced
    at least four seconds apart however many triggers fire at once (the tab
    coming back, the stream reopening, the thread list noticing a newer
    message): every call is a read the shop pays for.
  */
  const syncInFlightRef = useRef(false);
  const lastSyncRef = useRef(0);
  const syncNewest = useCallback(async () => {
    const id = threadIdRef.current;
    if (!id || syncInFlightRef.current) return;
    if (Date.now() - lastSyncRef.current < 4_000) return;
    syncInFlightRef.current = true;
    lastSyncRef.current = Date.now();
    try {
      /*
        Only what came after the newest stored message, when the server knows
        how (it answers `totalCount: -1` on that path). `hasMore` there means
        "too much was missed, read the newest page instead". A server without
        the cursor ignores it and sends the newest page, which merges the same.
      */
      const cursor = newestCursor(serverMessagesRef.current);
      type Page = Awaited<ReturnType<typeof api.threadMessages>> & {
        totalCount?: number;
        queueMetrics?: unknown;
      };
      let res: Page = cursor
        ? await api.fetch<Page>(
            `/api/chat?threadId=${encodeURIComponent(id)}&limit=20&pageOnly=1&after=${encodeURIComponent(cursor)}`,
          )
        : await api.threadMessages(id, { limit: 20, pageOnly: true });
      if (cursor && res.totalCount === -1 && res.hasMore) {
        res = await api.threadMessages(id, { limit: 20, pageOnly: true });
      }
      if (threadIdRef.current !== id) return;
      if (res.thread?.id === id) patchThread(res.thread);
      const page = mapServerMessages(res.messages ?? []);
      const known = serverMessagesRef.current;
      const knownIds = new Set(known.map((m) => m.id));
      const knownClientIds = new Set(known.map((m) => m.clientMessageId).filter(Boolean));
      const arrivals = page.filter(
        (m) =>
          !knownIds.has(m.id) &&
          !(m.clientMessageId && knownClientIds.has(m.clientMessageId)) &&
          m.sender !== "user",
      );
      setServerMessages((prev) => mergeNewestPage(prev, page));
      if (res.queueMetrics !== undefined) setLiveQueueMetrics((res.queueMetrics as any) ?? null);
      if (res.typers) notePeerTyping(res.typers.some((t) => t.senderRole !== "user"));
      noteArrival(arrivals.length);
    } catch (err) {
      console.warn("[chat:resync_failed]", err);
    } finally {
      syncInFlightRef.current = false;
    }
  }, [mapServerMessages, notePeerTyping, noteArrival, patchThread]);

  const { isConnected } = useChatRealtime({
    threadId: threadId || null,
    surface: "user",
    onMessageCreated: (rawMsg, clientMsgId) => {
      const mapped = mapServerMessage(rawMsg);
      // An unreadable live row is dropped, not rendered as a broken bubble.
      if (!mapped) return;
      const fromOtherSide = mapped.sender !== "user";
      const alreadyShown = serverMessagesRef.current.some((m) => m.id === mapped.id);
      if (mapped.senderRole === "assistant") {
        freshBotIdsRef.current.add(mapped.id);
        setIsBotThinking(false);
      }
      // The message takes the dots' place in the same render, so nothing jumps.
      if (mapped.senderRole === "admin") notePeerTyping(false);
      if (mapped.senderRole === "admin" && rawMsg.body?.walletCreditIqd) {
        void queryClient.invalidateQueries({ queryKey: ["me"] });
        void queryClient.invalidateQueries({ queryKey: ["wallet-transactions"] });
      }

      setServerMessages((prev) => {
        const existsById = prev.some((m) => m.id === rawMsg.id);
        if (existsById) return prev;

        const existingTempIndex = clientMsgId
          ? prev.findIndex((m) => m.clientMessageId === clientMsgId || m.id === clientMsgId)
          : -1;

        if (existingTempIndex !== -1) {
          const copy = [...prev];
          copy[existingTempIndex] = { ...mapped, status: "sent" };
          return copy;
        }
        return withCards(mapped).reduce(appendUnique, prev);
      });

      if (fromOtherSide && !alreadyShown) noteArrival(1);
    },
    onTypingUpdate: (typers) => {
      notePeerTyping(typers.some((t) => t.senderRole !== "user"));
    },
    onThreadUpdated: (thread) => patchThread(thread),
    onQueueUpdated: (metrics) => {
      if (metrics) {
        setLiveQueueMetrics(metrics);
      }
    },
    onReconnected: () => {
      // Whatever was said while the stream was down never comes down it.
      notePeerTyping(false);
      void syncNewest();
    },
  });

  const { showReconnecting } = useChatResync({
    threadId,
    isConnected,
    resync: syncNewest,
  });

  /*
    The zero-cost backstop: the thread list is already polled for the history
    drawer, and when it knows of a message newer than any on screen, the live
    stream missed something.
  */
  const currentThreadLastMessageAt = currentThread?.lastMessageAt;
  useEffect(() => {
    if (!threadId || isThreadLoading) return;
    if (threadIsAhead(currentThreadLastMessageAt, serverMessagesRef.current)) void syncNewest();
  }, [currentThreadLastMessageAt, threadId, isThreadLoading, syncNewest]);

  // Load older messages (Cursor Pagination with scroll preservation)
  const handleLoadOlder = async () => {
    if (!threadId || !nextCursor || isLoadingOlder) return;
    const targetThreadId = threadId;
    setIsLoadingOlder(true);

    const container = messagesContainerRef.current;
    const prevScrollHeight = container ? container.scrollHeight : 0;
    const prevScrollTop = container ? container.scrollTop : 0;
    const signal = activeAbortControllerRef.current?.signal;

    try {
      const res = await api.threadMessages(targetThreadId, {
        before: nextCursor, limit: 15, pageOnly: true, signal,
      });
      /*
        Drop results if the member switched threads while they loaded. This
        compared the captured id with itself — always equal — so an older page
        of one conversation could land at the top of another.
      */
      if (signal?.aborted || threadIdRef.current !== targetThreadId) return;

      const olderMapped = mapServerMessages(res.messages);

      // Above the reader, never a reason to scroll them anywhere.
      prependingRef.current = true;
      setServerMessages((prev) => {
        const shown = new Set(prev.map((m) => m.id));
        return [...olderMapped.filter((m) => !shown.has(m.id)), ...prev];
      });
      setHasMore(res.hasMore ?? false);
      setNextCursor(res.nextCursor ?? null);

      // Restore scroll offset so view doesn't jump
      requestAnimationFrame(() => {
        if (container && !signal?.aborted) {
          const newScrollHeight = container.scrollHeight;
          container.scrollTop = prevScrollTop + (newScrollHeight - prevScrollHeight);
          settleThreadSize();
        }
        prependingRef.current = false;
      });
    } catch (err) {
      if (!signal?.aborted) console.error("Failed to load older messages", err);
    } finally {
      if (!signal?.aborted) setIsLoadingOlder(false);
    }
  };

  // Debounced in-thread search
  useEffect(() => {
    if (!threadId || !isSearching || !searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchLoading(true);
      try {
        const res = await api.searchThreadMessages(threadId, searchQuery.trim());
        setSearchResults(res.results || []);
      } catch (err) {
        console.error("In-thread search failed", err);
      } finally {
        setIsSearchLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [threadId, isSearching, searchQuery]);

  // Jump to searched message
  const jumpToMessage = (msgId: string) => {
    setHighlightedMessageId(msgId);
    const el = document.getElementById(`msg-${msgId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      // Not loaded yet: say so, rather than a tap that does nothing.
      toast.info(say(CHAT_COPY.olderMessage));
    }
    setTimeout(() => {
      setHighlightedMessageId(null);
    }, 2500);
  };

  /*
    The reader's place, read once per frame at most.

    Every scroll event read the layout and set two pieces of state, and a
    fling fires dozens a second. It now waits for the next frame (when the
    layout is fresh anyway) and touches state only when the pill has
    something to hide.
  */
  const scrollFrameRef = useRef(0);
  const pillVisibleRef = useRef(false);
  pillVisibleRef.current = showScrollBottomPill || unreadCountBelow > 0;
  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current) return;
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = 0;
      const container = messagesContainerRef.current;
      if (!container) return;
      const distanceFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      const near = distanceFromBottom < 120;
      // A scroll we started is still travelling: it is not the reader leaving.
      if (near || Date.now() > autoScrollUntilRef.current) {
        nearBottomRef.current = near;
      }
      if (distanceFromBottom < 100 && pillVisibleRef.current) {
        pillVisibleRef.current = false;
        setShowScrollBottomPill(false);
        setUnreadCountBelow(0);
      }
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(scrollFrameRef.current), []);

  const handleInputChange = (val: string) => {
    setInputText(val);
    if (threadId) typingBeacon.key(threadId);
  };

  /*
    Follow the conversation, only for a reader already at the end.

    A conversation that has just opened jumps to its end before the first
    paint. It used to smooth-scroll there from the top, through the whole
    thread — on a long thread, seconds of scrolling past messages before the
    newest one was in view.
  */
  useLayoutEffect(() => {
    if (prependingRef.current) return;
    if (!nearBottomRef.current) return;
    if (jumpToEndRef.current) {
      if (isThreadLoading || serverMessages.length + localMessages.length === 0) return;
      jumpToEndRef.current = false;
      scrollToEnd("auto");
      return;
    }
    scrollToEnd("smooth");
  }, [
    serverMessages.length,
    localMessages.length,
    isPeerTyping,
    isBotThinking,
    isRequestingHuman,
    isThreadLoading,
    scrollToEnd,
  ]);

  // Deduplicate and sanitize messages to prevent duplicate cards and double rendering
  const messages = useMemo(() => {
    /*
      Before a signed-in member's first thread exists, their first bubble is
      already in `serverMessages` (it is the thread being made), shown after
      anything local such as a notice.
    */
    const rawList: DisplayMessage[] = isHumanChat
      ? serverMessages
      : [...localMessages, ...serverMessages];
    const seenIds = new Set<string>();
    const seenOtpKeys = new Set<string>();
    const filtered: DisplayMessage[] = [];

    for (const msg of rawList) {
      if (!msg || !msg.id) continue;

      // Deduplicate by message ID or clientMessageId
      if (seenIds.has(msg.id)) continue;
      if (msg.clientMessageId && seenIds.has(msg.clientMessageId)) continue;

      // Deduplicate OTP verification code messages
      if (msg.type === "account_card" && msg.payload) {
        const payload = msg.payload as Record<string, unknown>;
        const kind = String(payload["kind"] ?? "");
        const body = (payload["body"] as Record<string, unknown> | undefined) ?? {};

        if (kind === "item_verification_code" || kind === "otp" || kind === "verification") {
          const itemId = String(body["itemId"] ?? "");
          const code = String(body["code"] ?? body["verificationCode"] ?? "");
          const otpKey = `${itemId}:${code}`;

          if (code && seenOtpKeys.has(otpKey)) {
            // Already rendered this exact OTP for this item
            continue;
          }
          if (code) {
            seenOtpKeys.add(otpKey);
          }
        }
      }

      seenIds.add(msg.id);
      if (msg.clientMessageId) seenIds.add(msg.clientMessageId);
      filtered.push(msg);
    }

    return filtered;
  }, [isHumanChat, serverMessages, localMessages]);

  const pushLocal = (message: DisplayMessage) => setLocalMessages((prev) => [...prev, message]);


  /*
    The fixed chip lists that used to be set here were never shown: the
    contextual set below is never empty, so it always won. They are gone.
  */

  // Send message handler with optimistic UI
  /*
    The server's copy of a message just sent, in the shape a bubble is drawn
    from.

    The optimistic bubble used to be replaced by the raw wire message, which
    has none of `sender`, `text`, `type` or `payload` — so whenever the HTTP
    reply beat the live event, the member's message turned into an empty
    bubble on the shop's side of the thread, image and all, and the live event
    that would have fixed it was then dropped as a duplicate.
  */
  const confirmedBubble = (raw: ChatMessage | undefined, previous: DisplayMessage) => {
    const mapped = raw ? mapServerMessage(raw) : null;
    return mapped
      ? {
          ...mapped,
          ...(previous.clientMessageId ? { clientMessageId: previous.clientMessageId } : {}),
          status: "sent" as const,
          uploadProgress: 100,
        }
      : { ...previous, status: "sent" as const };
  };

  const startVoiceNote = async () => {
    if (!user) {
      toast.error(tr("سجّل الدخول أولاً لإرسال رسالة صوتية."));
      return;
    }
    try {
      await voice.start();
    } catch (error) {
      toast.error(tr(microphoneErrorText(error)));
    }
  };

  /** A `blob:` preview to release later — once the stored copy replaces it, or on leaving. */
  const trackBlobUrl = (url: string) => {
    blobUrlsRef.current.add(url);
    return url;
  };
  const releaseBlobUrl = (url: unknown) => {
    if (typeof url !== "string" || !blobUrlsRef.current.has(url)) return;
    blobUrlsRef.current.delete(url);
    URL.revokeObjectURL(url);
  };

  /**
   * The member's conversation, made if it does not exist yet.
   *
   * Shared by text, voice, pictures and retries so all four behave alike: the
   * bubble goes up first, the thread is made, and the thread is *adopted* —
   * the loader keeps what is on screen instead of clearing it. Concurrent
   * sends share one creation.
   */
  const creatingThreadRef = useRef<Promise<string> | null>(null);
  const ensureThread = async (): Promise<string> => {
    const current = threadIdRef.current;
    if (current) return current;
    if (creatingThreadRef.current) return creatingThreadRef.current;
    const creation = (async () => {
      const created = await createThread.mutateAsync({
        subject: "محادثة المساعد الآلي",
        chatType: "AUTOMATED_SUPPORT",
      });
      const id = created?.thread?.id;
      if (!id) throw new Error(tr("تعذر بدء المحادثة."));
      adoptThread(id);
      return id;
    })();
    creatingThreadRef.current = creation;
    try {
      return await creation;
    } finally {
      creatingThreadRef.current = null;
    }
  };

  /** Mark one bubble failed, with the reason, and say it out loud. */
  const markFailed = (match: (m: DisplayMessage) => boolean, reason: string) => {
    toast.error(reason);
    setServerMessages((prev) =>
      prev.map((m) => (match(m) ? { ...m, status: "failed", failureReason: reason } : m)),
    );
  };

  /**
   * The assistant's answer from the POST response, added unless the live
   * stream already brought it.
   *
   * Only a brand-new thread used to read it; in an existing automated thread
   * only the chips were taken, so with the stream down the member asked a
   * question and got silence.
   */
  const showAssistantReply = (raw: ChatMessage | null | undefined, targetThreadId: string) => {
    if (!raw || threadIdRef.current !== targetThreadId) return;
    const reply = mapServerMessage(raw);
    if (!reply) return;
    freshBotIdsRef.current.add(reply.id);
    setServerMessages((prev) => withCards(reply).reduce(appendUnique, prev));
  };

  /** Stop the recording and send it: upload, then post it to the conversation. */
  const sendVoiceNote = async () => {
    const note = await voice.stop();
    if (!note || note.blob.size === 0 || note.durationMs < 700) {
      toast.error(tr("التسجيل قصير جدًا. اضغط الميكروفون وتحدّث ثم أرسل."));
      return;
    }
    const file = voiceFile(note.blob, note.mime);
    const tempId = `voice-${Date.now()}`;
    const preview = trackBlobUrl(URL.createObjectURL(note.blob));

    // The bubble first, so the member sees it whether or not a thread exists yet.
    setServerMessages((prev) => [
      ...prev,
      {
        id: tempId,
        clientMessageId: tempId,
        sender: "user",
        senderRole: "user",
        text: "",
        type: "audio",
        payload: { audioUrl: preview, durationMs: note.durationMs },
        status: "sending",
        uploadProgress: 0,
        createdAt: new Date().toISOString(),
      },
    ]);
    scrollToEnd("smooth");

    let targetThreadId: string;
    try {
      targetThreadId = await ensureThread();
    } catch (err) {
      markFailed((m) => m.id === tempId, failureText(err, tr("تعذر بدء المحادثة.")));
      return;
    }

    try {
      const { url } = await uploadFileWithProgress(file, "chat", (pct) =>
        setServerMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, uploadProgress: pct } : m)),
        ),
      );
      setServerMessages((prev) =>
        prev.map((m) =>
          m.id === tempId ? { ...m, payload: { audioUrl: url, durationMs: note.durationMs } } : m,
        ),
      );
      releaseBlobUrl(preview);
      const res = await api.sendMessage({
        threadId: targetThreadId,
        audioUrl: url,
        durationMs: note.durationMs,
        clientMessageId: tempId,
      });
      setServerMessages((prev) =>
        uniqueById(prev.map((m) => (m.id === tempId ? confirmedBubble(res.message, m) : m))),
      );
      absorbThread(res);
    } catch (err) {
      const reason = failureText(err, tr("تعذر إرسال الرسالة الصوتية. حاول مرة أخرى."));
      markFailed((m) => m.id === tempId, reason);
    }
  };

  /**
   * A signed-in member's text: one path for every kind of thread.
   *
   * The bubble goes up, the thread is made if there is none, the message is
   * posted, and the assistant's answer (when this is its thread) is shown from
   * the response. A failure marks this bubble failed with its reason — it no
   * longer falls through to the guests' in-page assistant, which answered a
   * member whose message had in fact been lost.
   */
  const sendMemberText = async (value: string, retrying?: DisplayMessage) => {
    const clientMessageId = retrying?.clientMessageId || retrying?.id || newClientMessageId();
    const matches = (m: DisplayMessage) =>
      m.clientMessageId === clientMessageId || m.id === clientMessageId;
    if (retrying) {
      setServerMessages((prev) =>
        prev.map((m) => (matches(m) ? { ...m, status: "sending", failureReason: undefined } : m)),
      );
    } else {
      setServerMessages((prev) => [
        ...prev,
        {
          id: clientMessageId,
          clientMessageId,
          sender: "user",
          senderRole: "user",
          text: value,
          createdAt: new Date().toISOString(),
          status: "sending",
        },
      ]);
    }
    scrollToEnd("smooth");

    const hadThread = Boolean(threadIdRef.current);
    let targetThreadId: string;
    try {
      targetThreadId = await ensureThread();
    } catch (err) {
      markFailed(matches, failureText(err, tr("تعذر بدء المحادثة.")));
      return;
    }

    // Only the assistant answers on the spot; a person's reply comes later.
    const assistantAnswers = !hadThread || isAutomatedThread;
    if (assistantAnswers) setIsBotThinking(true);
    try {
      const res = await api.sendMessage({
        threadId: targetThreadId,
        text: value,
        clientMessageId,
        pageContext: {
          path: typeof window !== "undefined" ? window.location.pathname : "/chat",
        },
        viewHistory: viewHistoryForSupport(),
      });

      // Update optimistic item with confirmed message
      setServerMessages((prev) =>
        uniqueById(prev.map((m) => (matches(m) ? confirmedBubble(res.message, m) : m))),
      );
      showAssistantReply(res.assistant, targetThreadId);
      absorbThread(res);
      if (!hadThread) void queryClient.invalidateQueries({ queryKey: ["threads"] });
    } catch (err) {
      markFailed(matches, failureText(err, say(CHAT_COPY.messageNotSent)));
    } finally {
      if (assistantAnswers) setIsBotThinking(false);
    }
  };

  /** A person is asked for where one is already on the line: the order's, or support's. */
  const personIsInThisThread = isOrderMode || (isHumanChat && !isAutomatedThread);

  const handleSend = async (customText?: string, options?: { plain?: boolean }) => {
    const value = (customText !== undefined ? customText : inputText).trim();
    if (!value) return;

    if (
      !options?.plain &&
      (value === "تفاصيل الفاتورة" ||
        value.toLowerCase() === "invoice details" ||
        value === "الفاتورة")
    ) {
      if (currentOrder) {
        /*
          The chip opens the invoice, and that is all it does. It went on to
          post «تفاصيل الفاتورة» to support as well, so every look at the
          invoice became a message the admin had to read.
        */
        setSelectedInvoiceOrder(currentOrder);
        if (customText === undefined) setInputText("");
        return;
      }
    }

    setInputText("");
    typingBeacon.stop();

    const lowerVal = value.toLowerCase().trim();
    if (
      !options?.plain &&
      (value === "تحدث مع الدعم" ||
        value === "تحدث مع الإدارة" ||
        value === "الدعم البشري" ||
        lowerVal === "talk to support" ||
        lowerVal === "live support" ||
        lowerVal === "human support" ||
        lowerVal === "talk to admin" ||
        lowerVal === "destekle görüş" ||
        lowerVal === "bi piştgiriyê re biaxive")
    ) {
      // Where a person is already on the line, asking for one is just a message to them.
      if (!personIsInThisThread) {
        void handleRequestHumanSupport();
        return;
      }
    }

    // A signed-in member's message is stored and answered in a thread.
    if (user) {
      await sendMemberText(value);
      return;
    }

    // Local / Guest AI chat
    pushLocal({
      id: Date.now().toString(),
      sender: "user",
      text: value,
      createdAt: new Date().toISOString(),
      status: "sent",
    });
    setIsBotThinking(true);

    /*
      The in-page assistant answers guests only, so its engine is fetched the
      first time a guest asks (or focuses the box) — members never download it.
    */
    const asked = Date.now();
    let reply: ReturnType<(typeof import("@/lib/support"))["supportAnswer"]>;
    try {
      const { supportAnswer } = await loadGuestAssistant();
      reply = supportAnswer(value, {
        products,
        orders,
        guides: (settings["guides"] as SupportContext["guides"]) ?? [],
        policies: (settings["policies"] as SupportContext["policies"]) ?? [],
        currencySymbol: activeCurrencyInfo?.symbol,
      });
    } catch {
      setIsBotThinking(false);
      toast.error(say(CHAT_COPY.messageNotSent));
      return;
    }

    setTimeout(() => {
      const stamp = Date.now();
      freshBotIdsRef.current.add(`${stamp}-ai`);
      pushLocal({
        id: `${stamp}-ai`,
        sender: "ai",
        senderRole: "assistant",
        text: reply.text,
        createdAt: new Date().toISOString(),
        status: "sent",
      });
      reply.cards.forEach((card, index) => {
        if (card.kind === "product") {
          pushLocal({
            id: `${stamp}-card-${index}`,
            sender: "ai",
            senderRole: "assistant",
            text: card.text,
            type: "product",
            payload: { id: card.id, name: card.name, image: card.image ?? "" },
            createdAt: new Date().toISOString(),
            status: "sent",
          });
        } else if (card.kind === "image") {
          pushLocal({
            id: `${stamp}-card-${index}`,
            sender: "ai",
            senderRole: "assistant",
            text: card.text,
            type: "image",
            payload: { imageUrl: card.url },
            createdAt: new Date().toISOString(),
            status: "sent",
          });
        }
      });
      setIsBotThinking(false);
      setGuestChips(
        reply.suggestions.length ? reply.suggestions : ["تصفح الألعاب", "تحدث مع الدعم"],
      );
    }, Math.max(0, 350 - (Date.now() - asked)));
  };

  // Retry sending a failed message
  const handleRetry = async (msg: DisplayMessage) => {
    /*
      A retry that carries a `blob:` URL is a retry that cannot work: it is a
      handle to a file in this tab's memory, and `isOwnUploadUrl` refuses it.
      The bubble adopts the stored URL as soon as the upload returns, so this
      only trips when the upload itself never finished — in which case the
      member needs to attach the file again, not press retry forever.
    */
    const pendingImage = msg.payload?.["imageUrl"];
    if (typeof pendingImage === "string" && pendingImage.startsWith("blob:")) {
      toast.error(tr("لم يكتمل رفع الصورة. أعد إرفاقها من جديد."));
      return;
    }
    // A voice note is retried as a voice note — it used to be resent as empty text.
    const audioUrl = msg.type === "audio" ? msg.payload?.["audioUrl"] : undefined;
    if (typeof audioUrl === "string" && audioUrl.startsWith("blob:")) {
      toast.error(say(CHAT_COPY.reRecord));
      return;
    }
    const isText = !pendingImage && !audioUrl;
    if (isText) {
      await sendMemberText(msg.text, msg);
      return;
    }

    setServerMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, status: "sending", failureReason: undefined } : m)),
    );
    let targetThreadId: string;
    try {
      targetThreadId = await ensureThread();
    } catch (err) {
      markFailed((m) => m.id === msg.id, failureText(err, tr("تعذر بدء المحادثة.")));
      return;
    }
    try {
      const durationMs = Number(msg.payload?.["durationMs"]) || undefined;
      const res = await api.sendMessage({
        threadId: targetThreadId,
        ...(typeof audioUrl === "string"
          ? { audioUrl, ...(durationMs ? { durationMs } : {}) }
          : { text: msg.text, imageUrl: pendingImage as string | undefined }),
        clientMessageId: msg.clientMessageId || msg.id,
      });
      setServerMessages((prev) =>
        uniqueById(prev.map((m) => (m.id === msg.id ? confirmedBubble(res.message, m) : m))),
      );
      absorbThread(res);
    } catch (err) {
      const reason = failureText(err, tr("تعذر الإرسال. حاول مرة أخرى."));
      toast.error(reason);
      setServerMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, status: "failed", failureReason: reason } : m)),
      );
    }
  };

  // Handle direct file attachment with real progress percentage
  const attachWithProgress = async (rawFile: File) => {
    if (!rawFile) return;

    /*
      Scaled down before anything else, for the same reason the wallet receipt
      is: a current phone hands the page an 8–15 MB, 48-megapixel photo, and
      none of that size survives being looked at in a chat bubble. Re-encoding
      is also what makes an iPhone HEIC work — Safari decodes it, the Worker
      cannot. Returns the original untouched if any of that is unavailable.
    */
    const { file, servable } = await prepareServableImage(rawFile);

    /*
      Refused here, before a byte leaves the phone.

      An HEIC picked through «الملفات» rather than the camera roll cannot be
      decoded by anything downstream, and what used to happen was the worst of
      both: an optimistic bubble appeared, the whole photo uploaded over a
      phone connection, and a minute later the member was shown the English
      token «unsupported_image_format» with no bubble left and nothing to do.
    */
    if (!servable) {
      toast.error(
        tr(
          "تعذر تحويل هذه الصورة على جهازك. أرسلها بصيغة JPG أو PNG، أو اخترها من الاستوديو بدل «الملفات».",
        ),
      );
      return;
    }

    /*
      And a size the connection can actually carry. There was no limit here at
      all: a member could start a 300 MB video upload, watch it crawl, and be
      told only that it timed out.
    */
    const isVideoFile = (file.type || "").toLowerCase().startsWith("video/");
    const MB = 1024 * 1024;
    if (!isVideoFile && file.size > 10 * MB) {
      toast.error(tr("الصورة كبيرة جداً. حاول إرسالها من الاستوديو لتصغيرها."));
      return;
    }
    if (isVideoFile && file.size > 50 * MB) {
      toast.error(tr("المقطع كبير جداً (أكثر من ٥٠ ميغابايت). أرسل مقطعاً أقصر."));
      return;
    }

    /*
      A guest has nowhere to store a file. A member with no conversation yet
      gets one made — this used to render the picture from the local blob URL,
      mark it "sent" and make no request at all, and then (once that was fixed)
      to upload with no bubble and no progress, the picture appearing only if
      the live stream happened to deliver it.
    */
    if (!user) {
      toast.error(tr("سجّل الدخول أولاً لإرسال صورة."));
      return;
    }

    const tempId = `upload-${Date.now()}`;
    const objectUrl = trackBlobUrl(URL.createObjectURL(file));
    const optimisticMsg: DisplayMessage = {
      id: tempId,
      clientMessageId: tempId,
      sender: "user",
      senderRole: "user",
      text: "مرفق",
      type: "image",
      payload: { imageUrl: objectUrl },
      status: "sending",
      uploadProgress: 0,
      createdAt: new Date().toISOString(),
    };
    setServerMessages((prev) => [...prev, optimisticMsg]);
    scrollToEnd("smooth");

    let targetThreadId: string;
    try {
      targetThreadId = await ensureThread();
    } catch (err) {
      markFailed((m) => m.id === tempId, failureText(err, tr("تعذر بدء المحادثة.")));
      return;
    }

    try {
      const { url } = await uploadFileWithProgress(file, "chat", (pct) => {
        setServerMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, uploadProgress: pct } : m)),
        );
      });

      /*
        The stored URL replaces the local `blob:` one as soon as it exists.

        Retry sends `msg.payload.imageUrl`, and this bubble carried the
        object URL created for the preview. If the send then failed, every
        retry posted `blob:https://banan.to/...` — which `isOwnUploadUrl`
        refuses — so the button could never do anything but fail again. The
        preview keeps working: the stored file is the same picture.
      */
      setServerMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, payload: { imageUrl: url } } : m)),
      );
      releaseBlobUrl(objectUrl);

      const res = await api.sendMessage({
        threadId: targetThreadId,
        imageUrl: url,
        text: "مرفق",
        clientMessageId: tempId,
      });

      setServerMessages((prev) =>
        uniqueById(prev.map((m) => (m.id === tempId ? confirmedBubble(res.message, m) : m))),
      );
      absorbThread(res);
    } catch (err) {
      /*
        Say why. The server sends a precise reason — the format cannot be
        converted, the hourly upload limit is spent, storage did not confirm
        the write — and all of it was being discarded, so a dropped packet
        and an unsupported photo looked identical to the member and produced
        the same unactionable report.
      */
      const reason = failureText(err, tr("تعذر إرسال الصورة. حاول مرة أخرى."));
      toast.error(reason);
      setServerMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, status: "failed", failureReason: reason } : m)),
      );
    }
  };

  const handleSwitchToAutomatedSupport = async () => {
    startedBlankChatRef.current = false;
    if (!user) {
      goToThread(undefined);
      return;
    }
    if (isAutomatedThread && threadId) {
      toast.info(say(CHAT_COPY.alreadyWithBot));
      return;
    }
    const existingAiThread = threads.find(
      (t) => t.chatType === "AUTOMATED_SUPPORT" && t.status === "open" && !t.orderId,
    );
    if (existingAiThread) {
      goToThread(existingAiThread.id);
    } else {
      try {
        const res = await createThread.mutateAsync({
          subject: "محادثة المساعد الآلي",
          chatType: "AUTOMATED_SUPPORT",
        });
        if (res?.thread) goToThread(res.thread.id);
      } catch (err) {
        toast.error(failureText(err, tr("تعذر بدء المحادثة.")));
      }
    }
  };

  const executeActualHumanSupport = async (walletRequest?: string) => {
    /*
      Its own flag, not `isPeerTyping`: this finished by clearing the typing
      indicator, so an admin who really was typing at that moment vanished.
    */
    setIsRequestingHuman(true);
    try {
      const res = await api.requestHumanSupport(threadIdRef.current);
      if (res.isAvailable) {
        if (res.thread) {
          startedBlankChatRef.current = false;
          // The automated assistant cannot act on a transfer. Only send a
          // request to the support conversation returned for this member.
          if (walletRequest) {
            await api.sendMessage({
              threadId: res.thread.id,
              text: walletRequest,
              clientMessageId: newClientMessageId(),
            });
          }
          goToThread(res.thread.id);
          void queryClient.invalidateQueries({ queryKey: ["threads"] });
          toast.success(tr("تم إرسال طلبك للإدارة بنجاح — بانتظار المشرف"));
        }
      } else {
        if (walletRequest) toast.error(tr("الدعم غير متاح حالياً. لم يُرسل طلب التحويل."));
        const stamp = Date.now();
        const offlineMsg =
          res.offlineMessage ||
          `${tr("فريق الدعم غير متاح حاليًا. ساعات العمل:")} ${res.workingHoursText || "09:00 – 23:00"} ${tr("بتوقيت بغداد. يمكنك استخدام المساعد الآلي الآن، أو العودة خلال ساعات العمل.")}`;
        const notice: DisplayMessage = {
          id: `${stamp}-offline`,
          sender: "ai",
          senderRole: "system",
          localOnly: true,
          text: offlineMsg,
          createdAt: new Date().toISOString(),
          status: "sent",
          payload: {
            isOfflineNotice: true,
            action: "switch_to_automated_support",
            ...(res.workingHoursText ? { workingHoursText: res.workingHoursText } : {}),
          },
        };
        /*
          Shown wherever the member is looking. It went only into the guests'
          list, so a signed-in member asking for a person out of hours saw
          nothing happen at all.
        */
        if (threadIdRef.current) setServerMessages((prev) => [...prev, notice]);
        else pushLocal(notice);
      }
    } catch {
      toast.error(walletRequest ? tr("تعذر إرسال طلب التحويل للدعم") : tr("تعذر إرسال طلب الدعم"));
    } finally {
      setIsRequestingHuman(false);
    }
  };

  const handleCancelHumanSupportRequest = () => {
    setHandoffPending(false);
    toast.info(tr("تم إلغاء طلب التحدث مع المشرف"));
    if (!isHumanChat) {
      pushLocal({
        id: `${Date.now()}-cancelled`,
        sender: "ai",
        text: tr("تم إلغاء طلب التحدث مع المشرف. يمكنك الاستمرار في المحادثة معي هنا."),
        createdAt: new Date().toISOString(),
        status: "sent",
      });
    }
  };

  const handleRequestHumanSupport = async () => {
    if (!user) {
      pushLocal({
        id: Date.now().toString(),
        sender: "ai",
        text: tr("يرجى تسجيل الدخول أولاً للتحدث مع فريق الدعم والإدارة."),
      });
      return;
    }

    /*
      HANDOFF_SECONDS to change their mind, then a person is asked (see
      HandoffCountdown, which counts and calls `executeActualHumanSupport`).
      A second tap while it runs changes nothing.
    */
    setHandoffPending(true);
  };

  /** The countdown reached zero: ask for a person now. */
  const handleHandoffDone = () => {
    setHandoffPending(false);
    void executeActualHumanSupport();
  };

  /*
    Leaving the chat unmounts the hand-over countdown, which stops it and its
    request — it used to fire `request_human` from a screen the member had
    already closed — and lets go of the timers and previews this screen made.
  */
  useEffect(
    () => () => {
      const markRead = markReadRef.current;
      if (markRead.timer) clearTimeout(markRead.timer);
      for (const url of blobUrlsRef.current) URL.revokeObjectURL(url);
      blobUrlsRef.current.clear();
    },
    [],
  );

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const lang = useI18n((s) => s.lang);
  const isAr = lang === "ar";
  const isRtl = lang === "ar" || lang === "ku";

  /*
    The session is fetched, not server-rendered, so the greeting differs
    between the SSR pass (no user yet) and the first client render (user in
    cache) — React reported "Hydration failed because the server rendered text
    didn't match the client" and threw the whole chat tree away to re-render
    it. Holding the personalised name back until after mount makes the first
    client render identical to the server's, and the name appears a tick later
    without a mismatch.
  */
  const [isHydrated, setIsHydrated] = useState(false);
  useEffect(() => setIsHydrated(true), []);

  const displayName = isHydrated ? user?.name?.trim() || "" : "";
  const firstName = displayName ? displayName.split(" ")[0] : isAr ? "بك" : "there";

  /*
    «كيف نخبرك عند الرد؟» — asked once the member's first message to a person
    (support or an order) has gone through, never on load. The assistant
    answers on the spot, so its conversations are not asked.
  */
  const memberJustSent = useMemberJustSent(serverMessages, threadId);
  const askHowToNotify =
    Boolean(user) &&
    memberJustSent &&
    (!isAutomatedThread || Boolean(currentThread?.humanRequested));

  /*
    The card keeps its place in the conversation — after the message that
    brought it up — so replies arrive under it, like any other message.
  */
  const notifyAnchorRef = useRef<{ thread: string | undefined; key: string } | null>(null);
  const newestKey = messages.length ? bubbleKey(messages[messages.length - 1]!) : null;
  if (!askHowToNotify) notifyAnchorRef.current = null;
  else if (newestKey && notifyAnchorRef.current?.thread !== threadId) {
    notifyAnchorRef.current = { thread: threadId, key: newestKey };
  }
  const notifyAnchor = notifyAnchorRef.current?.key ?? null;
  const notifyAside = useMemo(
    () =>
      askHowToNotify && notifyAnchor
        ? {
            after: notifyAnchor,
            node: (
              <React.Suspense fallback={null}>
                <ReplyNotifyCard />
              </React.Suspense>
            ),
          }
        : undefined,
    [askHowToNotify, notifyAnchor],
  );

  const busyLabel = isPeerTyping ? tr("يكتب الآن...") : isRequestingHuman ? say(CHAT_COPY.connectingToTeam) : isBotThinking ? tr("المساعد الآلي يفكر") : null;

  const activeSuggestions = useMemo(() => {
    const lastMsg = messages[messages.length - 1];
    const last = lastMsg ? readWireMessage(lastMsg) : null;
    const lastText = last?.text ?? "";
    const lastRole = last?.senderRole;

    // Proof from an earlier delivery cannot complete the current account.
    let hasSentProof = false;
    let hasCredsSent = false;
    for(let i=messages.length-1;i>=0;i--){
      const m=readWireMessage(messages[i]!);
      if(m.kind==="item_credentials" || m.kind==="credentials" || (m.senderRole==="admin" && m.text.includes("بيانات الحساب"))){
        hasCredsSent=true;
        break;
      }
      if(m.senderRole==="user" && (m.kind==="proof" || m.kind==="login_proof" || Boolean(m.body["imageUrl"]))) hasSentProof=true;
    }
    hasSentProof=hasSentProof && hasCredsSent;

    const dynamicChips = getSmartCustomerSuggestions({
      chatType:
        currentThread?.chatType ||
        (isOrderMode
          ? "ORDER_SUPPORT"
          : isAutomatedThread
            ? "AUTOMATED_SUPPORT"
            : "GENERAL_SUPPORT"),
      // `activeOrderId` is the strictly-isolated id resolved above. A rename
      // left a `threadOrderId` here that was never declared, and because this
      // memo runs on every render the ReferenceError took the whole page down
      // before it could paint — "Error: threadOrderId is not defined".
      orderId: activeOrderId || currentThread?.orderId,
      orderStatus: currentOrder?.status,
      paymentStatus: currentOrder?.paymentStatus,
      cashOnDelivery: currentOrder?.paymentMethod === "cash_on_delivery",
      lastMessageText: lastText,
      lastSenderRole: lastRole,
      hasSentProof,
      hasCredsSent,
      isCompleted: currentOrder?.status === "completed",
    });

    /*
      After an assistant reply, the assistant's own chips — they answer what
      was just said, and include the way to a person when it said it would
      hand over. The contextual set used to replace them every time, so the
      bot's chips (and its hand-over chip) were never seen.
    */
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i]!;
      if (message.sender === "user") break;
      if (message.id.includes("-card-")) continue;
      if (message.senderRole === "assistant") {
        const chips = isHumanChat ? botChips(message.payload) : guestChips;
        if (chips.length) return chips;
      }
      break;
    }
    return dynamicChips;
  }, [
    isOrderMode,
    isAutomatedThread,
    isHumanChat,
    currentThread?.chatType,
    currentThread?.orderId,
    activeOrderId,
    currentOrder?.status,
    currentOrder?.paymentStatus,
    currentOrder?.paymentMethod,
    messages,
    guestChips,
  ]);

  const unreadThreads = useMemo(() => unreadThreadCount(threads, threadId), [threads, threadId]);

  const queueAdminStatus = liveQueueMetrics?.adminStatus || adminStatus;

  /*
    What the order, account and rating cards read, as one object that changes
    only when one of these does — and is handed only to those cards, so the
    queue ticking or the order refreshing re-renders them and no text bubble.
  */
  const workingHoursText = adminAvailability?.workingHoursText as string | undefined;
  const cardContext = useMemo<BubbleCardContext | undefined>(
    () =>
      isOrderMode || currentOrder
        ? {
            order: currentOrder,
            queue: liveQueueMetrics,
            adminStatus: queueAdminStatus,
            workingHoursText,
            canConfirmReceived: canConfirmOrderReceipt,
            isConfirmingReceived: isConfirmingReceipt,
            isReportingIssue: isReportingDeliveryIssue,
            deliveryBusy,
          }
        : undefined,
    [
      isOrderMode,
      currentOrder,
      liveQueueMetrics,
      queueAdminStatus,
      workingHoursText,
      canConfirmOrderReceipt,
      isConfirmingReceipt,
      isReportingDeliveryIssue,
      deliveryBusy,
    ],
  );

  /*
    One object for the life of the screen whose functions call this render's
    handlers. The bubbles hold it, so handing it down never re-renders one —
    passing the handlers themselves (new functions every render) re-rendered
    every bubble on every keystroke.
  */
  const handlersRef = useRef<BubbleActions | null>(null);
  handlersRef.current = {
    retry: (msg) => void handleRetry(msg),
    openImage: (src) => {
      setViewerUsed(true);
      setViewerSrc(src);
    },
    contentGrew: () => {
      if (nearBottomRef.current && !prependingRef.current) scrollToEnd("auto");
    },
    switchToBot: () => void handleSwitchToAutomatedSupport(),
    confirmReceived: () => void handleConfirmOrderReceipt(),
    reportIssue: () => handleReportDeliveryIssue(),
    openInvoice: () => {
      if (currentOrder) setSelectedInvoiceOrder(currentOrder);
    },
    attachProof: (itemId, deliveryItemId) => pickLoginProof({ itemId, deliveryItemId }),
    nextAccount: (itemId) => void requestNextAccount(itemId),
  };
  const bubbleActions = useMemo<BubbleActions>(
    () => ({
      retry: (msg) => handlersRef.current?.retry(msg),
      openImage: (src) => handlersRef.current?.openImage(src),
      contentGrew: () => handlersRef.current?.contentGrew(),
      switchToBot: () => handlersRef.current?.switchToBot(),
      confirmReceived: () => handlersRef.current?.confirmReceived(),
      reportIssue: () => handlersRef.current?.reportIssue(),
      openInvoice: () => handlersRef.current?.openInvoice(),
      attachProof: (itemId, deliveryItemId) => handlersRef.current?.attachProof(itemId, deliveryItemId),
      nextAccount: (itemId) => handlersRef.current?.nextAccount(itemId),
    }),
    [],
  );

  /* An order thread will draw its cards: fetch them alongside its messages. */
  const wantsCards = isOrderMode || serverMessages.some((m) => m.type === "account_card");
  useEffect(() => {
    if (wantsCards) preloadCards();
  }, [wantsCards]);

  /** «بانتظار المشرف · …», or the team's hours when nobody is on. */
  const waitingStrip = useMemo(() => {
    if (!user || isOrderMode || isAutomatedThread || !currentThread) return null;
    if (currentThread.status !== "open") return null;
    if (adminAvailability && !adminAvailability.isAvailable) {
      const hours = adminAvailability.workingHoursText;
      return {
        tone: "offline" as const,
        text: hours
          ? `${say(CHAT_COPY.teamAway)} · ${say(CHAT_COPY.workingHours)}: ${hours}`
          : say(CHAT_COPY.teamAway),
      };
    }
    const waiting = currentThread.mode === "WAITING_FOR_ADMIN" || Boolean(currentThread.needsAdmin);
    if (!waiting) return null;
    return {
      tone: "waiting" as const,
      text: `${say(CHAT_COPY.waitingForAdmin)} · ${say(CHAT_COPY.replyHere)}`,
    };
  }, [user, isOrderMode, isAutomatedThread, currentThread, adminAvailability]);

  const handleSuggestionClick = (text: string) => {
    /*
      Any chip about the sign-in proof opens the picker. It matched only
      «إثبات تسجيل الدخول», so the chip «📸 أرسلت إثبات الدخول» went out as a
      text message — claiming a proof nobody had sent.
    */
    if (text.includes("إثبات")) {
      if (proofInputRef.current) {
        pickLoginProof();
      } else if (fileRef.current) {
        fileRef.current.click();
      }
      return;
    }
    /*
      Every chip that asks for a person — «موظف», «الإدارة», «المشرف» — and not
      just two of the spellings: «👤 التحدث مع موظف» went out as text, the
      assistant answered with the same chip, and round it went.

      In an order or support thread a person is already on the line, so the
      chip is simply said to them there; it used to move the member into a
      separate support conversation and away from their order.
    */
    if (asksForPerson(text)) {
      if (personIsInThisThread) void handleSend(tr(text), { plain: true });
      else void handleRequestHumanSupport();
      return;
    }
    void handleSend(tr(text));
  };

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--page)] text-[var(--ink)]"
      dir={isRtl ? "rtl" : "ltr"}
    >
      {/* 1. Modern Compact Sticky Header */}
      <div className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--page)] px-3 py-2 transition-all">
        {/*
          `shrink-0` on both ends and `min-w-0` in the middle. A flex item's
          default minimum width is its content, so the untruncated title in the
          centre column could push the actions past the edge of a 360px phone —
          the header stopped fitting and the whole pane could be scrolled
          sideways. The back label hides below 360px rather than squeezing the
          title, because an arrow alone still reads as "back".
        */}
        <button
          onClick={onBack}
          aria-label={tr("رجوع")}
          className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-card text-[var(--ink)] transition-all hover:bg-[var(--surface-3)] active:scale-95 cursor-pointer before:absolute before:-inset-1 before:content-['']"
        >
          <ArrowRight
            className="h-4 w-4 rtl:rotate-0 ltr:rotate-180 text-[var(--ink)]"
            strokeWidth={2.2}
          />
          <span className="sr-only">{tr("رجوع")}</span>
        </button>

        {/* Thread Info & Live Status Badge */}
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-1.5 text-center">
          <div
            className="flex min-w-0 max-w-full items-center justify-center gap-1.5"
            dir={isRtl ? "rtl" : "ltr"}
          >
            <span className="max-w-full truncate text-[13.5px] font-bold tracking-[-0.01em] text-[var(--ink)]">
              {isOrderMode
                ? `${tr("تجهيز طلب")} ${currentOrder?.code ?? ""}`.trim()
                : isAutomatedThread
                  ? tr("الدعم الآلي")
                  : currentThread?.subject || tr("محادثة الإدارة")}
            </span>
            {/*
              «يكتب الآن…» is drawn over the badge, in the same grid cell, while
              the team types. It was a third line under the header, so the
              header grew and the whole conversation shifted down and back up
              with every pause in the team's typing; the badge stays in place
              (hidden), so the header keeps its size either way.
            */}
            <span className="inline-grid min-w-0 max-w-[50%] place-items-center overflow-hidden">
              <span className={`[grid-area:1/1] ${busyLabel ? "invisible" : ""}`}>
            {isOrderMode ? (
              /*
                Who is on the other end. The queue place lives in the tracker
                under the header now; said here as well, «دورك الآن» was on
                the screen three times at once.
              */
              (() => {
                /*
                  From the live queue only. The page's own guess at the
                  admin's status reads data the server and the browser do not
                  share at the first paint, so the two drew different chips
                  and React threw the server's header away. Until the queue
                  answers, the chip waits.
                */
                const presence =
                  currentOrder?.status === "completed" ? "done" : liveQueueMetrics?.adminStatus;
                if (!presence) return null;
                return (
                  <span
                    className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      presence === "done" || presence === "available"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                        : presence === "busy"
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                          : "bg-stone-500/15 text-stone-600 dark:text-stone-400"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        presence === "done" || presence === "available"
                          ? "bg-emerald-500"
                          : presence === "busy"
                            ? "bg-amber-500"
                            : "bg-stone-400"
                      } ${presence === "available" ? "animate-pulse" : ""}`}
                    />
                    {presence === "done"
                      ? tr("مكتمل")
                      : presence === "available"
                        ? tr("المشرف متاح")
                        : presence === "busy"
                          ? tr("المشرف مشغول")
                          : tr("المشرف غير متصل")}
                  </span>
                );
              })()
            ) : isAutomatedThread ? (
              <span className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
                <Sparkles className="h-3 w-3" />
                {tr("رد فوري")}
              </span>
            ) : adminAvailability?.status === "activity" ? (
              <span
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  adminAvailability.isAvailable
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                    : "bg-stone-500/15 text-stone-600 dark:text-stone-400"
                }`}
              >
                <Headset className="h-3 w-3" aria-hidden="true" />
                {adminAvailability.isAvailable ? tr("المشرف متاح") : tr("المشرف غير متصل")}
              </span>
            ) : (
              <span className="flex items-center gap-1 rounded-full bg-[var(--surface-3)] px-2 py-0.5 text-[10px] font-bold text-[var(--ink)]/80">
                <Headset className="h-3 w-3" aria-hidden="true" />
                {say(CHAT_COPY.humanSupport)}
              </span>
            )}
              </span>
              <TypingIndicator label={busyLabel ?? tr("يكتب الآن...")} active={Boolean(busyLabel)} />
            </span>
          </div>
        </div>

        {/* Actions (Search + History) */}
        <div className="flex shrink-0 items-center gap-1">
          {/*
            The guides, one tap from the conversation that needs them.

            A member being walked through signing in to a Nintendo account is
            precisely the member who wants «شرح طرق تسجيل الدخول», and the only
            way to reach it was to leave the order, find the menu and come back
            — which on a phone means losing your place in a queue you are
            watching. Quiet on purpose: the same size and weight as the search
            and history buttons beside it, not a call to action.
          */}
          {isOrderMode && (
            <a
              href="/account_guides"
              target="_blank"
              rel="noopener noreferrer"
              title={tr("شرح الحسابات وطرق تسجيل الدخول")}
              aria-label={tr("شرح الحسابات وطرق تسجيل الدخول")}
              className="relative flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] transition-colors hover:bg-[var(--surface-3)] cursor-pointer before:absolute before:-inset-1 before:content-['']"
            >
              <BookOpen className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </a>
          )}
          {isHumanChat && (
            <button
              onClick={() => setIsSearching(!isSearching)}
              aria-label={tr("بحث في المحادثة...")}
              className={`relative flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer before:absolute before:-inset-1 before:content-[''] ${
                isSearching
                  ? "bg-[var(--ink)] text-[var(--page)]"
                  : "text-[var(--ink)] hover:bg-[var(--surface-3)]"
              }`}
              title={tr("بحث في المحادثة...")}
            >
              <Search className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
          <button
            onClick={() => setShowHistory(true)}
            onPointerDown={preloadHistory}
            onFocus={preloadHistory}
            // The label is icon-only below `sm`, so it needs an accessible name.
            aria-label={tr("المحادثات السابقة")}
            className="relative flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2 text-[12px] font-bold text-[var(--ink)] transition-colors hover:bg-[var(--surface-3)] cursor-pointer before:absolute before:-inset-1 before:content-['']"
            dir={isRtl ? "rtl" : "ltr"}
          >
            <Clock className="h-4 w-4" strokeWidth={1.75} />
            <span className="hidden sm:inline">{tr("المحادثات السابقة")}</span>
            {/*
              Unread conversations, not all of them: it showed the number of
              threads in unread colours, so six old chats read as six waiting.
            */}
            {unreadThreads > 0 && (
              <span className="absolute -top-0.5 -end-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--ink)] px-1 text-[9px] font-extrabold text-[var(--page)] sm:static">
                {unreadThreads}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* The live stream is down: say so, quietly, instead of looking idle. */}
      {/*
        The two strips under the header slide down into place and back up, on
        `transform` and `opacity` only — the space they take is given at once,
        never animated, so the conversation is laid out once, not every frame.
      */}
      <AnimatePresence initial={false}>
        {showReconnecting && (
          <m.div
            key="reconnecting"
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={FADE}
            className="relative z-10 flex items-center justify-center gap-2 border-b border-[var(--line)] bg-[var(--surface-2)] px-3 py-1 text-[11px] font-semibold text-[var(--muted-ink)]"
          >
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--muted-ink)] border-t-transparent motion-reduce:animate-none" />
            {say(CHAT_COPY.reconnecting)}
          </m.div>
        )}
      </AnimatePresence>

      {/*
        Who the member is waiting for, in a support conversation. Driven by the
        thread's own state and the team's working hours — there is no queue
        tracker outside orders, so nothing else said a person was coming.
      */}
      <AnimatePresence initial={false}>
       {waitingStrip && (
        <m.div
          key="waiting"
          role="status"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={FADE}
          className={`relative z-10 flex items-center justify-center gap-2 border-b px-3 py-1.5 text-[11.5px] font-semibold ${
            waitingStrip.tone === "offline"
              ? "border-stone-500/20 bg-stone-500/10 text-[var(--ink)]/80"
              : "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300"
          }`}
        >
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="line-clamp-2 min-w-0 text-center leading-snug">{waitingStrip.text}</span>
        </m.div>
       )}
      </AnimatePresence>

      {isOrderMode && currentOrder && ordersQuery.data?.guarantees?.[currentOrder.id] && (
        <div className="mx-3 max-h-[30dvh] shrink-0 overflow-y-auto">
          <GuaranteePanel orderId={currentOrder.id} view={ordersQuery.data.guarantees[currentOrder.id]!}
            onZero={() => void ordersQuery.refetch()}
            onChanged={() => {
              void ordersQuery.refetch();
              for (const name of ["me", "wallet", "banana-balance"]) {
                void queryClient.invalidateQueries({ queryKey: [name] });
              }
            }} />
        </div>
      )}
      {/* Where the order stands, and the one thing to do next. */}
      {isOrderMode && currentOrder?.status !== "completed" && (
        <DeliveryTracker
          stage={liveQueueMetrics?.deliveryStage}
          position={liveQueueMetrics?.position || undefined}
          aheadCount={liveQueueMetrics?.aheadCount}
          offline={queueAdminStatus === "offline"}
          workingHoursText={
            liveQueueMetrics?.workingHoursText || adminAvailability?.workingHoursText
          }
          etaText={liveQueueMetrics?.estimatedWaitTime || liveQueueMetrics?.estimatedMinutesText}
          itemTitle={activeDeliveryItem?.title}
          itemNumber={activeDeliveryItem ? activeDeliveryItem.number : undefined}
          itemCount={currentOrder?.items?.length}
          busy={deliveryBusy}
          onAttachProof={() => pickLoginProof()}
          locale={isAr || lang === "ku" ? "ar" : "en"}
        />
      )}

      {/* In-thread Search Bar */}
      <AnimatePresence>
        {isSearching && (
          <m.div
            key="search"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={FADE}
            className="relative z-20 border-b border-[var(--line)] bg-[var(--surface-2)] px-4 py-2.5 shadow-sm"
            dir={isRtl ? "rtl" : "ltr"}
          >
            <div className="relative flex items-center">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tr("بحث في المحادثة...")}
                autoFocus
                className={`h-10 w-full rounded-xl border border-[var(--line)] bg-card px-9 text-[16px] font-medium text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none sm:text-xs ${"text-start"}`}
              />
              <Search className="absolute start-3 h-4 w-4 text-[var(--muted-ink)]" />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  aria-label={say(CHAT_COPY.clearSearch)}
                  className="absolute end-0 flex h-11 w-11 items-center justify-center text-[var(--muted-ink)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Results snippet list */}
            {searchResults.length > 0 && (
              <div className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-xl border border-[var(--line)] bg-card p-1.5 shadow-sm">
                {searchResults.map((res) => (
                  <button
                    key={res.id}
                    onClick={() => jumpToMessage(res.id)}
                    className={`flex w-full flex-col rounded-lg p-2 transition-colors hover:bg-[var(--surface-3)] cursor-pointer ${"text-start"}`}
                  >
                    <div className="flex items-center justify-between text-[10px] text-[var(--muted-ink)]">
                      <span>{res.senderRole === "user" ? tr("أنت") : tr("الدعم")}</span>
                      <span>
                        {new Date(res.createdAt).toLocaleTimeString(isAr ? "ar" : "en", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-xs font-medium text-[var(--ink)]">
                      {res.snippet}
                    </p>
                  </button>
                ))}
              </div>
            )}
            {isSearching &&
              searchQuery.trim() &&
              !isSearchLoading &&
              searchResults.length === 0 && (
                <p className="mt-2 text-center text-xs text-[var(--muted-ink)]">
                  {tr("لا توجد نتائج مطابقة")}
                </p>
              )}
          </m.div>
        )}
      </AnimatePresence>

      {/* 2. Scrollable Messages Area */}
      <div
        ref={messagesContainerRef}
        onScroll={handleScroll}
        className="flex flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-3 sm:px-6"
      >
        {/* Load older messages button / trigger */}
        {hasMore && (
          <div className="flex justify-center py-2">
            <button
              onClick={handleLoadOlder}
              disabled={isLoadingOlder}
              className="flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-card/90 px-4 py-1.5 text-xs font-bold text-[var(--ink)] shadow-xs transition-all hover:bg-[var(--surface-3)] disabled:opacity-50 cursor-pointer"
            >
              {isLoadingOlder ? (
                <>
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
                  <span>{tr("جاري التحميل...")}</span>
                </>
              ) : (
                <>
                  <Clock className="h-3.5 w-3.5 text-[var(--muted-ink)]" />
                  <span>{tr("تحميل الرسائل السابقة")}</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* 3. Hero Welcome Greeting (Visible in empty chat when there are no messages, never in order threads) */}
          {!restoringChat && !threadLoadError && !isThreadLoading && !isOrderMode && !currentThread?.orderId && messages.length === 0 && (
            <m.div
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
              className="flex flex-col gap-4 pt-2"
            >
              {isAr ? (
                <>
                  <h1
                    className="text-[32px] font-black leading-[1.2] tracking-[-0.03em] text-[var(--ink)] sm:text-[38px] text-right"
                    dir="rtl"
                  >
                    {displayName ? (
                      <>
                        أهلاً{" "}
                        <SquigglyText
                          stepDuration={70}
                          scale={[2, 4]}
                          className="text-[var(--ink)]"
                        >
                          {displayName}
                        </SquigglyText>{" "}
                        👋
                      </>
                    ) : (
                      "أهلاً بك 👋"
                    )}
                    <br />
                    كيف أساعدك اليوم؟
                  </h1>

                  <div
                    className="space-y-3 text-[15px] font-medium leading-[1.35] text-[var(--ink)] text-right"
                    dir="rtl"
                  >
                    <p>مرحباً بك في عالم بنانا</p>
                    <div className="flex flex-wrap items-center">
                      هل تبحث عن{" "}
                      <FlipWords
                        words={["لعبة", "مجسم", "جهاز", "حل لمشكلة", "إكسسوار"]}
                        className="font-bold text-amber-600 px-1"
                      />
                      ؟
                    </div>
                  </div>
                </>
              ) : lang === "ku" ? (
                <>
                  <h1
                    className="text-[30px] font-black leading-[1.2] tracking-[-0.03em] text-[var(--ink)] sm:text-[36px] text-right"
                    dir="rtl"
                  >
                    {displayName ? (
                      <>
                        Silav{" "}
                        <SquigglyText
                          stepDuration={70}
                          scale={[2, 4]}
                          className="text-[var(--ink)]"
                        >
                          {firstName}
                        </SquigglyText>
                      </>
                    ) : (
                      "Bi xêr hatî"
                    )}
                    <br />
                    Îro çawa dikarim alîkariya we bikim?
                  </h1>

                  <div
                    className="space-y-3 text-[15px] font-medium leading-[1.35] text-[var(--ink)] text-right"
                    dir="rtl"
                  >
                    <p>Bi xêr hatî cîhana Bananto</p>
                    <div className="flex flex-wrap items-center">
                      Li çi digerî{" "}
                      <FlipWords
                        words={["lîstikek", "fîgûrek", "konsol", "piştgirî", "aksesorek"]}
                        className="font-bold text-amber-600 px-1"
                      />
                      ؟
                    </div>
                  </div>
                </>
              ) : lang === "tr" ? (
                <>
                  <h1
                    className="text-[28px] font-black leading-[1.2] tracking-[-0.02em] text-[var(--ink)] sm:text-[34px] text-left"
                    dir="ltr"
                  >
                    {displayName ? (
                      <>
                        Merhaba{" "}
                        <SquigglyText
                          stepDuration={70}
                          scale={[2, 4]}
                          className="text-[var(--ink)]"
                        >
                          {firstName}
                        </SquigglyText>
                      </>
                    ) : (
                      "Hoş Geldiniz"
                    )}
                    <br />
                    Bugün size nasıl yardımcı olabiliriz?
                  </h1>

                  <div
                    className="space-y-3 text-[15px] font-medium leading-[1.35] text-[var(--ink)] text-left"
                    dir="ltr"
                  >
                    <p>Bananto dünyasına hoş geldiniz</p>
                    <div className="flex flex-wrap items-center">
                      Aradığınız:{" "}
                      <FlipWords
                        words={["bir oyun", "bir figür", "bir konsol", "bir çözüm", "bir aksesuar"]}
                        className="font-bold text-amber-600 px-1"
                      />
                      ?
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <h1
                    className="text-[28px] font-black leading-[1.2] tracking-[-0.02em] text-[var(--ink)] sm:text-[34px] text-left"
                    dir="ltr"
                  >
                    {displayName ? (
                      <>
                        Hello{" "}
                        <SquigglyText
                          stepDuration={70}
                          scale={[2, 4]}
                          className="text-[var(--ink)]"
                        >
                          {firstName}
                        </SquigglyText>
                      </>
                    ) : (
                      "Welcome"
                    )}
                    <br />
                    How can we help you today?
                  </h1>

                  <div
                    className="space-y-3 text-[15px] font-medium leading-[1.35] text-[var(--ink)] text-left"
                    dir="ltr"
                  >
                    <p>Welcome to the Banana world</p>
                    <div className="flex flex-wrap items-center">
                      Looking for{" "}
                      <FlipWords
                        words={["a game", "a collectible", "a console", "support", "an accessory"]}
                        className="font-bold text-amber-600 px-1"
                      />
                      ?
                    </div>
                  </div>
                </>
              )}
            </m.div>
          )}
        {/*
          One column, as wide as a conversation reads well. On a desktop the
          thread ran the full width of the screen, the member's messages at one
          edge of a 1280px window and the shop's at the other.
        */}
        <div ref={messagesContentRef} className="mx-auto flex w-full max-w-3xl flex-col">
          {threadLoadError && !isThreadLoading ? (
            <div className="mx-auto my-8 flex w-full max-w-sm flex-col items-center gap-3 rounded-2xl border border-[var(--line)] bg-card p-5 text-center">
              <span className="text-2xl">⚠️</span>
              <p className="text-sm font-bold text-[var(--ink)]">{tr("تعذر تحميل المحادثة")}</p>
              <p className="text-xs font-medium text-[var(--muted-ink)]">
                {tr("لم نتمكن من جلب الرسائل من الخادم. تحقق من الاتصال ثم أعد المحاولة.")}
              </p>
              <button
                onClick={() => {
                  // Force a fresh request; never re-show whatever was cached.
                  setThreadLoadError(null);
                  setThreadReloadKey((k) => k + 1);
                }}
                className="rounded-xl bg-[var(--ink)] px-4 py-2 text-xs font-bold text-[var(--page)] transition-colors hover:bg-[var(--ink-strong)] cursor-pointer"
              >
                {tr("إعادة المحاولة")}
              </button>
            </div>
          ) : isThreadLoading || (restoringChat && messages.length === 0) ? (
            <div className="flex flex-col gap-4 py-8">
              <div className="flex items-center justify-center gap-2 text-xs font-bold text-[var(--muted-ink)]">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
                <span>{tr("جاري تحميل المحادثة...")}</span>
              </div>
              {/* The placeholders stand where the messages they stand in for will. */}
              <div
                className={`flex w-3/4 ${bubbleSide(false)} animate-pulse flex-col gap-2 rounded-2xl bg-black/5 p-4 dark:bg-white/5`}
              />
              <div
                className={`flex w-2/3 ${bubbleSide(true)} animate-pulse flex-col gap-2 rounded-2xl bg-amber-500/10 p-4`}
              />
              <div
                className={`flex w-1/2 ${bubbleSide(false)} animate-pulse flex-col gap-2 rounded-2xl bg-black/5 p-4 dark:bg-white/5`}
              />
            </div>
          ) : (
            <MessageList
              messages={messages}
              threadKey={threadId ?? "local"}
              settled={!isThreadLoading}
              highlightedId={highlightedMessageId}
              isHumanChat={isHumanChat}
              lang={lang}
              isRtl={isRtl}
              currencySymbol={activeCurrencyInfo?.symbol ?? ""}
              freshBotIds={freshBotIdsRef.current}
              card={cardContext}
              proofSentItems={proofSentItems}
              actions={bubbleActions}
              aside={notifyAside}
            />
          )}

          <div className="h-2" />
        </div>
      </div>

      {/* Floating "Scroll to bottom / New messages" pill */}
      <AnimatePresence>
        {showScrollBottomPill && (
          <m.button
            initial={{ opacity: 0, y: 10, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.9 }}
            onClick={() => {
              scrollToEnd("smooth");
              setShowScrollBottomPill(false);
              setUnreadCountBelow(0);
            }}
            /*
              Above the composer as it is measured, not a fixed 96px from the
              bottom: with the chips, the countdown or the bar of actions the
              composer is taller than that, and the pill sat on the input.
            */
            style={{ bottom: composerHeight + 12 }}
            className="absolute left-1/2 z-30 flex min-h-11 -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--ink)] px-4 py-2 text-xs font-bold text-[var(--page)] shadow-lg backdrop-blur-md transition-transform hover:scale-105 cursor-pointer"
          >
            <ChevronDown className="h-4 w-4" />
            <span>{say(CHAT_COPY.newMessages)}</span>
            {unreadCountBelow > 0 && (
              <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-black text-black">
                {unreadCountBelow}
              </span>
            )}
          </m.button>
        )}
      </AnimatePresence>

      {/* Hidden picker for the sign-in proof, driven by the account card. */}
      <input
        type="file"
        ref={proofInputRef}
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void submitLoginProof(file);
        }}
      />

      {/*
        4. Bottom Sheet Composer & Navigation Area

        This block was 213 of the 640 pixels a common phone has, and with the
        header and the queue banner the conversation itself was left under half
        the screen. That is the whole of «الشات يبدو كبير»: the bubbles are a
        reasonable size, there was simply nowhere to put them.

        What came out is chrome that was decorating rather than working — the
        padding on both ends, the gap between every row, and a decorative
        chevron that named no action. What stayed is the input, the actions and
        the safe-area inset a phone needs. The pane behind it is translucent, so
        the conversation reads as continuing underneath rather than stopping at
        a wall.
      */}
      <div
        ref={composerRef}
        className="relative z-10 mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-1.5 rounded-t-[28px] border-t border-[var(--line)] md:border-x bg-[var(--surface)]/92 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-12px_32px_-18px_color-mix(in_oklab,var(--ink)_45%,transparent)] backdrop-blur-xl sm:px-6">
        {/* The hand-over to a person, counting down (HANDOFF_SECONDS). */}
        <AnimatePresence>
          {handoffPending && (
            <HandoffCountdown
              key="handoff"
              seconds={HANDOFF_SECONDS}
              onDone={handleHandoffDone}
              onCancel={handleCancelHumanSupportRequest}
            />
          )}
        </AnimatePresence>

        {/* Dynamic Suggestions or Voice recording */}
        {/*
          The chips and the recording controls rise into place on `transform`
          and `opacity`. They used to grow from `height: 0` — a layout
          animation that re-laid the composer and the whole conversation above
          it on every frame, the stutter a cheap phone shows when the keyboard
          opens or the first key is typed.
        */}
        <AnimatePresence mode="popLayout" initial={false}>
          {recordingState !== "idle" ? (
            <m.div
              key="recording-controls"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8, transition: { duration: 0.1 } }}
              transition={POP_SPRING}
              className="relative z-10 flex justify-end gap-2"
            >
              <button
                onClick={() => voice.cancel()}
                aria-label={tr("حذف التسجيل")}
                className="flex items-center justify-center rounded-[14px] bg-red-500/10 px-3.5 py-1.5 text-red-600 shadow-xs transition-colors hover:bg-red-500/20 dark:text-red-400 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                onClick={() => (voice.state === "paused" ? voice.resume() : voice.pause())}
                aria-label={voice.state === "paused" ? tr("متابعة التسجيل") : tr("إيقاف مؤقت")}
                className="flex items-center justify-center rounded-[14px] border border-[var(--surface-4)] bg-[var(--surface-2)] px-3.5 py-1.5 text-[var(--ink)] shadow-xs transition-colors hover:bg-card cursor-pointer"
              >
                {recordingState === "paused" ? (
                  <Play className="ms-1 h-4 w-4" fill="currentColor" />
                ) : (
                  <Pause className="h-4 w-4" fill="currentColor" />
                )}
              </button>
              <button
                onClick={() => void sendVoiceNote()}
                className="flex items-center justify-center gap-1.5 rounded-[14px] bg-[var(--ink)] px-4 py-1.5 text-[12px] font-medium text-[var(--page)] shadow-xs transition-colors hover:bg-[var(--ink-strong)] cursor-pointer"
              >
                <span>{tr("إرسال")}</span>
                <Send className="ms-0.5 h-3.5 w-3.5 rtl:-scale-x-100" />
              </button>
            </m.div>
          ) : inputText.length === 0 ? (
            /*
              Kept while the field is focused and empty. Removing the chips and
              the action bar in the same moment the keyboard opened made the
              composer jump twice on a phone; now only the action bar goes, and
              the chips leave once the member starts typing.
            */
            <m.div
              key="suggestions"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8, transition: { duration: 0.1 } }}
              transition={POP_SPRING}
              className="relative z-10"
            >
              {/*
                One row that scrolls sideways. Wrapped, four replies took three
                rows of a 640px phone during an order — on top of the header,
                the banner and the composer — and left the conversation itself
                a strip in the middle. Its far edge fades, so the reply the
                screen cuts in half reads as "more this way", not as broken.
              */}
              <div className="-mx-1 flex flex-nowrap justify-start gap-1.5 overflow-x-auto px-1 pb-0.5 pe-6 no-scrollbar rtl:[mask-image:linear-gradient(to_right,transparent,black_28px)] ltr:[mask-image:linear-gradient(to_left,transparent,black_28px)]">
                {activeSuggestions.map((suggestion, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSuggestionClick(suggestion)}
                    className="shrink-0 whitespace-nowrap rounded-[14px] border border-[var(--line)] bg-card px-3 py-1.5 text-[12px] font-medium text-[var(--ink)] shadow-xs transition-[background-color,transform] duration-150 ease-out hover:bg-[var(--surface-3)] active:scale-95 motion-reduce:transition-none cursor-pointer"
                    dir={isRtl ? "rtl" : "ltr"}
                  >
                    {tr(suggestion)}
                  </button>
                ))}
              </div>
            </m.div>
          ) : null}
        </AnimatePresence>

        {/* Input Bar */}
        <div className="relative z-10 flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              /*
                Cleared so picking the same photo again fires `change`. A
                browser does not fire it when the selection is identical, so
                after a failure the obvious retry — tap the paperclip, choose
                that photo — did nothing at all. The sign-in-proof input in
                this same file already resets itself.
              */
              event.target.value = "";
              if (file) void attachWithProgress(file);
            }}
          />
          {/*
            One button that does what it shows. It was a lightning bolt that
            opened three round buttons — a picture, a camera, a paperclip — and
            all three opened the same file picker, which on a phone already
            offers the camera and the gallery itself.
          */}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label={tr("إرفاق صورة")}
            title={tr("إرفاق صورة")}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--ink)] transition-colors hover:bg-[var(--surface-3)] active:scale-95 cursor-pointer"
          >
            <Paperclip className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <div className="relative flex h-[42px] min-w-0 flex-1 items-center overflow-hidden rounded-full border border-[var(--surface-4)] bg-[var(--surface-2)] shadow-xs transition-all focus-within:border-[var(--ink-mute)]">
            {recordingState !== "idle" ? (
              <div
                className="absolute inset-0 flex items-center justify-between px-4"
                dir={isRtl ? "rtl" : "ltr"}
              >
                <div className="z-10 flex items-center gap-2 font-medium text-red-500">
                  <m.div
                    animate={{ opacity: [1, 0.5, 1] }}
                    transition={{ repeat: Infinity, duration: 1.5 }}
                    className="h-2 w-2 rounded-full bg-red-500"
                  />
                  <span dir="ltr" className="text-[13px] font-semibold text-[var(--ink)]">
                    {formatTime(recordingTime)}
                  </span>
                </div>
                <span className="z-10 text-[12px] font-medium text-[var(--ink)] opacity-70">
                  {recordingState === "paused" ? tr("تم الإيقاف المؤقت") : tr("جاري التسجيل...")}
                </span>
              </div>
            ) : (
              <input
                type="text"
                value={inputText}
                onFocus={() => {
                  setIsInputFocused(true);
                  if (!user) void loadGuestAssistant().catch(() => {});
                }}
                onBlur={() => setIsInputFocused(false)}
                onChange={(event) => handleInputChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void handleSend();
                  }
                }}
                /*
                  Short enough to be read whole on a 360px phone. «اكتب رسالتك
                  للمشرف بخصوص الطلب...» ran under the edge of the field.
                */
                placeholder={
                  isOrderMode
                    ? tr("اكتب للمشرف...")
                    : isHumanChat
                      ? tr("اكتب رسالتك للدعم...")
                      : tr("اسألني أي شيء")
                }
                /*
                  16px on a phone, not 13.

                  iOS Safari zooms the whole page when a focused field is
                  smaller than 16px, and it does not zoom back out. That is
                  what «تضغط على بعض الأزرار والمحادثات الفقاعات تبدو كبيرة
                  جدا» actually is: nothing grew, the page did. Shrinking this
                  further would have made it worse. Desktop keeps the compact
                  13px, where no such rule exists.
                */
                className="h-full w-full min-w-0 bg-transparent px-4 text-[16px] font-medium text-[var(--ink)] placeholder-[var(--muted-ink)] focus:outline-none sm:text-[13px]"
              />
            )}
          </div>

          {/*
            Send, or record, at the end of the line — where the sentence being
            typed ends, under the thumb, as in every messenger. It sat inside
            the field at the start, so in Arabic both buttons crowded the right
            edge and the placeholder ran out under the left one.
          */}
          <button
            type="button"
            onClick={() => {
              if (recordingState !== "idle") voice.cancel();
              else if (inputText.length > 0) void handleSend();
              else void startVoiceNote();
            }}
            aria-label={
              recordingState !== "idle"
                ? tr("إلغاء التسجيل")
                : inputText.length > 0
                  ? tr("إرسال")
                  : tr("تسجيل رسالة صوتية")
            }
            className="group flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/90 cursor-pointer"
          >
            {/*
              The press sinks the button under the thumb (a transform on the
              inside, so the button's own colours keep their transition), and
              the icon turns from microphone to arrow with a quick pop.
            */}
            <span className="relative flex h-full w-full items-center justify-center transition-transform duration-150 ease-out group-active:scale-[0.88] motion-reduce:transition-none">
              <AnimatePresence mode="popLayout" initial={false}>
                <m.span
                  key={recordingState !== "idle" ? "cancel" : inputText.length > 0 ? "send" : "mic"}
                  initial={{ opacity: 0, scale: 0.4, rotate: -25 }}
                  animate={{ opacity: 1, scale: 1, rotate: 0 }}
                  exit={{ opacity: 0, scale: 0.4, transition: { duration: 0.08 } }}
                  transition={POP_SPRING}
                  className="flex items-center justify-center"
                >
                  {recordingState !== "idle" ? (
                    <X className="h-4 w-4" strokeWidth={1.75} />
                  ) : inputText.length > 0 ? (
                    <Send className="h-4 w-4 rtl:-scale-x-100" strokeWidth={2} />
                  ) : (
                    <Mic className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  )}
                </m.span>
              </AnimatePresence>
            </span>
          </button>
        </div>

        {/* Bottom Fast Action Buttons - only show in general support mode, HIDE in Order Mode or when Input is Focused! */}
        {!isOrderMode && !isInputFocused && (
          <div
            // Short phones cannot afford the full-height bar: it is what pushes the
            // composer or the icons themselves off the screen. It was 82px —
            // taller than the input field above it — for five 38px circles.
            className="relative z-10 mx-auto flex h-[66px] w-full max-w-md items-end px-1 pb-0.5 [@media(max-height:700px)]:h-[58px]"
            dir={isRtl ? "rtl" : "ltr"}
          >
            <AnimatePresence mode="wait">
              {recordingState !== "idle" ? (
                <m.div
                  key="recording-strands"
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 30, transition: { duration: 0.2 } }}
                  className="pointer-events-none absolute inset-0 z-0 h-full w-full opacity-80"
                >
                  <Strands
                    colors={["var(--ink)", "var(--peach)", "var(--line)"]}
                    count={3}
                    speed={recordingState === "recording" ? 1.5 : 0}
                    amplitude={recordingState === "recording" ? 1.5 : 0.2}
                    waviness={1}
                    thickness={1.5}
                    opacity={1}
                  />
                </m.div>
              ) : (
                <m.div
                  key="nav-icons"
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 30, transition: { duration: 0.2 } }}
                  onPointerDown={preloadSheets}
                  className="relative z-10 grid w-full grid-cols-5 items-end justify-items-center gap-1"
                >
                  {/* 1. Products */}
                  <button
                    onClick={() => setSelectedNav("المنتجات")}
                    className="group flex w-full max-w-[68px] min-w-0 flex-col items-center justify-end gap-1 text-[var(--ink)] cursor-pointer"
                  >
                    <div className="flex h-[40px] w-[40px] items-center justify-center rounded-full border border-[var(--clay-rim)] bg-[var(--page-2)] shadow-sm transition-[scale,background-color] duration-200 group-hover:bg-[var(--surface-3)] group-active:scale-95">
                      <ShoppingBag className="h-[17px] w-[17px]" strokeWidth={1.75} />
                    </div>
                    <span className="w-full text-center text-[10px] sm:text-[11px] font-bold tracking-tight opacity-90 truncate leading-tight">
                      {tr("المنتجات")}
                    </span>
                  </button>

                  {/* 2. Orders */}
                  <button
                    onClick={() => setSelectedNav("الطلب")}
                    className="group flex w-full max-w-[68px] min-w-0 flex-col items-center justify-end gap-1 text-[var(--ink)] cursor-pointer"
                  >
                    <div className="flex h-[40px] w-[40px] items-center justify-center rounded-full border border-[var(--clay-rim)] bg-[var(--page-2)] shadow-sm transition-[scale,background-color] duration-200 group-hover:bg-[var(--surface-3)] group-active:scale-95">
                      <FileText className="h-[17px] w-[17px]" strokeWidth={1.75} />
                    </div>
                    <span className="w-full text-center text-[10px] sm:text-[11px] font-bold tracking-tight opacity-90 truncate leading-tight">
                      {tr("الطلب")}
                    </span>
                  </button>

                  {/* 3. Human Support (Center Elevated Button) */}
                  <button
                    onClick={() => {
                      void handleRequestHumanSupport();
                    }}
                    className="group relative flex w-full max-w-[76px] min-w-0 flex-col items-center justify-end gap-1 text-[var(--ink)] cursor-pointer"
                  >
                    <div className="flex h-[46px] w-[46px] items-center justify-center rounded-full bg-[var(--ink)] text-[var(--page)] shadow-md transition-[scale,background-color] duration-200 group-hover:bg-[var(--ink-strong)] group-active:scale-95">
                      <Headset className="h-5 w-5" />
                    </div>
                    <span className="w-full text-center text-[10px] sm:text-[11px] font-bold tracking-tight truncate leading-tight">
                      {tr("خدمة الدعم البشري")}
                    </span>
                  </button>

                  {/* 4. Wallet / Location depending on mode */}
                  {isAutomatedThread ? (
                    <button
                      onClick={() => setSelectedNav("الموقع")}
                      className="group flex w-full max-w-[68px] min-w-0 flex-col items-center justify-end gap-1 text-[var(--ink)] cursor-pointer"
                    >
                      <div className="flex h-[40px] w-[40px] items-center justify-center rounded-full border border-[var(--clay-rim)] bg-[var(--page-2)] shadow-sm transition-[scale,background-color] duration-200 group-hover:bg-[var(--surface-3)] group-active:scale-95">
                        <MapPin className="h-[17px] w-[17px]" strokeWidth={1.75} />
                      </div>
                      <span className="w-full text-center text-[10px] sm:text-[11px] font-bold tracking-tight opacity-90 truncate leading-tight">
                        {tr("الموقع")}
                      </span>
                    </button>
                  ) : (
                    <button
                      onClick={() => setSelectedNav("المحفظة")}
                      className="group flex w-full max-w-[68px] min-w-0 flex-col items-center justify-end gap-1 text-[var(--ink)] cursor-pointer"
                    >
                      <div className="flex h-[40px] w-[40px] items-center justify-center rounded-full border border-[var(--clay-rim)] bg-[var(--page-2)] shadow-sm transition-[scale,background-color] duration-200 group-hover:bg-[var(--surface-3)] group-active:scale-95">
                        <Wallet className="h-[17px] w-[17px]" strokeWidth={1.75} />
                      </div>
                      <span className="w-full text-center text-[10px] sm:text-[11px] font-bold tracking-tight opacity-90 truncate leading-tight">
                        {tr("المحفظة")}
                      </span>
                    </button>
                  )}

                  {/* 5. New Chat */}
                  <button
                    onClick={() => {
                      startedBlankChatRef.current = true;
                      goToThread(undefined);
                      setLocalMessages([]);
                      setLiveQueueMetrics(null);
                      toast.info(tr("بدء محادثة جديدة"));
                    }}
                    className="group flex w-full max-w-[68px] min-w-0 flex-col items-center justify-end gap-1 text-[var(--ink)] cursor-pointer"
                  >
                    <div className="flex h-[40px] w-[40px] items-center justify-center rounded-full border border-[var(--clay-rim)] bg-[var(--page-2)] shadow-sm transition-[scale,background-color] duration-200 group-hover:bg-[var(--surface-3)] group-active:scale-95">
                      <MessageSquarePlus className="h-[17px] w-[17px]" strokeWidth={1.75} />
                    </div>
                    <span className="w-full text-center text-[10px] sm:text-[11px] font-bold tracking-tight opacity-90 truncate leading-tight">
                      {tr("جديد")}
                    </span>
                  </button>
                </m.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* 5. Drawers / Modals */}
      <AnimatePresence>
        {selectedNav && (
          <>
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={FADE}
              onClick={() => setSelectedNav(null)}
              className="absolute inset-0 z-40 bg-black/40"
            />
            <m.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={SHEET_SPRING}
              role="dialog"
              aria-modal="true"
              className="absolute bottom-0 left-0 right-0 z-50 flex h-[75vh] max-h-[600px] flex-col overflow-hidden rounded-t-[28px] bg-card shadow-2xl"
            >
              <div className="flex h-full flex-col overflow-hidden rounded-t-[28px] border-t border-[var(--line)] bg-[var(--surface)] p-6 pb-8">
                <div className="mx-auto mb-6 h-1.5 w-12 shrink-0 rounded-full bg-[var(--line-2)]" />

                <div className="flex-1 overflow-hidden">
                 <React.Suspense fallback={<SheetSkeleton />}>
                  {selectedNav === "المنتجات" && (
                    <LazyProductSheet
                      products={products}
                      favorites={user?.favorites ?? []}
                      purchased={purchased}
                      onSend={(product) => {
                        setSelectedNav(null);
                        const text = `أرغب بالاستفسار عن: ${String((product.titleEn || product.english_name || product.title) ?? "")}`;
                        if (isHumanChat) void handleSend(text);
                        else
                          pushLocal({
                            id: Date.now().toString(),
                            sender: "user",
                            text,
                            type: "product",
                            payload: {
                              name: String(
                                (product.titleEn || product.english_name || product.title) ?? "",
                              ),
                              id: product.id,
                              image: product.image,
                            },
                          });
                      }}
                    />
                  )}

                  {selectedNav === "الموقع" && (
                    <LazyLocationSheet
                      addresses={user?.addresses ?? []}
                      onSend={(location) => {
                        setSelectedNav(null);
                        const text = `عنوان التوصيل: ${location}`;
                        if (isHumanChat) void handleSend(text);
                        else
                          pushLocal({
                            id: Date.now().toString(),
                            sender: "user",
                            text,
                            type: "location",
                            payload: { name: location },
                          });
                      }}
                    />
                  )}

                  {selectedNav === "المحفظة" && (
                    <LazyWalletSheet
                      settings={storeQuery.data?.settings ?? {}}
                      onSend={(amount) => {
                        setSelectedNav(null);
                        if (!user) {
                          toast.error(tr("سجل الدخول لإرسال الطلب"));
                          return;
                        }
                        const request = `طلب تحويل رصيد بقيمة ${amount}`;
                        if (isAutomatedThread) {
                          void executeActualHumanSupport(request);
                        } else {
                          void sendMemberText(request);
                        }
                      }}
                    />
                  )}

                  {selectedNav === "الطلب" && (
                    <LazyOrderSheet
                      orders={orders}
                      onSend={(order) => {
                        setSelectedNav(null);
                        startedBlankChatRef.current = false;
                        goToThread(order.threadId);
                      }}
                    />
                  )}
                 </React.Suspense>
                </div>
              </div>
            </m.div>
          </>
        )}
      </AnimatePresence>

      {/* The earlier conversations, loaded at the first touch of the history button. */}
      <AnimatePresence>
        {showHistory && (
          <React.Suspense key="history" fallback={null}>
            <LazyHistoryDrawer
              threads={threads}
              threadId={threadId}
              isAdmin={isAdmin}
              onClose={() => setShowHistory(false)}
              onPick={(id) => {
                setShowHistory(false);
                startedBlankChatRef.current = false;
                goToThread(id);
              }}
            />
          </React.Suspense>
        )}
      </AnimatePresence>

      {/* «لدي مشكلة في التسليم»: what went wrong, in a sheet of the page's own. */}
      <AnimatePresence>
        {issueSheetOpen && (
          <React.Suspense key="issue" fallback={null}>
            <LazyDeliveryIssueSheet
              isRtl={isRtl}
              busy={isReportingDeliveryIssue}
              onCancel={() => setIssueSheetOpen(false)}
              onSubmit={(reason) => void submitDeliveryIssue(reason)}
            />
          </React.Suspense>
        )}
      </AnimatePresence>

      {/*
        Mounted from the first picture opened on (so its closing fade still
        plays), and loaded then: the viewer is a dialog library most visits
        never need.
      */}
      {viewerUsed && (
        <React.Suspense fallback={null}>
          <LazyImageViewer
            src={viewerSrc}
            onClose={() => setViewerSrc(null)}
            label={tr("صورة من المحادثة")}
            closeLabel={tr("إغلاق")}
          />
        </React.Suspense>
      )}

      {/* The order's invoice, loaded when it is first opened. */}
      <AnimatePresence>
        {selectedInvoiceOrder && (
          <React.Suspense key="invoice" fallback={null}>
            <LazyInvoiceModal
              order={selectedInvoiceOrder}
              onClose={() => setSelectedInvoiceOrder(null)}
              isRtl={isRtl}
              lang={lang}
            />
          </React.Suspense>
        )}
      </AnimatePresence>
    </div>
  );
}
