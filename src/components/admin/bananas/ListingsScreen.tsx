import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ShoppingBag, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";

import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  KeyValue,
  Money,
  Sheet,
  StatusBadge,
  Toolbar,
  useConfirm,
  type Tone,
} from "../kit";
import { BANANA_KEY, Bananas, showFailure, useBananaData } from "./shared";

const LISTING_STATUS: Record<string, { label: string; tone: Tone }> = {
  active: { label: "معروض", tone: "success" },
  processing: { label: "قيد البيع", tone: "info" },
  sold: { label: "تم البيع", tone: "info" },
  cancelled: { label: "ملغي", tone: "neutral" },
};
const listingStatus = (status: unknown) =>
  LISTING_STATUS[String(status ?? "")] ?? LISTING_STATUS["cancelled"]!;

/** The seller's phone: the row carries it as `user_phone`. */
const phoneOf = (listing: any) => listing.user_phone || listing.userPhone || "";

/*
  `price_per` is a column this table does not have, so the unit price once
  printed «NaN د.ع» on every row. The stored column is `price_iqd` and it is
  the TOTAL; the server divides the unit price out of it and sends both.
*/
const unitPrice = (listing: any) =>
  `${Number(listing.pricePer).toLocaleString("en-US", { maximumFractionDigits: 6 })} د.ع`;

/**
 * Members' offers in the banana market. The admin's one action is to cancel
 * an active offer and give the seller back the bananas in it.
 */
export function ListingsScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useBananaData();
  const { confirm, dialog } = useConfirm();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string[]>([]);
  const [open, setOpen] = useState<any | null>(null);

  const all = useMemo(() => (data?.listings || []) as any[], [data?.listings]);
  const rows = useMemo(() => {
    return all.filter((l: any) => {
      if (status[0] && l.status !== status[0]) return false;
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        l.user_name?.toLowerCase().includes(q) ||
        l.user_phone?.includes(q) ||
        l.id?.toLowerCase().includes(q) ||
        l.status?.toLowerCase().includes(q)
      );
    });
  }, [all, search, status]);

  const cancelListingMutation = useMutation({
    mutationFn: (listingId: string) => adminApi.cancelBananaListing(listingId),
    onError: showFailure,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      setOpen(null);
      toast.success(`تم إلغاء العرض وإرجاع ${res.refundedBananas} موزة للبائع`);
    },
  });

  const cancelListing = async (listing: any) => {
    const ok = await confirm({
      title: "إلغاء العرض؟",
      description: (
        <>
          يُسحب العرض من السوق وتعود <Bananas value={listing.quantity} /> إلى حساب البائع.
        </>
      ),
      confirmLabel: "إلغاء وإرجاع الموز",
    });
    if (ok) cancelListingMutation.mutate(listing.id);
  };

  const tags = (l: any) => (
    <>
      {l.isPromoted ? <StatusBadge tone="brand">مميز</StatusBadge> : null}
      {l.isPrivate ? <StatusBadge tone="neutral">خاص</StatusBadge> : null}
    </>
  );

  return (
    <AdminPage
      title="عروض السوق"
      count={all.length}
      back={{ label: "اقتصاد الموز", onClick: onBack }}
      toolbar={
        <Toolbar
          search={{ value: search, onChange: setSearch, placeholder: "ابحث بالبائع أو المعرّف" }}
          filters={{
            label: "الحالة",
            single: true,
            value: status,
            onChange: setStatus,
            options: ["active", "sold", "cancelled"].map((id) => ({
              id,
              label: LISTING_STATUS[id]!.label,
              count: all.filter((l: any) => l.status === id).length,
            })),
          }}
        />
      }
    >
      <DataList<any>
        label="عروض السوق"
        rows={rows}
        rowKey={(l) => String(l.id)}
        loading={isLoading}
        onRowClick={setOpen}
        activeKey={open?.id}
        columns={[
          {
            key: "seller",
            header: "البائع",
            cell: (l) => (
              <div className="min-w-0">
                <div className="truncate font-semibold">{l.user_name || "مستخدم"}</div>
                {phoneOf(l) ? (
                  <div className="text-[12.5px] text-muted-foreground" dir="ltr">
                    {phoneOf(l)}
                  </div>
                ) : null}
              </div>
            ),
          },
          { key: "qty", header: "الكمية", numeric: true, cell: (l) => <Bananas value={l.quantity} /> },
          {
            key: "unit",
            header: "سعر الموزة",
            numeric: true,
            hideBelow: "lg",
            cell: (l) => <span className="adm-num">{unitPrice(l)}</span>,
          },
          { key: "total", header: "الإجمالي", numeric: true, cell: (l) => <Money value={l.priceIqd} /> },
          {
            key: "status",
            header: "الحالة",
            cell: (l) => {
              const s = listingStatus(l.status);
              return (
                <span className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                  {tags(l)}
                </span>
              );
            },
          },
        ]}
        card={(l) => {
          const s = listingStatus(l.status);
          return {
            title: <Bananas value={l.quantity} />,
            subtitle: l.user_name || "مستخدم",
            meta: unitPrice(l) + " للموزة",
            trailing: <Money value={l.priceIqd} />,
            badge: <StatusBadge tone={s.tone}>{s.label}</StatusBadge>,
          };
        }}
        empty={
          <EmptyState
            icon={ShoppingBag}
            compact
            title={all.length ? "لا عروض مطابقة" : "لا عروض في السوق الآن"}
          />
        }
      />

      <Sheet
        open={open !== null}
        onOpenChange={(next) => (next ? null : setOpen(null))}
        title="عرض في السوق"
        description={open ? `${open.user_name || "مستخدم"} · ${listingStatus(open.status).label}` : undefined}
        footer={
          open?.status === "active" ? (
            <Button
              variant="dangerQuiet"
              block
              icon={Undo2}
              loading={cancelListingMutation.isPending}
              onClick={() => void cancelListing(open)}
            >
              إلغاء وإرجاع الموز
            </Button>
          ) : undefined
        }
      >
        {open ? (
          <div className="space-y-4">
            <KeyValue
              items={[
                { label: "الكمية", value: <Bananas value={open.quantity} /> },
                { label: "سعر الموزة", value: unitPrice(open), ltr: true },
                { label: "الإجمالي", value: <Money value={open.priceIqd} /> },
                { label: "البائع", value: open.user_name || "مستخدم", hint: phoneOf(open) ? <span dir="ltr">{phoneOf(open)}</span> : undefined },
                ...(open.buyerId
                  ? [{ label: "المشتري", value: `…${String(open.buyerId).slice(-6)}`, ltr: true }]
                  : []),
                { label: "المعرّف", value: open.id, ltr: true, copy: open.id },
              ]}
            />
            {open.isPromoted || open.isPrivate ? <div className="flex gap-2">{tags(open)}</div> : null}
          </div>
        ) : null}
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
