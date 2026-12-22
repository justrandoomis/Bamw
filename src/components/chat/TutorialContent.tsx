import { useEffect, useRef, useState } from "react";
import { tr } from "@/i18n";
import type { Tutorial } from "@/lib/tutorial";

function Picture({ src, alt }: { src: string; alt: string }) {
  const [attempt, retry] = useState(0);
  const [failed, fail] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!failed || attempt % 2 !== 0) return;
    const timer = setTimeout(() => {
      retry((n) => n + 1);
      fail(false);
    }, 800);
    return () => clearTimeout(timer);
  }, [attempt, failed]);
  const label = alt || tr("صورة");
  return (
    <>
      {failed ? (
        <button
          type="button"
          className="my-2 w-full rounded-lg border p-3"
          onClick={() => {
            retry((n) => n + 1);
            fail(false);
          }}
        >
          {label} · {tr("إعادة المحاولة")}
        </button>
      ) : (
        <button
          type="button"
          aria-haspopup="dialog"
          className="my-2 block w-full min-w-0 cursor-zoom-in overflow-hidden rounded-lg"
          onClick={() => dialog.current?.showModal()}
        >
          <img
            key={attempt}
            src={src}
            alt={label}
            onError={() => fail(true)}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="max-h-[65vh] w-full object-contain motion-safe:transition-transform motion-safe:hover:scale-[1.02]"
          />
        </button>
      )}
      <dialog
        ref={dialog}
        aria-label={label}
        className="m-auto max-w-[96vw] rounded-xl bg-black p-2 text-white backdrop:bg-black/75"
      >
        <form method="dialog" className="flex items-center justify-between gap-4">
          <a href={src} target="_blank" rel="noopener noreferrer" className="truncate underline">
            {label}
          </a>
          <button aria-label={tr("إغلاق")} className="size-11 text-xl">
            ×
          </button>
        </form>
        <img
          src={src}
          loading="lazy"
          alt={label}
          className="max-h-[78dvh] max-w-full object-contain"
          referrerPolicy="no-referrer"
        />
      </dialog>
    </>
  );
}
export function TutorialContent({ tutorial: t }: { tutorial: Tutorial }) {
  return (
    <section className="min-w-0 space-y-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed">
      {t.title && <strong dir="auto">{t.title}</strong>}
      {t.intro && <p dir="auto">{t.intro}</p>}
      {t.warning && <strong dir="auto">{t.warning}</strong>}
      {t.steps.length > 0 && (
        <ol className="space-y-3">
          {t.steps.map((step, i) => (
            <li
              key={i}
              className="min-w-0 rounded-xl border border-current/10 bg-black/5 p-3 [overflow-wrap:anywhere]"
            >
              <strong dir="auto">
                {i + 1}. {step.title}
              </strong>
              {step.text && <p dir="auto">{step.text}</p>}
              {step.note && <p dir="auto">{step.note}</p>}
              {step.warning && <strong dir="auto">{step.warning}</strong>}
              {step.images.map((src) => (
                <Picture key={src} src={src} alt={step.title || t.title} />
              ))}
            </li>
          ))}
        </ol>
      )}
      {t.images.map((src) => (
        <Picture key={src} src={src} alt={t.title} />
      ))}
      {t.note && <p dir="auto">{t.note}</p>}
    </section>
  );
}
