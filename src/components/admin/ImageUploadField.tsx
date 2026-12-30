import React, { useRef, useState, useEffect, useId, type ReactNode } from "react";
import {
  Upload,
  X,
  Loader2,
  ImagePlus,
  Link as LinkIcon,
  AlertTriangle,
  DownloadCloud,
  RefreshCw,
  Globe,
} from "lucide-react";
import { NotSquareBadge, SquareImage } from "@/components/SquareCover";
import { Button, CONTROL, StatusBadge } from "@/components/admin/kit";
import { cdnImage } from "@/lib/img";
import type { SquareFraming } from "@/lib/squareCover";
import { prepareCatalogueImage } from "@/lib/imageForUpload";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface ImageUploadFieldProps {
  productId?: string;
  imageType?: string;
  label: string;
  value: string;
  onChange: (url: string) => void;
  folder?: string;
  placeholder?: string;
  helperText?: string;
  aspect?: "square" | "video" | "cartridge" | "banner" | "auto";
  required?: boolean;
  className?: string;
  error?: string;
  errorDetail?: string;
  /**
   * Say «الصورة ليست مربعة» when the picture is not square. For the game card
   * picture, which the shop draws in a square frame on every card and on the
   * game page.
   */
  warnIfNotSquare?: boolean;
  /** Something at the end of the label row: «حذف الخانة» for a slot in a list. */
  headerAction?: ReactNode;
}

/**
 * One picture slot: what is in it, and three plain actions — upload (or
 * replace), paste a link, remove. Built for a thumb: every action is a 44px
 * button, nothing hides behind a hover.
 *
 * A link from somebody else's server is copied into the shop's storage
 * (WebP) on its own, shortly after it is pasted; the slot says while it
 * happens and offers a retry when the host refuses.
 */
