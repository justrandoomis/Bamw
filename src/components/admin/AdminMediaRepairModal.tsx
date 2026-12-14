import { useState, useEffect, useCallback } from "react";
import { AlertTriangle, CheckCircle2, Play, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button, Count, Panel, Sheet, StatRow, StatTile, formatCount } from "./kit";
import { Notice } from "./catalog/parts";

interface MediaStatusResponse {
  success: boolean;
  totalProducts: number;
  productsWithExternalMedia: number;
  totalExternalImages: number;
  totalStoredImages: number;
  failedAuditRecords: number;
  hostBreakdown?: Record<string, number>;
  pendingProducts: Array<{
    id: string;
    title: string;
    externalFields: string[];
    sources?: string[];
  }>;
}

interface RepairLogItem {
  productId: string;
  title: string;
  successCount: number;
  failedCount: number;
}

interface AdminMediaRepairModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRefreshProducts?: () => void;
}

/**
 * Game pictures that still point at another site (Nintendo, Amazon, …) are
 * downloaded and kept in the shop's own storage. One button runs it batch by
 * batch until nothing is left; the log shows each game as it is done.
 */
export function AdminMediaRepairModal({
  isOpen,
  onClose,
  onRefreshProducts,
}: AdminMediaRepairModalProps) {
  const [statusData, setStatusData] = useState<MediaStatusResponse | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [isRepairing, setIsRepairing] = useState(false);
  const [repairLogs, setRepairLogs] = useState<RepairLogItem[]>([]);
  const [repairedCount, setRepairedCount] = useState(0);

  const fetchStatus = useCallback(async () => {
    setIsLoadingStatus(true);
    try {
      const res = await fetch("/api/admin/media/status", { credentials: "include" });
      const data = await res.json();
      if (res.ok && data.success) {
        setStatusData(data);
      }
    } catch (err) {
      console.error("Failed to load media status:", err);
    } finally {
      setIsLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void fetchStatus();
      setRepairLogs([]);
      setRepairedCount(0);
    }
  }, [isOpen, fetchStatus]);

  const handleStartRepair = async () => {
    setIsRepairing(true);
    let keepGoing = true;
    let totalDone = 0;

    try {
      while (keepGoing) {
        const res = await fetch("/api/admin/media/repair", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ batchSize: 8 }),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          toast.error(data?.error || "حدث خطأ أثناء فحص وإصلاح الصور");
          break;
        }

        if (data.processed === 0 || !data.details || data.details.length === 0) {
          keepGoing = false;
          toast.success("انتهى الفحص: كل الصور محفوظة في التخزين.");
          break;
        }

        totalDone += data.repaired;
        setRepairedCount(totalDone);
        setRepairLogs((prev) => [...data.details, ...prev].slice(0, 100));

        if (data.remaining === 0) {
          keepGoing = false;
          toast.success("حُفظت كل الصور في التخزين.");
          break;
        }

        // Brief delay between batches to keep edge responsive
        await new Promise((r) => setTimeout(r, 400));
      }

      await fetchStatus();
      if (onRefreshProducts) onRefreshProducts();
    } catch (err: any) {
      toast.error(`فشل مسار الإصلاح: ${err?.message || err}`);
    } finally {
      setIsRepairing(false);
    }
  };

  const pending = statusData?.productsWithExternalMedia ?? 0;
  const hosts = Object.entries(statusData?.hostBreakdown ?? {});

  return (
    <Sheet
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isRepairing) onClose();
      }}
      title="فحص صور الألعاب وتخزينها"
      description="تنزيل الصور المرتبطة بمواقع أخرى وحفظها في تخزين المتجر بصيغة WebP."
      size="lg"
      dismissible={!isRepairing}
      footer={
        <>
          <Button
            variant="ghost"
            icon={RefreshCw}
            onClick={() => void fetchStatus()}
            disabled={isLoadingStatus || isRepairing}
          >
            تحديث
          </Button>
          <Button
            variant="primary"
            block
            icon={Play}
            loading={isRepairing}
            onClick={() => void handleStartRepair()}
            disabled={isLoadingStatus || pending === 0}
          >
            {isRepairing ? "جارٍ التنزيل والحفظ…" : "بدء التخزين"}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <StatRow columns={3}>
          <StatTile
            label="منتجات بروابط خارجية"
            value={<Count value={pending} />}
            tone={pending > 0 ? "warning" : undefined}
            loading={isLoadingStatus && !statusData}
          />
          <StatTile
            label="صور محفوظة"
            value={<Count value={statusData?.totalStoredImages ?? 0} />}
            loading={isLoadingStatus && !statusData}
          />
          <StatTile
            label="كل الصور"
            value={
              <Count
                value={
                  (statusData?.totalStoredImages ?? 0) + (statusData?.totalExternalImages ?? 0)
                }
              />
            }
            loading={isLoadingStatus && !statusData}
          />
        </StatRow>

        {statusData && pending === 0 && !isRepairing ? (
          <Notice tone="success">كل صور الألعاب محفوظة في التخزين. لا شيء لتنزيله.</Notice>
        ) : null}

        {isRepairing || repairedCount > 0 ? (
          <Notice tone="info">
            حُفظت {formatCount(repairedCount)} صورة حتى الآن
            {isRepairing ? " — أبقِ النافذة مفتوحة." : "."}
          </Notice>
        ) : null}

        {hosts.length > 0 ? (
          <Panel title="من أين تأتي الصور" flush>
            <ul className="divide-y divide-border">
              {hosts.map(([host, count]) => (
                <li
                  key={host}
                  className="flex min-h-11 items-center justify-between gap-3 px-4 text-[13.5px]"
                >
                  <span className="min-w-0 truncate font-semibold" dir="ltr">
                    {host}
                  </span>
                  <span className="adm-num shrink-0 text-muted-foreground">
                    {formatCount(count)}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        {statusData && statusData.pendingProducts.length > 0 && !isRepairing ? (
          <Panel title="أمثلة بانتظار التخزين" flush>
            <ul className="max-h-48 divide-y divide-border overflow-y-auto">
              {statusData.pendingProducts.map((p) => (
                <li
                  key={p.id}
                  className="flex min-h-11 items-center justify-between gap-3 px-4 py-2"
                >
                  <span className="min-w-0 truncate text-[13.5px] font-semibold" dir="auto">
                    {p.title}
                  </span>
                  <span className="shrink-0 text-[12px] text-muted-foreground" dir="ltr">
                    {p.externalFields.join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        {repairLogs.length > 0 ? (
          <Panel title={`السجل (${formatCount(repairLogs.length)})`} flush>
            <ul className="max-h-56 divide-y divide-border overflow-y-auto">
              {repairLogs.map((log, idx) => (
                <li
                  key={`${log.productId}-${idx}`}
                  className="flex min-h-11 items-center gap-2 px-4 py-2 text-[13.5px]"
                >
                  {log.successCount > 0 ? (
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-[var(--adm-success-ink)]"
                      aria-label="حُفظ"
                    />
                  ) : (
                    <AlertTriangle
                      className="h-4 w-4 shrink-0 text-[var(--adm-warning-ink)]"
                      aria-label="معلّق"
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate" dir="auto">
                    {log.title}
                  </span>
                  <span className="shrink-0 text-[12px] text-muted-foreground">
                    حُفظ {formatCount(log.successCount)} · معلّق {formatCount(log.failedCount)}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
    </Sheet>
  );
}
