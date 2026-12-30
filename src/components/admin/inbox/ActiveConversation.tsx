import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  forwardRef,
  memo,
  Component,
  type ErrorInfo,
  type ReactNode,
} from "react";
import {
  Send,
  Paperclip,
  Key,
  Clock,
  CheckCircle2,
  AlertCircle,
  User,
  ShoppingBag,
  RefreshCw,
  ArrowRight,
  ArrowDown,
  Sparkles,
  ExternalLink,
  Bot,
  Headphones,
  ShieldCheck,
  Mic,
  Trash2,
  MoreVertical,
  Copy,
  Check,
  SkipForward,
  RotateCcw,
  Zap,
} from "lucide-react";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { prepareServableImage } from "@/lib/imageForUpload";
import { formatVoiceDuration, microphoneErrorText, voiceFile } from "@/lib/voiceNotes";
import { uploadFileWithProgress } from "@/lib/api";
import { Thread, ChatMessage, ThreadMode, Order } from "@/lib/types";
import { isFullyDigitalOrder } from "@/lib/delivery-kinds";
import { api, type AdminReplySuggestion } from "@/lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { prefersReducedMotion } from "@/components/chat/chatMotion";
import { TypingIndicator } from "@/components/chat/TypingIndicator";
import { createTypingBeacon } from "@/components/chat/typingSignal";
import { MessageCard } from "./MessageCard";
import { ReviewApprovalPanel } from "./ReviewApprovalPanel";
import { AccountToolsModal } from "./AccountToolsModal";
import { ChatWalletCredit } from "../WalletAdjustment";
import { QuickRepliesModal } from "./QuickRepliesModal";
import { DEFAULT_QUICK_REPLIES } from "./QuickRepliesData";
import { SendGuideButton } from "./SendGuideButton";
import { CustomerDetailsDrawer } from "./CustomerDetailsDrawer";
import { OrderPreviewDrawer } from "./OrderPreviewDrawer";
import { ResolveDeliveryIssueButton } from "./ResolveDeliveryIssueButton";
import { orderStatus } from "../kit/tones";
import type { ManualCompletionRequest, QuickReply } from "./types";
import { fillReplyTemplate, formatWait, waitLevel, waitingSince } from "./inboxModel";
import { foldArabic } from "../shell/adminNav";
import { toast } from "sonner";
import {
  normalizeMessage,
  logMessageDiagnosticError,
  type NormalizedChatMessage,
} from "@/lib/message-normalizer";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ConversationErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    logMessageDiagnosticError(error, {
      source: "ConversationErrorBoundary.componentDidCatch",
    });
  }

  override render() {
    if (this.state.hasError) {
      return (
        this.props.fallback || (
          <div
            className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-card"
            dir="rtl"
          >
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-3">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h3 className="text-sm font-bold text-foreground mb-1">
              تعذر عرض هذه المحادثة بالكامل
            </h3>
            <p className="text-xs text-muted-foreground max-w-sm mb-4">
              حدث خطأ غير متوقع أثناء معالجة بيانات المحادثة. يمكنك إعادة المحاولة الآن.
            </p>
            <button
              onClick={() => this.setState({ hasError: false, error: null })}
              className="px-4 py-2 bg-foreground text-background rounded-xl text-xs font-bold hover:opacity-90 transition-opacity flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        )
      );
    }
    return this.props.children;
  }
}

type SendPayload = {
  text?: string;
  kind?: string;
  body?: any;
  imageUrl?: string;
  audioUrl?: string;
  durationMs?: number;
};

interface ActiveConversationProps {
  thread: Thread | null;
  messages: ChatMessage[];
  orders?: Order[];
  isLoadingMessages?: boolean;
  isCustomerOnline?: boolean;
  isCustomerTyping?: boolean;
  customerLastReadAt?: string | null;
  hasMore?: boolean;
  isLoadingOlder?: boolean;
  onLoadOlder?: (container: HTMLDivElement | null) => void;
  onBackToList?: () => void;
  /** Opened from the search: scroll to this message and flash it (again for each new nonce). */
  focusMessageId?: string | null;
  focusNonce?: number;
  /** The loaded messages stop before the conversation's newest one. */
  hasNewer?: boolean;
  onJumpToLatest?: () => void;
  onNavigateToOrder?: (orderId: string) => void;
  onSendMessage: (payload: SendPayload) => void;
  onSetThreadMode: (mode: ThreadMode) => void;
  onSetThreadStatus: (status: "open" | "closed") => void;
  onToggleAiPause?: (paused: boolean) => void;
  onSkipQueue?: () => void;
  onResumeQueue?: () => void;
  onSendQueueReminder?: (text?: string) => void;
  onRetryMessage?: (message: any) => void;
  onCompleteOrder?: (orderId: string) => Promise<unknown> | void;
  /*
    The manual door, deliberately separate from `onCompleteOrder`. It carries
    the order code because the confirmation asks the admin to type it, and the
    counts when the caller knows them, so the dialog can say what it will do.
  */
  onCompleteOrderManually?: (order: ManualCompletionRequest) => void;
  isCompletingOrder?: boolean;
  onDeliveryFinished?: (payload: {
    nextOrder?: { orderId: string; threadId?: string; code?: string; userName?: string };
  }) => void;
  isSending?: boolean;
  /** Other conversations waiting for the shop, and the way to the longest-waiting one. */
  nextWaitingCount?: number;
  onNextWaiting?: () => void;
}

/** Calls the latest version of a callback through a reference that never changes. */
function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}

