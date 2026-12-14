import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { AdminPage, Button, EmptyState, Panel, Section, Skeleton, StatRow, StatTile } from "./kit";

interface QueueItem {
  id: string;
  order_id: string;
  status: "waiting" | "processing" | "completed";
  assigned_staff_id?: string;
  created_at: string;
  updated_at: string;
  orderCode?: string;
  userName?: string;
}

async function patchOrder(orderId: string, action: "claim" | "complete", fallback: string) {
  const res = await fetch("/api/orders", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orderId, action }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || fallback);
  }
  return res.json();
}

/**
 * The digital hand-over queue: new orders to take, and the ones you took and
 * have yet to finish. Taking an order (`claim`) and finishing it (`complete`)
 * are the same PATCH calls as before; the list refreshes every 10 seconds.
 *
 * Not mounted by the dashboard today — the orders screen and the inbox's
 * delivery tool cover this work — but kept working for whoever mounts it.
 */
export default function OrderQueueView() {
  const queryClient = useQueryClient();

  const { data: queue, isLoading } = useQuery({
    queryKey: ["order-queue"],
    queryFn: async () => {
      const res = await fetch("/api/public/order-queue", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch queue");
      return res.json() as Promise<QueueItem[]>;
    },
    refetchInterval: 10000,
  });

  const claim = useMutation({
    mutationFn: (orderId: string) => patchOrder(orderId, "claim", "تعذّر استلام الطلب"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["order-queue"] });
      toast.success("استلمت الطلب.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const complete = useMutation({
    mutationFn: (orderId: string) => patchOrder(orderId, "complete", "تعذّر إكمال الطلب"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["order-queue"] });
      toast.success("اكتمل التسليم.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const waiting = queue?.filter((i) => i.status === "waiting") ?? [];
  const processing = queue?.filter((i) => i.status === "processing") ?? [];
  const codeOf = (item: QueueItem) => item.orderCode || item.order_id.slice(-6);

  return (
    <AdminPage title="طابور التسليم" subtitle="حسابات وأكواد تنتظر التسليم للزبائن.">
      <div className="space-y-8">
        <StatRow columns={2}>
          <StatTile
            label="جديدة"
            value={waiting.length}
            tone={waiting.length ? "warning" : undefined}
            loading={isLoading}
          />
          <StatTile label="قيد التنفيذ" value={processing.length} loading={isLoading} />
        </StatRow>

        <div className="grid gap-8 lg:grid-cols-2 lg:gap-6">
          <Section title="جديدة">
            <QueueList
              loading={isLoading}
              items={waiting}
              empty="لا طلبات تنتظر."
              render={(item) => (
                <QueueRow code={codeOf(item)} name={item.userName}>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={claim.isPending && claim.variables === item.order_id}
                    disabled={claim.isPending}
                    onClick={() => claim.mutate(item.order_id)}
                  >
                    استلام
                  </Button>
                </QueueRow>
              )}
            />
          </Section>

          <Section title="قيد التنفيذ">
            <QueueList
              loading={isLoading}
              items={processing}
              empty="لا طلبات قيد التنفيذ."
              render={(item) => (
                <QueueRow code={codeOf(item)} name={item.userName}>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={ExternalLink}
                    onClick={() => window.open(`/chat/${item.order_id}`, "_blank")}
                  >
                    المحادثة
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={CheckCircle2}
                    loading={complete.isPending && complete.variables === item.order_id}
                    disabled={complete.isPending}
                    onClick={() => complete.mutate(item.order_id)}
                  >
                    إكمال
                  </Button>
                </QueueRow>
              )}
            />
          </Section>
        </div>
      </div>
    </AdminPage>
  );
}

function QueueList({
  loading,
  items,
  empty,
  render,
}: {
  loading: boolean;
  items: QueueItem[];
  empty: string;
  render: (item: QueueItem) => ReactNode;
}) {
  return (
    <Panel flush>
      {loading ? (
        <div className="space-y-3 p-4">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={Inbox} title={empty} compact />
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li key={item.id}>{render(item)}</li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function QueueRow({ code, name, children }: { code: string; name?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[60px] flex-wrap items-center justify-between gap-2 px-4 py-2.5">
      <div className="min-w-0">
        <div dir="ltr" className="adm-num text-end font-bold tabular-nums">
          {code}
        </div>
        <div className="truncate text-[13px] text-muted-foreground">{name || "زبون"}</div>
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}
