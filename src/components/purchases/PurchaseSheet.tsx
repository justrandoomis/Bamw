/**
 * One purchase, opened: what it is, where it stands, and the account data.
 *
 * The account data is never in the list. It is fetched here, for this one
 * line, when the member asks for it (`POST /api/my-purchases`), and is the same
 * data the order chat shows them — the server reads it from that chat's cards
 * under the chat's own rule: the order must be theirs.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Copy,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  MessageCircle,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { SquareImage } from "@/components/SquareCover";
import { tr } from "@/i18n";
import { api } from "@/lib/api";
import { cdnImage } from "@/lib/img";
import {
  PURCHASE_KIND_LABEL,
  purchaseChip,
  type PurchaseAccountCard,
  type PurchaseItem,
} from "@/lib/purchases";
import { cn } from "@/lib/utils";

import { CHIP_TONE, purchaseDate, purchaseTitle } from "./purchaseFormat";

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(tr("تم النسخ"));
  } catch {
    toast.error(tr("تعذر النسخ"));
  }
}

function money(amount: number, currency: string): string {
  return `${Math.round(amount).toLocaleString("en-US")} ${currency === "IQD" ? tr("د.ع") : currency}`;
}

export default function PurchaseSheet({
  item,
  showAccount,
  onClose,
}: {
  item: PurchaseItem | null;
  showAccount: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog.Root open={item !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          data-purchase-sheet=""
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[2rem] border-t border-border/60 bg-background pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom"
        >
          {item ? <SheetBody item={item} showAccount={showAccount} /> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SheetBody({ item, showAccount }: { item: PurchaseItem; showAccount: boolean }) {
  const [wantAccount, setWantAccount] = useState(showAccount);
  useEffect(() => setWantAccount(showAccount), [item.key, showAccount]);
  const chip = purchaseChip(item);
  const title = purchaseTitle(item);
  const cover = item.image ? cdnImage(item.image, { width: 240 }) : "";

  return (
    <div className="px-5 pt-3">
      <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted" aria-hidden />
      <div className="flex items-start gap-3">
        {cover ? (
          <SquareImage src={cover} alt="" className="w-20 shrink-0 rounded-2xl bg-muted" />
        ) : null}
        <div className="min-w-0 flex-1">
          <Dialog.Title className="line-clamp-3 text-base leading-snug font-black text-foreground">
            {title}
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-xs font-bold text-muted-foreground">
            {tr(PURCHASE_KIND_LABEL[item.kind])}
            {item.platform ? ` · ${item.platform}` : ""}
            {item.option ? ` · ${item.option}` : ""}
          </Dialog.Description>
          <span
            className={cn(
              "mt-2 inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-black",
              CHIP_TONE[chip.tone],
            )}
          >
            {tr(chip.label)}
            {item.delivery === "partial" ? (
              <span dir="ltr" className="ms-1">
                {item.deliveredCount}/{item.expectedCount}
              </span>
            ) : null}
          </span>
        </div>
        <Dialog.Close
          aria-label={tr("إغلاق")}
          className="-me-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
        >
          <X className="h-5 w-5" />
        </Dialog.Close>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-muted/50 p-3 text-xs">
        <div className="min-w-0">
          <dt className="font-bold text-muted-foreground">{tr("رقم الطلب")}</dt>
          <dd className="truncate font-black text-foreground">
            <bdi>{item.orderCode}</bdi>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="font-bold text-muted-foreground">{tr("تاريخ الشراء")}</dt>
          <dd className="font-black text-foreground">
            {purchaseDate(item.orderedAt, { year: "numeric", month: "long", day: "numeric" })}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="font-bold text-muted-foreground">{tr("السعر")}</dt>
          <dd className="font-black text-foreground">
            {item.isGift ? tr("هدية") : money(item.unitPrice * item.quantity, item.currency)}
            {item.quantity > 1 ? (
              <span dir="ltr" className="ms-1 text-muted-foreground">
                (×{item.quantity})
              </span>
            ) : null}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="font-bold text-muted-foreground">{tr("إجمالي الطلب")}</dt>
          <dd className="font-black text-foreground">{money(item.orderTotal, item.currency)}</dd>
        </div>
      </dl>

      {item.hasAccountData ? (
        wantAccount ? (
          <AccountData item={item} />
        ) : (
          <button
            type="button"
            onClick={() => setWantAccount(true)}
            className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[var(--brand-red)] text-sm font-black text-white shadow-lg shadow-rose-500/20 active:scale-[0.98]"
          >
            <KeyRound className="h-4 w-4" aria-hidden />
            {item.kind === "code" ? tr("عرض الكود") : tr("عرض بيانات الحساب")}
          </button>
        )
      ) : item.digital && item.delivery !== "cancelled" ? (
        <p className="mt-4 rounded-2xl border border-dashed border-border p-3 text-center text-xs font-bold text-muted-foreground">
          {tr("ستظهر بيانات الحساب هنا وفي محادثة الطلب فور تسليمها.")}
        </p>
      ) : null}

      <div className="mt-4 grid grid-cols-3 gap-2">
        <ActionLink
          to="/chat"
          search={{ initialOrderId: item.orderId }}
          icon={<MessageCircle className="h-5 w-5" aria-hidden />}
          label={tr("محادثة الطلب")}
        />
        <ActionLink
          to="/chat"
          search={{ initialOrderId: item.orderId }}
          icon={<FileText className="h-5 w-5" aria-hidden />}
          label={tr("الفاتورة")}
        />
        {item.productPath === "bundle" ? (
          <ActionLink
            to="/bundles/$bundleId"
            params={{ bundleId: item.productId }}
            icon={<RotateCcw className="h-5 w-5" aria-hidden />}
            label={tr("شراء مرة أخرى")}
          />
        ) : (
          <ActionLink
            to="/product/$productId"
            params={{ productId: item.productId }}
            icon={<RotateCcw className="h-5 w-5" aria-hidden />}
            label={tr("شراء مرة أخرى")}
          />
        )}
      </div>
    </div>
  );
}

function ActionLink({
  icon,
  label,
  ...link
}: {
  icon: React.ReactNode;
  label: string;
  to: string;
  search?: Record<string, string>;
  params?: Record<string, string>;
}) {
  return (
    <Link
      {...(link as any)}
      className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border border-border/60 bg-card px-1 text-center text-[11px] font-black text-foreground active:bg-muted"
    >
      {icon}
      <span className="leading-tight">{label}</span>
    </Link>
  );
}

/* ------------------------------------------------------------ account data */

