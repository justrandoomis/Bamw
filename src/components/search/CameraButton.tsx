import { Camera } from "lucide-react";
import { useRef, useState, type ComponentType } from "react";
import { useI18n } from "@/i18n";
import { rememberPhoto, type PhotoResult } from "@/lib/search/photoSession";
export interface CameraProps {
  onClose: () => void;
  onMatch: (result: PhotoResult) => void;
}

export function CameraButton({ onResult }: { onResult: (key: string) => void }) {
  const { t } = useI18n();
  const button = useRef<HTMLButtonElement>(null);
  const [Modal, setModal] = useState<ComponentType<CameraProps> | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  if (import.meta.env.VITE_COVER_SEARCH === "0") return null;
  const close = () => {
    setModal(null);
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={pending}
        aria-haspopup="dialog"
        aria-label={t("البحث بصورة الغلاف")}
        onClick={async () => {
          setPending(true);
          setFailed(false);
          try {
            const { default: Dialog } = await import("./CoverDialog");
            setModal(() => Dialog);
          } catch {
            setFailed(true);
          } finally {
            setPending(false);
          }
        }}
        className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-muted/25 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Camera className="size-5" aria-hidden />
      </button>
      {failed && (
        <span
          className="absolute top-full z-50 rounded-xl bg-card p-2 text-xs text-foreground shadow"
          role="alert"
        >
          {t("تعذّر فتح البحث بالصورة. اضغط الكاميرا للمحاولة مجددًا.")}
        </span>
      )}
      {Modal && (
        <Modal
          onClose={close}
          onMatch={(result) => {
            close();
            onResult(rememberPhoto(result));
          }}
        />
      )}
    </>
  );
}