export function ActiveConversation({
  thread,
  messages = [],
  orders = [],
  isLoadingMessages = false,
  isCustomerOnline = false,
  isCustomerTyping = false,
  customerLastReadAt = null,
  hasMore = false,
  isLoadingOlder = false,
  onLoadOlder,
  onBackToList,
  focusMessageId = null,
  focusNonce = 0,
  hasNewer = false,
  onJumpToLatest,
  onNavigateToOrder,
  onSendMessage,
  onSetThreadMode,
  onSetThreadStatus,
  onToggleAiPause,
  onSkipQueue,
  onResumeQueue,
  onSendQueueReminder,
  onRetryMessage,
  onCompleteOrder,
  onCompleteOrderManually,
  isCompletingOrder = false,
  onDeliveryFinished,
  isSending = false,
  nextWaitingCount = 0,
  onNextWaiting,
}: ActiveConversationProps) {
  /*
    How many messages the member has sent in this thread.

    A count, not a timestamp: it changes exactly once per message, it cannot
    go backwards, and it is derived from the messages the socket already
    delivers rather than from a second subscription.
  */
  const customerMessageCount = useMemo(
    () => messages.filter((message) => message.senderRole === "user").length,
    [messages],
  );

  const [isAccountToolsOpen, setIsAccountToolsOpen] = useState(false);
  const [accountToolsDefaultTab, setAccountToolsDefaultTab] = useState<
    "credentials" | "otp" | "instructions"
  >("credentials");
  const [isQuickRepliesOpen, setIsQuickRepliesOpen] = useState(false);
  const [isCustomerDrawerOpen, setIsCustomerDrawerOpen] = useState(false);
  const [isOrderDrawerOpen, setIsOrderDrawerOpen] = useState(false);
  const [isModeDropdownOpen, setIsModeDropdownOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const queryClient = useQueryClient();
  const composerRef = useRef<ComposerHandle | null>(null);

  const [smartSuggestions, setSmartSuggestions] = useState<AdminReplySuggestion[]>([]);

  // Strict Separation: classify conversation type
  const isOrderConversation = Boolean(thread?.orderId || thread?.chatType === "ORDER_SUPPORT");
  const isAiSupport = Boolean(
    thread?.chatType === "AUTOMATED_SUPPORT" || thread?.mode === "AI_ACTIVE",
  );

  // Only link orders when conversation is specifically an order conversation
  const linkedOrder = useMemo(() => {
    if (!isOrderConversation || !thread?.orderId) return null;
    return orders.find((o) => o && (o.id === thread.orderId || o.code === thread.orderId)) || null;
  }, [isOrderConversation, thread?.orderId, orders]);
  const isDigitalLinkedOrder = Boolean(linkedOrder && isFullyDigitalOrder(linkedOrder.items));

  /*
    Normalised once per message object, not once per render.

    Every keystroke in the composer used to re-normalise and re-render every
    message on screen. The raw objects keep their identity across appends, so
    a WeakMap hands MessageCard the same props and it skips the work.
  */
  const normalizedCache = useRef(new WeakMap<object, NormalizedChatMessage>());
  const displayedMessages = useMemo(() => {
    const seenIds = new Set<string>();
    const seenOtpKeys = new Set<string>();
    const filtered: NormalizedChatMessage[] = [];

    for (const rawMsg of messages) {
      if (!rawMsg) continue;
      let msg = normalizedCache.current.get(rawMsg);
      if (!msg) {
        msg = normalizeMessage(rawMsg, thread?.id);
        // Keep the optimistic flags the normaliser does not know about.
        const extra = rawMsg as ChatMessage & {
          pending?: boolean;
          isFailed?: boolean;
          errorReason?: string;
          rawPayload?: unknown;
        };
        if (extra.pending !== undefined || extra.isFailed !== undefined) {
          msg = {
            ...msg,
            pending: extra.pending,
            isFailed: extra.isFailed,
            errorReason: extra.errorReason,
            rawPayload: extra.rawPayload,
          } as NormalizedChatMessage;
        }
        normalizedCache.current.set(rawMsg, msg);
      }
      if (!msg || !msg.id) continue;
      if (seenIds.has(msg.id)) continue;

      const clientMsgId = msg.body?.clientMessageId;
      if (clientMsgId && seenIds.has(clientMsgId)) continue;

      const kind = msg.kind;
      const body = msg.body || {};

      if ((kind as string) === "item_verification_code" || (kind as string) === "otp") {
        const itemId = String(body.itemId ?? "");
        const code = String(body.code ?? body.verificationCode ?? "");
        const otpKey = `${itemId}:${code}`;
        if (code && seenOtpKeys.has(otpKey)) {
          continue;
        }
        if (code) {
          seenOtpKeys.add(otpKey);
        }
      }

      seenIds.add(msg.id);
      if (clientMsgId) seenIds.add(clientMsgId);
      filtered.push(msg);
    }
    return filtered;
  }, [messages, thread?.id]);

  // Suggestions fetching
  const threadId = thread?.id ?? null;
  let lastCustomerMessageId = "";
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.senderRole === "user") {
      lastCustomerMessageId = messages[i]?.id ?? "";
      break;
    }
  }

  useEffect(() => {
    if (!threadId) {
      setSmartSuggestions([]);
      return;
    }
    const controller = new AbortController();
    let active = true;
    api
      .replySuggestions(threadId, controller.signal)
      .then((result) => {
        if (!active) return;
        setSmartSuggestions(Array.isArray(result?.suggestions) ? result.suggestions : []);
      })
      .catch(() => {
        if (active) setSmartSuggestions([]);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [threadId, lastCustomerMessageId]);

  // Menus and sheets belong to one conversation.
  useEffect(() => {
    setIsModeDropdownOpen(false);
    setIsCustomerDrawerOpen(false);
    setIsOrderDrawerOpen(false);
    setCodeCopied(false);
  }, [threadId]);

  /*
    Filed under this conversation, so its member can open it.

    This posted to /api/upload with no folder and no conversation, which put
    the picture in the admin's own folder — and the file route answers a
    member asking for someone else's folder with a 404. The message arrived;
    the picture never did. It is also prepared the way the member's own photos
    are, so an iPhone HEIC or a 12 MB photo is not refused on the way.
  */
  const [isUploading, setIsUploading] = useState(false);
  const handleFileUpload = useStableCallback(async (raw: File) => {
    if (!raw || !threadId) return;
    setIsUploading(true);
    try {
      const { file, servable } = await prepareServableImage(raw);
      if (!servable) throw new Error("تعذر تحويل هذه الصورة. أرسلها بصيغة JPG أو PNG.");
      const { url } = await uploadFileWithProgress(file, "chat", undefined, { threadId });
      onSendMessage({
        imageUrl: url,
        kind: (file.type || "").startsWith("video/") ? "video" : "image",
        body: { imageUrl: url },
      });
    } catch (err: any) {
      toast.error(err?.message || "فشل رفع الصورة");
    } finally {
      setIsUploading(false);
    }
  });

  const sendMessage = useStableCallback((payload: SendPayload) => onSendMessage(payload));
  const retryMessage = useStableCallback((message: any) => onRetryMessage?.(message));
  const putInComposer = useStableCallback((text: string) => composerRef.current?.setText(text));
  const openAccountTools = useStableCallback(() => {
    setAccountToolsDefaultTab("credentials");
    setIsAccountToolsOpen(true);
  });
  const openQuickReplies = useStableCallback(() => setIsQuickRepliesOpen(true));

  const sendOtp = useStableCallback(
    async (payload: { itemId?: string; deliveryItemId?: string; code: string; title?: string }) => {
      const targetOrderId = linkedOrder?.id || thread?.orderId;
      if (targetOrderId) {
        /*
          The code goes to the order's own conversation. This sent the thread
          on screen, and a thread can carry an order id without being that
          order's conversation — a member could open one naming somebody
          else's order — so the code for one customer's account could be
          posted to another. The order's `threadId` when it has one; the
          thread on screen only when it is the order's; otherwise nothing,
          and the server uses the order's own.
        */
        const orderThreadId =
          linkedOrder?.id === targetOrderId && linkedOrder?.threadId
            ? linkedOrder.threadId
            : thread?.orderId === targetOrderId && thread?.id === `thr_${targetOrderId}`
              ? thread.id
              : undefined;
        const res = await fetch("/api/admin/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId: targetOrderId,
            ...(orderThreadId ? { threadId: orderThreadId } : {}),
            action: "send_verification_code",
            itemId: payload.itemId,
            deliveryItemId: payload.deliveryItemId,
            code: payload.code,
            title: payload.title,
          }),
        });
        const result = (await res.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
          orderFinished?: boolean;
          nextOrder?: {
            orderId: string;
            threadId?: string;
            code?: string;
            userName?: string;
          };
        };
        if (!res.ok) {
          throw new Error(result.error || result.message || "فشل إرسال كود OTP");
        }
        void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
        void queryClient.invalidateQueries({
          queryKey: ["thread-messages", thread?.id],
        });
        if (result.orderFinished) {
          onDeliveryFinished?.({ nextOrder: result.nextOrder });
        }
        return;
      }
      onSendMessage({ kind: "otp", body: payload });
    },
  );

  if (!thread) {
    return (
      <div
        className="w-full h-full flex flex-col items-center justify-center p-8 bg-muted/10 text-center text-muted-foreground"
        dir="rtl"
      >
        <div className="w-16 h-16 rounded-2xl bg-card border border-border flex items-center justify-center text-primary mb-3">
          <ShoppingBag className="w-8 h-8 opacity-60" />
        </div>
        <h3 className="text-sm font-bold text-foreground mb-1">اختر محادثة من القائمة</h3>
        <p className="text-xs max-w-sm text-muted-foreground leading-relaxed">
          انقر على أي محادثة في القائمة لعرض الرسائل وتجهيز الطلب والرد على العميل مباشرة.
        </p>
        <p className="mt-3 hidden text-[11px] text-muted-foreground/80 md:block">
          اختصارات: <kbd className="font-mono">J</kbd> / <kbd className="font-mono">K</kbd> للتنقل
          بين المحادثات، <kbd className="font-mono">N</kbd> للمنتظر التالي،{" "}
          <kbd className="font-mono">?</kbd> للمزيد.
        </p>
      </div>
    );
  }

  /*
    How long the customer has been waiting — measured from their side, not
    from the last message: the shop's own reply used to restart this clock.
  */
  const lastMessage = displayedMessages[displayedMessages.length - 1];
  const customerSpokeLast = lastMessage?.senderRole === "user";
  const waitMs = Date.now() - waitingSince(thread);
  const level = waitLevel(waitMs);

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      void handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const orderCode = linkedOrder?.code || (thread.orderId ? thread.orderId.slice(-6) : "");
  const copyOrderCode = () => {
    if (!orderCode) return;
    void navigator.clipboard?.writeText(orderCode).then(
      () => {
        setCodeCopied(true);
        toast.success("تم نسخ رقم الطلب");
        window.setTimeout(() => setCodeCopied(false), 1500);
      },
      () => toast.error("تعذر النسخ"),
    );
  };

  const THREAD_MODES: { mode: ThreadMode; label: string; desc: string; color: string }[] = [
    {
      mode: "ADMIN_ACTIVE",
      label: "تحكم بشري مباشر",
      desc: "أنت تتولى المحادثة بالكامل حالياً",
      color: "text-blue-700 bg-blue-500/10",
    },
    {
      mode: "AI_ACTIVE",
      label: "مساعد الذكاء الاصطناعي",
      desc: "الرد الآلي على استفسارات العميل",
      color: "text-amber-700 bg-amber-500/10",
    },
    {
      mode: "WAITING_FOR_ADMIN",
      label: "في طابور الانتظار",
      desc: "بانتظار استلام أحد المشرفين",
      color: "text-amber-700 bg-amber-500/10",
    },
    {
      mode: "RESOLVED",
      label: "تم الحل والإنهاء",
      desc: "تم إكمال الطلب وحل الاستفسار",
      color: "text-emerald-700 bg-emerald-500/10",
    },
  ];
  const visibleThreadModes = isDigitalLinkedOrder
    ? THREAD_MODES.filter((entry) => entry.mode !== "RESOLVED")
    : THREAD_MODES;

  const deliveryIssueAction =
    linkedOrder && isDigitalLinkedOrder && linkedOrder.status === "delivery_issue" ? (
      <ResolveDeliveryIssueButton
        key={`${linkedOrder.id}:${linkedOrder.deliveryIssueOpenedAt}`}
        order={linkedOrder}
        threadId={thread.id}
      />
    ) : null;

  const headerButton =
    "grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:size-9 cursor-pointer";
  const stripButton =
    "flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-3 text-[12px] font-bold transition-colors disabled:opacity-50 cursor-pointer md:h-8 md:text-[11px]";

  return (
    <ConversationErrorBoundary>
      <div
        className="w-full h-full flex flex-col bg-card overflow-hidden relative"
        dir="rtl"
        onDragOver={handleDragOver}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
      >
        {/* Drag & Drop Overlay */}
        {isDragging && (
          <div className="absolute inset-0 z-40 bg-primary/10 border-2 border-dashed border-primary flex items-center justify-center pointer-events-none">
            <div className="p-4 bg-card border border-border rounded-xl flex items-center gap-2 font-bold text-xs text-primary">
              <Paperclip className="w-5 h-5" />
              <span>أفلت الصورة هنا لرفعها وإرسالها للعميل</span>
            </div>
          </div>
        )}

        {/* 1. Header */}
        <div className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card px-1.5 md:h-14 md:gap-2 md:px-3">
          {onBackToList && (
            <button
              type="button"
              onClick={onBackToList}
              className={`${headerButton} md:hidden`}
              aria-label="رجوع للقائمة"
              title="رجوع للقائمة"
            >
              <ArrowRight className="size-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsCustomerDrawerOpen(true)}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 text-right hover:bg-muted/50 cursor-pointer"
            title="عرض ملف العميل"
          >
            <span className="relative grid size-9 shrink-0 place-items-center rounded-full border border-border bg-muted/60 text-xs font-bold text-foreground">
              {thread.userName ? thread.userName.charAt(0).toUpperCase() : "؟"}
              {isCustomerOnline && (
                <span
                  className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-card bg-emerald-500"
                  aria-label="العميل متصل الآن"
                />
              )}
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-bold text-foreground">
                  {thread.userName || "عميل"}
                </span>
                <span className="inline-grid shrink-0 items-center"><TypingIndicator label="يكتب الآن…" active={isCustomerTyping}/>
                <span className={`[grid-area:1/1] ${isCustomerTyping?"invisible":""}`}>
                {isOrderConversation ? (
                  <span className="shrink-0 text-[10px] font-bold text-muted-foreground">طلب</span>
                ) : isAiSupport ? (
                  <span className="flex shrink-0 items-center gap-0.5 text-[10px] font-bold text-muted-foreground">
                    <Bot className="size-3" />
                    آلي
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-0.5 text-[10px] font-bold text-muted-foreground">
                    <Headphones className="size-3" />
                    دعم
                  </span>
                )}
                </span></span>
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {/* On a phone the wait lives here; the header has no room for a badge. */}
                {customerSpokeLast && thread.status === "open" && (
                  <span
                    className={`font-bold sm:hidden ${
                      level === "late"
                        ? "text-red-600 dark:text-red-400"
                        : level === "warn"
                          ? "text-amber-700 dark:text-amber-400"
                          : ""
                    }`}
                  >
                    ينتظر {formatWait(waitMs)} ·{" "}
                  </span>
                )}
                {isCustomerOnline
                    ? "متصل الآن"
                    : thread.subject || "محادثة الدعم"}
              </span>
            </span>
          </button>

          {/* How long the customer has waited — only while it is the shop's turn. */}
          {customerSpokeLast && thread.status === "open" && (
            <span
              className={`hidden h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-bold tabular-nums sm:flex ${
                level === "late"
                  ? "bg-red-500/10 text-red-700 dark:text-red-400"
                  : level === "warn"
                    ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                    : "text-muted-foreground"
              }`}
              title="ينتظر ردك منذ"
            >
              <Clock className="size-3.5" />
              {formatWait(waitMs)}
            </span>
          )}

          {/* Closing an order conversation is a real order transition, not a ticket flag. */}
          {!isDigitalLinkedOrder && (
            <button
              type="button"
              onClick={() => {
                const newStatus = thread.status === "open" ? "closed" : "open";
                onSetThreadStatus(newStatus);
                toast.success(
                  newStatus === "closed" ? "تم إغلاق التذكرة" : "تمت إعادة فتح التذكرة",
                );
              }}
              className={`flex h-11 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors md:h-9 cursor-pointer ${
                thread.status === "open"
                  ? "border-border text-foreground hover:bg-muted"
                  : "border-border text-muted-foreground hover:bg-muted"
              }`}
              title={thread.status === "open" ? "إغلاق التذكرة" : "إعادة فتح التذكرة"}
              aria-label={thread.status === "open" ? "إغلاق التذكرة" : "إعادة فتح التذكرة"}
            >
              {thread.status === "open" ? (
                <CheckCircle2 className="size-4 text-emerald-600" aria-label="إغلاق التذكرة" />
              ) : (
                <RotateCcw className="size-4" />
              )}
              <span className="hidden sm:inline">
                {thread.status === "open" ? "إغلاق التذكرة" : "إعادة الفتح"}
              </span>
            </button>
          )}

          {onNextWaiting && nextWaitingCount > 0 && (
            <button
              type="button"
              onClick={onNextWaiting}
              className="flex h-11 shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-bold text-foreground transition-colors hover:bg-muted md:h-9 cursor-pointer"
              title="المحادثة التالية التي تنتظرك (N)"
            >
              <span className="hidden sm:inline">التالي</span>
              <span className="tabular-nums text-primary">{nextWaitingCount}</span>
              <SkipForward className="size-4 rtl:rotate-180" />
            </button>
          )}

          {/* Everything used less often: the mode, the customer file, the order. */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsModeDropdownOpen((open) => !open)}
              className={headerButton}
              aria-haspopup="menu"
              aria-expanded={isModeDropdownOpen}
              aria-label="المزيد"
              title="المزيد"
            >
              <MoreVertical className="size-5" />
            </button>

            {isModeDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsModeDropdownOpen(false)}
                  role="presentation"
                />
                <div
                  role="menu"
                  className="absolute left-0 top-full z-50 mt-1 w-64 space-y-0.5 rounded-xl border border-border bg-card p-1.5 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsModeDropdownOpen(false);
                      setIsCustomerDrawerOpen(true);
                    }}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-right text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
                  >
                    <User className="size-4 text-muted-foreground" />
                    معلومات العميل وطلباته
                  </button>
                  {isOrderConversation && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsModeDropdownOpen(false);
                        setIsOrderDrawerOpen(true);
                      }}
                      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-right text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
                    >
                      <ShoppingBag className="size-4 text-muted-foreground" />
                      معاينة الطلب
                    </button>
                  )}
                  <div className="px-2.5 pb-1 pt-2 text-[10px] font-bold text-muted-foreground">
                    حالة المحادثة
                  </div>
                  {visibleThreadModes.map((m) => (
                    <button
                      key={m.mode}
                      type="button"
                      role="menuitemradio"
                      aria-checked={thread.mode === m.mode}
                      onClick={() => {
                        onSetThreadMode(m.mode);
                        setIsModeDropdownOpen(false);
                        toast.success(`تم تغيير الوضع إلى: ${m.label}`);
                      }}
                      className={`flex min-h-11 w-full flex-col justify-center rounded-lg px-2.5 py-1.5 text-right text-xs transition-colors cursor-pointer ${
                        thread.mode === m.mode
                          ? "bg-muted font-bold text-foreground"
                          : "text-foreground hover:bg-muted"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 font-semibold">
                        {thread.mode === m.mode && <Check className="size-3.5 text-primary" />}
                        {m.label}
                      </span>
                      <span className="text-[10px] text-muted-foreground">{m.desc}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* 2. Order Context Strip (Strict: Only for Order Conversations) */}
        {isOrderConversation && (
          /*
            Actions in a row that SCROLLS, not six rows that wrap.

            `flex-wrap` on a strip with seven buttons in it turns a narrow
            admin screen into a stack four rows deep, pushing the conversation
            itself off the bottom — and the buttons that land on the last row
            are the ones used least often, so the arrangement changes every
            time the order does. The owner asked for it to scroll. `flex-nowrap`
            with `overflow-x-auto` gives the actions their own axis, in a fixed
            order, the last one a swipe away.

            On a phone the order itself sits on its own line above them: in
            one shared row the completion button started off-screen, behind
            the product name, and the main action of an order conversation
            needed a swipe to find.
          */
          <div className="shrink-0 border-b border-border bg-muted/20 text-xs md:flex md:items-center">
            <div className="flex min-w-0 items-center gap-2 px-3 pt-1.5 md:shrink-0 md:py-2">
              <button
                type="button"
                onClick={() => setIsOrderDrawerOpen(true)}
                className="flex h-9 min-w-0 items-center gap-1.5 rounded-lg px-1 hover:bg-muted md:h-8 cursor-pointer"
                title="معاينة الطلب"
              >
                <ShoppingBag className="size-4 shrink-0 text-muted-foreground" />
                <span className="shrink-0 font-mono font-bold text-foreground" dir="ltr">
                  #{orderCode}
                </span>
                {linkedOrder?.items && linkedOrder.items.length > 0 && (
                  <span className="max-w-[9rem] truncate text-muted-foreground sm:max-w-xs">
                    {linkedOrder.items.map((i) => i.title).join("، ")}
                  </span>
                )}
              </button>
              {orderCode && (
                <button
                  type="button"
                  onClick={copyOrderCode}
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground md:size-8 cursor-pointer"
                  aria-label="نسخ رقم الطلب"
                  title="نسخ رقم الطلب"
                >
                  {codeCopied ? (
                    <Check className="size-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                </button>
              )}
              {linkedOrder?.total !== undefined && (
                <span className="shrink-0 font-bold tabular-nums text-foreground">
                  {Number(linkedOrder.total).toLocaleString()} {linkedOrder.currency || "IQD"}
                </span>
              )}
              {linkedOrder?.status && (
                <span
                  className={`shrink-0 text-[11px] font-bold ${
                    linkedOrder.status === "completed"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : linkedOrder.status === "processing"
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-sky-700 dark:text-sky-400"
                  }`}
                >
                  {linkedOrder.status === "completed"
                    ? "تم التسليم"
                    : linkedOrder.status === "processing"
                      ? "قيد التجهيز"
                      : orderStatus(linkedOrder.status).label}
                </span>
              )}
            </div>
            <span className="mx-1 hidden h-5 w-px shrink-0 bg-border md:block" aria-hidden />
            <div className="flex flex-nowrap items-center gap-2 overflow-x-auto px-3 pb-2 pt-1 no-scrollbar md:min-w-0 md:flex-1 md:py-2 md:ps-0">
              {deliveryIssueAction}
              {!deliveryIssueAction && onCompleteOrder &&
                linkedOrder &&
                isDigitalLinkedOrder &&
                linkedOrder.status !== "completed" &&
                linkedOrder.status !== "cancelled" && (
                  <button
                    type="button"
                    onClick={() => void onCompleteOrder(linkedOrder.id)}
                    disabled={isCompletingOrder}
                    className={`${stripButton} border-emerald-700/20 bg-emerald-600 text-white hover:bg-emerald-700`}
                    title="متاح فقط بعد إرسال OTP أو الكود لجميع عناصر الطلب"
                  >
                    {isCompletingOrder ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3" />
                    )}
                    <span>إكمال الطلب والانتقال للتالي</span>
                  </button>
                )}

              {/*
              A second, separate button. The strict one above refuses an
              order whose delivery slots never went terminal — which is the
              whole point of it — so an order handed over by phone or
              WhatsApp needs its own way out, clearly labelled as manual.
            */}
              {!deliveryIssueAction && onCompleteOrderManually &&
                linkedOrder &&
                isDigitalLinkedOrder &&
                linkedOrder.status !== "completed" &&
                linkedOrder.status !== "cancelled" && (
                  <button
                    type="button"
                    onClick={() =>
                      onCompleteOrderManually({
                        orderId: linkedOrder.id,
                        code: linkedOrder.code || linkedOrder.id,
                      })
                    }
                    disabled={isCompletingOrder}
                    className={`${stripButton} border-amber-500/30 text-amber-800 hover:bg-amber-500/10 dark:text-amber-300`}
                    title="للطلبات التي سلّمتها بنفسك خارج الأداة — يطلب رقم الطلب وسبباً مكتوباً"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>إكمال يدوي</span>
                  </button>
                )}

              {onSendQueueReminder && (
                <button
                  type="button"
                  onClick={() => onSendQueueReminder()}
                  className={`${stripButton} border-border text-foreground hover:bg-muted`}
                  title="إرسال تنبيه للعميل لسرعة الرد وإكمال الطلب"
                >
                  <Clock className="w-3 h-3" />
                  <span>تنبيه العميل</span>
                </button>
              )}

              {onSkipQueue && (
                <button
                  type="button"
                  onClick={onSkipQueue}
                  className={`${stripButton} border-border text-muted-foreground hover:bg-muted hover:text-foreground`}
                  title="نقل العميل لآخر الطابور لعدم الرد والانتقال للتالي"
                >
                  <SkipForward className="w-3 h-3 rtl:rotate-180" />
                  <span>تخطي الدور</span>
                </button>
              )}

              {onNavigateToOrder && (linkedOrder?.id || thread.orderId) && (
                <button
                  type="button"
                  onClick={() => onNavigateToOrder(linkedOrder?.id || thread.orderId!)}
                  className={`${stripButton} border-border text-foreground hover:bg-muted`}
                  title="فتح صفحة إدارة الطلبات"
                >
                  <span>إدارة الطلب</span>
                  <ExternalLink className="w-3 h-3 text-muted-foreground" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* 2.1 Snooze Banner */}
        {thread.queueStatus === "snoozed" && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            <span className="font-bold">
              تم تأجيل هذا العميل إلى آخر الطابور لعدم الرد لأكثر من 10 دقائق.
            </span>
            {onResumeQueue && (
              <button
                type="button"
                onClick={onResumeQueue}
                className="h-9 shrink-0 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
              >
                استئناف الآن
              </button>
            )}
          </div>
        )}

        {/* 3. Messages */}
        <MessageList
          threadId={thread.id}
          orderId={linkedOrder?.id || thread.orderId}
          hasPendingReview={Boolean(thread.hasPendingReview)}
          messages={displayedMessages}
          order={linkedOrder}
          isLoadingMessages={isLoadingMessages}
          isLoadingOlder={isLoadingOlder}
          hasMore={hasMore}
          customerLastReadAt={customerLastReadAt}
          onLoadOlder={onLoadOlder}
          onRetry={retryMessage}
          onSendOtp={sendOtp}
          onSelectSuggestion={putInComposer}
          focusMessageId={focusMessageId}
          focusNonce={focusNonce}
          hasNewer={hasNewer}
          onJumpToLatest={onJumpToLatest}
        />

        {/* 4. Suggestions Strip */}
        {smartSuggestions.length > 0 && (
          <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-t border-border bg-card px-3 py-1.5 no-scrollbar">
            <Sparkles className="size-3.5 shrink-0 text-amber-500" aria-label="اقتراحات" />
            {smartSuggestions.map((suggestion) => (
              <button
                key={suggestion.id}
                type="button"
                title={suggestion.reason}
                onClick={() => composerRef.current?.setText(suggestion.text, true)}
                className="h-9 shrink-0 whitespace-nowrap rounded-full border border-border px-3 text-[12px] text-foreground transition-colors hover:bg-muted md:h-7 md:text-[11px] cursor-pointer"
              >
                {suggestion.text}
              </button>
            ))}
          </div>
        )}

        {/* 5. Composer */}
        <Composer
          ref={composerRef}
          threadId={thread.id}
          customerName={thread.userName}
          orderCode={linkedOrder?.code || ""}
          isUploading={isUploading}
          isSending={isSending}
          onSend={sendMessage}
          onUpload={handleFileUpload}
          onOpenQuickReplies={openQuickReplies}
          tools={
            <>
            {thread.userId && thread.status === "open" && (
              <ChatWalletCredit key={thread.id} threadId={thread.id} userId={thread.userId} name={thread.userName} />
            )}
            {isOrderConversation ? (
              <>
                <button
                  type="button"
                  onClick={openAccountTools}
                  className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/30 px-3 text-xs font-bold text-amber-800 transition-colors hover:bg-amber-500/10 dark:text-amber-300 md:h-8 cursor-pointer"
                  title="أداة تسليم الطلب (حسابات / أكواد)"
                >
                  <Key className="size-3.5" />
                  <span>أداة التسليم</span>
                </button>
                {/*
                  Send the steps of one login method, with a button on the
                  message that opens that method. See SendGuideButton: the server
                  renders the steps from the guide the shop publishes, so this
                  control only names which one.
                */}
                {linkedOrder?.id || thread.orderId ? (
                  <SendGuideButton
                    orderId={String(linkedOrder?.id || thread.orderId)}
                    threadId={thread.id}
                  />
                ) : null}
              </>
            ) : null}
            </>
          }
        />

        {/* Modals & Drawers */}
        {isOrderConversation && (
          <AccountToolsModal
            isOpen={isAccountToolsOpen}
            onClose={() => setIsAccountToolsOpen(false)}
            order={linkedOrder}
            defaultTab={accountToolsDefaultTab}
            /*
              Live, while the tool is open.

              Delivery state changes under that screen all the time and the
              screen never said so: the member uploads the login proof and the
              slot becomes eligible for its OTP, but the tool kept showing
              «بانتظار الإثبات» until the admin closed it and opened it again.

              The key counts the member's OWN messages in this thread, which
              arrive over the realtime socket. So the reload happens for the
              reason it should — the member did something — and not on a timer
              that is wrong in both directions. The tool decides whether to
              act on it; it refuses while an action is in flight.
            */
            deliveryRefreshKey={customerMessageCount}
            deliveryIssueAction={deliveryIssueAction}
            onCompleteOrder={onCompleteOrder}
            onCompleteOrderManually={onCompleteOrderManually}
            isCompletingOrder={isCompletingOrder}
            onDeliveryFinished={onDeliveryFinished}
            onStateChanged={() => {
              void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
              void queryClient.invalidateQueries({ queryKey: ["orders"] });
              void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
              if (thread?.id) {
                void queryClient.invalidateQueries({ queryKey: ["thread-messages", thread.id] });
              }
            }}
          />
        )}

        <QuickRepliesModal
          isOpen={isQuickRepliesOpen}
          onClose={() => setIsQuickRepliesOpen(false)}
          customerName={thread.userName}
          orderCode={linkedOrder?.code || ""}
          onSelectReply={(replyText, andSend) => {
            setIsQuickRepliesOpen(false);
            /*
              «إرسال فوراً» used to land in the box like «إدراج» did — the
              button said send and nothing was sent.
            */
            if (andSend) {
              onSendMessage({ text: replyText });
            } else {
              composerRef.current?.setText(replyText, true);
            }
          }}
        />

        <CustomerDetailsDrawer
          isOpen={isCustomerDrawerOpen}
          onClose={() => setIsCustomerDrawerOpen(false)}
          thread={thread}
          orders={isOrderConversation ? orders : []}
          onOpenOrder={onNavigateToOrder}
        />

        {isOrderConversation && (
          <OrderPreviewDrawer
            isOpen={isOrderDrawerOpen}
            onClose={() => setIsOrderDrawerOpen(false)}
            order={linkedOrder}
            deliveryIssueAction={deliveryIssueAction}
            onComplete={isDigitalLinkedOrder ? onCompleteOrder : undefined}
            onCompleteManually={isDigitalLinkedOrder ? onCompleteOrderManually : undefined}
            isCompleting={isCompletingOrder}
            onOpenFullOrder={() => {
              if (linkedOrder && onNavigateToOrder) {
                onNavigateToOrder(linkedOrder.id);
                setIsOrderDrawerOpen(false);
              }
            }}
          />
        )}
      </div>
    </ConversationErrorBoundary>
  );
}

/* ───────────────────────────── Message list ───────────────────────────── */

interface MessageListProps {
  threadId: string;
  orderId?: string;
  hasPendingReview: boolean;
  messages: NormalizedChatMessage[];
  order: Order | null;
  isLoadingMessages: boolean;
  isLoadingOlder: boolean;
  hasMore: boolean;
  customerLastReadAt: string | null;
  onLoadOlder?: (container: HTMLDivElement | null) => void;
  onRetry: (message: any) => void;
  onSendOtp: (payload: {
    itemId?: string;
    deliveryItemId?: string;
    code: string;
    title?: string;
  }) => Promise<void>;
  onSelectSuggestion: (text: string) => void;
  focusMessageId?: string | null;
  focusNonce?: number;
  hasNewer?: boolean;
  onJumpToLatest?: (() => void) | undefined;
}

const NEAR_BOTTOM_PX = 140;
const FLASH_MS = 2600;

/**
 * The messages, and only the messages — so typing a reply does not touch them.
 *
 * Scrolling follows three rules instead of "jump to the end whenever the count
 * changes": a conversation opens at its newest message; a new message pulls the
 * view down only if the admin was already at the bottom (or sent it), otherwise
 * a «رسائل جديدة» pill counts them; and loading older messages above keeps the
 * admin's place — it used to throw them back to the bottom.
 */
const MessageList = memo(function MessageList({
  threadId,
  orderId,
  hasPendingReview,
  messages,
  order,
  isLoadingMessages,
  isLoadingOlder,
  hasMore,
  onLoadOlder,
  onRetry,
  onSendOtp,
  onSelectSuggestion,
  focusMessageId = null,
  focusNonce = 0,
  hasNewer = false,
  onJumpToLatest,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reviewEventId = messages.reduce<string | undefined>(
    (last, message) =>
      message.kind === "review_submitted" || message.body.type === "review_submitted"
        ? message.id
        : last,
    undefined,
  );
  const atBottom = useRef(true);
  const lastSeen = useRef<{ thread: string; first?: string; last?: string }>({ thread: "" });
  const [unseen, setUnseen] = useState(0);
  /* Reading older messages: «يكتب الآن» is then said on the button that leads down. */

  const toBottom = (smooth: boolean) => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto",
    });
    atBottom.current = true;
    setUnseen(0);
  };

  useLayoutEffect(() => {
    const first = messages[0]?.id;
    const lastMsg = messages[messages.length - 1];
    const last = lastMsg?.id;
    const prev = lastSeen.current;
    lastSeen.current = { thread: threadId, first, last };

    if (prev.thread !== threadId || (!prev.last && last)) {
      // A conversation opens at its newest message.
      toBottom(false);
      return;
    }
    if (last && last !== prev.last) {
      // Something arrived at the end.
      if (atBottom.current || lastMsg?.senderRole === "admin") toBottom(true);
      else setUnseen((n) => n + 1);
    }
    // Only `first` changed: older messages above — AdminInboxView keeps the place.
  }, [messages, threadId]);



  /*
    Stay pinned while the box changes size under the messages — the phone
    keyboard opening, the suggestions strip arriving, a picture loading.
  */
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const content = el.firstElementChild;
    const keep = () => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    };
    const observer = new ResizeObserver(keep);
    observer.observe(el);
    if (content) observer.observe(content);
    return () => observer.disconnect();
  }, []);

  /*
    Opened from a search result: once the message is on screen, put it in
    the middle and flash it. Runs after the "open at the newest" rule above,
    so it wins; and once per result (`focusNonce`), so later messages
    arriving do not drag the admin back to it.
  */
  const focusedFor = useRef<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!focusMessageId) return;
    const key = `${threadId}:${focusMessageId}:${focusNonce}`;
    if (focusedFor.current === key) return;
    const el = containerRef.current?.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(focusMessageId)}"]`,
    );
    if (!el) return;
    focusedFor.current = key;
    atBottom.current = false;
    el.scrollIntoView({ block: "center" });
    setFlashId(focusMessageId);
  }, [focusMessageId, focusNonce, threadId, messages]);
  useEffect(() => {
    if (!flashId) return;
    const timer = window.setTimeout(() => setFlashId(null), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flashId]);

  const onScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (atBottom.current && unseen) setUnseen(0);
    if (el.scrollTop < 80 && hasMore && !isLoadingOlder && onLoadOlder) onLoadOlder(el);
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={containerRef}
        onScroll={onScroll}
        className="h-full overflow-y-auto overscroll-contain bg-muted/30 dark:bg-background/40"
      >
        <div className="space-y-3 p-3 md:p-4">
          {isLoadingMessages ? (
            <div className="p-12 text-center text-muted-foreground text-xs space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />
              <div>جاري تحميل الرسائل...</div>
            </div>
          ) : messages.length === 0 ? (
            <div className="p-12 text-center text-muted-foreground text-xs space-y-2">
              <Sparkles className="w-8 h-8 mx-auto text-muted-foreground/30" />
              <div className="font-semibold">لا توجد رسائل سابقة في هذه المحادثة</div>
              <p className="text-[11px] text-muted-foreground/70">
                يمكنك كتابة رسالة أو استخدام الردود السريعة أدناه.
              </p>
            </div>
          ) : (
            <>
              {hasMore && !isLoadingOlder && onLoadOlder && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => onLoadOlder(containerRef.current)}
                    className="h-9 rounded-full border border-border bg-card px-3 text-[11px] font-bold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    عرض الرسائل الأقدم
                  </button>
                </div>
              )}
              {isLoadingOlder && (
                <div className="py-2 flex justify-center">
                  <RefreshCw className="w-4 h-4 animate-spin text-muted-foreground" />
                </div>
              )}
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  data-message-id={msg.id}
                  className={
                    flashId === msg.id
                      ? "rounded-2xl bg-amber-400/15 ring-4 ring-amber-400/60 transition-[box-shadow,background-color] duration-500"
                      : "rounded-2xl transition-[box-shadow,background-color] duration-700"
                  }
                >
                  <MessageCard
                    message={msg}
                    order={order}
                    onRetry={onRetry}
                    onSendOtp={onSendOtp}
                    onSelectSuggestion={onSelectSuggestion}
                  />
                </div>
              ))}
            </>
          )}
          {!isLoadingMessages && !hasNewer && orderId &&
            (hasPendingReview || reviewEventId || !order || order.status === "completed") && (
              <ReviewApprovalPanel
                key={orderId}
                orderId={orderId}
                threadId={threadId}
                hasPendingReview={hasPendingReview}
                eventId={reviewEventId}
              />
            )}
        </div>
      </div>

      {hasNewer && onJumpToLatest && (
        <button
          type="button"
          onClick={onJumpToLatest}
          className="absolute bottom-3 left-1/2 flex h-11 -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-bold text-foreground shadow-md cursor-pointer"
        >
          <ArrowDown className="size-4" />
          الانتقال إلى آخر الرسائل
        </button>
      )}
      {unseen > 0 && !(hasNewer && onJumpToLatest) && (
        <button
          type="button"
          onClick={() => toBottom(true)}
          className="absolute bottom-3 left-1/2 flex h-11 -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-bold text-foreground shadow-md cursor-pointer"
        >
          <ArrowDown className="size-4" />
          {unseen > 0 && <span>{unseen === 1 ? "رسالة جديدة" : `${unseen} رسائل جديدة`}</span>}

        </button>
      )}
    </div>
  );
});

