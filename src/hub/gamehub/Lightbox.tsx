import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import type { GameImage } from "@/hub/types";
import { useI18n } from "@/hub/i18n";
import { cn } from "@/hub/utils/cn";
import { cdnImage } from "@/lib/img";

interface LightboxProps {
  images: GameImage[];
  startId: string | null;
  onClose: () => void;
}

export function Lightbox({ images, startId, onClose }: LightboxProps) {
  if (startId === null || !images.length) return null;
  return <Viewer key={startId} images={images} startId={startId} onClose={onClose} />;
}

const control =
  "grid size-11 shrink-0 place-items-center rounded-full bg-black/60 text-white ring-1 ring-white/25 hover:bg-black/85 focus-visible:outline-2 focus-visible:outline-white";

function Viewer({ images, startId, onClose }: LightboxProps) {
  const { t, isRtl } = useI18n();
  const [selected, setSelected] = useState(startId);
  const [zoomWidth, setZoomWidth] = useState(0);
  const index = Math.max(
    0,
    images.findIndex((item) => item.id === selected),
  );
  const image = images[index]!;
  const direction = isRtl ? -1 : 1;
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLImageElement>(null);
  const currentThumb = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  // A modal dialog contains focus, handles Escape, and returns focus on close.
  useLayoutEffect(() => {
    const node = dialog.current!;
    const { overflow } = document.body.style;
    node.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      node.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  useLayoutEffect(() => {
    const active = currentThumb.current;
    const rail = active?.parentElement;
    if (!active || !rail) return;
    const frame = rail.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    // Only move the filmstrip. scrollIntoView may scroll the page behind it.
    rail.scrollLeft += item.left + item.width / 2 - (frame.left + frame.width / 2);
    if (rail.contains(document.activeElement)) active.focus({ preventScroll: true });
  }, [index, images.length]);

  useLayoutEffect(() => {
    const node = viewport.current!;
    node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2;
    node.scrollTop = (node.scrollHeight - node.clientHeight) / 2;
  }, [zoomWidth]);

  function go(delta: number) {
    if (images.length < 2) return;
    setSelected(images[(index + delta + images.length) % images.length]!.id);
    setZoomWidth(0);
  }

  function toggleZoom() {
    setZoomWidth(zoomWidth ? 0 : (photo.current?.clientWidth ?? 0) * 2);
  }

  return (
    <dialog
      ref={dialog}
      dir={isRtl ? "rtl" : "ltr"}
      aria-label={t("media.gallery")}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (zoomWidth && event.target === viewport.current) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        go(event.key === "ArrowRight" ? direction : -direction);
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-black/95 p-0 text-white backdrop:bg-black/70"
    >
      <div className="flex h-full flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
        <div className="flex shrink-0 items-center gap-3 px-4 py-2">
          <div aria-live="polite" className="flex min-w-0 flex-1 items-center gap-3 text-sm">
            <span dir="ltr" className="shrink-0 font-bold tabular-nums">
              {index + 1} / {images.length}
            </span>
            <span dir="auto" className="truncate text-white/90">
              {image.alt}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className={control}
          >
            <X className="size-5" />
          </button>
          <button
            type="button"
            onClick={toggleZoom}
            aria-label={t(zoomWidth ? "media.zoomOut" : "media.zoomIn")}
            className={control}
          >
            {zoomWidth ? <ZoomOut className="size-5" /> : <ZoomIn className="size-5" />}
          </button>
        </div>

        <div className="relative min-h-0 flex-1">
          <div
            ref={viewport}
            dir="ltr"
            tabIndex={zoomWidth ? 0 : -1}
            className={cn(
              "flex h-full select-none overscroll-contain",
              zoomWidth
                ? "overflow-auto cursor-grab active:cursor-grabbing"
                : "touch-pan-y touch-pinch-zoom overflow-hidden",
            )}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              const node = event.currentTarget;
              node.setPointerCapture(event.pointerId);
              drag.current = {
                x: event.clientX,
                y: event.clientY,
                left: node.scrollLeft,
                top: node.scrollTop,
              };
            }}
            onPointerMove={(event) => {
              const start = drag.current;
              // Touch panning uses the browser's own momentum and bounds.
              if (!zoomWidth || !start || event.pointerType !== "mouse") return;
              event.currentTarget.scrollLeft = start.left + start.x - event.clientX;
              event.currentTarget.scrollTop = start.top + start.y - event.clientY;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onPointerUp={(event) => {
              const start = drag.current;
              if (!start || !event.isPrimary) return;
              drag.current = null;
              const dx = event.clientX - start.x;
              const dy = event.clientY - start.y;
              if (Math.hypot(dx, dy) < 6) toggleZoom();
              else if (!zoomWidth && Math.abs(dx) > Math.max(40, Math.abs(dy) * 1.3)) {
                go(dx < 0 ? direction : -direction);
              }
            }}
          >
            <img
              key={image.id}
              ref={photo}
              src={cdnImage(image.url)}
              alt={image.alt}
              draggable={false}
              style={zoomWidth ? { width: zoomWidth } : undefined}
              className={cn(
                "m-auto h-auto shrink-0 motion-safe:animate-in motion-safe:fade-in",
                zoomWidth ? "max-w-none" : "max-h-full max-w-full cursor-zoom-in object-contain",
              )}
            />
          </div>

          {images.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => go(-1)}
                aria-label={t("media.previous")}
                className={cn(control, "absolute start-3 top-1/2 -translate-y-1/2")}
              >
                <ChevronLeft className="size-6 rtl:rotate-180" />
              </button>
              <button
                type="button"
                onClick={() => go(1)}
                aria-label={t("media.next")}
                className={cn(control, "absolute end-3 top-1/2 -translate-y-1/2")}
              >
                <ChevronRight className="size-6 rtl:rotate-180" />
              </button>
            </>
          )}
        </div>

        {images.length > 1 && (
          <div className="no-scrollbar mx-auto flex max-w-full shrink-0 gap-2 overflow-x-auto px-4 py-3">
            {images.map((thumb, i) => (
              <button
                key={thumb.id}
                type="button"
                ref={i === index ? currentThumb : undefined}
                onClick={() => go(i - index)}
                aria-current={i === index ? "true" : undefined}
                tabIndex={i === index ? 0 : -1}
                aria-label={`${i + 1} / ${images.length} · ${thumb.alt}`}
                className={cn(
                  "h-12 w-20 shrink-0 overflow-hidden rounded-md focus-visible:outline-2 focus-visible:outline-white",
                  i === index ? "ring-2 ring-nin" : "opacity-60 hover:opacity-100",
                )}
              >
                <img
                  src={cdnImage(thumb.thumbUrl ?? thumb.url, { width: 160 })}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}