export function ImageUploadField({
  productId,
  imageType,
  label,
  value,
  onChange,
  folder = "products",
  placeholder = "https://… رابط الصورة",
  helperText,
  aspect = "auto",
  required = false,
  className,
  error: externalError,
  errorDetail: externalErrorDetail,
  warnIfNotSquare = false,
  headerAction,
}: ImageUploadFieldProps) {
  const [uploading, setUploading] = useState(false);
  const [importingRemote, setImportingRemote] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [browserImgError, setBrowserImgError] = useState(false);
  const [localImportError, setLocalImportError] = useState<string | null>(null);
  const [lastImportedUrl, setLastImportedUrl] = useState<string | null>(null);
  const [justImported, setJustImported] = useState(false);
  const [framing, setFraming] = useState<SquareFraming | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlInputId = useId();

  const cleanVal = (value || "").trim();
  const hasValue = Boolean(cleanVal);
  const isStoredUrl = hasValue && (cleanVal.startsWith("/api/files/") || cleanVal.includes("/files/"));
  const isRemoteUrl = hasValue && (cleanVal.startsWith("http://") || cleanVal.startsWith("https://"));

  // Reset browser image error state when value changes
  useEffect(() => {
    setFraming(null);
    setBrowserImgError(false);
    setLocalImportError(null);
    setJustImported(false);
  }, [value]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;

    try {
      setUploading(true);
      setLocalImportError(null);

      /*
        An AVIF (or HEIC) is converted to WebP here: the server cannot decode
        one, so it would be stored as it is, and the edge resizer refuses AVIF —
        every phone would then download the full-size original.
      */
      const file = await prepareCatalogueImage(picked);
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", folder);
      if (productId) formData.append("productId", productId);
      if (imageType) formData.append("imageType", imageType);

      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || "فشل رفع الصورة إلى التخزين السحابي");
      }

      const res = await response.json();
      if (res?.url) {
        onChange(res.url);
        setBrowserImgError(false);
        setLocalImportError(null);
        setJustImported(true);
        toast.success("تم رفع الصورة");
      } else {
        toast.error("فشل رفع الصورة: لم يتم إرجاع رابط.");
      }
    } catch (err: any) {
      console.error("File upload error:", err);
      const msg = err?.message || "تعذر إكمال الرفع";
      setLocalImportError(msg);
      toast.error("فشل رفع الصورة: " + msg);
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleImportRemoteUrl = React.useCallback(async (urlToImport: string) => {
    if (!urlToImport || urlToImport.startsWith("/api/files/") || urlToImport.includes("/files/")) return;
    try {
      setImportingRemote(true);
      setLocalImportError(null);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);

      const response = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceUrl: urlToImport,
          folder,
          productId,
          imageType,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const res = await response.json().catch(() => ({}));

      if (!response.ok || !res?.url) {
        const errMsg = res?.error || "تعذر تنزيل الصورة وتحويلها إلى WebP من المصدر الخارجي";
        setLocalImportError(errMsg);
        toast.error(`فشل استيراد الرابط: ${errMsg}`);
        return;
      }

      // Success: update value to the permanent R2 stored URL
      onChange(res.url);
      setBrowserImgError(false);
      setLocalImportError(null);
      setJustImported(true);
      toast.success("تم نسخ الصورة إلى تخزين المتجر");
    } catch (err: any) {
      console.error("Remote import error:", err);
      const errMsg = err?.name === "AbortError" ? "انتهت مهلة الاتصال بالخادم الخارجي (Timeout)" : (err?.message || "حدث خطأ أثناء الاتصال بالخادم");
      setLocalImportError(errMsg);
      toast.error(`فشل استيراد الرابط: ${errMsg}`);
    } finally {
      setImportingRemote(false);
    }
  }, [folder, productId, imageType, onChange]);

  useEffect(() => {
    if (isRemoteUrl && !isStoredUrl && cleanVal !== lastImportedUrl && !importingRemote && !justImported && !localImportError) {
      const timer = setTimeout(() => {
        setLastImportedUrl(cleanVal);
        handleImportRemoteUrl(cleanVal);
      }, 750);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [cleanVal, isRemoteUrl, isStoredUrl, importingRemote, justImported, localImportError, lastImportedUrl, handleImportRemoteUrl]);

  const aspectClass = (() => {
    switch (aspect) {
      case "square":
        return "aspect-square w-28";
      case "cartridge":
        return "aspect-[3/4] w-24";
      case "banner":
        return "aspect-[21/9] w-full";
      case "video":
        return "aspect-video w-44";
      default:
        return "h-28 w-28";
    }
  })();
  const stacked = aspect === "banner";

  const onPreviewError = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.getAttribute("data-retried") !== "1" && img.src !== cleanVal) {
      img.setAttribute("data-retried", "1");
      img.src = cleanVal;
      return;
    }
    // External CDN may block direct hotlinking in browser iframe; do not break field value!
    setBrowserImgError(true);
  };

  const clear = () => {
    onChange("");
    setLocalImportError(null);
    setBrowserImgError(false);
  };

  const showNotSquare =
    warnIfNotSquare && hasValue && !browserImgError && framing === "fit";

  const displayError = localImportError || externalError;
  const displayErrorDetail = externalErrorDetail;
  const busy = uploading || importingRemote;

  return (
    <div aria-busy={busy} className={cn("min-w-0 space-y-2", className)}>
      {label || headerAction ? (
        <div className="flex min-h-8 items-center justify-between gap-2">
          {label ? (
            <span className="min-w-0 text-[14px] font-bold text-foreground">
              {label}
              {required ? <span className="ms-1 text-[var(--adm-danger-ink)]">*</span> : null}
            </span>
          ) : (
            <span />
          )}
          {headerAction}
        </div>
      ) : null}

      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileSelect}
        accept="image/*,.heic,.heif,.avif,.webp,.png,.jpg,.jpeg,.bmp,.tiff"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
      />

      <div className={cn("flex gap-3", stacked ? "flex-col" : "items-start")}>
        {/* The slot: the picture, or a big «add» target when empty. */}
        {hasValue ? (
          <div
            className={cn(
              "relative shrink-0 overflow-hidden rounded-lg border border-border bg-muted",
              aspectClass,
            )}
          >
            {!browserImgError && aspect === "square" ? (
              /*
                The same square frame the shop draws the card in: a square
                picture fills it, any other shape sits whole over its blur —
                so what is seen here is what a customer will see.
              */
              <SquareImage
                src={cdnImage(cleanVal)}
                alt={label}
                loading="eager"
                className="h-full w-full"
                imgClassName={cn(importingRemote && "opacity-50")}
                referrerPolicy="no-referrer"
                crossOrigin="anonymous"
                onFramingChange={setFraming}
                onError={onPreviewError}
              />
            ) : !browserImgError ? (
              <img
                src={cdnImage(cleanVal)}
                alt={label}
                className={cn("h-full w-full object-contain", importingRemote && "opacity-50")}
                referrerPolicy="no-referrer"
                crossOrigin="anonymous"
                onError={onPreviewError}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-1 p-2 text-center text-muted-foreground">
                <Globe className="h-6 w-6" aria-hidden="true" />
                <span className="text-[12px] font-semibold leading-tight">
                  {localImportError ? "تعذّر النسخ" : "رابط خارجي"}
                </span>
              </div>
            )}
            {busy ? (
              <div className="absolute inset-0 grid place-items-center bg-background/50">
                <Loader2 className="h-6 w-6 animate-spin text-foreground" aria-hidden="true" />
              </div>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            aria-label={label ? `رفع صورة: ${label}` : "رفع صورة"}
            className={cn(
              "flex shrink-0 flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-border bg-card p-2 text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground disabled:opacity-60",
              aspectClass,
              !stacked && "min-h-24",
            )}
          >
            {uploading ? (
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
            ) : (
              <>
                <ImagePlus className="h-6 w-6" aria-hidden="true" />
                <span className="text-[12.5px] font-bold leading-tight">إضافة صورة</span>
              </>
            )}
          </button>
        )}

        {/* State and actions. */}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
            {uploading ? (
              <StatusBadge tone="info">جارٍ الرفع…</StatusBadge>
            ) : importingRemote ? (
              <StatusBadge tone="info">جارٍ النسخ إلى المتجر…</StatusBadge>
            ) : isStoredUrl ? (
              <StatusBadge tone="success" dot>
                في تخزين المتجر
              </StatusBadge>
            ) : isRemoteUrl ? (
              <StatusBadge tone="warning" dot>
                رابط خارجي
              </StatusBadge>
            ) : !hasValue ? (
              <StatusBadge tone="neutral">فارغة</StatusBadge>
            ) : null}
            {showNotSquare ? <NotSquareBadge className="px-2 py-1 text-[12px]" /> : null}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              icon={Upload}
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              {hasValue ? "استبدال" : "رفع"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={LinkIcon}
              onClick={() => setShowUrlInput(!showUrlInput)}
              aria-expanded={showUrlInput || !hasValue || isRemoteUrl}
              aria-controls={urlInputId}
            >
              رابط
            </Button>
            {isRemoteUrl && !localImportError ? (
              <Button
                size="sm"
                variant="ghost"
                icon={DownloadCloud}
                onClick={() => handleImportRemoteUrl(cleanVal)}
                disabled={importingRemote}
              >
                نسخ الآن
              </Button>
            ) : null}
            {hasValue ? (
              <Button size="sm" variant="ghost" icon={X} onClick={clear} className="text-[var(--adm-danger-ink)]">
                إزالة
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {/* The address, when pasting one or while a link is not stored yet. */}
      {(showUrlInput || !hasValue || isRemoteUrl) && (
        <input
          id={urlInputId}
          type="text"
          inputMode="url"
          autoComplete="off"
          value={value}
          onChange={(e) => {
            setLastImportedUrl(null);
            setLocalImportError(null);
            setBrowserImgError(false);
            onChange(e.target.value);
          }}
          placeholder={placeholder}
          aria-label={label ? `رابط ${label}` : "رابط الصورة"}
          className={cn(CONTROL, "h-11 px-3 text-[14px] lg:h-10 lg:text-[13px]")}
          dir="ltr"
        />
      )}

      {/* Why the upload or the copy failed — shown only when it did. */}
      {displayError && (
        <div className="space-y-1.5 rounded-lg bg-[var(--adm-danger-tint)] px-3 py-2.5">
          <p className="flex items-start gap-1.5 text-[13px] font-bold text-[var(--adm-danger-ink)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{displayError}</span>
          </p>
          {displayErrorDetail && (
            <p
              className="break-all font-mono text-[11.5px] text-muted-foreground"
              dir="ltr"
              title={displayErrorDetail}
            >
              {displayErrorDetail}
            </p>
          )}
          {isRemoteUrl && (
            <div className="flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                icon={RefreshCw}
                onClick={() => handleImportRemoteUrl(cleanVal)}
                disabled={importingRemote}
              >
                إعادة المحاولة
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onChange("");
                  setLocalImportError(null);
                }}
              >
                مسح الرابط
              </Button>
            </div>
          )}
        </div>
      )}

      {helperText && (
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">{helperText}</p>
      )}
    </div>
  );
}
