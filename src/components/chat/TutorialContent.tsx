import type { Tutorial } from "@/lib/tutorial";

function Picture({ src, alt }: { src: string; alt: string }) {
  return (
    <a className="block min-w-0" href={src} target="_blank" rel="noopener noreferrer">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className="my-2 max-h-[65vh] w-full rounded-lg object-contain"
      />
    </a>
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
            <li key={i} className="rounded-xl bg-black/5 p-3">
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