function AccountData({ item }: { item: PurchaseItem }) {
  const account = useQuery({
    queryKey: ["purchase-account", item.orderId, item.orderItemId],
    queryFn: () => api.purchaseAccount(item.orderId, item.orderItemId),
    staleTime: 60_000,
    gcTime: 60_000,
    retry: false,
  });

  if (account.isLoading) {
    return (
      <div className="mt-4 flex min-h-24 items-center justify-center rounded-2xl border border-border/60">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const cards = account.data?.cards ?? [];
  const legacy = account.data?.legacy;
  if (account.isError || (cards.length === 0 && !legacy)) {
    return (
      <div className="mt-4 rounded-2xl border border-border/60 p-4 text-center text-xs font-bold text-muted-foreground">
        {tr("بيانات هذا الحساب موجودة في محادثة الطلب.")}
      </div>
    );
  }

  return (
    <section data-purchase-account="" className="mt-4 space-y-3">
      {cards.map((card, index) => (
        <AccountCard key={card.id} card={card} latest={index === 0} many={cards.length > 1} />
      ))}
      {legacy ? <LegacyAccount item={item} accountUser={legacy.accountUser} /> : null}
      <p className="flex items-start gap-2 rounded-2xl bg-amber-500/10 p-3 text-[11px] leading-relaxed font-bold text-amber-800 dark:text-amber-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {item.kind === "code"
          ? tr("لا تشارك هذا الكود مع أحد.")
          : tr("لا تشارك هذه البيانات مع أحد. رمز التحقق عند تسجيل الدخول يصلك في محادثة الطلب.")}
      </p>
    </section>
  );
}

function AccountCard({
  card,
  latest,
  many,
}: {
  card: PurchaseAccountCard;
  latest: boolean;
  many: boolean;
}) {
  return (
    <div className="space-y-2 rounded-2xl border border-border/60 bg-card p-3">
      {many ? (
        <p className="text-[11px] font-black text-muted-foreground">
          {latest ? tr("الأحدث") : tr("بيانات سابقة")} · {purchaseDate(card.sentAt)}
        </p>
      ) : null}
      {card.accountUser ? <Field label={tr("اسم المستخدم")} value={card.accountUser} /> : null}
      {card.password ? <Field label={tr("كلمة المرور")} value={card.password} secret /> : null}
      {card.protectedPassword ? (
        <p className="text-[11px] font-bold text-muted-foreground">
          {tr("كلمة المرور محفوظة في محادثة الطلب.")}
        </p>
      ) : null}
      {card.code ? <Field label={tr("الكود")} value={card.code} /> : null}
      {card.pin ? <Field label="PIN" value={card.pin} secret /> : null}
    </div>
  );
}

function LegacyAccount({ item, accountUser }: { item: PurchaseItem; accountUser: string }) {
  const reveal = useMutation({
    mutationFn: () => api.revealPassword(item.orderId, item.orderItemId),
  });
  return (
    <div className="space-y-2 rounded-2xl border border-border/60 bg-card p-3">
      <Field label={tr("اسم المستخدم")} value={accountUser} />
      {reveal.data?.password ? (
        <Field label={tr("كلمة المرور")} value={reveal.data.password} secret />
      ) : (
        <button
          type="button"
          onClick={() => reveal.mutate()}
          disabled={reveal.isPending}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-muted text-xs font-black text-foreground disabled:opacity-60"
        >
          {reveal.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Eye className="h-4 w-4" />
          )}
          {tr("إظهار كلمة المرور")}
        </button>
      )}
      {reveal.isError ? (
        <p className="text-[11px] font-bold text-rose-600">
          {tr("كلمة المرور موجودة في محادثة الطلب.")}
        </p>
      ) : null}
    </div>
  );
}

function Field({
  label,
  value,
  secret = false,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
  const [visible, setVisible] = useState(!secret);
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold text-muted-foreground">{label}</p>
        <p
          dir="ltr"
          className="truncate text-start font-mono text-[15px] font-bold text-foreground rtl:text-end"
        >
          {visible ? value : "•".repeat(Math.min(Math.max(value.length, 6), 12))}
        </p>
      </div>
      {secret ? (
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? tr("إخفاء") : tr("إظهار")}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => void copy(value)}
        aria-label={`${tr("نسخ")} ${label}`}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground"
      >
        <Copy className="h-4 w-4" />
      </button>
    </div>
  );
}
