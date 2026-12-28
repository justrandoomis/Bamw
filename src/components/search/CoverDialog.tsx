import { Camera, ImagePlus, RotateCw, X, Search, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/i18n";
import { decodePhoto, previewCanvas } from "@/lib/search/photo";
import { getCoverIndex, compareCrop } from "@/lib/search/visual";
import type { CoverIndex } from "@/lib/search/cover";
import type { CameraProps } from "./CameraButton";

const initial = { zoom: 1, quarter: 0, angle: 0, x: 0, y: 0, square: false };
const control =
  "flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-border bg-muted/60 px-3 text-sm font-bold hover:bg-muted focus-visible:outline-primary";
const invalid =
  "اختر صورة سليمة بصيغة JPEG أو PNG أو WebP حتى 16 ميغابايت و32 مليون بكسل. جرّب لقطة شاشة.";
const noMatch = "حدّد الغلاف وحده بالصورة، أو اكتب اسم اللعبة";

export default function CoverDialog({ onClose, onMatch }: CameraProps) {
  const { t, lang } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const capture = useRef<HTMLInputElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const work = useRef<AbortController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLCanvasElement | null>(null);
  const [live, setLive] = useState(false);
  const [crop, setCrop] = useState(initial);
  const [retry, setRetry] = useState(0);
  const [index, setIndex] = useState<CoverIndex>();
  const [outage, setOutage] = useState(false);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ left: number; top: number } | null>(null);

  function stopCamera() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (player.current) player.current.srcObject = null;
  }
  function startWork() {
    work.current?.abort();
    const controller = new AbortController();
    work.current = controller;
    setProblem("");
    setBusy(false);
    return controller.signal;
  }
  function setPreview(source: HTMLCanvasElement) {
    stopCamera();
    setLive(false);
    setCrop({
      ...initial,
      square: source.width / source.height > 0.88 && source.width / source.height < 1.15,
    });
    setImage(source);
  }
  async function choose(file: File) {
    const signal = startWork();
    setBusy(true);
    stopCamera();
    setLive(false);
    setImage(null);
    try {
      const source = await decodePhoto(file, signal);
      if (!signal.aborted) setPreview(source);
    } catch {
      if (!signal.aborted) setProblem(invalid);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => {
      work.current?.abort();
      stopCamera();
      modal.close();
    };
  }, []);
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const file = event.clipboardData?.files[0];
      if (file) {
        event.preventDefault();
        void choose(file);
      }
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  });
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      setOutage(true);
    }, 15000);
    setOutage(false);
    // Skip a mount that React has already discarded before dispatching a GET.
    Promise.resolve()
      .then(() => {
        controller.signal.throwIfAborted();
        return getCoverIndex(controller.signal);
      })
      .then((data) => {
        if (!controller.signal.aborted) setIndex(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setOutage(true);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [retry]);
  useEffect(() => {
    const target = canvas.current;
    if (!target || !image || live) return;
    const ctx = target.getContext("2d");
    if (!ctx) return;
    const { width, height } = target;
    const turned = crop.quarter % 2 === 1;
    const scale =
      Math.max(
        width / (turned ? image.height : image.width),
        height / (turned ? image.width : image.height),
      ) * crop.zoom;
    ctx.save();
    ctx.clearRect(0, 0, width, height);
    ctx.translate(width / 2 + crop.x, height / 2 + crop.y);
    ctx.rotate(((90 * crop.quarter + crop.angle) * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, -image.width / 2, -image.height / 2);
    ctx.restore();
  }, [image, crop, live]);
  async function camera() {
    const signal = startWork();
    if (!navigator.mediaDevices?.getUserMedia) {
      capture.current?.click();
      return;
    }
    stopCamera();
    try {
      const feed = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1600 } },
        audio: false,
      });
      if (signal.aborted) {
        feed.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = feed;
      player.current!.srcObject = feed;
      setLive(true);
      await player.current!.play();
    } catch {
      if (!signal.aborted) {
        stopCamera();
        setLive(false);
        setProblem("تعذّر تشغيل الكاميرا. يمكنك اختيار صورة من الاستوديو.");
      }
    }
  }
  async function match() {
    const target = canvas.current;
    if (!index || !target) return;
    const signal = startWork();
    setBusy(true);
    try {
      const ids = await compareCrop(index, target, signal);
      if (signal.aborted) return;
      if (!ids.length) {
        setProblem(noMatch);
        return;
      }
      const thumbnail = document.createElement("canvas");
      thumbnail.width = 60;
      thumbnail.height = crop.square ? 60 : 90;
      thumbnail.getContext("2d")!.drawImage(target, 0, 0, 60, thumbnail.height);
      onMatch({ ids, thumbnail });
    } catch {
      if (!signal.aborted) setProblem("تعذّرت المطابقة. أعد المحاولة أو ابحث بالاسم.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  function pan(x: number, y: number) {
    if (busy) return;
    setCrop((prev) => ({ ...prev, x, y }));
  }
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="cover-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      dir={lang === "ar" || lang === "ku" ? "rtl" : "ltr"}
      className="ph-no-capture rr-block m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-md overscroll-contain rounded-3xl border border-border bg-card p-4 text-foreground shadow-2xl backdrop:bg-black/65"
      data-private
      data-clarity-mask="true"
      data-sentry-block="true"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id="cover-title" className="text-lg font-black">
          {t("البحث بصورة الغلاف")}
        </h2>
        <button type="button" aria-label={t("إغلاق")} className={control} onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <p className="mb-4 text-xs leading-relaxed text-muted-foreground">
        {t("تبقى الصورة على جهازك. اختر غلافًا واحدًا أو الصق صورة هنا.")}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={control} onClick={() => void camera()}>
          <Camera size={18} />
          {t("صوّر الغلاف")}
        </button>
        <button type="button" className={control} onClick={() => gallery.current?.click()}>
          <ImagePlus size={18} />
          {t("اختر صورة")}
        </button>
      </div>
      {[gallery, capture].map((ref, i) => (
        <input
          key={i}
          ref={ref}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
          capture={i ? "environment" : undefined}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void choose(file);
          }}
        />
      ))}
      <video
        ref={player}
        muted
        playsInline
        hidden={!live}
        className="mx-auto mt-3 max-h-[42dvh] max-w-full rounded-xl"
      />
      {live && (
        <button
          type="button"
          className={control + " mt-3 w-full"}
          onClick={() => {
            const video = player.current;
            if (video?.videoWidth)
              setPreview(previewCanvas(video, video.videoWidth, video.videoHeight));
          }}
        >
          {t("التقاط الصورة")}
        </button>
      )}
      {image && !live && (
        <>
          <p className="my-3 text-center text-xs font-semibold">
            {t("اسحب لضبط الغلاف أو استخدم الأسهم")}
          </p>
          <canvas
            ref={canvas}
            width={360}
            height={crop.square ? 360 : 540}
            tabIndex={0}
            aria-label={t("معاينة الغلاف")}
            className="mx-auto block max-h-[36dvh] max-w-full cursor-move touch-none rounded-xl bg-muted object-contain shadow-md outline-offset-2"
            style={{ width: crop.square ? "min(100%,36dvh)" : "min(100%,24dvh)" }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const scale = e.currentTarget.width / e.currentTarget.clientWidth;
              drag.current = { left: e.clientX * scale - crop.x, top: e.clientY * scale - crop.y };
            }}
            onPointerMove={(e) => {
              if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const scale = e.currentTarget.width / e.currentTarget.clientWidth;
              pan(e.clientX * scale - drag.current.left, e.clientY * scale - drag.current.top);
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 24 : 4;
              if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
              e.preventDefault();
              pan(
                crop.x + (e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0),
                crop.y + (e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0),
              );
            }}
          />
          <fieldset disabled={busy} className="mt-3 space-y-2">
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className={control}
                onClick={() => setCrop({ ...initial, square: !crop.square })}
              >
                {crop.square ? t("عمودي") : t("مربع")}
              </button>
              <button
                type="button"
                className={control}
                aria-label={t("تدوير")}
                onClick={() => setCrop({ ...crop, quarter: (crop.quarter + 1) % 4, x: 0, y: 0 })}
              >
                <RotateCw size={18} />
              </button>
              <button
                type="button"
                className={control}
                aria-label={t("إعادة ضبط القص")}
                onClick={() => setCrop({ ...initial, square: crop.square })}
              >
                <RefreshCw size={17} />
              </button>
            </div>
            <label className="flex items-center gap-3 text-xs font-bold">
              {t("التكبير")}
              <input
                className="h-8 min-w-0 flex-1"
                type="range"
                dir="ltr"
                min={0.4}
                max={8}
                step={0.01}
                value={crop.zoom}
                onChange={(e) => {
                  const zoom = Number(e.target.value);
                  setCrop({
                    ...crop,
                    zoom,
                    x: (crop.x * zoom) / crop.zoom,
                    y: (crop.y * zoom) / crop.zoom,
                  });
                }}
              />
            </label>
            <label className="flex items-center gap-3 text-xs font-bold">
              {t("الميل")}
              <input
                className="h-8 min-w-0 flex-1"
                type="range"
                dir="ltr"
                min={-45}
                max={45}
                step={0.5}
                value={crop.angle}
                onChange={(e) => setCrop({ ...crop, angle: Number(e.target.value) })}
              />
            </label>
          </fieldset>
          <button
            type="button"
            disabled={!index || busy}
            onClick={() => void match()}
            className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-foreground px-4 text-sm font-black text-background disabled:opacity-50"
          >
            <Search size={18} />
            {t("ابحث بهذا الغلاف")}
          </button>
        </>
      )}
      <div aria-live="polite" className="mt-3 text-center text-sm font-bold">
        {outage ? (
          <>
            <p>{t("فهرس الأغلفة غير متاح. يمكنك البحث بالاسم.")}</p>
            <button
              type="button"
              className={control + " mx-auto mt-2"}
              onClick={() => setRetry((x) => x + 1)}
            >
              {t("إعادة المحاولة")}
            </button>
          </>
        ) : null}
        {problem ? (
          <p role="alert">{t(problem)}</p>
        ) : busy ? (
          t("جارٍ البحث...")
        ) : !index && !outage ? (
          t("جارٍ تحميل فهرس الأغلفة...")
        ) : null}
      </div>
    </dialog>,
    document.body,
  );
}
