import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, ImageOff, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import React, { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";
import { isUnderMaintenance } from "@/lib/maintenance";
import { normalizePromotions } from "@/lib/promotions";
import { cn } from "@/lib/utils";

import {
  AdminPage,
  Button,
  EmptyState,
  Field,
  IconButton,
  Panel,
  Segmented,
  Sheet,
  StatusBadge,
  TextInput,
  useConfirm,
  useCreateIntent,
} from "../kit";
import { Note, SheetSection } from "../marketing/parts";
import { WINDOW_LABEL, wallClockTime, windowShort, windowState } from "../marketing/time";
import type { BannerDraft } from "./types";

const EMPTY: BannerDraft = {
  imageUrl: "",
  targetUrl: "",
  startDate: "",
  endDate: "",
  posX: 0,
  posY: 0,
  scale: 1,
  bgColor: "transparent",
};

type Device = "mobile" | "tablet" | "desktop";
const DEVICE_WIDTH: Record<Device, string> = {
  mobile: "max-w-sm",
  tablet: "max-w-2xl",
  desktop: "max-w-none",
};

const stateOf = (b: any) =>
  windowState({ startMs: wallClockTime(b.startDate), endMs: wallClockTime(b.endDate) });

/** The banner as the shop draws it: the picture moved and zoomed inside its frame. */
function BannerPicture({ banner, className }: { banner: any; className?: string }) {
  return (
    <div
      className={cn("relative overflow-hidden", className)}
      style={{ backgroundColor: banner.bgColor || "transparent" }}
    >
      {banner.imageUrl ? (
        <img
          src={banner.imageUrl}
          alt=""
          className="pointer-events-none h-full w-full select-none object-contain"
          style={{
            transform: `translate(${banner.posX ?? 0}px, ${banner.posY ?? 0}px) scale(${banner.scale ?? 1})`,
          }}
        />
      ) : (
        <div className="grid h-full w-full place-items-center bg-muted text-muted-foreground">
          <ImageOff className="h-5 w-5" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

/**
 * «البنرات» — the picture banners of the home page.
 *
 * The list is the order the home page shows them in (move with the arrows);
 * a banner opens in a sheet with the picture, its link, its dates and the
 * frame preview (drag to place, wheel or slider to zoom). Saving is the
 * dashboard's: `setBanners` changes the list and the dashboard writes
 * `banners` to the store, exactly as before.
 */
export function BannersView({
  banners,
  setBanners,
  products,
}: {
  banners: any[];
  setBanners: any;
  products: any[];
}) {
  const { confirm, dialog } = useConfirm();
  const [open, setOpen] = useState(false);
  const [newBanner, setNewBanner] = useState<BannerDraft>(EMPTY);
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [linkFocused, setLinkFocused] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<Device>("mobile");
  const fileRef = useRef<HTMLInputElement>(null);

  /* Whether the home page shows picture banners at all right now. */
  const { data: promotions } = useQuery({
    queryKey: ["admin", "promotions"],
    queryFn: async () => {
      const res = await fetch("/api/promotions", { credentials: "include", cache: "no-store" });
      return normalizePromotions(res.ok ? await res.json() : undefined);
    },
    staleTime: 30_000,
  });
  const drawnSlides = [
    promotions?.buy3get1.enabled ? "عرض 3+1" : "",
    !isUnderMaintenance("roulette") ? "عجلة الموز" : "",
  ].filter(Boolean);

  const startNew = () => {
    setEditingBannerId(null);
    setNewBanner(EMPTY);
    setOpen(true);
  };
  useCreateIntent(startNew, ["banners"]);

  const options = useMemo(
    () => [
      { label: "الصفحة الرئيسية", value: "/" },
      { label: "صفحة المتجر", value: "/shop" },
      ...(products ?? []).map((p) => ({ label: String(p.title ?? ""), value: `/product/${p.id}` })),
    ],
    [products],
  );
  const needle = (newBanner.targetUrl || "").toLowerCase();
  const suggestions = options
    .filter(
      (opt) => opt.label.toLowerCase().includes(needle) || opt.value.toLowerCase().includes(needle),
    )
    .slice(0, 8);

  const extractColor = (url: string) => {
    try {
      if (!url) return;
      const img = new Image();
      img.crossOrigin = "Anonymous";
      img.src = url;
      img.onload = () => {
        try {
          if (img.width <= 0 || img.height <= 0) return;
          const canvas = document.createElement("canvas");
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, 1, 1).data;
            const color = `rgba(${data[0] ?? 0}, ${data[1] ?? 0}, ${data[2] ?? 0}, ${(data[3] ?? 255) / 255})`;
            setNewBanner((prev: BannerDraft) => ({ ...prev, bgColor: color }));
          }
        } catch (e) {
          console.warn("Canvas extract color warning:", e);
        }
      };
      img.onerror = (e) => console.warn("Image load warning:", e);
    } catch (e) {
      console.warn("extractColor exception:", e);
    }
  };

  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPanning(true);
    const startX = e.clientX;
    const startY = e.clientY;
    const startPosX = newBanner.posX ?? 0;
    const startPosY = newBanner.posY ?? 0;

    const onPointerMove = (moveEvent: PointerEvent) => {
      setNewBanner((prev: BannerDraft) => ({
        ...prev,
        posX: startPosX + (moveEvent.clientX - startX),
        posY: startPosY + (moveEvent.clientY - startY),
      }));
    };
    const onPointerUp = () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
      setIsPanning(false);
    };
    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", onPointerUp);
  };

  const handleZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    const zoomFactor = -e.deltaY * 0.002;
    setNewBanner((prev: BannerDraft) => ({
      ...prev,
      scale: Math.max(0.5, Math.min(3, (prev.scale ?? 1) + zoomFactor)),
    }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = async () => {
      const result = reader.result as string;
      setUploading(true);
      try {
        const res = await adminApi.upload(result, "banners");
        if (res?.url) {
          setNewBanner((prev) => ({ ...prev, imageUrl: res.url }));
          extractColor(res.url);
        } else {
          toast.error("تعذّر رفع الصورة: لم يرجع رابط.");
        }
      } catch (err: any) {
        console.error("Banner upload error:", err);
        toast.error("تعذّر رفع الصورة: " + (err?.message || "خطأ غير معروف"));
      } finally {
        setUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const close = () => {
    setOpen(false);
    setEditingBannerId(null);
    setNewBanner(EMPTY);
  };

  const handleAdd = () => {
    if (!newBanner.imageUrl) return;
    if (editingBannerId) {
      setBanners(
        banners.map((b) => (b.id === editingBannerId ? { ...newBanner, id: editingBannerId } : b)),
      );
    } else {
      setBanners([{ ...newBanner, id: Date.now().toString() }, ...banners]);
    }
    close();
  };

  const handleEdit = (banner: any) => {
    setNewBanner(banner);
    setEditingBannerId(banner.id);
    setOpen(true);
  };

  const handleDelete = async () => {
    if (!editingBannerId) return;
    const ok = await confirm({
      title: "حذف البنر؟",
      description: "يختفي من الرئيسية. لا يمكن التراجع.",
      confirmLabel: "حذف البنر",
    });
    if (!ok) return;
    setBanners(banners.filter((x: any) => x.id !== editingBannerId));
    close();
  };

  const moveBanner = (index: number, direction: "up" | "down") => {
    const next = [...banners];
    if (direction === "up" && index > 0) {
      [next[index - 1], next[index]] = [next[index], next[index - 1]];
      setBanners(next);
    } else if (direction === "down" && index < banners.length - 1) {
      [next[index + 1], next[index]] = [next[index], next[index + 1]];
      setBanners(next);
    }
  };

  const datesError =
    newBanner.startDate &&
    newBanner.endDate &&
    wallClockTime(newBanner.endDate) <= wallClockTime(newBanner.startDate)
      ? "الانتهاء قبل البداية."
      : undefined;

  return (
    <AdminPage
      title="البنرات"
      count={banners.length}
      subtitle="صور الشريط في أعلى الصفحة الرئيسية، بهذا الترتيب."
      primaryAction={{ label: "بنر جديد", icon: Plus, onClick: startNew }}
    >
      <div className="space-y-4">
        {drawnSlides.length ? (
          <Note tone="warning">
            لا تظهر البنرات الآن: الرئيسية تعرض شرائح {drawnSlides.join(" و")}. تعود البنرات عند
            إيقافها كلها.
          </Note>
        ) : null}

        {banners.length === 0 ? (
          <Panel>
            <EmptyState
              title="لا بنرات بعد"
              description="أضف صورة بنر ورابطاً يفتح عند الضغط عليها."
              compact
            />
          </Panel>
        ) : (
          <Panel flush>
            <ul aria-label="البنرات" className="divide-y divide-border">
              {banners.map((b: any, index: number) => {
                const state = stateOf(b);
                return (
                  <li key={b.id} className="flex items-center gap-1 pe-2">
                    <button
                      type="button"
                      onClick={() => handleEdit(b)}
                      className={cn(
                        "flex min-h-[72px] min-w-0 flex-1 items-center gap-3 py-2.5 ps-4 text-start transition-colors hover:bg-[var(--adm-hover)]",
                        open && editingBannerId === b.id && "bg-[var(--adm-selected)]",
                      )}
                    >
                      <BannerPicture
                        banner={{ ...b, posX: 0, posY: 0, scale: 1 }}
                        className="aspect-[21/9] w-24 shrink-0 rounded-md border border-border sm:w-36"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14.5px] font-semibold" dir="ltr">
                          {b.targetUrl || "بلا رابط"}
                        </span>
                        <span className="block truncate text-[12.5px] text-muted-foreground">
                          {windowShort(
                            state,
                            wallClockTime(b.startDate),
                            wallClockTime(b.endDate),
                            "بلا موعد",
                          )}
                        </span>
                        <StatusBadge tone={WINDOW_LABEL[state].tone} dot className="mt-1">
                          {WINDOW_LABEL[state].label}
                        </StatusBadge>
                      </span>
                    </button>
                    <span className="flex shrink-0 flex-col sm:flex-row">
                      <IconButton
                        icon={ChevronUp}
                        label="تقديم"
                        disabled={index === 0}
                        onClick={() => moveBanner(index, "up")}
                      />
                      <IconButton
                        icon={ChevronDown}
                        label="تأخير"
                        disabled={index === banners.length - 1}
                        onClick={() => moveBanner(index, "down")}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}
      </div>

      <Sheet
        open={open}
        onOpenChange={(next) => (next ? setOpen(true) : close())}
        title={editingBannerId ? "تعديل البنر" : "بنر جديد"}
        description="الأوقات بتوقيت بغداد."
        size="lg"
        dismissible={!uploading && !isPanning}
        footer={
          <>
            {editingBannerId ? (
              <Button variant="dangerQuiet" icon={Trash2} onClick={() => void handleDelete()}>
                حذف
              </Button>
            ) : (
              <Button variant="ghost" onClick={close}>
                إلغاء
              </Button>
            )}
            <Button
              variant="primary"
              block
              disabled={!newBanner.imageUrl || uploading}
              onClick={handleAdd}
            >
              {editingBannerId ? "حفظ التعديلات" : "إضافة البنر"}
            </Button>
          </>
        }
      >
        <SheetSection title="الصورة" description="صورة أو GIF. اسحبها داخل الإطار لضبط مكانها.">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="sr-only"
            tabIndex={-1}
            onChange={handleFileChange}
          />
          <Button icon={Upload} loading={uploading} onClick={() => fileRef.current?.click()}>
            {newBanner.imageUrl ? "تغيير الصورة" : "رفع صورة"}
          </Button>

          {newBanner.imageUrl ? (
            <div className="space-y-3">
              <Segmented<Device>
                label="المعاينة على"
                block
                value={previewDevice}
                onChange={setPreviewDevice}
                options={[
                  { value: "mobile", label: "جوال" },
                  { value: "tablet", label: "لوحي" },
                  { value: "desktop", label: "حاسوب" },
                ]}
              />
              <div className="rounded-lg border border-border bg-muted p-3" dir="ltr">
                <div
                  className={cn(
                    "relative mx-auto aspect-[16/9] w-full touch-none overflow-hidden rounded-md border",
                    DEVICE_WIDTH[previewDevice],
                    isPanning ? "cursor-grabbing border-foreground" : "cursor-grab border-border",
                  )}
                  style={{ backgroundColor: newBanner.bgColor || "transparent" }}
                  onPointerDown={startPan}
                  onWheel={handleZoom}
                  onDoubleClick={() =>
                    setNewBanner((prev: BannerDraft) => ({ ...prev, posX: 0, posY: 0, scale: 1 }))
                  }
                  title="اسحب الصورة لضبط مكانها، والعجلة للتكبير. نقرتان لإعادة الضبط."
                >
                  <img
                    src={newBanner.imageUrl}
                    alt="معاينة البنر"
                    className="pointer-events-none h-full w-full select-none object-contain"
                    style={{
                      transform: `translate(${newBanner.posX ?? 0}px, ${newBanner.posY ?? 0}px) scale(${newBanner.scale ?? 1})`,
                    }}
                  />
                </div>
              </div>
              <Field label="التكبير" hint={`${Math.round((newBanner.scale ?? 1) * 100)}%`}>
                <input
                  type="range"
                  min="0.5"
                  max="3"
                  step="0.05"
                  value={newBanner.scale ?? 1}
                  onChange={(e) =>
                    setNewBanner({ ...newBanner, scale: parseFloat(e.target.value) })
                  }
                  className="h-11 w-full cursor-pointer accent-[var(--foreground)]"
                />
              </Field>
              <Button
                variant="ghost"
                size="sm"
                icon={RotateCcw}
                onClick={() => setNewBanner((prev) => ({ ...prev, posX: 0, posY: 0, scale: 1 }))}
              >
                إعادة الضبط
              </Button>
            </div>
          ) : null}
        </SheetSection>

        <SheetSection title="الرابط" description="ما يفتح عند الضغط على البنر. اختياري.">
          <div className="space-y-2">
            <TextInput
              aria-label="رابط البنر"
              dir="ltr"
              value={newBanner.targetUrl}
              onChange={(e) => setNewBanner({ ...newBanner, targetUrl: e.target.value })}
              onFocus={() => setLinkFocused(true)}
              onBlur={() => setTimeout(() => setLinkFocused(false), 150)}
              placeholder="/product/… أو رابط كامل"
            />
            {linkFocused && suggestions.length ? (
              <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {suggestions.map((opt) => (
                  <li key={opt.value}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setNewBanner({ ...newBanner, targetUrl: opt.value });
                        setLinkFocused(false);
                      }}
                      className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-start text-[14px] hover:bg-[var(--adm-hover)]"
                    >
                      <span className="min-w-0 truncate">{opt.label}</span>
                      <span className="shrink-0 text-[12px] text-muted-foreground" dir="ltr">
                        {opt.value.length > 24 ? `${opt.value.slice(0, 24)}…` : opt.value}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </SheetSection>

        <SheetSection
          title="المدة"
          description="اختياري. تبقى للتنظيم: المتجر لا يخفي البنر تلقائياً عند انتهائها."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="يبدأ">
              <TextInput
                type="datetime-local"
                dir="ltr"
                value={newBanner.startDate}
                onChange={(e) => setNewBanner({ ...newBanner, startDate: e.target.value })}
              />
            </Field>
            <Field label="ينتهي" error={datesError}>
              <TextInput
                type="datetime-local"
                dir="ltr"
                value={newBanner.endDate}
                onChange={(e) => setNewBanner({ ...newBanner, endDate: e.target.value })}
              />
            </Field>
          </div>
        </SheetSection>
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
