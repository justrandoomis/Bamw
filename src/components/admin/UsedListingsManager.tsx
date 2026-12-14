import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  Clock,
  Eye,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Tag,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  CONDITION_LABEL_AR,
  GUARANTEE_LABEL_AR,
  PACKAGING_LABEL_AR,
  REPORT_REASON_LABEL_AR,
  RETURNED_BADGE_AR,
  STATUS_LABEL_AR,
  USED_TYPE_LABEL_AR,
  type UsedListingStatus,
} from "@/lib/used-marketplace";
import {
  loadUsedReports,
  loadUsedReviewQueue,
  resolveUsedReport,
  reviewUsedListing,
  saveUsedMarketplaceConfig,
  sweepExpiredUsedListings,
} from "@/lib/used-marketplace.functions";

import {
  AdminPage,
  Button,
  EmptyState,
  Field,
  FormSection,
  formatDate,
  formatMoney,
  formatRelative,
  KeyValue,
  Money,
  Section,
  Sheet,
  SkeletonText,
  StatusBadge,
  Switch,
  TextArea,
  TextInput,
  Toolbar,
  useConfirm,
  type Tone,
} from "./kit";
import { QueueList } from "./services/QueueList";
import { LtrInput } from "./services/LtrInput";

/**
 * Review desk for member-submitted used items.
 *
 * The buttons offered for a listing come from the state machine itself
 * (`nextStatuses`), not from a list written here — an admin can never be shown
 * a move the server would refuse, and a new transition appears in the UI the
 * moment it is added to the machine.
 *
 * The queue shows «نشر» on the row when publishing is a legal next step, so a
 * clean listing is one tap; anything that needs a word to the seller opens the
 * listing's sheet, where the note, the مسترجع flag and every move sit together.
 */

const STATUS_TONE: Record<UsedListingStatus, Tone> = {
  DRAFT: "neutral",
  SUBMITTED: "warning",
  UNDER_REVIEW: "info",
  NEEDS_CHANGES: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  EXPIRED: "neutral",
  SOLD: "neutral",
  PAUSED: "neutral",
};

const ACTION_LABEL: Partial<Record<UsedListingStatus, string>> = {
  UNDER_REVIEW: "بدء المراجعة",
  APPROVED: "نشر",
  NEEDS_CHANGES: "طلب تعديل",
  REJECTED: "رفض",
  PAUSED: "إيقاف مؤقت",
  EXPIRED: "إنهاء",
  SOLD: "تم البيع",
};

/** Moves that change nothing for the seller but a note, and moves that cost money. */
const DESTRUCTIVE: readonly UsedListingStatus[] = ["REJECTED"];

type Filter = "queue" | UsedListingStatus;
const FILTERS: Filter[] = ["queue", "APPROVED", "PAUSED", "SOLD", "EXPIRED", "REJECTED"];

const label = (map: Record<string, string>, key: unknown) =>
  key ? (map[String(key)] ?? String(key)) : "";

