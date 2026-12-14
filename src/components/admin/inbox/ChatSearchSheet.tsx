import { useInfiniteQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Clock,
  Copy,
  Info,
  KeyRound,
  MessageSquare,
  Package,
  Search,
  User,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  Button,
  EmptyState,
  FilterChip,
  IconButton,
  LoadingLabel,
  OverflowMenu,
  SelectInput,
  Sheet,
  Skeleton,
  StatusBadge,
  TextInput,
  formatDate,
  formatRelative,
} from "@/components/admin/kit";
import type {
  ChatSearchHit,
  ChatSearchKind,
  ChatSearchMember,
  ChatSearchOrderRef,
  ChatSearchSnippet,
  ChatSearchThreadHit,
} from "@/lib/chat-search/types";
import { cn } from "@/lib/utils";

import {
  DATE_RANGES,
  KIND_FILTERS,
  SENDER_LABEL,
  dateFilter,
  deliveryStatusLabel,
  fetchChatSearch,
  fieldLabel,
  forgetSearch,
  kindLabel,
  readRecentSearches,
  rememberSearch,
  snippetPieces,
  type DateRange,
} from "./chatSearchModel";

/** Where a result leads: a conversation, at a message when there is one. */
export interface SearchTarget {
  threadId: string;
  messageId: string | null;
}

const MIN_QUERY = 2;
const DEBOUNCE_MS = 450;

/**
 * «بحث في كل المحادثات» — every conversation the shop has had, open or closed,
 * and every account or code it delivered. An admin finds who has the account
 * «gamer.ali77@…», the conversation of the customer who wrote from 0770…, or
 * where somebody said «ما يشتغل», and taps through to that very message.
 */
