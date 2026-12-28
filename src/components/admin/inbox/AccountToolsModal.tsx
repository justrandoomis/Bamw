import { resolvePurchaseImage } from "@/lib/nintendoImages";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  Gamepad2,
  Key,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Ticket,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { Order } from "@/lib/types";
import type { DeliveryItemStatus } from "@/lib/digital-delivery-state";
import { isDigitalOrderKind } from "@/lib/delivery-kinds";
import { readOrderItemSelection } from "@/lib/orderItemSelection";

import { PrepThumbnail } from "./PrepThumbnail";
import { usePhoneFrame } from "./usePhoneFrame";
import { SupplierNameCopy, copySilently } from "./SupplierNameCopy";
import type { ManualCompletionRequest } from "./types";

interface DeliveryItemView {
  id: string;
  orderId: string;
  orderItemId: string | null;
  productId: string | null;
  productTitle: string | null;
  slotNumber: number | null;
  kind: string;
  status: DeliveryItemStatus;
  username: string;
  password: string;
  detectedGame: string | null;
  matchConfidence: number | null;
  sentAt: string | null;
  proofReceivedAt: string | null;
  proofUrl: string | null;
  otpSentAt: string | null;
  completedAt: string | null;
  revision: number;
  archivedAt: string | null;
  updatedAt: string;
}

interface DeliveryStateView {
  orderId: string;
  orderCode: string;
  orderStatus: Order["status"];
  lastOtpSentAt: string | null;
  autoCompleteAt: string | null;
  deliveryIssueOpenedAt: string | null;
  orderItems: Array<{
    id: string;
    productId: string;
    productTitle: string;
    image?: string;
    kind: string;
    quantity: number;
    selection: {
      optionName: string;
      typeName: string;
      platform: string;
      editionId: string;
      dlcCount: number;
    };
    /** Admin-only. Copied to the clipboard, never rendered. */
    supplierNameZhCn: string;
  }>;
  deliveryItems: DeliveryItemView[];
  progress: {
    total: number;
    prepared: number;
    delivered: number;
    needsMapping: number;
    drafts: number;
  };
}

interface DeliveryActionResponse {
  success?: boolean;
  state?: DeliveryStateView;
  orderFinished?: boolean;
  nextReadyDeliveryItemId?: string;
  /** The next account was SENT by the same call, not merely selected. */
  sentNextCredentials?: boolean;
  /** The account after that, if the chained send found another ready. */
  followingReadyDeliveryItemId?: string;
  nextOrder?: {
    orderId: string;
    threadId?: string;
    code?: string;
    userName?: string;
  };
  extracted?: number;
  mapped?: number;
  needsMapping?: number;
  skipped?: Array<{ line: number; raw: string }>;
  duplicates?: string[];
  error?: string;
  code?: string;
}

export interface AccountToolsModalProps {
  isOpen: boolean;
  onClose: () => void;
  order?: Order | null;
  defaultTab?: "credentials" | "card" | "otp" | "instructions";
  /**
   * Bumped by the inbox when the member does something on this thread.
   *
   * A number rather than a callback because the tool decides WHETHER to
   * reload — it refuses while an action is in flight — and only the tool
   * knows that.
   */
  deliveryRefreshKey?: number;
  onCompleteOrder?: (orderId: string) => Promise<unknown> | void;
  /*
    The manual door. This surface is the only one that has the delivery state
    loaded, so it is the only one that can tell the dialog how many slots will
    be forced and how many unmapped rows will be archived.
  */
  onCompleteOrderManually?: (order: ManualCompletionRequest) => void;
  deliveryIssueAction?: React.ReactNode;
  isCompletingOrder?: boolean;
  onDeliveryFinished?: (payload: { nextOrder?: DeliveryActionResponse["nextOrder"] }) => void;
  onStateChanged?: () => void;
}

interface DraftFields {
  username: string;
  password: string;
  label?: string;
  matchedItemId?: string;
  matchedItemTitle?: string;
  slotNumber?: number;
  isSent?: boolean;
  needsMapping?: boolean;
  dirty: boolean;
}

const STATUS_LABEL: Record<DeliveryItemStatus, string> = {
  draft: "مسودة",
  needs_mapping: "بحاجة إلى ربط",
  ready: "جاهز",
  sent: "أُرسل الحساب",
  proof_received: "وصل الإثبات",
  otp_sent: "أُرسل OTP",
  completed: "مكتمل",
};

const LOCKED_STATUSES = new Set<DeliveryItemStatus>([
  "sent",
  "proof_received",
  "otp_sent",
  "completed",
]);

function isCodeKind(kind: string) {
  return ["digital_code", "code", "gift_card"].includes(kind);
}

async function readJsonResponse(response: Response): Promise<DeliveryActionResponse> {
  const payload = (await response.json().catch(() => ({}))) as DeliveryActionResponse;
  if (!response.ok) {
    throw new Error(payload.error || payload.code || "تعذر حفظ بيانات التسليم في D1");
  }
  return payload;
}

/** The parts of a selection worth a line on a card, already joined. */
function selectionLine(selection: {
  optionName: string;
  typeName: string;
  platform: string;
  dlcCount: number;
}): string {
  return [
    selection.optionName,
    selection.typeName,
    selection.platform,
    selection.dlcCount > 0 ? `+${selection.dlcCount} إضافة` : "",
  ]
    .filter(Boolean)
    .join(" • ");
}