/* ─────────────────────────────── Composer ─────────────────────────────── */

export interface ComposerHandle {
  /** Replace the draft (or add to it) and put the cursor at the end. */
  setText: (text: string, focus?: boolean) => void;
  focus: () => void;
}

interface ComposerProps {
  threadId: string;
  customerName?: string;
  orderCode?: string;
  isUploading: boolean;
  isSending: boolean;
  onSend: (payload: SendPayload) => void;
  onUpload: (file: File) => void | Promise<void>;
  onOpenQuickReplies: () => void;
  tools?: ReactNode;
}

/*
  Drafts live in sessionStorage, not localStorage: they hold customer
  details, and an admin on a shared machine should not leave them behind
  once the tab is closed. Signing out clears them too (useAuth logout).
*/
const DRAFT_PREFIX = "bn-admin-draft:";
const readDraft = (threadId: string) => {
  try {
    return window.sessionStorage.getItem(DRAFT_PREFIX + threadId) ?? "";
  } catch {
    return "";
  }
};
const writeDraft = (threadId: string, text: string) => {
  try {
    if (text.trim()) window.sessionStorage.setItem(DRAFT_PREFIX + threadId, text);
    else window.sessionStorage.removeItem(DRAFT_PREFIX + threadId);
  } catch {
    /* storage full or private mode: the draft lives for this visit only */
  }
};

