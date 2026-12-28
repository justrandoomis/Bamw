import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { Order } from "@/lib/types";
import { ConfirmDialog } from "../kit/ConfirmDialog";

export function ResolveDeliveryIssueButton({ order, threadId }: { order: Order; threadId: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const resolve = async () => {
    try {
      const { order: updated } = await api.adminOrderAction({
        action: "resolve_delivery_issue",
        orderId: order.id,
        threadId,
        issueOpenedAt: order.deliveryIssueOpenedAt,
      });
      if (!updated || updated.id !== order.id) throw new Error("تعذّر التحقق من حالة الطلب.");
      queryClient.setQueryData<Order[]>(["admin-orders"], (orders) =>
        orders?.map((current) => (current.id === updated.id ? updated : current)),
      );
      toast.success(
        updated.status === "processing"
          ? "تم حل البلاغ. أكمل تسليم العناصر المتبقية."
          : "تم حل البلاغ. يمكنك الآن إكمال الطلب.",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذّر حل بلاغ التسليم.");
      throw error;
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-threads"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-700 px-3 text-xs font-bold text-white hover:bg-amber-800 md:h-8"
      >
        <ShieldCheck className="size-4" />
        حل بلاغ التسليم
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`هل حُلّ بلاغ ${order.code}؟`}
        description="أكّد بعد معالجة مشكلة العميل. سيبقى الطلب مفتوحًا. إذا سُلّمت كل العناصر، يمكنك إكماله فورًا أو انتظار تأكيد العميل لمدة ساعة."
        confirmLabel="تأكيد حل البلاغ"
        tone="default"
        onConfirm={resolve}
      />
    </>
  );
}
