import { useEffect, useRef, useState, useCallback } from "react";
import type { ChatMessage, Thread } from "../lib/types";

interface ChatRealtimeOptions {
  threadId: string | null;
  surface: "user" | "admin";
  onMessageCreated: (message: ChatMessage, clientMessageId?: string) => void;
  onThreadUpdated?: (thread: Thread) => void;
  onTypingUpdate?: (typers: Array<{ userId: string; senderRole: string }>) => void;
  onPresenceUpdate?: (participants: Array<{ userId: string; lastSeen: number }>) => void;
  onReadUpdate?: (readInfo: {
    threadId: string;
    readerRole: "user" | "admin";
    readerUserId: string;
    lastReadAt: string;
  }) => void;
  onQueueUpdated?: (metrics: any) => void;
  /**
   * The stream came back after dropping.
   *
   * Nothing is replayed: whatever was sent while it was down is not coming
   * down the new connection, so the caller re-reads the newest page.
   */
  onReconnected?: () => void;
}

/** Three missed heartbeats (25 s apart): the stream is dead even if it looks open. */
export const SILENT_STREAM_MS = 75_000;

export function useChatRealtime({
  threadId,
  surface,
  onMessageCreated,
  onThreadUpdated,
  onTypingUpdate,
  onPresenceUpdate,
  onReadUpdate,
  onQueueUpdated,
  onReconnected,
}: ChatRealtimeOptions) {
  const [isConnected, setIsConnected] = useState(false);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const esRef = useRef<EventSource | null>(null);

  // Store latest callbacks in refs so we don't recreate EventSource when callbacks change
  const callbacksRef = useRef({
    onMessageCreated,
    onThreadUpdated,
    onTypingUpdate,
    onPresenceUpdate,
    onReadUpdate,
    onQueueUpdated,
    onReconnected,
  });

  useEffect(() => {
    callbacksRef.current = {
      onMessageCreated,
      onThreadUpdated,
      onTypingUpdate,
      onPresenceUpdate,
      onReadUpdate,
      onQueueUpdated,
      onReconnected,
    };
  });

  useEffect(() => {
    if (!threadId) {
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      setIsConnected(false);
      return;
    }

    let isDisposed = false;
    /* Opened at least once for this thread, so the next open is a reconnection. */
    let hasOpened = false;
    /* When the last heartbeat came; 0 until the server has sent one. */
    let lastPingAt = 0;

    const connect = () => {
      if (isDisposed || !threadId) return;

      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }

      const sseUrl = `/api/chat?threadId=${encodeURIComponent(threadId)}&stream=1&surface=${surface}`;
      const es = new EventSource(sseUrl);
      esRef.current = es;

      es.onopen = () => {
        if (isDisposed) {
          es.close();
          return;
        }
        setIsConnected(true);
        if (reconnectTimeoutRef.current) {
          clearTimeout(reconnectTimeoutRef.current);
          reconnectTimeoutRef.current = null;
        }
        if (hasOpened) callbacksRef.current.onReconnected?.();
        hasOpened = true;
      };

      es.onerror = (e) => {
        if (isDisposed) return;
        setIsConnected(false);
        es.close();
        if (esRef.current === es) {
          esRef.current = null;
        }

        if (!reconnectTimeoutRef.current) {
          reconnectTimeoutRef.current = window.setTimeout(() => {
            reconnectTimeoutRef.current = null;
            if (!isDisposed) {
              connect();
            }
          }, 3000);
        }
      };

      /*
        The server's heartbeat, every 25 s. Its only use is noticing a stream
        that looks open and has gone quiet — a phone that slept, a proxy that
        dropped the connection without closing it. Only a stream that has sent
        a ping is watched, so a server without them is never cut off.
      */
      es.addEventListener("ping", () => {
        if (isDisposed) return;
        lastPingAt = Date.now();
      });

      es.addEventListener("message.created", (event: MessageEvent) => {
        if (isDisposed) return;
        try {
          const data = JSON.parse(event.data);
          const msg = data.payload?.message;
          // STRICT ISOLATION: verify message belongs to THIS active thread
          if (msg && (!msg.threadId || msg.threadId === threadId)) {
            callbacksRef.current.onMessageCreated(msg, data.payload?.clientMessageId);
          }
        } catch (err) {
          console.error("Failed to parse message.created event", err);
        }
      });

      es.addEventListener("thread.updated", (event: MessageEvent) => {
        if (isDisposed) return;
        try {
          const data = JSON.parse(event.data);
          // The slim member-safe thread, or the flat fields older servers send.
          const thr = data.payload?.thread ?? (data.payload?.id ? data.payload : null);
          if (thr && (!thr.id || thr.id === threadId)) {
            callbacksRef.current.onThreadUpdated?.(thr);
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });

      es.addEventListener("typing.update", (event: MessageEvent) => {
        if (isDisposed) return;
        try {
          const data = JSON.parse(event.data);
          if (
            data.payload?.typers &&
            (!data.payload?.threadId || data.payload.threadId === threadId)
          ) {
            callbacksRef.current.onTypingUpdate?.(data.payload.typers);
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });

      es.addEventListener("presence.update", (event: MessageEvent) => {
        if (isDisposed) return;
        try {
          const data = JSON.parse(event.data);
          if (
            data.payload?.participants &&
            (!data.payload?.threadId || data.payload.threadId === threadId)
          ) {
            callbacksRef.current.onPresenceUpdate?.(data.payload.participants);
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });

      es.addEventListener("read.update", (event: MessageEvent) => {
        if (isDisposed) return;
        try {
          const data = JSON.parse(event.data);
          if (data.payload && (!data.payload.threadId || data.payload.threadId === threadId)) {
            callbacksRef.current.onReadUpdate?.(data.payload);
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });

      es.addEventListener("queue.updated", (event: MessageEvent) => {
        if (isDisposed) return;
        try {
          const data = JSON.parse(event.data);
          if (data.payload?.queueMetrics) {
            callbacksRef.current.onQueueUpdated?.(data.payload.queueMetrics);
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });
    };

    connect();

    const watchdog = window.setInterval(() => {
      if (isDisposed || lastPingAt === 0) return;
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastPingAt < SILENT_STREAM_MS) return;
      const es = esRef.current;
      if (!es) return;
      lastPingAt = 0;
      es.onerror?.(new Event("error"));
    }, 15_000);

    /*
      Back on the tab: reconnect now rather than at the end of the retry timer.

      A phone that locks drops the stream — iOS closes it without always
      firing `error` — and the member who unlocks to read the reply should
      not wait on a timer, or on a connection that is already dead.
    */
    const reconnectIfDead = () => {
      if (isDisposed || document.visibilityState !== "visible") return;
      const es = esRef.current;
      if (es && es.readyState !== EventSource.CLOSED) return;
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      setIsConnected(false);
      connect();
    };
    document.addEventListener("visibilitychange", reconnectIfDead);
    window.addEventListener("pageshow", reconnectIfDead);
    window.addEventListener("online", reconnectIfDead);

    return () => {
      isDisposed = true;
      window.clearInterval(watchdog);
      document.removeEventListener("visibilitychange", reconnectIfDead);
      window.removeEventListener("pageshow", reconnectIfDead);
      window.removeEventListener("online", reconnectIfDead);
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      setIsConnected(false);
    };
  }, [threadId, surface]);

  return { isConnected };
}
