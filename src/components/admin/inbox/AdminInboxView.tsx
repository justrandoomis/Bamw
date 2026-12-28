import React, {
  useState,
  useEffect,
  useRef,
  useLayoutEffect,
  useMemo,
  useDeferredValue,
  useCallback,
} from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useChatRealtime } from "@/hooks/useChatRealtime";
import { useAuth } from "@/hooks/useAuth";
import { Thread, ChatMessage, ThreadMode } from "@/lib/types";
import { useAdminInboxLists } from "./useAdminInboxLists";

interface ThreadMessagesPage {
  messages: ChatMessage[];
  hasMore: boolean;
  nextCursor: string | null;
}
import { api } from "@/lib/api";
import {
  getThreadMessages,
  setThreadMode,
  setThreadStatus,
  markThreadAsRead,
  skipQueueThread,
  resumeQueueThread,
  sendQueueReminder,
} from "@/lib/support.functions";
import { CustomerList } from "./CustomerList";
import { ActiveConversation, ConversationErrorBoundary } from "./ActiveConversation";
import { ManualCompletionDialog } from "./ManualCompletionDialog";
import { ReviewApprovalPanel } from "./ReviewApprovalPanel";
import { AdminAvailabilityBar } from "./AdminAvailabilityBar";
import { InboxFilter } from "./types";
import {
  DEFAULT_FILTER,
  KNOWN_FILTERS,
  buildOrderLookup,
  countFilters,
  filterThreads,
  nextWaitingThreadId,
  stepThread,
  waitsForAdmin,
} from "./inboxModel";
import { useInboxAlerts } from "./useInboxAlerts";
import { usePeerTyping } from "@/components/chat/typingSignal";
import { useBackToClose } from "@/components/admin/kit";
import { useIsPhone, usePhoneFrame } from "./usePhoneFrame";
import { toast } from "sonner";
import { normalizeMessage, type NormalizedChatMessage } from "@/lib/message-normalizer";
import { ChatSearchSheet, type SearchTarget } from "./ChatSearchSheet";
import { OPEN_CHAT_SEARCH_EVENT, takeChatSearchRequest } from "./chatSearchModel";

const FILTER_KEY = "bn-admin-inbox-filter";

async function readInboxPage(threadId: string, signal: AbortSignal) {
  const res = (await getThreadMessages({
    data: { threadId, limit: 20 },
    signal,
  })) as ThreadMessagesPage;
  return {
    messages: res.messages.map((message) => normalizeMessage(message, threadId)),
    hasMore: res.hasMore,
    nextCursor: res.nextCursor,
  };
}

interface AdminInboxViewProps {
  initialThreadId?: string | null;
  onNavigateToOrder?: (orderId: string) => void;
}