/** A phone keyboard's return key makes a new line; a desktop Enter sends. */
const enterSends = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  !window.matchMedia("(pointer: coarse)").matches;

function searchReplies(query: string): QuickReply[] {
  const words = foldArabic(query).split(" ").filter(Boolean);
  if (!words.length) return DEFAULT_QUICK_REPLIES;
  return DEFAULT_QUICK_REPLIES.filter((reply) => {
    const haystack = foldArabic(`${reply.title} ${reply.text}`);
    return words.every((word) => haystack.includes(word));
  });
}

/**
 * The reply box. It owns the text, so a keystroke re-renders this and nothing
 * else.
 *
 * - The draft is kept per conversation (and survives a reload): switching
 *   customers used to carry the half-written reply into the next conversation,
 *   one Enter away from the wrong person.
 * - Enter sends on a desktop, Shift+Enter is a new line; on a phone the return
 *   key is a new line and the button sends.
 * - «/» at the start opens the ready replies, filtered as you type; ↑ ↓ pick,
 *   Enter or Tab inserts. {الاسم} and {رقم_الطلب} are filled in.
 * - A picture pasted into the box is sent like a dropped one.
 */
export const Composer = memo(
  forwardRef<ComposerHandle, ComposerProps>(function Composer(
    { threadId, customerName, orderCode, isUploading, onSend, onUpload, onOpenQuickReplies, tools },
    ref,
  ) {
    const [text, setTextState] = useState("");
    const [pickerOpen, setPickerOpen] = useState(false);
    const [pickerIndex, setPickerIndex] = useState(0);
    /* Voice notes from the shop — the inbox had no way to record one at all. */
    const voice = useVoiceRecorder();
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    /* «الدعم يكتب» to the customer, repeated while the admin keeps typing. */
    const typingBeacon = useMemo(
      () => createTypingBeacon((id, typing) => void api.sendTyping(id, typing, "admin")),
      [],
    );
    const textRef = useRef(text);
    textRef.current = text;
    const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const autosize = useCallback(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }, []);

    // Each conversation has its own draft; leaving one saves it.
    useEffect(() => {
      setTextState(readDraft(threadId));
      setPickerOpen(false);
      return () => {
        if (draftTimer.current) clearTimeout(draftTimer.current);
        writeDraft(threadId, textRef.current);
        typingBeacon.stop();
      };
    }, [threadId, typingBeacon]);

    useLayoutEffect(autosize, [text, autosize]);

    const updateText = (next: string) => {
      setTextState(next);
      if (draftTimer.current) clearTimeout(draftTimer.current);
      draftTimer.current = setTimeout(() => writeDraft(threadId, next), 400);
    };

    const fill = (template: string) =>
      fillReplyTemplate(template, { name: customerName, orderCode });

    useImperativeHandle(
      ref,
      () => ({
        setText: (next: string, focus = true) => {
          updateText(fill(next));
          setPickerOpen(false);
          if (focus) {
            requestAnimationFrame(() => {
              const el = textareaRef.current;
              if (!el) return;
              el.focus();
              el.setSelectionRange(el.value.length, el.value.length);
            });
          }
        },
        focus: () => textareaRef.current?.focus(),
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [threadId, customerName, orderCode],
    );

    const slashQuery = text.startsWith("/") && !text.includes("\n") ? text.slice(1) : null;
    const showPicker = pickerOpen || slashQuery !== null;
    const matches = useMemo(
      () => (showPicker ? searchReplies(slashQuery ?? "").slice(0, 8) : []),
      [showPicker, slashQuery],
    );
    useEffect(() => setPickerIndex(0), [slashQuery, pickerOpen]);

    const closePicker = () => {
      setPickerOpen(false);
      if (slashQuery !== null) updateText("");
    };

    const insertReply = (reply: QuickReply) => {
      updateText(fill(reply.text));
      setPickerOpen(false);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    };

    const signalTyping = () => typingBeacon.key(threadId);

    const handleSend = () => {
      const value = textRef.current.trim();
      if (!value || slashQuery !== null) return;
      onSend({ text: value });
      updateText("");
      if (draftTimer.current) clearTimeout(draftTimer.current);
      writeDraft(threadId, "");
      typingBeacon.stop();
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing) return;
      if (showPicker && matches.length) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setPickerIndex((i) => (i + 1) % matches.length);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setPickerIndex((i) => (i - 1 + matches.length) % matches.length);
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          insertReply(matches[Math.min(pickerIndex, matches.length - 1)]!);
          return;
        }
      }
      if (e.key === "Escape") {
        if (showPicker) {
          e.preventDefault();
          e.stopPropagation();
          closePicker();
        }
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && enterSends()) {
        e.preventDefault();
        handleSend();
      }
    };

    const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) =>
        f.type.startsWith("image/"),
      );
      if (!file) return;
      e.preventDefault();
      void onUpload(file);
    };

    const startVoiceNote = async () => {
      try {
        await voice.start();
      } catch (error) {
        toast.error(microphoneErrorText(error));
      }
    };
    const sendVoiceNote = async () => {
      const note = await voice.stop();
      if (!note || note.blob.size === 0 || note.durationMs < 700) {
        toast.error("التسجيل قصير جدًا");
        return;
      }
      try {
        const { url } = await uploadFileWithProgress(
          voiceFile(note.blob, note.mime),
          "chat",
          undefined,
          { threadId },
        );
        onSend({
          kind: "audio",
          audioUrl: url,
          durationMs: note.durationMs,
          body: { audioUrl: url, durationMs: note.durationMs },
        });
      } catch (err: any) {
        toast.error(err?.message || "تعذر إرسال الرسالة الصوتية");
      }
    };

    const iconButton =
      "grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50 md:size-10 cursor-pointer";
    const hasText = Boolean(text.trim()) && slashQuery === null;

    return (
      <div className="relative shrink-0 border-t border-border bg-card px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 md:px-3">
        {showPicker && (
          <div className="absolute inset-x-2 bottom-full z-30 mb-1 overflow-hidden rounded-xl border border-border bg-card shadow-lg md:inset-x-3">
            <div className="flex items-center justify-between border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
              <span>
                ردود جاهزة{slashQuery ? ` — «${slashQuery}»` : ""}
                <span className="hidden md:inline"> · ↑ ↓ ثم Enter</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  closePicker();
                  onOpenQuickReplies();
                }}
                className="h-8 rounded-md px-2 font-bold text-foreground hover:bg-muted cursor-pointer"
              >
                كل الردود
              </button>
            </div>
            <ul className="max-h-[min(16rem,40dvh)] overflow-y-auto py-1" role="listbox">
              {matches.length === 0 ? (
                <li className="px-3 py-3 text-center text-xs text-muted-foreground">
                  لا يوجد رد مطابق
                </li>
              ) : (
                matches.map((reply, i) => (
                  <li key={reply.id} role="option" aria-selected={i === pickerIndex}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => insertReply(reply)}
                      onMouseEnter={() => setPickerIndex(i)}
                      className={`block min-h-11 w-full px-3 py-1.5 text-right cursor-pointer ${
                        i === pickerIndex ? "bg-muted" : ""
                      }`}
                    >
                      <span className="block text-xs font-bold text-foreground">{reply.title}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {fill(reply.text)}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        )}

        {tools && <div className="mb-2 flex flex-wrap items-center gap-1.5">{tools}</div>}

        <div className="flex items-end gap-1.5">
          <input
            type="file"
            ref={fileInputRef}
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void onUpload(file);
              e.target.value = "";
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className={iconButton}
            title="إرفاق صورة (أو الصقها في مربع الرد)"
            aria-label="إرفاق صورة"
          >
            {isUploading ? (
              <RefreshCw className="size-5 animate-spin" />
            ) : (
              <Paperclip className="size-5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setPickerOpen((open) => !open)}
            className={iconButton}
            title="ردود جاهزة — أو اكتب / في مربع الرد"
            aria-label="ردود جاهزة"
            aria-expanded={showPicker}
          >
            <Zap className="size-5 text-amber-500" />
          </button>

          {voice.state !== "idle" ? (
            <div className="flex min-h-11 flex-1 items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-3">
              <span className="size-2 animate-pulse rounded-full bg-red-500" />
              <span className="text-sm font-bold tabular-nums text-foreground" dir="ltr">
                {formatVoiceDuration(voice.elapsedMs)}
              </span>
              <span className="text-xs text-muted-foreground">
                {voice.state === "requesting"
                  ? "بانتظار إذن الميكروفون…"
                  : voice.state === "paused"
                    ? "متوقف مؤقتًا"
                    : "جاري التسجيل…"}
              </span>
              <button
                type="button"
                onClick={() => voice.cancel()}
                className="ms-auto grid size-9 place-items-center rounded-lg text-red-600 hover:bg-red-500/10 dark:text-red-400 cursor-pointer"
                title="حذف التسجيل"
                aria-label="حذف التسجيل"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => {
                updateText(e.target.value);
                signalTyping();
              }}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              placeholder="اكتب ردك…"
              rows={1}
              dir="auto"
              enterKeyHint="enter"
              aria-label="الرد على العميل"
              /*
                16px on a phone. Below that iOS Safari zooms the whole page
                on focus and never zooms back — the admin's half of the same
                «المحادثة تبدو كبيرة جدا» complaint.
              */
              className="min-h-11 max-h-40 flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2.5 text-[16px] leading-6 text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none md:min-h-10 md:py-2 md:text-[13px] md:leading-5"
            />
          )}

          {voice.state === "idle" && !hasText ? (
            <button
              type="button"
              onClick={() => void startVoiceNote()}
              disabled={isUploading}
              className={iconButton}
              title="تسجيل رسالة صوتية"
              aria-label="تسجيل رسالة صوتية"
            >
              <Mic className="size-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => (voice.state !== "idle" ? void sendVoiceNote() : handleSend())}
              disabled={voice.state === "requesting"}
              /* No wait on the previous send: each message is shown at once and retried on its own. */
              className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 md:size-10 cursor-pointer"
              title={enterSends() ? "إرسال (Enter) — سطر جديد Shift+Enter" : "إرسال"}
              aria-label="إرسال"
            >
              <Send className="size-5 rtl:rotate-180" />
            </button>
          )}
        </div>
      </div>
    );
  }),
);

export default ActiveConversation;