export function ChatSearchSheet({
  open,
  onOpenChange,
  seed,
  onOpenResult,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Text to start with (the inbox's own search box, when it found nothing). */
  seed?: string;
  onOpenResult: (target: SearchTarget) => void;
}) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<ChatSearchKind>("all");
  const [range, setRange] = useState<DateRange>("any");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [member, setMember] = useState<ChatSearchMember | null>(null);
  const [order, setOrder] = useState<ChatSearchOrderRef | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // Each opening starts from the seed (or where the admin left off) with the box focused.
  useEffect(() => {
    if (!open) return;
    setRecent(readRecentSearches());
    if (seed !== undefined && seed.trim()) {
      setText(seed);
      setQuery(seed.trim());
    }
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, seed]);

  // Typing searches after a short pause; Enter searches at once.
  useEffect(() => {
    const next = text.trim();
    if (next === query) return;
    const timer = window.setTimeout(() => setQuery(next), next ? DEBOUNCE_MS : 0);
    return () => window.clearTimeout(timer);
  }, [text, query]);

  const dates = useMemo(() => dateFilter(range, custom), [range, custom]);
  const enabled = open && query.length >= MIN_QUERY;
  const search = useInfiniteQuery({
    queryKey: ["admin-chat-search", query, kind, dates.from, dates.to, member?.id, order?.id],
    queryFn: ({ pageParam, signal }) =>
      fetchChatSearch(
        {
          q: query,
          kind,
          ...dates,
          ...(member ? { member: member.id } : {}),
          ...(order ? { order: order.id } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
          limit: 20,
        },
        signal,
      ),
    initialPageParam: "" as string,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    retry: false,
    staleTime: 30_000,
    gcTime: 120_000,
  });

  const pages = search.data?.pages ?? [];
  const results = pages.flatMap((page) => page.results);
  const threads = pages[0]?.threads ?? [];
  const last = pages[pages.length - 1];
  const scan = last?.mode === "scan";

  const remember = () => {
    if (query.length >= MIN_QUERY) setRecent(rememberSearch(query));
  };
  const openTarget = (target: SearchTarget) => {
    remember();
    onOpenResult(target);
  };
  const runNow = (value = text) => {
    const next = value.trim();
    setText(value);
    setQuery(next);
    if (next.length >= MIN_QUERY) setRecent(rememberSearch(next));
  };
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("نُسخ.");
    } catch {
      toast.error("تعذّر النسخ.");
    }
  };

  let body: ReactNode;
  if (!enabled) {
    body = (
      <RecentSearches
        recent={recent}
        onPick={runNow}
        onForget={(q) => setRecent(forgetSearch(q))}
      />
    );
  } else if (search.isPending) {
    body = <ResultSkeleton />;
  } else if (search.isError) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title="تعذّر البحث."
        description={
          (search.error as { status?: number } | null)?.status === 429
            ? "بحثت كثيراً خلال دقيقة. انتظر قليلاً ثم حاول مرة أخرى."
            : "تحقق من الاتصال ثم حاول مرة أخرى."
        }
        action={<Button onClick={() => void search.refetch()}>إعادة المحاولة</Button>}
        compact
      />
    );
  } else {
    body = (
      <div className="space-y-6">
        {scan ? <ScanNotice reason={last?.scanReason} /> : null}

        {threads.length ? (
          <section aria-label="محادثات مطابقة" className="space-y-2">
            <h3 className="text-[13.5px] font-bold text-muted-foreground">المحادثات</h3>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {threads.map((hit) => (
                <ThreadRow
                  key={hit.threadId}
                  hit={hit}
                  onOpen={() => openTarget({ threadId: hit.threadId, messageId: null })}
                />
              ))}
            </ul>
          </section>
        ) : null}

        {results.length ? (
          <section aria-label="نتائج البحث" className="space-y-2">
            {threads.length ? (
              <h3 className="text-[13.5px] font-bold text-muted-foreground">الرسائل والتسليمات</h3>
            ) : null}
            <ul className="space-y-2">
              {results.map((hit) => (
                <ResultCard
                  key={hit.key}
                  hit={hit}
                  onOpen={
                    hit.threadId
                      ? () =>
                          openTarget({
                            threadId: hit.threadId!,
                            messageId: hit.type === "message" ? hit.messageId : null,
                          })
                      : undefined
                  }
                  onCopy={copy}
                  onOnlyMember={
                    hit.member && member?.id !== hit.member.id
                      ? () => setMember(hit.member)
                      : undefined
                  }
                  onOnlyOrder={
                    hit.order && order?.id !== hit.order.id ? () => setOrder(hit.order) : undefined
                  }
                />
              ))}
            </ul>
          </section>
        ) : null}

        {!results.length && !threads.length ? (
          <EmptyState
            icon={Search}
            title={`لا نتائج لـ «${query}».`}
            description={
              scan && search.hasNextPage
                ? "البحث شمل أحدث الرسائل فقط."
                : "جرّب جزءاً أقصر من البريد أو الرقم، أو أزل التصفية."
            }
            compact
          />
        ) : null}

        {search.hasNextPage ? (
          <div className="flex justify-center">
            <Button loading={search.isFetchingNextPage} onClick={() => void search.fetchNextPage()}>
              {scan ? "ابحث في الأقدم" : "عرض المزيد"}
            </Button>
          </div>
        ) : null}
        {search.isFetchingNextPage ? <LoadingLabel /> : null}
      </div>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="بحث في كل المحادثات" size="lg">
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 space-y-2.5 border-b border-border bg-card px-4 pt-4 pb-3">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            runNow();
            inputRef.current?.blur();
          }}
        >
          <TextInput
            ref={inputRef}
            type="search"
            aria-label="ابحث في كل المحادثات"
            placeholder="بريد، هاتف، رقم طلب، اسم أو أي كلمة"
            value={text}
            onChange={(event) => setText(event.target.value)}
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            start={<Search className="h-4 w-4" />}
            end={
              text ? (
                <button
                  type="button"
                  onClick={() => {
                    setText("");
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  className="pointer-events-auto grid h-11 w-11 place-items-center text-muted-foreground hover:text-foreground lg:h-10 lg:w-10"
                  aria-label="مسح البحث"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : undefined
            }
            /* 16px on a phone, or iOS zooms the page on focus. */
            className="text-[16px] lg:text-[14px] [&::-webkit-search-cancel-button]:hidden"
          />
        </form>

        <div
          className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4"
          role="group"
          aria-label="نوع النتيجة"
        >
          {KIND_FILTERS.map((option) => (
            <FilterChip
              key={option.id}
              option={{ id: option.id, label: option.label }}
              active={kind === option.id}
              onToggle={() => setKind(option.id)}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-[9.5rem]">
            <SelectInput
              aria-label="المدة"
              value={range}
              onChange={(event) => setRange(event.target.value as DateRange)}
              className="h-10 text-[14px]"
            >
              {DATE_RANGES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </SelectInput>
          </div>
          {member ? (
            <RemovableChip icon={User} label={member.name} onRemove={() => setMember(null)} />
          ) : null}
          {order ? (
            <RemovableChip icon={Package} label={order.code} ltr onRemove={() => setOrder(null)} />
          ) : null}
        </div>

        {range === "custom" ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-[12.5px] font-semibold text-muted-foreground">
              من
              <TextInput
                type="date"
                value={custom.from}
                max={custom.to || undefined}
                onChange={(event) => setCustom((c) => ({ ...c, from: event.target.value }))}
                className="h-10 text-[16px] lg:text-[14px]"
              />
            </label>
            <label className="space-y-1 text-[12.5px] font-semibold text-muted-foreground">
              إلى
              <TextInput
                type="date"
                value={custom.to}
                min={custom.from || undefined}
                onChange={(event) => setCustom((c) => ({ ...c, to: event.target.value }))}
                className="h-10 text-[16px] lg:text-[14px]"
              />
            </label>
          </div>
        ) : null}
      </div>

      <div className="pt-4" aria-live="polite" aria-busy={search.isFetching}>
        {body}
      </div>
    </Sheet>
  );
}

/* ───────────────────────────── pieces ───────────────────────────── */

function RemovableChip({
  icon: Icon,
  label,
  ltr = false,
  onRemove,
}: {
  icon: typeof User;
  label: string;
  ltr?: boolean;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex h-10 max-w-[14rem] items-center gap-1.5 rounded-full bg-foreground ps-3 pe-1 text-[14px] font-bold text-background lg:h-8 lg:text-[13px]">
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate" dir={ltr ? "ltr" : undefined}>
        {label}
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`إزالة التصفية: ${label}`}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-background/20 lg:h-6 lg:w-6"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

function Marked({ snippet, ltr = false }: { snippet: ChatSearchSnippet; ltr?: boolean }) {
  return (
    <span dir={ltr ? "ltr" : "auto"} className="break-words">
      {snippetPieces(snippet.text, snippet.marks).map((piece, index) =>
        piece.mark ? (
          <mark
            key={index}
            className="rounded-[3px] bg-amber-300/70 px-0.5 text-foreground dark:bg-amber-400/35"
          >
            {piece.text}
          </mark>
        ) : (
          <span key={index}>{piece.text}</span>
        ),
      )}
    </span>
  );
}

const LTR_FIELDS = new Set([
  "email",
  "username",
  "accountUser",
  "code",
  "activationCode",
  "cardCode",
  "orderCode",
  "account",
]);

function ResultCard({
  hit,
  onOpen,
  onCopy,
  onOnlyMember,
  onOnlyOrder,
}: {
  hit: ChatSearchHit;
  onOpen?: (() => void) | undefined;
  onCopy: (value: string) => void;
  onOnlyMember?: (() => void) | undefined;
  onOnlyOrder?: (() => void) | undefined;
}) {
  const isDelivery = hit.type === "delivery";
  const credential = Boolean(hit.copy);
  const badge = isDelivery ? (
    <StatusBadge tone="info">تسليم · {deliveryStatusLabel(hit.status)}</StatusBadge>
  ) : (
    <StatusBadge tone={credential ? "warning" : "neutral"}>{kindLabel(hit.kind)}</StatusBadge>
  );
  const who = hit.member?.name ?? "عضو غير معروف";
  const menu = [
    ...(onOnlyMember
      ? [{ label: "ابحث في محادثات هذا العضو فقط", icon: User, onSelect: onOnlyMember }]
      : []),
    ...(onOnlyOrder
      ? [{ label: "ابحث في هذا الطلب فقط", icon: Package, onSelect: onOnlyOrder }]
      : []),
  ];

  const main = (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {badge}
        <span className="min-w-0 truncate text-[14.5px] font-semibold text-foreground">{who}</span>
        {hit.order?.code ? (
          <span dir="ltr" className="adm-num text-[13px] font-semibold text-muted-foreground">
            {hit.order.code}
          </span>
        ) : null}
      </div>

      {isDelivery && hit.game ? (
        <p className="mt-1 truncate text-[13.5px] text-muted-foreground">{hit.game}</p>
      ) : null}

      {credential ? (
        <p className="mt-1.5 flex min-w-0 items-baseline gap-2 text-[14px]">
          <span className="shrink-0 text-[12.5px] font-semibold text-muted-foreground">
            {fieldLabel(hit.field)}
          </span>
          <span className="min-w-0 truncate font-mono text-[14px] text-foreground">
            <Marked snippet={hit.snippet} ltr />
          </span>
        </p>
      ) : (
        <p className="mt-1.5 line-clamp-3 text-[14px] leading-relaxed text-foreground">
          {hit.field !== "text" ? (
            <span className="me-1.5 text-[12.5px] font-semibold text-muted-foreground">
              {fieldLabel(hit.field)}:
            </span>
          ) : null}
          <Marked snippet={hit.snippet} ltr={LTR_FIELDS.has(hit.field)} />
        </p>
      )}

      <p className="mt-1.5 text-[12.5px] text-muted-foreground">
        {hit.type === "message" ? (
          <>
            {hit.senderRole === "admin" && hit.senderName
              ? hit.senderName
              : (SENDER_LABEL[hit.senderRole] ?? "")}
            {" · "}
          </>
        ) : hit.slot ? (
          <>نسخة {hit.slot} · </>
        ) : null}
        <time dateTime={hit.createdAt} title={formatDate(hit.createdAt, { long: true })}>
          {formatRelative(hit.createdAt)}
        </time>
        {hit.type === "delivery" && hit.archived ? " · مؤرشف" : null}
        {!onOpen ? " · لا محادثة مرتبطة" : null}
      </p>
    </>
  );

  return (
    <li className="flex items-start gap-1 rounded-xl border border-border bg-card">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 rounded-xl px-3.5 py-3 text-start transition-colors hover:bg-[var(--adm-hover)]"
        >
          {main}
        </button>
      ) : (
        <div className="min-w-0 flex-1 px-3.5 py-3">{main}</div>
      )}
      <div className="flex shrink-0 flex-col items-center py-1 pe-1">
        {hit.copy ? (
          <IconButton
            icon={Copy}
            label={`نسخ ${fieldLabel(hit.field)}`}
            onClick={() => onCopy(hit.copy!)}
          />
        ) : null}
        {menu.length ? <OverflowMenu label="خيارات النتيجة" actions={menu} /> : null}
      </div>
    </li>
  );
}

const VIA_LABEL: Record<ChatSearchThreadHit["via"], string> = {
  name: "الاسم",
  phone: "رقم الهاتف",
  email: "البريد",
  order: "رقم الطلب",
};

function ThreadRow({ hit, onOpen }: { hit: ChatSearchThreadHit; onOpen: () => void }) {
  const name = hit.member?.name ?? "عضو";
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-[56px] w-full items-center gap-3 bg-card px-3.5 py-2.5 text-start transition-colors hover:bg-[var(--adm-hover)]"
      >
        <span
          aria-hidden="true"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-muted text-[14px] font-bold text-foreground"
        >
          {name.trim().charAt(0) || <MessageSquare className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[14.5px] font-semibold text-foreground">{name}</span>
            {hit.order?.code ? (
              <span dir="ltr" className="adm-num shrink-0 text-[13px] text-muted-foreground">
                {hit.order.code}
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate text-[12.5px] text-muted-foreground">
            {hit.member?.phone ? (
              <>
                <span dir="ltr" className="adm-num">
                  {hit.member.phone}
                </span>
                {" · "}
              </>
            ) : null}
            طابق {VIA_LABEL[hit.via]} · {formatRelative(hit.lastMessageAt)}
          </span>
        </span>
        <StatusBadge tone={hit.status === "closed" ? "neutral" : "info"}>
          {hit.status === "closed" ? "مغلقة" : "مفتوحة"}
        </StatusBadge>
      </button>
    </li>
  );
}

function ScanNotice({ reason }: { reason: "no_index" | "short_word" | undefined }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-[13px] leading-relaxed text-muted-foreground">
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {reason === "short_word"
        ? "كلمة قصيرة: يُبحث في أحدث الرسائل فقط. اكتب ثلاثة أحرف أو أكثر للبحث في كل شيء."
        : "فهرس البحث غير مفعّل بعد: يُبحث في أحدث الرسائل فقط، واضغط «ابحث في الأقدم» للمتابعة."}
    </p>
  );
}

function ResultSkeleton() {
  return (
    <ul className="space-y-2" aria-hidden="true">
      <LoadingLabel label="جارٍ البحث…" />
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="space-y-2 rounded-xl border border-border px-3.5 py-3">
          <div className="flex gap-2">
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-5 w-24" />
          </div>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-3.5 w-20" />
        </li>
      ))}
    </ul>
  );
}

function RecentSearches({
  recent,
  onPick,
  onForget,
}: {
  recent: string[];
  onPick: (q: string) => void;
  onForget: (q: string | null) => void;
}) {
  if (!recent.length) {
    return (
      <EmptyState
        icon={KeyRound}
        title="ابحث في كل المحادثات"
        description="بريد أو اسم مستخدم من بطاقة حساب، رقم هاتف، رقم طلب BN-…، اسم عميل، رقم عملية، أو أي كلمة من رسالة."
        compact
      />
    );
  }
  return (
    <section aria-label="عمليات البحث الأخيرة" className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-[13.5px] font-bold text-muted-foreground">آخر عمليات البحث</h3>
        <Button variant="ghost" size="sm" onClick={() => onForget(null)}>
          مسح الكل
        </Button>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {recent.map((q) => (
          <li key={q} className="flex items-center">
            <button
              type="button"
              onClick={() => onPick(q)}
              className={cn(
                "flex min-h-[52px] min-w-0 flex-1 items-center gap-3 px-3.5 text-start text-[14.5px] text-foreground",
                "transition-colors hover:bg-[var(--adm-hover)]",
              )}
            >
              <Clock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span dir="auto" className="truncate">
                {q}
              </span>
            </button>
            <IconButton icon={X} label={`حذف «${q}» من البحث الأخير`} onClick={() => onForget(q)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