export default function UsedListingsManager() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("queue");
  const [notes, setNotes] = useState<Record<string, string>>({});
  /** Per-listing override of the مسترجع flag, applied with the next decision. */
  const [returned, setReturned] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [search, setSearch] = useState("");
  const { confirm, dialog } = useConfirm();

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["admin-used-listings", filter],
    queryFn: () => loadUsedReviewQueue({ data: filter === "queue" ? {} : { status: filter } }),
  });

  const listings = (data?.listings ?? []) as any[];
  const config = data?.config as any;

  const decide = useMutation({
    mutationFn: (input: {
      listingId: string;
      to: UsedListingStatus;
      note?: string;
      isReturned?: boolean;
    }) => reviewUsedListing({ data: input }),
    onSuccess: (result: any, input) => {
      if (!result?.success) {
        toast.error(errorText(result?.error));
        return;
      }
      toast.success(`تم: ${STATUS_LABEL_AR[input.to]}`);
      setNotes((prev) => ({ ...prev, [input.listingId]: "" }));
      void queryClient.invalidateQueries({ queryKey: ["admin-used-listings"] });
    },
    onError: () => toast.error("تعذّر تنفيذ الإجراء"),
  });

  const reports = useQuery({
    queryKey: ["admin-used-reports"],
    queryFn: () => loadUsedReports({ data: undefined as never }),
  });

  const sweep = useMutation({
    mutationFn: () => sweepExpiredUsedListings({ data: undefined as never }),
    onSuccess: (result: any) => {
      toast.success(`انتهت صلاحية ${result?.expired?.length ?? 0} عرض`);
      void queryClient.invalidateQueries({ queryKey: ["admin-used-listings"] });
    },
  });

  const resolve = useMutation({
    mutationFn: (reportId: string) => resolveUsedReport({ data: { reportId } }),
    onSuccess: () => {
      toast.success("أُغلق البلاغ");
      void reports.refetch();
      void refetch();
    },
    onError: () => toast.error("تعذّر إغلاق البلاغ"),
  });

  const run = (listing: any, next: UsedListingStatus) => {
    const note = (notes[listing.id] ?? "").trim();
    decide.mutate({
      listingId: listing.id,
      to: next,
      note: note || undefined,
      isReturned: returned[listing.id],
    });
  };

  const runWithConfirm = async (listing: any, next: UsedListingStatus) => {
    if (DESTRUCTIVE.includes(next)) {
      const ok = await confirm({
        title: "رفض العرض؟",
        description: "يصل للبائع مع ملاحظتك. لا يُنشر العرض.",
        confirmLabel: "رفض",
      });
      if (!ok) return;
    }
    run(listing, next);
  };

  const term = search.trim().toLowerCase();
  const rows = term
    ? listings.filter((l) =>
        `${l.title ?? ""} ${l.seller?.name ?? ""} ${l.sellerUserId ?? ""}`
          .toLowerCase()
          .includes(term),
      )
    : listings;

  const openListing = listings.find((l) => l.id === expanded) ?? null;
  const reportList = (reports.data?.reports ?? []) as any[];

  return (
    <AdminPage
      title="سوق المستعمل"
      count={isLoading ? undefined : listings.length}
      subtitle={
        config
          ? `الرسوم ${formatMoney(config.listingFeeIqd)} لكل ${config.listingDurationDays} يوماً · ${config.enabled ? "مُفعّل" : "متوقف"}`
          : undefined
      }
      secondaryActions={[
        { label: "تحديث", icon: RefreshCw, onSelect: () => void refetch() },
        { label: "إنهاء المنتهية", icon: Clock, onSelect: () => sweep.mutate() },
        ...(config
          ? [{ label: "إعدادات السوق", icon: Settings2, onSelect: () => setShowConfig(true) }]
          : []),
      ]}
      toolbar={
        <Toolbar
          search={{ value: search, onChange: setSearch, placeholder: "ابحث بالعنوان أو البائع" }}
          filters={{
            label: "القائمة",
            single: true,
            /* No chip on means the review queue, the screen's default. */
            value: filter === "queue" ? [] : [filter],
            onChange: (next) => setFilter((next[0] as Filter) ?? "queue"),
            options: FILTERS.filter((key) => key !== "queue").map((key) => ({
              id: key,
              label: STATUS_LABEL_AR[key as UsedListingStatus],
            })),
          }}
          summary={`تعرض: ${filter === "queue" ? "ما ينتظر القرار" : STATUS_LABEL_AR[filter]}`}
        />
      }
    >
      <div className="space-y-8">
        {reportList.length > 0 ? (
          <Section
            title="بلاغات على العروض"
            description="البلاغ لا يُخفي العرض. افتحه وقرّر، ثم أغلق البلاغ."
            actions={<StatusBadge tone="danger">{reportList.length}</StatusBadge>}
          >
            <QueueList
              label="بلاغات على العروض"
              rows={reportList}
              rowKey={(r) => String(r.id)}
              row={(report) => ({
                title: report.listingTitle || report.listingId,
                badge: (
                  <StatusBadge tone="danger">
                    {label(REPORT_REASON_LABEL_AR, report.reason)}
                  </StatusBadge>
                ),
                subtitle: report.note || undefined,
                meta: formatRelative(report.createdAt),
                actions: (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Eye}
                      onClick={() => {
                        /*
                          The filter has to move with it. A report is nearly
                          always about a published listing while the desk is
                          sitting on the review queue, so opening the listing
                          alone opened something that was not on screen.
                        */
                        if (report.listingStatus) setFilter(report.listingStatus as Filter);
                        setExpanded(String(report.listingId));
                      }}
                    >
                      افتح العرض
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Check}
                      disabled={resolve.isPending}
                      onClick={() => resolve.mutate(String(report.id))}
                    >
                      تمت المعالجة
                    </Button>
                  </>
                ),
              })}
            />
          </Section>
        ) : null}

        {isError ? (
          <EmptyState
            title="تعذّر تحميل العروض"
            action={
              <Button variant="secondary" onClick={() => void refetch()}>
                إعادة المحاولة
              </Button>
            }
          />
        ) : (
          <QueueList
            label="العروض"
            rows={rows}
            loading={isLoading || (isFetching && rows.length > 0)}
            rowKey={(l) => String(l.id)}
            activeKey={expanded}
            row={(listing) => {
              const status = listing.status as UsedListingStatus;
              const canPublish = (listing.nextStatuses ?? []).includes("APPROVED");
              return {
                leading: listing.photos?.[0] ? (
                  <img
                    src={listing.photos[0]}
                    alt=""
                    loading="lazy"
                    className="size-12 rounded-lg border border-border object-cover"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="grid size-12 place-items-center rounded-lg bg-muted text-muted-foreground"
                  >
                    <Tag className="h-5 w-5" />
                  </span>
                ),
                title: listing.title,
                badge: (
                  <>
                    <StatusBadge tone={STATUS_TONE[status] ?? "neutral"}>
                      {STATUS_LABEL_AR[status] ?? status}
                    </StatusBadge>
                    {listing.isReturned ? (
                      <StatusBadge tone="info">{RETURNED_BADGE_AR}</StatusBadge>
                    ) : null}
                  </>
                ),
                subtitle: [
                  listing.seller?.name ?? listing.sellerUserId,
                  label(CONDITION_LABEL_AR, listing.conditionGrade),
                  label(USED_TYPE_LABEL_AR, listing.usedType),
                ]
                  .filter(Boolean)
                  .join(" · "),
                meta: listing.createdAt ? formatRelative(listing.createdAt) : undefined,
                trailing: <Money value={listing.priceIqd} />,
                onOpen: () => setExpanded(listing.id),
                openLabel: `تفاصيل ${listing.title}`,
                actions: canPublish ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Check}
                    disabled={decide.isPending}
                    onClick={() => run(listing, "APPROVED")}
                  >
                    نشر
                  </Button>
                ) : undefined,
              };
            }}
            empty={
              <EmptyState
                compact
                icon={Tag}
                title={
                  term
                    ? "لا عروض بهذا البحث"
                    : filter === "queue"
                      ? "لا عروض تنتظر قرارك."
                      : "لا عروض في هذه القائمة."
                }
              />
            }
          />
        )}
      </div>

      <Sheet
        open={expanded !== null}
        onOpenChange={(open) => (open ? null : setExpanded(null))}
        title={openListing?.title ?? "العرض"}
        description={
          openListing ? (
            <>
              {openListing.seller?.name ?? openListing.sellerUserId} ·{" "}
              <Money value={openListing.priceIqd} />
            </>
          ) : undefined
        }
        size="lg"
        dismissible={!decide.isPending}
        footer={
          openListing?.nextStatuses?.length ? (
            <DecisionButtons
              listing={openListing}
              note={(notes[openListing.id] ?? "").trim()}
              busy={decide.isPending}
              onDecide={(next) => void runWithConfirm(openListing, next)}
            />
          ) : undefined
        }
      >
        {openListing ? (
          <ListingDetails
            listing={openListing}
            note={notes[openListing.id] ?? ""}
            onNote={(value) => setNotes((prev) => ({ ...prev, [openListing.id]: value }))}
            returned={returned[openListing.id] ?? Boolean(openListing.isReturned)}
            onReturned={(value) => setReturned((prev) => ({ ...prev, [openListing.id]: value }))}
          />
        ) : isLoading || isFetching ? (
          <SkeletonText lines={5} />
        ) : (
          <p className="text-[14px] text-muted-foreground">العرض غير موجود في هذه القائمة.</p>
        )}
      </Sheet>

      {config ? (
        <ConfigSheet
          open={showConfig}
          onOpenChange={setShowConfig}
          config={config}
          onSaved={() => void refetch()}
        />
      ) : null}
      {dialog}
    </AdminPage>
  );
}

