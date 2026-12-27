import { ImageIcon, Loader2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { uploadFileWithProgress } from "@/lib/api";
import { prepareServableImage } from "@/lib/imageForUpload";

/** Only staff can upload into assets. Customer receipts stay under wallets/. */
export async function uploadPaymentQr(file: File) {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
    throw new Error("اختر صورة للباركود");
  }
  const prepared = await prepareServableImage(file);
  if (!prepared.servable) throw new Error("تعذّر قراءة الصورة. جرّب PNG أو JPG");
  const { url } = await uploadFileWithProgress(prepared.file, "assets", undefined, {
    imageType: "payment-qr",
  });
  if (!url?.startsWith("/api/files/assets/")) throw new Error("تعذّر حفظ الصورة في مجلد الدفع");
  // Verify the published image, not a local blob URL, before letting it replace the old QR.
  const check = new Image();
  check.src = url;
  await check.decode().catch(() => {
    throw new Error("تعذّر عرض الصورة بعد الرفع. بقي الباركود السابق كما هو");
  });
  return url;
}

export function QrField({
  label,
  value,
  onChange,
  onUploading,
  uploadedMessage,
}: {
  label: string;
  value: string;
  onChange: (url: string) => void;
  onUploading: (active: boolean) => void;
  uploadedMessage: string;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState("");
  return (
    <div role="group" aria-label={label} className="space-y-2">
      <p className="text-sm font-bold">{label}</p>
      <div className="flex items-center gap-3">
        <div className="grid size-28 shrink-0 place-items-center rounded-lg border bg-white p-1">
          {value && failed !== value ? (
            <img
              src={value}
              alt={label}
              className="size-full object-contain"
              onError={() => setFailed(value)}
            />
          ) : (
            <ImageIcon className="size-6 text-slate-500" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 space-y-2">
          {failed && value === failed && (
            <p role="alert" className="text-xs text-red-600">
              الصورة غير متاحة. ارفع صورة جديدة.
            </p>
          )}
          <input
            ref={picker}
            type="file"
            aria-label={label}
            accept="image/*"
            hidden
            disabled={uploading}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file || uploading) return;
              setUploading(true);
              onUploading(true);
              try {
                const url = await uploadPaymentQr(file);
                setFailed("");
                onChange(url);
                toast.success(uploadedMessage + "، احفظ التغييرات لنشره");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "فشل رفع الصورة");
              } finally {
                setUploading(false);
                onUploading(false);
              }
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => picker.current?.click()}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 text-sm font-bold"
          >
            {uploading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Upload className="size-4" />
            )}
            {uploading ? "جارٍ الرفع…" : value ? "استبدال الصورة" : "رفع صورة"}
          </button>
          {value && (
            <button
              type="button"
              disabled={uploading}
              onClick={() => onChange("")}
              className="block min-h-10 text-xs font-bold text-red-600"
            >
              إزالة الصورة
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
