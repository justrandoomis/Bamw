import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  Button,
  Field,
  formatCount,
  formatMoney,
  KeyValue,
  Panel,
  SkeletonText,
  Switch,
  useConfirm,
} from "../kit";

interface Summary {
  on: boolean;
  cancelled: number;
  kept: number;
  refundedIqd: number;
  waiting: number;
}

const KEY = ["admin-delivery-guarantee"];

async function call(init?: RequestInit): Promise<{ summary: Summary }> {
  const response = await fetch("/api/admin/orders?guarantee=1", init);
  if (!response.ok) throw new Error("تعذّر الوصول إلى إعداد الضمان. حاول مرة أخرى.");
  return response.json();
}

/**
 * The 24-hour guarantee's switch, and what it has cost.
 *
 * It saves on its own, not with the page's SaveBar: it decides which orders
 * are promised a refund from this minute on, so it is asked about when it is
 * pressed. Orders already placed keep the promise they were placed under.
 */
export function GuaranteeSettings() {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const query = useQuery({ queryKey: KEY, queryFn: () => call() });
  const change = useMutation({
    mutationFn: (on: boolean) =>
      call({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on }),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(KEY, data);
      toast.success(data.summary.on ? "الضمان يعمل للطلبات الجديدة." : "أُوقف الضمان للطلبات الجديدة.");
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const summary = query.data?.summary;

  const toggle = async (on: boolean) => {
    const agreed = await confirm({
      title: on ? "تشغيل ضمان 24 ساعة؟" : "إيقاف ضمان 24 ساعة؟",
      description: on
        ? "كل طلب رقمي جديد مدفوع من المحفظة يتأخر عن 24 ساعة يحق لصاحبه إلغاؤه أو أخذه مجانًا."
        : "الطلبات الجديدة لن يظهر لها عدّاد. الطلبات السابقة تحتفظ بضمانها.",
      confirmLabel: on ? "تشغيل" : "إيقاف",
    });
    if (agreed) change.mutate(on);
  };

  return (
    <Panel
      title="ضمان التسليم خلال 24 ساعة"
      description="للطلبات الرقمية المدفوعة من المحفظة. يبدأ العدّاد عند بدء التجهيز ويستمر 24 ساعة دون توقف، ولا يشمل الطلب المسبق والهدايا والمنتجات التي تُشحن."
    >
      {summary ? (
        <div className="space-y-4">
          <Field label="الضمان للطلبات الجديدة">
            <Switch
              checked={summary.on}
              disabled={change.isPending}
              onChange={(on) => void toggle(on)}
            />
          </Field>
          <KeyValue
            items={[
              { label: "متأخرة تنتظر اختيار الزبون", value: formatCount(summary.waiting) },
              { label: "ألغاها الزبون (30 يومًا)", value: formatCount(summary.cancelled) },
              { label: "أصبحت مجانية (30 يومًا)", value: formatCount(summary.kept) },
              { label: "ما أُعيد للمحافظ (30 يومًا)", value: formatMoney(summary.refundedIqd) },
            ]}
          />
        </div>
      ) : query.isError ? (
        <Button variant="secondary" onClick={() => void query.refetch()}>
          إعادة المحاولة
        </Button>
      ) : (
        <SkeletonText lines={3} />
      )}
      {dialog}
    </Panel>
  );
}