function ListingDetails({
  listing,
  note,
  onNote,
  returned,
  onReturned,
}: {
  listing: any;
  note: string;
  onNote: (value: string) => void;
  returned: boolean;
  onReturned: (value: boolean) => void;
}) {
  const status = listing.status as UsedListingStatus;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={STATUS_TONE[status] ?? "neutral"}>
          {STATUS_LABEL_AR[status] ?? status}
        </StatusBadge>
        {listing.isReturned ? <StatusBadge tone="info">{RETURNED_BADGE_AR}</StatusBadge> : null}
      </div>

      {listing.photos?.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {listing.photos.map((photo: string) => (
            <a key={photo} href={photo} target="_blank" rel="noreferrer" aria-label="فتح الصورة">
              <img
                src={photo}
                alt=""
                loading="lazy"
                className="size-24 rounded-lg border border-border object-cover"
              />
            </a>
          ))}
        </div>
      ) : null}

      <KeyValue
        columns={2}
        items={[
          { label: "الحالة", value: label(CONDITION_LABEL_AR, listing.conditionGrade) || "—" },
          { label: "النوع", value: label(USED_TYPE_LABEL_AR, listing.usedType) || "—" },
          { label: "التغليف", value: label(PACKAGING_LABEL_AR, listing.packaging) || "—" },
          { label: "الضمان", value: label(GUARANTEE_LABEL_AR, listing.guarantee) || "—" },
          { label: "المنصة", value: listing.platform ?? "—" },
          { label: "الكمية", value: String(listing.quantity ?? "—") },
          {
            label: "الرسوم المدفوعة",
            value: listing.feeAmount ? <Money value={listing.feeAmount} /> : "—",
          },
          {
            label: "ينتهي في",
            value: listing.expiresAt ? formatDate(listing.expiresAt, { long: true }) : "—",
          },
          {
            label: "السياسة",
            value: listing.policyVersion
              ? `${listing.policyVersion} · ${String(listing.policyAcceptedAt).slice(0, 10)}`
              : "لم تُقبل",
          },
          {
            label: "المنتج المرتبط",
            value: listing.canonicalProductId ?? "—",
            ltr: Boolean(listing.canonicalProductId),
          },
        ]}
      />

      {listing.conditionNotes ? <Note title="ملاحظات الحالة">{listing.conditionNotes}</Note> : null}
      {listing.description ? <Note title="الوصف">{listing.description}</Note> : null}
      {listing.reviewNotes ? (
        <Note title="آخر ملاحظة للبائع" tone="warning">
          {listing.reviewNotes}
        </Note>
      ) : null}

      {listing.nextStatuses?.length > 0 ? (
        <FormSection title="القرار" description="الملاحظة تصل للبائع مع الرفض أو طلب التعديل.">
          <Field label="ملاحظة للبائع">
            <TextArea rows={3} value={note} onChange={(event) => onNote(event.target.value)} />
          </Field>
          <Field label={`قطعة ${RETURNED_BADGE_AR} من المتجر`} hint="يظهر شارة للزبون." inline>
            <Switch checked={returned} onChange={onReturned} />
          </Field>
        </FormSection>
      ) : null}
    </div>
  );
}