type PreviewItem = Pick<
  DeliveryStateView["orderItems"][number],
  "id" | "productId" | "productTitle" | "supplierNameZhCn"
>;

export function AccountToolsModal(props: AccountToolsModalProps) {
  // The inbox reuses the conversation component when switching orders. Scope
  // pending requests, draft timers, copy targets and pasted text to one order.
  return <OrderTools key={props.order?.id} {...props} />;
}

function OrderTools({
  isOpen,
  onClose,
  order,
  defaultTab = "credentials",
  deliveryRefreshKey = 0,
  onCompleteOrder,
  onCompleteOrderManually,
  deliveryIssueAction,
  isCompletingOrder = false,
  onDeliveryFinished,
  onStateChanged,
}: AccountToolsModalProps) {
  const [deliveryState, setDeliveryState] = useState<DeliveryStateView | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, DraftFields>>({});
  const [otpById, setOtpById] = useState<Record<string, string>>({});
  const [quickPaste, setQuickPaste] = useState("");
  // The chat's transformed phone frame would otherwise become the containing
  // block for this fixed overlay. Track the visual viewport once, at body level.
  const frame = usePhoneFrame(isOpen);
  const compact = typeof frame?.height === "number" && frame.height < 500;
  const dialogRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);

  const revealPaste = useCallback(() => {
    const input = pasteRef.current;
    const scroller = compact ? dialogRef.current : contentRef.current;
    if (!input || !scroller || document.activeElement !== input) return;
    // Move only this sheet. scrollIntoView also pans the page on iOS.
    const bounds = scroller.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    const section = input.parentElement!.getBoundingClientRect();
    const bottom = field.bottom - bounds.bottom + 8;
    const top = section.top - bounds.top;
    if (bottom > 0) scroller.scrollTop += bottom;
    else if (top < 0 && field.bottom - section.top + 8 <= bounds.height) scroller.scrollTop += top;
    else if (field.top < bounds.top) scroller.scrollTop += field.top - bounds.top - 4;
  }, [compact]);

  useLayoutEffect(revealPaste, [revealPaste, frame?.height, frame?.transform]);
  const [preview, setPreview] = useState<PreviewItem[]>([]);
  const [isQuickPasting, setIsQuickPasting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingIds, setSavingIds] = useState<Record<string, boolean>>({});
  const [showPassword, setShowPassword] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pasteInFlight = useRef(false);
  const deliveryStateRef = useRef<DeliveryStateView | null>(null);
  const draftsRef = useRef<Record<string, DraftFields>>({});
  const saveChainRef = useRef<Promise<DeliveryStateView | null>>(Promise.resolve(null));

  // The tool stays mounted for the active conversation. Only prefetch the
  // admin-only names. Opening the sheet is still the first preparation action.
  const previewOrderId =
    order?.paymentStatus === "paid" &&
    !["completed", "cancelled"].includes(order.status) &&
    order.items?.some((item) => isDigitalOrderKind(item.kind))
      ? order.id
      : null;
  useEffect(() => {
    if (!previewOrderId) return;
    const request = new AbortController();
    void fetch(`/api/admin/orders?deliveryPreview=1&orderId=${encodeURIComponent(previewOrderId)}`, {
      credentials: "include",
      cache: "no-store",
      signal: request.signal,
    })
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { orderId: string; items: PreviewItem[] };
        if (
          !request.signal.aborted &&
          !deliveryStateRef.current &&
          data.orderId === previewOrderId &&
          Array.isArray(data.items)
        ) {
          setPreview(data.items);
        }
      })
      .catch(() => {
        // Optional. The normal opening request also returns the names.
      });
    return () => request.abort();
  }, [previewOrderId]);

  const applyState = useCallback(
    (next: DeliveryStateView, preserveDirty = false) => {
      deliveryStateRef.current = next;
      setDeliveryState(next);
      setPreview(next.orderItems);
      const result: Record<string, DraftFields> = {};
      for (const item of next.deliveryItems) {
        const pending = draftsRef.current[item.id];
        result[item.id] =
          preserveDirty && pending?.dirty
            ? pending
            : {
                username: item.username,
                password: item.password,
                dirty: false,
              };
      }
      draftsRef.current = result;
      setDrafts(result);
      setSelectedId((current) => {
        if (current && next.deliveryItems.some((item) => item.id === current)) return current;
        const preferred =
          defaultTab === "otp"
            ? next.deliveryItems.find((item) => item.status === "proof_received")
            : next.deliveryItems.find(
                (item) => item.orderItemId && !["otp_sent", "completed"].includes(item.status),
              );
        return preferred?.id || next.deliveryItems[0]?.id || "";
      });
    },
    [defaultTab],
  );

  const activeLoad = useRef<AbortController | null>(null);
  const refreshSeen = useRef(deliveryRefreshKey);
  const loadState = useCallback(
    async (background = false) => {
      if (!order?.id) return;
      activeLoad.current?.abort();
      const request = new AbortController();
      activeLoad.current = request;
      setError(null);
      try {
        const response = await fetch(
          background
            ? `/api/admin/orders?delivery=1&orderId=${encodeURIComponent(order.id)}`
            : "/api/admin/orders",
          {
            credentials: "include",
            cache: "no-store",
            signal: request.signal,
            ...(!background && {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "begin_preparation", orderId: order.id }),
            }),
          },
        );
        const payload = await readJsonResponse(response);
        if (!payload.state || payload.state.orderId !== order.id)
          throw new Error("لم تُرجع الخدمة حالة تجهيز صالحة");
        if (!request.signal.aborted) applyState(payload.state, background);
      } catch (loadError) {
        if (request.signal.aborted) return;
        setError(loadError instanceof Error ? loadError.message : "تعذر تحميل بيانات التجهيز");
      }
    },
    [applyState, order?.id],
  );

  useEffect(() => {
    if (isOpen) {
      void loadState();
    } else {
      // Never offer actions against the previous snapshot while reopening.
      setDeliveryState(null);
      setError(null);
    }
    return () => activeLoad.current?.abort();
  }, [isOpen, loadState]);

  /*
    Live, while it is open.

    Delivery state changed under this screen all the time and the screen never
    said so: the member uploads the login proof and the slot becomes eligible
    for its OTP, but the tool kept showing «بانتظار الإثبات» until the admin
    closed it and opened it again. `deliveryRefreshKey` is bumped by the inbox
    whenever a realtime message arrives from the member on this thread, so the
    reload happens for the reason it should — something actually changed —
    rather than on a timer that is wrong in both directions.

    Never while a field is being edited: `busyId` is set for the whole of an
    action, and a reload mid-action would replace a draft the admin is still
    typing with what the server last saw.
  */
  useEffect(() => {
    if (!isOpen) {
      refreshSeen.current = deliveryRefreshKey;
      return;
    }
    if (
      !deliveryState ||
      !deliveryRefreshKey ||
      busyId ||
      isQuickPasting ||
      refreshSeen.current === deliveryRefreshKey
    )
      return;
    refreshSeen.current = deliveryRefreshKey;
    void loadState(true);
  }, [isOpen, deliveryState, deliveryRefreshKey, busyId, isQuickPasting, loadState]);

  useEffect(
    () => () => {
      for (const timer of timersRef.current.values()) clearTimeout(timer);
      timersRef.current.clear();
    },
    [],
  );

  const postAction = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!order?.id) throw new Error("الطلب غير مرتبط بالمحادثة");
      const response = await fetch("/api/admin/orders", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          threadId: order.threadId,
          ...payload,
        }),
      });
      return readJsonResponse(response);
    },
    [order?.id, order?.threadId],
  );

  const saveOneDraft = useCallback(
    (deliveryItemId: string, fields?: DraftFields): Promise<DeliveryStateView | null> => {
      const snapshot = fields || draftsRef.current[deliveryItemId];
      if (!snapshot?.dirty) {
        return saveChainRef.current.then(() => deliveryStateRef.current);
      }

      const task = saveChainRef.current
        .catch(() => null)
        .then(async () => {
          setSavingIds((value) => ({ ...value, [deliveryItemId]: true }));
          try {
            const result = await postAction({
              action: "save_delivery_draft",
              deliveryItemId,
              email: snapshot.username,
              password: snapshot.password,
            });
            if (result.state) applyState(result.state, true);
            setDrafts((value) => {
              const latest = value[deliveryItemId];
              if (
                !latest ||
                latest.username !== snapshot.username ||
                latest.password !== snapshot.password
              ) {
                return value;
              }
              const next = {
                ...value,
                [deliveryItemId]: { ...latest, dirty: false },
              };
              draftsRef.current = next;
              return next;
            });
            onStateChanged?.();
            return result.state || deliveryStateRef.current;
          } finally {
            setSavingIds((value) => ({ ...value, [deliveryItemId]: false }));
          }
        });
      saveChainRef.current = task.catch(() => deliveryStateRef.current);
      return task;
    },
    [applyState, onStateChanged, postAction],
  );

  const scheduleDraftSave = useCallback(
    (deliveryItemId: string, next: Omit<DraftFields, "dirty">) => {
      const fields: DraftFields = { ...next, dirty: true };
      const nextDrafts = { ...draftsRef.current, [deliveryItemId]: fields };
      draftsRef.current = nextDrafts;
      setDrafts(nextDrafts);
      const previousTimer = timersRef.current.get(deliveryItemId);
      if (previousTimer) clearTimeout(previousTimer);
      const timer = setTimeout(() => {
        timersRef.current.delete(deliveryItemId);
        void saveOneDraft(deliveryItemId, fields).catch((saveError) => {
          toast.error(saveError instanceof Error ? saveError.message : "فشل الحفظ التلقائي");
        });
      }, 450);
      timersRef.current.set(deliveryItemId, timer);
    },
    [saveOneDraft],
  );

  const flushDraft = useCallback(
    async (deliveryItemId: string) => {
      const timer = timersRef.current.get(deliveryItemId);
      if (timer) {
        clearTimeout(timer);
        timersRef.current.delete(deliveryItemId);
      }
      return saveOneDraft(deliveryItemId, draftsRef.current[deliveryItemId]);
    },
    [saveOneDraft],
  );

  const handleClose = async () => {
    const dirtyIds = Object.entries(draftsRef.current)
      .filter(([, fields]) => fields.dirty)
      .map(([id]) => id);
    try {
      await Promise.all(dirtyIds.map((id) => flushDraft(id)));
      onClose();
    } catch (closeError) {
      toast.error(closeError instanceof Error ? closeError.message : "لم يكتمل حفظ المسودات");
    }
  };

  const selected = useMemo(
    () => deliveryState?.deliveryItems.find((item) => item.id === selectedId) || null,
    [deliveryState?.deliveryItems, selectedId],
  );
  const selectedDraft = selected ? drafts[selected.id] : undefined;

  /*
    A delivery item names its order item; the order item carries the selection
    and the Chinese name. One index, so the three lookups below are not three
    scans per card.
  */
  const orderItemById = useMemo(() => {
    const map = new Map<string, DeliveryStateView["orderItems"][number]>();
    if (deliveryState) {
      for (const item of deliveryState.orderItems) map.set(item.id, item);
      return map;
    }
    const lines = new Map(order?.items?.map((item) => [item.id, item]));
    for (const item of preview) {
      const line = lines.get(item.id);
      if (!line || String(line.productId) !== item.productId || !isDigitalOrderKind(line.kind))
        continue;
      map.set(item.id, {
        ...item,
        kind: line.kind,
        quantity: line.quantity,
        selection: readOrderItemSelection(line.meta),
      });
    }
    return map;
  }, [deliveryState, order?.items, preview]);

  const selectionFor = useCallback(
    (orderItemId: string | null) => {
      const item = orderItemId ? orderItemById.get(orderItemId) : undefined;
      return item ? selectionLine(item.selection) : "";
    },
    [orderItemById],
  );

  const quantityFor = useCallback(
    (orderItemId: string | null) => {
      const item = orderItemId ? orderItemById.get(orderItemId) : undefined;
      return item?.quantity ?? 1;
    },
    [orderItemById],
  );

  const supplierNameFor = useCallback(
    (orderItemId: string | null) => {
      const item = orderItemId ? orderItemById.get(orderItemId) : undefined;
      return item?.supplierNameZhCn ?? "";
    },
    [orderItemById],
  );

  /*
    The picture the ORDER recorded, not the one the catalogue holds today.

    An order is a record of what was sold. Re-arting a product must not change
    what an old order shows, for the same reason re-pricing one must not change
    its margin — so this reads `order.items`, the snapshot taken at checkout,
    and matches by the order-item id the delivery slot carries. The fallback on
    `productId` covers orders whose slots predate that id.
  */
  const artworkFor = useCallback(
    (orderItemId: string | null): { image: string; productId: string } => {
      if (!orderItemId) return { image: "", productId: "" };
      const byId = order?.items?.find((it) => String(it.id) === String(orderItemId));
      if (byId?.image)
        return {
          image: resolvePurchaseImage({ ...byId }).url,
          productId: String(byId.productId || ""),
        };
      const productId = byId?.productId || orderItemById.get(orderItemId)?.productId;
      if (!productId) return { image: "", productId: "" };
      const byProduct = order?.items?.find(
        (it) => String(it.productId) === String(productId) && !!it.image,
      );
      return {
        image: resolvePurchaseImage({ ...byId, ...byProduct, image: byProduct?.image || orderItemById.get(orderItemId)?.image }).url,
        productId: String(productId),
      };
    },
    [order?.items, orderItemById],
  );

  // Log the catalogue gap without ever substituting the English name.
  const reportMissingSupplierName = useCallback(
    (orderItemId: string | null) => {
      const item = orderItemId ? orderItemById.get(orderItemId) : undefined;
      console.warn("[delivery:supplier_name_zh_missing]", {
        orderItemId,
        productId: item?.productId ?? "",
        productTitle: item?.productTitle ?? "",
      });
    },
    [orderItemById],
  );
  const mappedItems = useMemo(
    () => deliveryState?.deliveryItems.filter((item) => Boolean(item.orderItemId)) || [],
    [deliveryState?.deliveryItems],
  );
  // Show one copy target per purchase while waiting for the actual slots.
  // These rows have no delivery id, draft, status or send action.
  const gameCards = deliveryState
    ? mappedItems
    : Array.from(orderItemById.values(), (item) => ({
        id: null,
        orderItemId: item.id,
        productTitle: item.productTitle,
        slotNumber: null,
        status: null,
      }));
  const unmappedItems = useMemo(
    () => deliveryState?.deliveryItems.filter((item) => item.status === "needs_mapping") || [],
    [deliveryState?.deliveryItems],
  );
  const canCompleteOrder = useMemo(() => {
    const active = deliveryState?.deliveryItems.filter((item) => !item.archivedAt) || [];
    const expected = active.filter((item) => Boolean(item.orderItemId));
    return (
      expected.length > 0 &&
      active.every((item) => item.status !== "needs_mapping") &&
      expected.every((item) => item.status === "otp_sent" || item.status === "completed")
    );
  }, [deliveryState?.deliveryItems]);

  /*
    The slots the manual door would force to `completed` — the same set the
    strict button is refusing over. Shown in the confirmation so the admin
    reads the number before typing the order code, not after.
  */
  const pendingExpectedCount = useMemo(() => {
    const active = deliveryState?.deliveryItems.filter((item) => !item.archivedAt) || [];
    return active.filter(
      (item) =>
        Boolean(item.orderItemId) && item.status !== "otp_sent" && item.status !== "completed",
    ).length;
  }, [deliveryState?.deliveryItems]);

  const handleQuickPaste = useCallback(async () => {
    const rawText = quickPaste.trim();
    if (!deliveryState || !rawText || isQuickPasting || pasteInFlight.current) return;
    pasteInFlight.current = true;
    setIsQuickPasting(true);
    try {
      for (const timer of timersRef.current.values()) clearTimeout(timer);
      timersRef.current.clear();
      const dirtyDrafts = Object.entries(draftsRef.current).filter(([, fields]) => fields.dirty);
      await Promise.all(dirtyDrafts.map(([id, fields]) => saveOneDraft(id, fields)));
      const result = await postAction({
        action: "delivery_quick_paste",
        rawText,
      });
      if (result.state) applyState(result.state);
      setQuickPaste((current) => (current.trim() === rawText ? "" : current));
      toast.success(
        `تم حفظ ${result.extracted || 0} حساب في D1: ${result.mapped || 0} مطابق، ${
          result.needsMapping || 0
        } يحتاج ربطًا`,
      );
      if (result.skipped?.length) toast.warning(`تعذر استخراج ${result.skipped.length} سطر`);
      onStateChanged?.();
    } catch (pasteError) {
      toast.error(pasteError instanceof Error ? pasteError.message : "فشل اللصق السريع");
    } finally {
      pasteInFlight.current = false;
      setIsQuickPasting(false);
    }
  }, [applyState, deliveryState, isQuickPasting, onStateChanged, postAction, quickPaste, saveOneDraft]);

  const mapItem = async (sourceDeliveryItemId: string, targetDeliveryItemId: string) => {
    setBusyId(sourceDeliveryItemId);
    try {
      const result = await postAction({
        action: "map_delivery_item",
        sourceDeliveryItemId,
        targetDeliveryItemId,
      });
      if (result.state) applyState(result.state);
      setSelectedId(targetDeliveryItemId);
      toast.success("تم ربط الحساب باللعبة المحددة وحفظه");
      onStateChanged?.();
    } catch (mapError) {
      toast.error(mapError instanceof Error ? mapError.message : "تعذر ربط الحساب");
    } finally {
      setBusyId(null);
    }
  };

  const sendCredentials = async () => {
    if (!selected) return;
    setBusyId(selected.id);
    try {
      await flushDraft(selected.id);
      const result = await postAction({
        action: "send_delivery_credentials",
        deliveryItemId: selected.id,
      });
      if (result.state) applyState(result.state);
      if (result.nextReadyDeliveryItemId) {
        setSelectedId(result.nextReadyDeliveryItemId);
        toast.success("تم إرسال هذا الحساب والانتقال إلى الحساب الجاهز التالي");
      } else {
        toast.success("تم إرسال بيانات هذا الحساب. لا يوجد حساب آخر جاهز للإرسال الآن.");
      }
      onStateChanged?.();
    } catch (sendError) {
      toast.error(sendError instanceof Error ? sendError.message : "فشل إرسال الحساب");
    } finally {
      setBusyId(null);
    }
  };

  const sendOtp = async () => {
    if (!selected) return;
    const code = (otpById[selected.id] || "").trim();
    if (!code) {
      toast.error("أدخل كود OTP");
      return;
    }
    setBusyId(selected.id);
    try {
      const result = await postAction({
        action: "send_delivery_otp",
        deliveryItemId: selected.id,
        code,
      });
      if (result.state) applyState(result.state);
      setOtpById((value) => ({ ...value, [selected.id]: "" }));
      onStateChanged?.();
      /*
        Four outcomes, and they call for different things from the admin, so
        they get four different sentences rather than one that covers them
        all. The server decides which happened — see sendDeliveryOtp — and
        this only reports it.
      */
      if (result.orderFinished) {
        toast.success("تم إرسال آخر OTP واكتمل الطلب وخرج من طابور التجهيز");
        onDeliveryFinished?.({ nextOrder: result.nextOrder });
        onClose();
      } else if (result.sentNextCredentials && result.nextReadyDeliveryItemId) {
        // Already with the member. The admin's next job is its OTP, not its send.
        setSelectedId(result.nextReadyDeliveryItemId);
        toast.success("تم إرسال OTP، وأُرسل الحساب الجاهز التالي للعميل مباشرة");
      } else if (result.nextReadyDeliveryItemId) {
        /*
          The chained send did not happen — the slot stopped being ready
          between the OTP and the attempt. Selected, not sent, and said so,
          because "sent" and "ready to send" are not the same screen.
        */
        setSelectedId(result.nextReadyDeliveryItemId);
        toast.success("تم إرسال OTP. الحساب التالي جاهز — راجعه ثم أرسله.");
      } else {
        toast.success("تم إرسال OTP لهذا الحساب. الطلب ينتظر بقية العناصر.");
      }
    } catch (otpError) {
      toast.error(otpError instanceof Error ? otpError.message : "فشل إرسال OTP");
    } finally {
      setBusyId(null);
    }
  };

  const sendCode = async () => {
    if (!selected || !selectedDraft?.username.trim()) return;
    setBusyId(selected.id);
    try {
      await flushDraft(selected.id);
      const result = await postAction({
        action: "send_delivery_code",
        deliveryItemId: selected.id,
        code: selectedDraft.username,
        pin: selectedDraft.password || undefined,
      });
      if (result.state) applyState(result.state);
      onStateChanged?.();
      if (result.orderFinished) {
        toast.success("تم إرسال آخر كود وإخراج الطلب من طابور التجهيز");
        onDeliveryFinished?.({ nextOrder: result.nextOrder });
        onClose();
      } else {
        toast.success("تم إرسال الكود لهذا العنصر");
      }
    } catch (codeError) {
      toast.error(codeError instanceof Error ? codeError.message : "فشل إرسال الكود");
    } finally {
      setBusyId(null);
    }
  };

  // Credentials and game titles share the mobile clipboard fallback.
  const copyValue = async (value: string, key: string) => {
    if (!value) return;
    const ok = await copySilently(value);
    if (!ok) {
      toast.error("تعذّر النسخ، انسخه يدويًا");
      return;
    }
    setCopied(key);
    toast.success("تم النسخ");
    setTimeout(() => setCopied(null), 1400);
  };

  const generatePassword = () => {
    if (!selected || !selectedDraft) return;
    const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let generated = "";
    for (let index = 0; index < 12; index += 1) {
      generated += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    scheduleDraftSave(selected.id, {
      username: selectedDraft.username,
      password: generated,
    });
    toast.success("تم توليد كلمة مرور جديدة");
  };

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      style={frame}
      className="fixed inset-x-0 top-0 z-50 flex items-end justify-center overflow-clip overscroll-none bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      dir="rtl"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="أداة تسليم الطلب"
        className={`flex h-[min(94dvh,100%)] w-full max-w-3xl flex-col overscroll-contain rounded-t-2xl border border-border bg-card shadow-2xl sm:h-[min(90vh,100%,850px)] sm:rounded-2xl ${compact ? "overflow-y-auto" : "overflow-clip"}`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border bg-muted/20 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="rounded-xl bg-amber-500/10 p-2 text-amber-500">
              <Key className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-foreground">أداة تسليم الطلب</h3>
                <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                  #{deliveryState?.orderCode || order?.code || "—"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                اضغط على اسم اللعبة لنسخ اسمها بالصينية
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClose()}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          ref={contentRef}
          className={`space-y-5 p-4 sm:p-6 ${compact ? "flex-none" : "min-h-0 flex-1 overflow-y-auto overscroll-contain"}`}
        >
          {error && (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
              <div className="flex items-center gap-2 font-bold">
                <AlertCircle className="h-4 w-4" />
                {error}
              </div>
              <button
                type="button"
                onClick={() => void loadState(Boolean(deliveryState))}
                className="mt-3 inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" /> إعادة المحاولة
              </button>
            </div>
          )}
          {order ? (
            <>
              {deliveryState ? (
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                    تم تجهيز {deliveryState.progress.prepared} من {deliveryState.progress.total}
                  </div>
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    تم تسليم {deliveryState.progress.delivered} من {deliveryState.progress.total}
                  </div>
                </div>
              ) : !error ? (
                <div role="status" className="flex h-9 items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> جارٍ تحديث المسودات…
                </div>
              ) : null}

              <div className="space-y-2 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                    <ClipboardPaste className="h-4 w-4" /> اللصق السريع
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleQuickPaste()}
                    disabled={!deliveryState || !quickPaste.trim() || isQuickPasting}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {isQuickPasting ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Check className="h-3 w-3" />
                    )}{" "}
                    استخراج وحفظ
                  </button>
                </div>
                <textarea
                  ref={pasteRef}
                  onFocus={revealPaste}
                  aria-label="اللصق السريع"
                  autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} style={{overflowAnchor:"none"}}
                  value={quickPaste}
                  onChange={(event) => {
                    setQuickPaste(event.target.value);
                  }}
                  rows={3}
                  dir="ltr"
                  placeholder="ttxx7834 密码 a8dqq9sr 运动switch&#10;rrtt8896 密码 45g54pby 朋友收集 梦想生活"
                  className="w-full resize-y rounded-xl border border-border bg-background p-2.5 font-mono text-base sm:text-xs leading-relaxed text-foreground outline-hidden focus:ring-2 focus:ring-amber-500/30"
                />
                <p className="text-[10px] text-muted-foreground">
                  كل سطر يُحفظ كسجل مستقل. السطر غير الموثوق لا يُوزع على أي لعبة.
                </p>
              </div>

              {unmappedItems.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-red-500/30 bg-red-500/5 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-red-700 dark:text-red-300">
                    <AlertCircle className="h-4 w-4" />
                    {unmappedItems.length} حساب يحتاج ربطًا يدويًا
                  </div>
                  {unmappedItems.map((source) => {
                    const availableTargets = mappedItems.filter((target) => {
                      const draft = drafts[target.id];
                      return (
                        ["draft", "ready"].includes(target.status) &&
                        !(draft?.username || target.username)
                      );
                    });
                    return (
                      <div key={source.id} className="rounded-xl border border-border bg-card p-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono font-bold" dir="ltr">
                            {source.username}
                          </span>
                          <span className="text-red-600">
                            الكشف: {source.detectedGame || "لم يُتعرف على لعبة"}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {availableTargets.length ? (
                            availableTargets.map((target) => (
                              <button
                                type="button"
                                key={target.id}
                                disabled={busyId === source.id}
                                onClick={() => void mapItem(source.id, target.id)}
                                className="rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px] font-bold text-primary disabled:opacity-50 cursor-pointer"
                              >
                                {target.productTitle}{" "}
                                {target.slotNumber ? `#${target.slotNumber}` : ""}
                                {/*
                                  Two lines of the same game — one offline, one
                                  online — are identical by title, and that is
                                  exactly when a wrong mapping gets confirmed.
                                */}
                                {selectionFor(target.orderItemId) ? (
                                  <span className="mt-0.5 block text-[9px] font-bold">
                                    {selectionFor(target.orderItemId)}
                                  </span>
                                ) : null}
                              </button>
                            ))
                          ) : (
                            <span className="text-[11px] text-muted-foreground">
                              لا توجد خانة لعبة فارغة؛ راجع عدد عناصر الطلب.
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Gamepad2 className="h-4 w-4 text-primary" /> الألعاب وعناصر التسليم
                  </span>
                  {deliveryState && <span>{mappedItems.length} خانة مستقلة</span>}
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {gameCards.map((item) => (
                    <button
                      type="button"
                      key={`${item.orderItemId}:${item.slotNumber || 1}`}
                      onClick={() => item.id && setSelectedId(item.id)}
                      className={`flex min-w-[185px] max-w-full items-start gap-2 rounded-xl border px-3 py-2 text-right transition-colors cursor-pointer ${
                        selectedId === item.id
                          ? "border-primary bg-primary/10"
                          : "border-border bg-card hover:bg-muted/50"
                      }`}
                    >
                      {/*
                        No `productId` here on purpose: this chip is a button,
                        and an anchor inside a button is invalid HTML that
                        browsers resolve by dropping one of the two. The chip's
                        own click selects the slot, which is what an admin
                        reaching for it wants.
                      */}
                      <PrepThumbnail
                        image={artworkFor(item.orderItemId).image}
                        title={item.productTitle}
                      />
                      <span className="min-w-0 flex-1">
                        <SupplierNameCopy
                          supplierName={supplierNameFor(item.orderItemId)}
                          onMissing={() => reportMissingSupplierName(item.orderItemId)}
                          className="flex items-center gap-1 text-[11px] font-bold text-foreground"
                        >
                          <span dir="auto" className="truncate">{item.productTitle}</span>
                        </SupplierNameCopy>
                        {item.status && (
                          <span className="mt-0.5 block text-[10px] text-muted-foreground">
                            #{item.slotNumber || 1} • {STATUS_LABEL[item.status]}
                          </span>
                        )}
                        {/*
                        What was actually sold. The title alone is not enough
                        to prepare an account: an offline account and an online
                        one are different products behind the same name.
                      */}
                        {selectionFor(item.orderItemId) ? (
                          <span className="mt-0.5 block truncate text-[10px] font-bold text-primary">
                            {selectionFor(item.orderItemId)}
                            {quantityFor(item.orderItemId) > 1
                              ? ` ×${quantityFor(item.orderItemId)}`
                              : ""}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {selected && selected.orderItemId && selectedDraft && (
                <div className="space-y-4 rounded-2xl border border-border bg-muted/10 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 max-w-full">
                      <span className="text-[10px] font-bold text-muted-foreground">
                        اسم اللعبة
                      </span>
                      <div className="mt-1 flex items-center gap-2 text-sm font-black text-foreground">
                        {/*
                          Here the thumbnail IS a link — this is a heading, not
                          a button — so one tap opens the product page for a
                          closer look at what is being prepared.
                        */}
                        <PrepThumbnail
                          image={artworkFor(selected.orderItemId).image}
                          productId={artworkFor(selected.orderItemId).productId}
                          title={selected.productTitle}
                          size="md"
                        />
                        <Gamepad2 className="h-4 w-4 shrink-0 text-primary" />
                        <SupplierNameCopy
                          key={selected.id}
                          supplierName={supplierNameFor(selected.orderItemId)}
                          onMissing={() => reportMissingSupplierName(selected.orderItemId)}
                          className="flex min-w-0 cursor-pointer items-center gap-1"
                        >
                          <span dir="auto" className="min-w-0 text-start [overflow-wrap:anywhere]">
                            {selected.productTitle}
                          </span>
                        </SupplierNameCopy>
                      </div>
                      {/*
                        The selection, from the order's own snapshot — not from
                        the product as it stands today, so editing a product
                        cannot change what an old order says was sold.
                      */}
                      {selectionFor(selected.orderItemId) ? (
                        <div className="mt-1 text-[11px] font-bold text-primary">
                          {selectionFor(selected.orderItemId)}
                        </div>
                      ) : null}
                      <div className="mt-0.5 text-[10px] text-muted-foreground">
                        الكمية: {quantityFor(selected.orderItemId)} • رقم العنصر:{" "}
                        <span dir="ltr">{selected.orderItemId ?? "—"}</span>
                      </div>
                    </div>
                    <span className="rounded-full border border-border bg-card px-2.5 py-1 text-[10px] font-bold text-muted-foreground">
                      {STATUS_LABEL[selected.status]}
                    </span>
                  </div>

                  {isCodeKind(selected.kind) ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1.5 text-xs font-bold">
                        <span>كود التفعيل</span>
                        <input
                          dir="ltr"
                          value={selectedDraft.username}
                          disabled={LOCKED_STATUSES.has(selected.status)}
                          onChange={(event) =>
                            scheduleDraftSave(selected.id, {
                              username: event.target.value,
                              password: selectedDraft.password,
                            })
                          }
                          className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs disabled:opacity-60"
                        />
                      </label>
                      <label className="space-y-1.5 text-xs font-bold">
                        <span>PIN اختياري</span>
                        <input
                          dir="ltr"
                          value={selectedDraft.password}
                          disabled={LOCKED_STATUSES.has(selected.status)}
                          onChange={(event) =>
                            scheduleDraftSave(selected.id, {
                              username: selectedDraft.username,
                              password: event.target.value,
                            })
                          }
                          className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs disabled:opacity-60"
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1.5 text-xs font-bold">
                        <span>البريد الإلكتروني / اسم المستخدم</span>
                        <div className="relative">
                          <input
                            dir="ltr"
                            value={selectedDraft.username}
                            disabled={LOCKED_STATUSES.has(selected.status)}
                            onChange={(event) =>
                              scheduleDraftSave(selected.id, {
                                username: event.target.value,
                                password: selectedDraft.password,
                              })
                            }
                            onBlur={() => void flushDraft(selected.id)}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 pl-8 font-mono text-xs disabled:opacity-60"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void copyValue(selectedDraft.username, `user-${selected.id}`)
                            }
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            {copied === `user-${selected.id}` ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </label>
                      <label className="space-y-1.5 text-xs font-bold">
                        <span className="flex items-center justify-between">
                          كلمة المرور
                          {!LOCKED_STATUSES.has(selected.status) && (
                            <button
                              type="button"
                              onClick={generatePassword}
                              className="text-[10px] text-primary cursor-pointer hover:underline font-bold"
                            >
                              توليد
                            </button>
                          )}
                        </span>
                        <div className="relative">
                          <input
                            type={showPassword ? "text" : "password"}
                            dir="ltr"
                            value={selectedDraft.password}
                            disabled={LOCKED_STATUSES.has(selected.status)}
                            onChange={(event) =>
                              scheduleDraftSave(selected.id, {
                                username: selectedDraft.username,
                                password: event.target.value,
                              })
                            }
                            onBlur={() => void flushDraft(selected.id)}
                            className="w-full rounded-xl border border-border bg-background px-3 py-2 pl-9 font-mono text-xs disabled:opacity-60"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((value) => !value)}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            {showPassword ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </label>
                    </div>
                  )}

                  <div className="flex min-h-5 items-center gap-1.5 text-[10px] text-muted-foreground">
                    {savingIds[selected.id] ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" /> جارٍ حفظ مسودة هذه اللعبة في
                        D1...
                      </>
                    ) : selectedDraft.dirty ? (
                      "بانتظار الحفظ التلقائي..."
                    ) : (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-emerald-500" /> المسودة محفوظة على
                        الخادم
                      </>
                    )}
                  </div>

                  {!isCodeKind(selected.kind) && (
                    <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 p-3">
                      <div className="mb-2 flex items-center justify-between text-xs font-bold text-blue-800 dark:text-blue-300">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck className="h-4 w-4" /> OTP لهذا الحساب
                        </span>
                        {selected.proofReceivedAt ? "تم استلام الإثبات" : "ينتظر إثبات العميل"}
                      </div>
                      <div className="flex gap-2">
                        <input
                          dir="ltr"
                          value={otpById[selected.id] || ""}
                          onChange={(event) =>
                            setOtpById((value) => ({
                              ...value,
                              [selected.id]: event.target.value,
                            }))
                          }
                          disabled={selected.status !== "proof_received"}
                          placeholder="أدخل OTP"
                          className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs tracking-widest disabled:opacity-50"
                        />
                        <button
                          type="button"
                          onClick={() => void sendOtp()}
                          disabled={
                            selected.status !== "proof_received" ||
                            !(otpById[selected.id] || "").trim() ||
                            busyId === selected.id
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
                        >
                          {busyId === selected.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}{" "}
                          إرسال OTP
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">بانتظار بيانات الطلب…</p>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-muted/20 p-4">
          <button
            type="button"
            onClick={() => void handleClose()}
            className="px-4 py-2 text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
          >
            إغلاق
          </button>
          <div className="flex items-center gap-2">
            {/*
              Offered whenever the strict button is refusing — that refusal is
              exactly the state an admin who delivered by hand lands in, and
              without this the order has no way out of the tool.
            */}
            {!deliveryIssueAction && deliveryState && order && onCompleteOrderManually && !canCompleteOrder ? (
              <button
                type="button"
                onClick={() =>
                  onCompleteOrderManually({
                    orderId: order.id,
                    code: order.code || order.id,
                    pendingCount: pendingExpectedCount,
                    unmappedCount: unmappedItems.length,
                  })
                }
                disabled={isCompletingOrder}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/15 px-3.5 py-2.5 text-xs font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 disabled:opacity-40 cursor-pointer"
                title="للطلبات التي سلّمتها بنفسك خارج الأداة"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> إكمال يدوي
              </button>
            ) : null}
            {deliveryIssueAction || (canCompleteOrder && order && onCompleteOrder ? (
              <button
                type="button"
                onClick={() => void onCompleteOrder(order.id)}
                disabled={isCompletingOrder}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                {isCompletingOrder ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}{" "}
                إكمال الطلب والانتقال للتالي
              </button>
            ) : selected && selectedDraft && isCodeKind(selected.kind) ? (
              <button
                type="button"
                onClick={() => void sendCode()}
                disabled={
                  !selectedDraft.username.trim() ||
                  LOCKED_STATUSES.has(selected.status) ||
                  busyId === selected.id
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-5 py-2.5 text-xs font-bold text-background disabled:opacity-40 cursor-pointer"
              >
                {busyId === selected.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Ticket className="h-3.5 w-3.5" />
                )}{" "}
                إرسال كود هذا العنصر
              </button>
            ) : selected ? (
              <button
                type="button"
                onClick={() => void sendCredentials()}
                disabled={
                  selected.status !== "ready" ||
                  busyId === selected.id ||
                  Boolean(savingIds[selected.id])
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-5 py-2.5 text-xs font-bold text-background disabled:opacity-40 cursor-pointer"
              >
                {busyId === selected.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}{" "}
                إرسال الحساب المحدد
              </button>
            ) : null)}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default AccountToolsModal;