export function AdminInboxView({ initialThreadId = null, onNavigateToOrder }: AdminInboxViewProps) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const viewerId = user?.isAdmin ? user.id : null;
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(initialThreadId);
  const [activeFilter, setActiveFilterState] = useState<InboxFilter>(DEFAULT_FILTER);
  /*
    The tab the admin left the inbox on is the tab it opens on next time —
    someone who works the order queue all day should not have to pick it again.
  */
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(FILTER_KEY) as InboxFilter | null;
      if (stored && KNOWN_FILTERS.includes(stored)) setActiveFilterState(stored);
    } catch {
      /* private mode */
    }
  }, []);
  const setActiveFilter = useCallback((filter: InboxFilter) => {
    setActiveFilterState(filter);
    try {
      window.localStorage.setItem(FILTER_KEY, filter);
    } catch {
      /* private mode */
    }
  }, []);
  /*
    The conversation being worked on stays in the list it was opened from,
    even after a reply takes it off «بانتظاري» — a row vanishing under the
    cursor made the list jump and j/k skip.
  */
  const [kept, setKept] = useState<{ filter: InboxFilter; id: string } | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const isPhone = useIsPhone();
  const isPhoneRef = useRef(isPhone);
  isPhoneRef.current = isPhone;
  const showShortcutsRef = useRef(showShortcuts);
  showShortcutsRef.current = showShortcuts;
  const selectedThreadRef = useRef<Thread | null>(null);
  const [manualCompletion, setManualCompletion] = useState<{
    orderId: string;
    code: string;
    pendingCount?: number;
    unmappedCount?: number;
  } | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const activeFilterRef = useRef(activeFilter);
  activeFilterRef.current = activeFilter;

  // State to hold active messages for selected thread
  const [liveMessages, setLiveMessages] = useState<ChatMessage[]>([]);
  /* With an expiry of its own: one lost "stopped typing" left it on for good. */
  const [isCustomerTyping, noteCustomerTyping] = usePeerTyping();
  const [isCustomerOnline, setIsCustomerOnline] = useState(false);
  const [customerLastReadAt, setCustomerLastReadAt] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  /*
    The search across every chat, and where a result leads.

    `focus` is a conversation opened from a search result: its messages load
    around the found one (`around`), the list scrolls to it and flashes it.
    The conversation may be long closed and outside the inbox's own list, so
    the thread itself comes back with those messages (`focusThread`).
    `hasNewer` says the loaded window stops before the conversation's end.
  */
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchSeed, setSearchSeed] = useState<string | undefined>(undefined);
  const [focus, setFocus] = useState<{
    threadId: string;
    messageId: string | null;
    nonce: number;
  } | null>(null);
  const [focusThread, setFocusThread] = useState<Thread | null>(null);
  const [hasNewer, setHasNewer] = useState(false);
  const focusHere = focus && focus.threadId === selectedThreadId ? focus : null;
  const focusKey = focusHere ? `${focusHere.messageId ?? ""}:${focusHere.nonce}` : null;
  const focusRef = useRef(focusHere);
  focusRef.current = focusHere;

  // The command palette's «بحث في كل المحادثات» lands here, before or after this mounts.
  useEffect(() => {
    const open = () => {
      if (takeChatSearchRequest()) {
        setSearchSeed(undefined);
        setSearchOpen(true);
      }
    };
    open();
    window.addEventListener(OPEN_CHAT_SEARCH_EVENT, open);
    return () => window.removeEventListener(OPEN_CHAT_SEARCH_EVENT, open);
  }, []);

  // Sync initialThreadId changes from parent or URL
  useEffect(() => {
    if (initialThreadId) {
      setSelectedThreadId(initialThreadId);
    }
  }, [initialThreadId]);

  const { threads = [], orders = [], isThreadsLoading } = useAdminInboxLists("inbox");

  const orderLookup = useMemo(() => buildOrderLookup(orders), [orders]);
  const deferredSearch = useDeferredValue(searchTerm);
  const keepId = kept && kept.filter === activeFilter ? kept.id : null;
  const visibleThreads = useMemo(
    () => filterThreads(threads, orderLookup, activeFilter, deferredSearch, keepId),
    [threads, orderLookup, activeFilter, deferredSearch, keepId],
  );
  const filterCounts = useMemo(() => countFilters(threads, orderLookup), [threads, orderLookup]);
  const nextWaitingId = useMemo(
    () => nextWaitingThreadId(threads, orderLookup, selectedThreadId),
    [threads, orderLookup, selectedThreadId],
  );
  const nextWaitingCount = useMemo(
    () => threads.filter((t) => t.id !== selectedThreadId && waitsForAdmin(t)).length,
    [threads, selectedThreadId],
  );
  const { fresh, soundOn, setSoundOn } = useInboxAlerts(
    threads,
    selectedThreadId,
    !isThreadsLoading,
  );

  // 3. Auto-select the first conversation of the open tab on desktop
  useEffect(() => {
    if (
      !selectedThreadId &&
      visibleThreads.length > 0 &&
      typeof window !== "undefined" &&
      window.innerWidth >= 768
    ) {
      setSelectedThreadId(visibleThreads[0]?.id ?? null);
    }
  }, [visibleThreads, selectedThreadId]);

  // 4. Clean conversation switch:
  // Reset message state, reset typing & presence, abort previous query
  const abortControllerRef = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    // Clear state on conversation change to prevent state bleed
    setLiveMessages([]);
    setIsLoadingOlder(false);
    setHasMore(false);
    setNextCursor(null);
    setHasNewer(false);
    noteCustomerTyping(false);
    setIsCustomerOnline(false);
    setCustomerLastReadAt(null);

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
    // A new search result in the same conversation reloads around the new message.
  }, [selectedThreadId, focusKey, viewerId, noteCustomerTyping]);

  // 5. Fetch initial messages strictly by selectedThreadId
  const { data: initialMessagesData, isLoading: isMessagesLoading } = useQuery({
    queryKey: ["thread-messages", selectedThreadId, focusKey, viewerId],
    queryFn: async ({ signal }) => {
      if (!selectedThreadId) return null;
      const opened = focusRef.current;
      if (opened) {
        /*
          From a search: the conversation route, which answers for any thread
          (closed, old, outside the inbox list) with the thread itself, and
          reads the messages around the one that was found.
        */
        try {
          const params = new URLSearchParams({ threadId: selectedThreadId, surface: "admin", pageOnly: "1" });
          if (opened.messageId) {
            params.set("around", opened.messageId);
            params.set("limit", "50");
          } else {
            params.set("limit", "20");
          }
          const res = await api.fetch<ThreadMessagesPage & { thread?: Thread }>(
            `/api/chat?${params.toString()}`,
            { signal },
          );
          if (signal.aborted) return null;
          if (res?.thread) setFocusThread(res.thread);
          return {
            messages: (res?.messages || []).map((m) => normalizeMessage(m, selectedThreadId)),
            hasMore: Boolean(res?.hasMore),
            nextCursor: res?.nextCursor || null,
            // The window may stop short of the end; the catch-up below finds out.
            around: Boolean(opened.messageId),
          };
        } catch (err) {
          console.error("Error opening a searched conversation:", err);
          return null;
        }
      }
      return readInboxPage(selectedThreadId, signal);
    },
    enabled: Boolean(selectedThreadId && viewerId),
    staleTime: 1_000,
    gcTime: focusKey ? 0 : 60_000,
  });

  // Restore the matching page before paint and revalidate in the background.
  // Incoming stream events or a pending send can race the page response.
  useLayoutEffect(() => {
    if (initialMessagesData && selectedThreadId) {
      setLiveMessages((current) => {
        const page = initialMessagesData.messages;
        if (!current.length) return page;
        const byId = new Set(page.map((message) => message.id));
        const pendingIds = new Set(page.map((m) => m.body?.clientMessageId).filter(Boolean));
        const preserved = current.filter((m) => !byId.has(m.id) && !pendingIds.has(m.id));
        if (!preserved.length) return page;
        return [...preserved, ...page].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
      setHasMore(initialMessagesData.hasMore);
      setNextCursor(initialMessagesData.nextCursor);
    }
  }, [initialMessagesData, selectedThreadId]);

  /* Opened around a search result: is there more after the window? Ask once. */
  const openedAround = Boolean(
    initialMessagesData && "around" in initialMessagesData && initialMessagesData.around,
  );

  const handleLoadOlder = async (container: HTMLDivElement | null) => {
    if (!selectedThreadId || !nextCursor || isLoadingOlder) return;
    setIsLoadingOlder(true);

    const prevScrollHeight = container ? container.scrollHeight : 0;
    const prevScrollTop = container ? container.scrollTop : 0;
    const signal = abortControllerRef.current?.signal;

    try {
      const res = (await getThreadMessages({
        data: { threadId: selectedThreadId, before: nextCursor, limit: 15 },
        signal,
      })) as ThreadMessagesPage;
      if (signal?.aborted) return;

      const normalized = (res?.messages || []).map((m) => normalizeMessage(m, selectedThreadId));

      setLiveMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...normalized.filter((m) => !seen.has(m.id)), ...prev];
      });
      setHasMore(res.hasMore);
      setNextCursor(res.nextCursor);

      requestAnimationFrame(() => {
        if (container && !signal?.aborted) {
          const newScrollHeight = container.scrollHeight;
          container.scrollTop = prevScrollTop + (newScrollHeight - prevScrollHeight);
        }
      });
    } catch (err) {
      console.error("Failed to load older messages", err);
    } finally {
      if (!signal?.aborted) setIsLoadingOlder(false);
    }
  };

  /*
    Catching up on what the stream missed.

    The messages were loaded once, and after that only the live stream added
    to them. A laptop lid closed over lunch, a phone that locked, a stream the
    network dropped for a minute — anything broadcast in that gap never
    appeared until the admin reloaded, and they answered a conversation
    missing its latest message. So on a reconnect, and when the window comes
    back into view, ask the server for what came after the last message held
    (`after`) and merge it in by id. A gap bigger than one page reloads the
    newest page instead.
  */
  const liveMessagesRef = useRef(liveMessages);
  liveMessagesRef.current = liveMessages;
  const selectedIdRef = useRef(selectedThreadId);
  selectedIdRef.current = selectedThreadId;
  const catchingUpRef = useRef(false);
  const catchUp = useCallback(async () => {
    const threadId = selectedThreadId;
    if (!threadId || catchingUpRef.current) return;
    const last = [...liveMessagesRef.current]
      .reverse()
      .find((m) => !(m as { pending?: boolean }).pending && m.createdAt && m.id);
    if (!last) return;
    catchingUpRef.current = true;
    try {
      const res = (await getThreadMessages({
        data: { threadId, after: `${last.createdAt},${last.id}`, limit: 50 },
      })) as ThreadMessagesPage;
      // The admin moved on to another conversation while this was in flight.
      if (selectedIdRef.current !== threadId) return;
      /*
        Opened around a search result, the window is in the middle of the
        conversation: reloading the newest page would throw the admin away
        from the message they searched for. Append what follows instead, and
        if there is still more, offer «آخر الرسائل».
      */
      const aroundResult = Boolean(focusRef.current);
      if (res?.hasMore && !aroundResult) {
        void queryClient.invalidateQueries({ queryKey: ["thread-messages", threadId] });
        return;
      }
      if (aroundResult) setHasNewer(Boolean(res?.hasMore));
      const fresh = (res?.messages || []).map((m) => normalizeMessage(m, threadId));
      if (!fresh.length) return;
      setLiveMessages((prev) => {
        const next = [...prev];
        for (const msg of fresh) {
          if (next.some((m) => m.id === msg.id)) continue;
          const clientId = (msg.body as { clientMessageId?: string } | undefined)?.clientMessageId;
          const tempIndex = clientId
            ? next.findIndex(
                (m) =>
                  m.id === clientId ||
                  (m.body as { clientMessageId?: string } | undefined)?.clientMessageId ===
                    clientId,
              )
            : -1;
          if (tempIndex !== -1) next[tempIndex] = msg;
          else next.push(msg);
        }
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
    } catch (err) {
      console.warn("[AdminInbox:catch_up_failed]", err);
    } finally {
      catchingUpRef.current = false;
    }
  }, [selectedThreadId, queryClient]);

  useEffect(() => {
    if (!openedAround || !liveMessages.length) return;
    void catchUp();
    // Once per window: liveMessages is read through the ref inside catchUp.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedAround, focusKey, liveMessages.length > 0]);

  const jumpToLatest = useCallback(() => {
    setFocus(null);
    setHasNewer(false);
  }, []);

  /*
    A search result: open its conversation at the message. On a phone the
    conversation takes the screen; the search sheet closes so «back» returns
    to the list, and the search is one tap away again.
  */
  const openSearchResult = useCallback(
    (target: SearchTarget) => {
      setSearchOpen(false);
      setFocus({ threadId: target.threadId, messageId: target.messageId, nonce: Date.now() });
      setSelectedThreadId(target.threadId);
      markReadMutation.mutate(target.threadId);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // A message and the thread update for that message are often delivered
  // together. Refresh the inbox once per burst instead of restarting it.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refreshInbox = () => {
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = undefined;
      void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
    }, 300);
  };
  useEffect(() => () => clearTimeout(refreshTimer.current), []);

  // 6. Realtime subscription strictly scoped to selectedThreadId
  const { isConnected: isStreamConnected } = useChatRealtime({
    threadId: selectedThreadId,
    surface: "admin",
    onMessageCreated: (rawMsg, clientMsgId) => {
      if (!selectedThreadId) return;
      const safeMsg = normalizeMessage(rawMsg, selectedThreadId);
      // Their message takes the dots' place in the same render.
      if (safeMsg.senderRole === "user") noteCustomerTyping(false);

      setLiveMessages((prev) => {
        const existsById = prev.some((m) => m.id === safeMsg.id);
        if (existsById) return prev;

        const existingTempIndex = clientMsgId ? prev.findIndex((m) => m.id === clientMsgId) : -1;

        if (existingTempIndex !== -1) {
          const copy = [...prev];
          copy[existingTempIndex] = safeMsg;
          return copy;
        }
        return [...prev, safeMsg];
      });
      refreshInbox();
    },
    onThreadUpdated: refreshInbox,
    onTypingUpdate: (typers) => {
      noteCustomerTyping(typers.some((t) => t.senderRole === "user"));
    },
    onPresenceUpdate: (participants) => {
      /*
        The customer, not anyone. This was `some(() => true)`, and the admin's
        own heartbeat is a participant — so every customer showed as online
        the moment the admin opened their conversation.
      */
      const customerId = selectedThreadRef.current?.userId;
      setIsCustomerOnline(Boolean(customerId) && participants.some((p) => p.userId === customerId));
    },
    onReadUpdate: (data) => {
      if (data.readerRole === "user") {
        setCustomerLastReadAt(data.lastReadAt);
      }
    },
  });

  // A stream that comes back after dropping has missed whatever was sent meanwhile.
  const wasConnectedRef = useRef(false);
  useEffect(() => {
    if (isStreamConnected && wasConnectedRef.current === false) {
      /*
        Every (re)connect, once there are messages to continue from — the
        first one too, which closes the gap between the page load and the
        stream opening. With nothing new it is one small indexed read.
      */
      if (liveMessagesRef.current.length) void catchUp();
    }
    wasConnectedRef.current = isStreamConnected;
  }, [isStreamConnected, catchUp]);
  useEffect(() => {
    wasConnectedRef.current = false;
  }, [selectedThreadId]);

  // And so has a window that was hidden: the stream may never have noticed.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void catchUp();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [catchUp]);

  // Heartbeat presence interval for admin
  useEffect(() => {
    if (!selectedThreadId) return;
    const presenceInterval = setInterval(() => {
      if (document.visibilityState === "visible") void api.sendPresence(selectedThreadId, "admin");
    }, 45_000);
    return () => clearInterval(presenceInterval);
  }, [selectedThreadId]);

  // 7. Mark thread as read when selected
  const markReadMutation = useMutation({
    mutationFn: (threadId: string) => markThreadAsRead({ data: { threadId } }),
    onSuccess: refreshInbox,
  });

  const openThread = useCallback(
    (threadId: string | null) => {
      // Picked from the list: the newest messages, not a search result's place.
      if (threadId && viewerId && threadId !== selectedIdRef.current) {
        void queryClient.prefetchQuery({
          queryKey: ["thread-messages", threadId, null, viewerId],
          queryFn: ({ signal }) => readInboxPage(threadId, signal),
          gcTime: 60_000,
          staleTime: 2_000,
        });
      }
      setFocus(null);
      setSelectedThreadId(threadId);
      if (threadId) {
        setKept({ filter: activeFilterRef.current, id: threadId });
        markReadMutation.mutate(threadId);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewerId, queryClient],
  );
  const handleSelectThread = openThread;

  // 8. Send message mutation with optimistic updates, server ACK, and error retry
  const sendMutation = useMutation({
    mutationFn: (data: {
      threadId: string;
      text?: string;
      kind?: string;
      body?: any;
      imageUrl?: string;
      audioUrl?: string;
      durationMs?: number;
      clientMessageId?: string;
    }) => {
      const clientMessageId =
        data.clientMessageId ||
        `admin-${data.threadId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const payload: any = {
        threadId: data.threadId,
        surface: "admin",
        clientMessageId,
      };
      if (data.text) payload.text = data.text;
      if (data.kind) payload.kind = data.kind;
      if (data.body) payload.body = data.body;
      if (data.imageUrl) {
        payload.body = { ...payload.body, imageUrl: data.imageUrl };
      }
      /* The server checks a voice note's URL against this conversation and builds its body. */
      if (data.audioUrl) {
        payload.audioUrl = data.audioUrl;
        if (data.durationMs) payload.durationMs = data.durationMs;
      }
      return api.sendMessage(payload);
    },
    onMutate: async (newMsgData) => {
      await queryClient.cancelQueries({ queryKey: ["thread-messages", selectedThreadId] });

      const tempId =
        newMsgData.clientMessageId ||
        `admin-${newMsgData.threadId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      newMsgData.clientMessageId = tempId;

      if (selectedThreadId) {
        const rawOptimistic: ChatMessage = {
          id: tempId,
          threadId: selectedThreadId,
          senderRole: "admin",
          senderName: "المشرف",
          kind: (newMsgData.kind as any) || (newMsgData.imageUrl ? "image" : "text"),
          body: {
            ...newMsgData.body,
            text: newMsgData.text,
            imageUrl: newMsgData.imageUrl,
            clientMessageId: tempId,
          },
          createdAt: new Date().toISOString(),
        };

        const optimisticMsg = {
          ...normalizeMessage(rawOptimistic, selectedThreadId),
          pending: true,
          isFailed: false,
          rawPayload: newMsgData,
        };

        // Update live messages or replace existing pending/failed message
        setLiveMessages((prev) => {
          const filtered = prev.filter(
            (m) => m.id !== tempId && (m.body as any)?.clientMessageId !== tempId,
          );
          return [...filtered, optimisticMsg];
        });
      }

      return { tempId };
    },
    onSuccess: (res, newMsgData, context) => {
      const confirmed = res?.message;
      const clientMessageId = res?.clientMessageId || context?.tempId || newMsgData.clientMessageId;

      if (confirmed) {
        const normalized = normalizeMessage(confirmed, selectedThreadId || confirmed.threadId);
        setLiveMessages((prev) =>
          prev.map((m) =>
            m.id === context?.tempId ||
            (m.body as any)?.clientMessageId === clientMessageId ||
            m.id === confirmed.id
              ? { ...normalized, pending: false, isFailed: false }
              : m,
          ),
        );

        /*
          Advance only when the *server* says the order is finished.

          This used to fire on any verification code, so an order with three
          games threw the admin out after the first one. It also guessed the
          "next" order from whatever `threads` happened to hold in memory rather
          than the real queue. The server now decides both — see
          `finalizeDeliveryIfComplete` — and reports the next order in queue
          order; the client just follows.
        */
        if (res?.orderFinished) {
          // The queue moved: everyone's position and the order list are stale.
          void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
          void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
          const nextThreadId = res.nextOrder?.threadId;
          if (nextThreadId) {
            setTimeout(() => {
              setSelectedThreadId(nextThreadId);
              toast.success(
                `اكتمل تسليم الطلب — بانتظار تأكيد العميل. تم الانتقال للطلب التالي ${
                  res.nextOrder?.code ? `#${res.nextOrder.code}` : ""
                } ⏭️`,
              );
            }, 350);
          } else {
            toast.success(
              "اكتمل تسليم الطلب — بانتظار تأكيد العميل. لا توجد طلبات أخرى في الطابور 🎉",
            );
          }
        }
      }
    },
    onError: (err: any, newMsgData, context) => {
      const tempId = context?.tempId || newMsgData.clientMessageId;
      console.error(
        `[AdminInbox:sendMessage_error] conversation_id=${newMsgData.threadId} client_message_id=${tempId} error=`,
        err,
      );

      const errorMessage =
        err?.message ||
        err?.details ||
        err?.sqlError ||
        "فشل إرسال الرسالة لقاعدة البيانات، يرجى إعادة المحاولة";

      // Mark the message as failed with retry info instead of discarding
      if (tempId) {
        setLiveMessages((prev) =>
          prev.map((m) =>
            m.id === tempId || (m.body as any)?.clientMessageId === tempId
              ? {
                  ...m,
                  pending: false,
                  isFailed: true,
                  errorReason: errorMessage,
                  rawPayload: newMsgData,
                }
              : m,
          ),
        );
      }

      toast.error(errorMessage);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
    },
  });

  const handleRetryMessage = (failedMsg: any) => {
    if (!selectedThreadId) return;
    const payload = failedMsg.rawPayload || {
      threadId: selectedThreadId,
      text: failedMsg.body?.text,
      kind: failedMsg.kind,
      body: failedMsg.body,
      imageUrl: failedMsg.body?.imageUrl,
      clientMessageId: failedMsg.body?.clientMessageId || failedMsg.id,
    };
    sendMutation.mutate(payload);
  };

  // 9. Mode mutation
  const modeMutation = useMutation({
    mutationFn: (data: { threadId: string; mode: string }) => setThreadMode({ data }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
    },
  });

  // 10. Status mutation with auto-advance
  const statusMutation = useMutation({
    mutationFn: (data: { threadId: string; status: "open" | "closed" }) =>
      setThreadStatus({ data }),
    onMutate: async (variables) => {
      // The button flips at once; the poll confirms it.
      await queryClient.cancelQueries({ queryKey: ["admin-threads"] });
      const previous = queryClient.getQueryData<Thread[]>(["admin-threads"]);
      queryClient.setQueryData<Thread[]>(["admin-threads"], (current) =>
        (current || []).map((t) =>
          t.id === variables.threadId
            ? {
                ...t,
                status: variables.status,
                ...(variables.status === "closed"
                  ? { mode: "RESOLVED" as ThreadMode, needsAdmin: false }
                  : {}),
              }
            : t,
        ),
      );
      return { previous };
    },
    onError: (error: unknown, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(["admin-threads"], context.previous);
      toast.error(error instanceof Error ? error.message : "تعذر تغيير حالة المحادثة");
    },
    onSuccess: (updatedThread, variables) => {
      queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
      if (variables.status === "closed") {
        /*
          On to whoever has waited longest — not the first open thread in
          whatever order the server happened to list them.
        */
        const next = nextWaitingThreadId(threads, orderLookup, variables.threadId);
        if (next) openThread(next);
        else if (isPhoneRef.current) setSelectedThreadId(null);
      }
    },
  });

  // 11. Skip Queue Mutation
  const skipQueueMutation = useMutation({
    mutationFn: (threadId: string) => skipQueueThread({ data: { threadId } }),
    onSuccess: (data, threadId) => {
      queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
      toast.success("تم تأجيل العميل ونقله لآخر الطابور");
      const nextActiveInQueue = threads.filter(
        (t) =>
          t.id !== threadId &&
          t.status === "open" &&
          t.mode !== "RESOLVED" &&
          t.queueStatus !== "snoozed",
      );
      const nextThread = nextActiveInQueue[0];
      if (nextThread) {
        openThread(nextThread.id);
      }
    },
  });

  // 12. Resume Queue Mutation
  const resumeQueueMutation = useMutation({
    mutationFn: (threadId: string) => resumeQueueThread({ data: { threadId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
      toast.success("تمت إعادة العميل إلى مقدمة الطابور");
    },
  });

  // 13. Send Reminder Mutation
  const reminderMutation = useMutation({
    mutationFn: ({ threadId, text }: { threadId: string; text?: string }) =>
      sendQueueReminder({ data: { threadId, text } }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
      const created = (res as { message?: ChatMessage } | undefined)?.message;
      if (created && selectedThreadId) {
        const normalized = normalizeMessage(created, selectedThreadId);
        setLiveMessages((prev) => [...prev, normalized]);
      }
      toast.success("تم إرسال تنبيه عدم الرد إلى العميل");
    },
  });

  /*
    Only the count, so the pill has a number before the panel is ever opened.
    It shares its cache key with the panel, so approving a card updates both.
  */
  const { data: reviewSubmissions } = useQuery({
    queryKey: ["admin-review-submissions"],
    queryFn: () => api.fetch<{ groups: unknown[]; count: number }>("/api/admin/review-submissions"),
    refetchInterval: 120_000,
    staleTime: 60_000,
  });

  const handleCompletionError = (error: unknown) => {
    // A customer can report a problem while the manual dialog is already open.
    if (error instanceof Error && "code" in error && error.code === "ORDER_HAS_OPEN_DELIVERY_ISSUE") {
      setManualCompletion(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
    }
    toast.error(error instanceof Error ? error.message : "تعذّر إكمال الطلب.");
  };

  const completeDigitalMutation = useMutation({
    mutationFn: ({ orderId, threadId }: { orderId: string; threadId?: string }) =>
      api.adminOrderAction({
        orderId,
        threadId,
        action: "complete_digital_and_next",
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      const nextThreadId =
        result.nextOrder?.threadId ||
        threads.find((thread) => thread.orderId === result.nextOrder?.orderId)?.id;
      if (nextThreadId) {
        openThread(nextThreadId);
        toast.success(
          `اكتمل الطلب وتم الانتقال للتالي ${result.nextOrder?.code ? `#${result.nextOrder.code}` : ""} ⏭️`,
        );
      } else {
        setSelectedThreadId(null);
        toast.success("اكتمل الطلب. لا توجد طلبات أخرى تحتاج تجهيزًا الآن 🎉");
      }
    },
    onError: handleCompletionError,
  });

  /*
    The manual door. Same landing as the strict one — invalidate, hop to the
    next order — but it is a different action on the server, it asks for the
    order code and a reason, and it never records an OTP as sent.
  */
  const completeDigitalManualMutation = useMutation({
    mutationFn: ({
      orderId,
      threadId,
      reason,
      confirmText,
    }: {
      orderId: string;
      threadId?: string;
      reason: string;
      confirmText: string;
    }) =>
      api.adminOrderAction({
        orderId,
        threadId,
        reason,
        confirmText,
        action: "complete_digital_manual",
      }),
    onSuccess: (result) => {
      setManualCompletion(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });

      // Say exactly what moved, so the admin can see the action matched what
      // the dialog promised.
      const forced = Array.isArray(result.forcedDeliveryItems)
        ? result.forcedDeliveryItems.length
        : 0;
      const archived = Array.isArray(result.archivedUnmappedItems)
        ? result.archivedUnmappedItems.length
        : 0;
      const detail = [forced ? `${forced} عنصر تسليم` : "", archived ? `${archived} سطر مؤرشف` : ""]
        .filter(Boolean)
        .join(" • ");

      const nextThreadId =
        result.nextOrder?.threadId ||
        threads.find((thread) => thread.orderId === result.nextOrder?.orderId)?.id;
      if (nextThreadId) {
        openThread(nextThreadId);
        toast.success(
          `تم الإكمال اليدوي${detail ? ` (${detail})` : ""} والانتقال للتالي ${
            result.nextOrder?.code ? `#${result.nextOrder.code}` : ""
          } ⏭️`,
        );
      } else {
        setSelectedThreadId(null);
        toast.success(
          `تم الإكمال اليدوي${detail ? ` (${detail})` : ""}. لا توجد طلبات أخرى تحتاج تجهيزًا الآن 🎉`,
        );
      }
    },
    onError: handleCompletionError,
  });

  const selectedThread =
    threads.find((t) => t.id === selectedThreadId) ||
    (focusThread && focusThread.id === selectedThreadId ? focusThread : null);
  selectedThreadRef.current = selectedThread;

  /*
    Keyboard, on a desktop. Ctrl+K used to focus the inbox search — and the
    admin shell opens its command palette on the same keys, so both fired.
    Search is «/» now; nothing here takes a modifier.

      J / K   next / previous conversation in the list (↑ ↓ on a focused row)
      N       the conversation that has waited longest
      R       reply (focus the box)          /   search
      Esc     leave the box; on a phone, back to the list
      ?       this list
  */
  const visibleRef = useRef(visibleThreads);
  visibleRef.current = visibleThreads;
  const nextWaitingRef = useRef(nextWaitingId);
  nextWaitingRef.current = nextWaitingId;
  const selectedRef = useRef(selectedThreadId);
  selectedRef.current = selectedThreadId;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        if (typing) {
          target?.blur();
          return;
        }
        if (showShortcutsRef.current) setShowShortcuts(false);
        else if (isPhoneRef.current && selectedRef.current) setSelectedThreadId(null);
        return;
      }
      if (typing) return;

      const onRow = Boolean(target?.closest?.("[data-thread-id]"));
      const step = (dir: 1 | -1) => {
        const id = stepThread(visibleRef.current, selectedRef.current, dir);
        if (id && id !== selectedRef.current) openThread(id);
        if (id && onRow) {
          requestAnimationFrame(() =>
            document.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(id)}"]`)?.focus(),
          );
        }
      };

      switch (e.key) {
        case "j":
        case "J":
          e.preventDefault();
          step(1);
          break;
        case "k":
        case "K":
          e.preventDefault();
          step(-1);
          break;
        case "ArrowDown":
          if (onRow) {
            e.preventDefault();
            step(1);
          }
          break;
        case "ArrowUp":
          if (onRow) {
            e.preventDefault();
            step(-1);
          }
          break;
        case "n":
        case "N":
          if (nextWaitingRef.current) {
            e.preventDefault();
            openThread(nextWaitingRef.current);
          }
          break;
        case "r":
        case "R":
          e.preventDefault();
          document
            .querySelector<HTMLTextAreaElement>('textarea[aria-label="الرد على العميل"]')
            ?.focus();
          break;
        case "/":
          e.preventDefault();
          document.getElementById("inbox-search-input")?.focus();
          break;
        case "?":
          e.preventDefault();
          setShowShortcuts((open) => !open);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openThread]);

  /*
    On a phone an open conversation is the whole screen. The attribute lets
    the admin shell hide its own bars while it is.
  */
  const conversationOnPhone =
    isPhone && Boolean(selectedThreadId) && activeFilter !== "pending_reviews";
  const phoneFrame = usePhoneFrame(conversationOnPhone);
  /* The phone's back gesture returns to the list instead of leaving the admin. */
  useBackToClose(conversationOnPhone, () => setSelectedThreadId(null));
  useEffect(() => {
    const root = document.documentElement;
    if (conversationOnPhone) root.dataset.adminChatOpen = "1";
    else delete root.dataset.adminChatOpen;
    return () => {
      delete root.dataset.adminChatOpen;
    };
  }, [conversationOnPhone]);

  return (
    <ConversationErrorBoundary>
      <div
        className="w-full h-full flex flex-col overflow-hidden bg-card"
        style={{ direction: "rtl" }}
      >
        {/*
          The availability bar belongs to the INBOX, not to a conversation.

          On a phone the customer list and the conversation share the screen —
          one hides while the other shows — but this bar sat above both, so
          opening a customer put a working-hours scheduler on top of the
          conversation and pushed the messages down. The owner asked for it out
          of the conversation, and out is where it now is: still the first thing
          on the inbox screen, gone the moment a customer is open, and unchanged
          on desktop where the two columns are side by side and it heads both.
        */}
        <div className={selectedThreadId ? "hidden md:block" : "block"}>
          <AdminAvailabilityBar />
        </div>

        <div
          className="w-full flex-1 flex flex-col md:flex-row overflow-hidden"
          style={{ direction: "ltr" }}
        >
          {/* Column 1: Customer List Sidebar (Left on Desktop: 340-380px) */}
          <div
            className={`w-full md:w-[340px] xl:w-[380px] h-full shrink-0 border-r border-border bg-card flex flex-col ${
              selectedThreadId ? "hidden md:flex" : "flex"
            }`}
            style={{ direction: "rtl" }}
          >
            <CustomerList
              threads={visibleThreads}
              counts={filterCounts}
              orderLookup={orderLookup}
              selectedThreadId={selectedThreadId}
              onSelectThread={handleSelectThread}
              activeFilter={activeFilter}
              onChangeFilter={setActiveFilter}
              searchTerm={searchTerm}
              onChangeSearchTerm={setSearchTerm}
              isLoading={isThreadsLoading}
              pendingReviewCount={reviewSubmissions?.count ?? 0}
              fresh={fresh}
              soundOn={soundOn}
              onToggleSound={() => setSoundOn(!soundOn)}
              onShowShortcuts={() => setShowShortcuts((open) => !open)}
              onOpenGlobalSearch={(seed) => {
                setSearchSeed(seed);
                setSearchOpen(true);
              }}
            />
          </div>

          {/* Column 2: Active Conversation Main Area (Center/Right on Desktop: 1fr) */}
          <div
            className={`min-w-0 flex-col bg-card ${
              conversationOnPhone
                ? "fixed inset-x-0 top-0 z-40 flex"
                : `h-full flex-1 ${
                    !selectedThreadId && activeFilter !== "pending_reviews"
                      ? "hidden md:flex"
                      : "flex"
                  }`
            }`}
            style={{ direction: "rtl", ...phoneFrame }}
          >
            {activeFilter === "pending_reviews" ? (
              /*
                A submission is not a conversation, so it gets the panel rather
                than a thread that does not exist.
              */
              <ReviewApprovalPanel />
            ) : (
              <ActiveConversation
                thread={selectedThread}
                messages={liveMessages}
                orders={orders}
                isLoadingMessages={isMessagesLoading && liveMessages.length === 0}
                isCustomerOnline={isCustomerOnline}
                isCustomerTyping={isCustomerTyping}
                customerLastReadAt={customerLastReadAt}
                hasMore={hasMore}
                isLoadingOlder={isLoadingOlder}
                onLoadOlder={handleLoadOlder}
                onBackToList={() => setSelectedThreadId(null)}
                focusMessageId={focusHere?.messageId ?? null}
                focusNonce={focusHere?.nonce ?? 0}
                hasNewer={Boolean(focusHere) && hasNewer}
                onJumpToLatest={jumpToLatest}
                onNavigateToOrder={onNavigateToOrder}
                onRetryMessage={handleRetryMessage}
                onSendMessage={(payload) => {
                  if (selectedThreadId) {
                    sendMutation.mutate({
                      threadId: selectedThreadId,
                      clientMessageId:
                        (payload as any).clientMessageId ||
                        `admin-msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                      ...payload,
                    });
                  }
                }}
                onSetThreadMode={(mode) => {
                  if (selectedThreadId) {
                    modeMutation.mutate({ threadId: selectedThreadId, mode });
                  }
                }}
                onSetThreadStatus={(status) => {
                  if (selectedThreadId) {
                    statusMutation.mutate({ threadId: selectedThreadId, status });
                  }
                }}
                onSkipQueue={() => {
                  if (selectedThreadId) {
                    skipQueueMutation.mutate(selectedThreadId);
                  }
                }}
                onResumeQueue={() => {
                  if (selectedThreadId) {
                    resumeQueueMutation.mutate(selectedThreadId);
                  }
                }}
                onSendQueueReminder={(text) => {
                  if (selectedThreadId) {
                    reminderMutation.mutate({ threadId: selectedThreadId, text });
                  }
                }}
                onCompleteOrder={(orderId) =>
                  completeDigitalMutation.mutate({
                    orderId,
                    threadId: selectedThreadId || undefined,
                  })
                }
                isCompletingOrder={completeDigitalMutation.isPending}
                onCompleteOrderManually={(order) =>
                  setManualCompletion({
                    orderId: order.orderId,
                    code: order.code,
                    ...(typeof order.pendingCount === "number"
                      ? { pendingCount: order.pendingCount }
                      : {}),
                    ...(typeof order.unmappedCount === "number"
                      ? { unmappedCount: order.unmappedCount }
                      : {}),
                  })
                }
                onDeliveryFinished={({ nextOrder }) => {
                  void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
                  void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
                  void queryClient.invalidateQueries({ queryKey: ["orders"] });
                  if (nextOrder?.threadId) {
                    setSelectedThreadId(nextOrder.threadId);
                    toast.success(
                      `تم الانتقال إلى الطلب التالي ${nextOrder.code ? `#${nextOrder.code}` : ""} ⏭️`,
                    );
                  } else {
                    setSelectedThreadId(null);
                    toast.success("لا توجد طلبات أخرى تحتاج تجهيزًا الآن 🎉");
                  }
                }}
                isSending={sendMutation.isPending}
                nextWaitingCount={nextWaitingCount}
                onNextWaiting={() => {
                  if (nextWaitingId) openThread(nextWaitingId);
                }}
              />
            )}
          </div>
        </div>
      </div>

      {showShortcuts && (
        <div
          className="fixed bottom-4 left-4 z-50 hidden w-72 rounded-xl border border-border bg-card p-4 text-xs text-foreground shadow-lg md:block"
          dir="rtl"
          role="note"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="font-bold">اختصارات صندوق المحادثات</span>
            <button
              type="button"
              onClick={() => setShowShortcuts(false)}
              className="rounded px-1.5 text-muted-foreground hover:text-foreground"
              aria-label="إغلاق"
            >
              ✕
            </button>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
            {[
              ["J / K", "المحادثة التالية / السابقة"],
              ["N", "من ينتظر أطول وقت"],
              ["R", "كتابة رد"],
              ["Enter", "إرسال (Shift+Enter سطر جديد)"],
              ["/", "في مربع الرد: الردود الجاهزة — خارجه: البحث"],
              ["Esc", "الخروج من مربع الرد"],
              ["?", "إظهار / إخفاء هذه القائمة"],
            ].map(([key, label]) => (
              <React.Fragment key={key}>
                <dt>
                  <kbd className="rounded border border-border px-1.5 font-mono text-[11px]">
                    {key}
                  </kbd>
                </dt>
                <dd className="text-muted-foreground">{label}</dd>
              </React.Fragment>
            ))}
          </dl>
        </div>
      )}

      <ChatSearchSheet
        open={searchOpen}
        onOpenChange={setSearchOpen}
        seed={searchSeed}
        onOpenResult={openSearchResult}
      />

      <ManualCompletionDialog
        isOpen={Boolean(manualCompletion)}
        onClose={() => setManualCompletion(null)}
        orderCode={manualCompletion?.code || ""}
        isBusy={completeDigitalManualMutation.isPending}
        {...(typeof manualCompletion?.pendingCount === "number"
          ? { pendingCount: manualCompletion.pendingCount }
          : {})}
        {...(typeof manualCompletion?.unmappedCount === "number"
          ? { unmappedCount: manualCompletion.unmappedCount }
          : {})}
        onConfirm={({ reason, confirmText }) => {
          if (!manualCompletion) return;
          completeDigitalManualMutation.mutate({
            orderId: manualCompletion.orderId,
            threadId: selectedThreadId || undefined,
            reason,
            confirmText,
          });
        }}
      />
    </ConversationErrorBoundary>
  );
}

export default AdminInboxView;