function Note({ title, tone, children }: { title: string; tone?: "warning"; children: ReactNode }) {
  return (
    <div
      className={
        tone === "warning"
          ? "rounded-lg border border-[var(--adm-warning)]/40 bg-[var(--adm-warning-tint)] p-3 text-[14px] leading-relaxed"
          : "rounded-lg bg-muted p-3 text-[14px] leading-relaxed"
      }
    >
      <p className="mb-1 text-[12.5px] font-bold text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

function DecisionButtons({
  listing,
  note,
  busy,
  onDecide,
}: {
  listing: any;
  note: string;
  busy: boolean;
  onDecide: (next: UsedListingStatus) => void;
}) {
  const nexts = (listing.nextStatuses ?? []) as UsedListingStatus[];
  const ordered = [
    ...nexts.filter((n) => n !== "APPROVED"),
    ...nexts.filter((n) => n === "APPROVED"),
  ];
  return (
    <div className="flex w-full flex-wrap items-center justify-end gap-2">
      {ordered.map((next) => {
        const needsNote = next === "NEEDS_CHANGES" || next === "REJECTED";
        const blocked = needsNote && note.length < 3;
        return (
          <Button
            key={next}
            size="sm"
            variant={
              next === "APPROVED"
                ? "primary"
                : DESTRUCTIVE.includes(next)
                  ? "dangerQuiet"
                  : "secondary"
            }
            disabled={busy || blocked}
            title={blocked ? "اكتب سبباً للبائع قبل هذا الإجراء" : undefined}
            onClick={() => onDecide(next)}
          >
            {ACTION_LABEL[next] ?? STATUS_LABEL_AR[next]}
          </Button>
        );
      })}
      {ordered.some((n) => n === "NEEDS_CHANGES" || n === "REJECTED") && note.length < 3 ? (
        <p className="w-full text-[12.5px] text-muted-foreground">
          الرفض وطلب التعديل يحتاجان ملاحظة للبائع.
        </p>
      ) : null}
    </div>
  );
}

const ERROR_TEXT: Record<string, string> = {
  TRANSITION_NOT_ALLOWED: "هذا الإجراء غير مسموح من الحالة الحالية",
  LISTING_CHANGED_CONCURRENTLY: "غيّر مشرف آخر هذا العرض للتو — حدّث القائمة",
  LISTING_NOT_FOUND: "العرض غير موجود",
  USED_MARKETPLACE_DISABLED: "سوق المستعمل متوقف حالياً",
};

function errorText(code: unknown): string {
  return ERROR_TEXT[String(code)] ?? "تعذّر تنفيذ الإجراء";
}

function ConfigSheet({
  open,
  onOpenChange,
  config,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: any;
  onSaved: () => void;
}) {
  const initial = () => ({
    enabled: Boolean(config.enabled),
    listingFeeIqd: Number(config.listingFeeIqd),
    listingDurationDays: Number(config.listingDurationDays),
    maxActiveListingsPerSeller: Number(config.maxActiveListingsPerSeller),
    maxPhotos: Number(config.maxPhotos),
    minPriceIqd: Number(config.minPriceIqd),
    maxPriceIqd: Number(config.maxPriceIqd),
    refundFeeOnReject: Boolean(config.refundFeeOnReject),
  });
  const [form, setForm] = useState(initial);

  const save = useMutation({
    mutationFn: () => saveUsedMarketplaceConfig({ data: form }),
    onSuccess: () => {
      toast.success("تم حفظ الإعدادات");
      onSaved();
      onOpenChange(false);
    },
    onError: () => toast.error("تعذّر حفظ الإعدادات"),
  });

  type NumberKey = Exclude<keyof typeof form, "enabled" | "refundFeeOnReject">;
  const number = (key: NumberKey, text: string, unit?: string, hint?: string) => (
    <Field label={text} hint={hint}>
      <LtrInput
        type="number"
        dir="ltr"
        inputMode="numeric"
        end={unit}
        value={String(form[key])}
        onChange={(event) => setForm((prev) => ({ ...prev, [key]: Number(event.target.value) }))}
      />
    </Field>
  );

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setForm(initial());
        onOpenChange(next);
      }}
      title="إعدادات سوق المستعمل"
      size="lg"
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            إلغاء
          </Button>
          <Button variant="primary" block loading={save.isPending} onClick={() => save.mutate()}>
            حفظ
          </Button>
        </>
      }
    >
      <div className="space-y-8">
        <FormSection title="التشغيل">
          <Field label="السوق مُفعّل" inline>
            <Switch
              checked={form.enabled}
              onChange={(value) => setForm((prev) => ({ ...prev, enabled: value }))}
            />
          </Field>
          <Field label="إرجاع الرسوم عند الرفض" inline>
            <Switch
              checked={form.refundFeeOnReject}
              onChange={(value) => setForm((prev) => ({ ...prev, refundFeeOnReject: value }))}
            />
          </Field>
        </FormSection>
        <FormSection title="الرسوم والمدة">
          {number("listingFeeIqd", "رسوم العرض", "د.ع", "0 يعني مجاناً")}
          {form.listingFeeIqd === 0 ? (
            <p className="flex items-start gap-1.5 text-[12.5px] text-[var(--adm-warning-ink)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              رسوم صفر تعني أن أي عضو يستطيع فتح عروض بلا تكلفة — تأكد أن هذا مقصود.
            </p>
          ) : null}
          {number("listingDurationDays", "مدة النشر", "يوم")}
        </FormSection>
        <FormSection title="الحدود">
          {number("maxActiveListingsPerSeller", "أقصى عروض لكل بائع")}
          {number("maxPhotos", "أقصى عدد صور")}
          {number("minPriceIqd", "أقل سعر", "د.ع")}
          {number("maxPriceIqd", "أعلى سعر", "د.ع")}
        </FormSection>
        <p className="flex items-start gap-1.5 text-[12.5px] text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          لا يُنشر أي عرض قبل موافقة مشرف، مهما كانت هذه الإعدادات.
        </p>
      </div>
    </Sheet>
  );
}
