/**
 * Two hero slides the shop draws itself, ahead of the admin's picture banners.
 *
 *   «اضف بانر جديد يعرض اشتري 3 ألعاب واحصل على 1 مجانا ، والبانر 2 هو
 *    استبدال نقاط الموز بلعبة مثل العجلة» — owner, 2026-11-20.
 *
 * Drawn in markup rather than a picture, so the words are real text (three
 * languages, both themes, sharp at any width) and a slide disappears by itself
 * when the thing it advertises is switched off: the 3+1 slide follows the
 * offer's own switch, the wheel slide follows the roulette's maintenance line.
 */
import { tr } from "../i18n";

export type PromoSlideId = "promo-buy3get1" | "promo-banana-wheel";

export interface PromoSlide {
  id: PromoSlideId;
  builtin: true;
  to: string;
  bgColor: string;
}

export function promoSlides(opts: { buy3get1: boolean; wheel: boolean }): PromoSlide[] {
  const slides: PromoSlide[] = [];
  if (opts.buy3get1) {
    slides.push({ id: "promo-buy3get1", builtin: true, to: "/games", bgColor: "#80000A" });
  }
  if (opts.wheel) {
    slides.push({ id: "promo-banana-wheel", builtin: true, to: "/wheel", bgColor: "#17140a" });
  }
  return slides;
}

export function isPromoSlide(banner: unknown): banner is PromoSlide {
  return Boolean(banner && (banner as { builtin?: unknown }).builtin === true);
}

/* The mobile header sits over the hero, as on the default slide. */
const FRAME =
  "relative w-full h-full overflow-hidden select-none flex items-center px-5 sm:px-12 pt-[calc(var(--header-h)+0.25rem)] sm:pt-0";

export function PromoSlideView({ slide, repeat }: { slide: PromoSlide; repeat: boolean }) {
  return slide.id === "promo-buy3get1" ? <Buy3Get1Slide repeat={repeat} /> : <BananaWheelSlide />;
}

function Buy3Get1Slide({ repeat }: { repeat: boolean }) {
  return (
    <div
      className={`${FRAME} bg-[radial-gradient(120%_140%_at_85%_10%,#ff2a3a_0%,#E60012_35%,#80000A_100%)] text-white`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -start-16 size-72 rounded-full bg-white/10 blur-3xl"
      />
      <div className="relative z-10 flex w-full items-center justify-between gap-4 sm:gap-10">
        <div className="min-w-0 max-w-[58%] sm:max-w-md">
          <span className="inline-block rounded-full bg-white/20 px-3 py-1 text-[10px] font-black tracking-wide sm:text-xs">
            {tr("عرض الألعاب")}
          </span>
          <h2 className="mt-2 text-xl font-black leading-tight drop-shadow-md sm:text-4xl">
            {tr("اشترِ 3 ألعاب")}
            <br />
            <span className="text-[#FFE135]">{tr("والرابعة مجاناً")}</span>
          </h2>
          <p className="mt-1.5 text-[11px] font-medium text-white/85 sm:mt-3 sm:text-base">
            {repeat
              ? tr("أرخص لعبة في السلة مجاناً، ويتكرر العرض مع كل 4 ألعاب")
              : tr("أرخص لعبة في السلة مجاناً")}
          </p>
          <span className="mt-3 inline-flex items-center rounded-full bg-white px-4 py-1.5 text-xs font-black text-[#C40010] shadow-lg sm:mt-5 sm:px-6 sm:py-2.5 sm:text-sm">
            {tr("تسوّق الألعاب")}
          </span>
        </div>

        {/* Four game cards; the fourth is the free one. */}
        <div aria-hidden="true" className="grid shrink-0 grid-cols-2 gap-2 sm:gap-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="grid h-16 w-12 place-items-center rounded-lg border border-white/30 bg-white/15 text-xl font-black text-white shadow-md backdrop-blur-sm sm:h-28 sm:w-20 sm:rounded-xl sm:text-4xl"
              style={{ transform: `rotate(${(n - 2) * 3}deg)` }}
            >
              {n}
            </div>
          ))}
          <div className="relative grid h-16 w-12 place-items-center rounded-lg bg-[#FFE135] text-[#80000A] shadow-xl ring-2 ring-white -rotate-3 scale-105 sm:h-28 sm:w-20 sm:rounded-xl">
            <span className="text-xl font-black sm:text-4xl">4</span>
            <span className="absolute -bottom-2 rounded-full bg-white px-1.5 py-0.5 text-[8px] font-black text-[#C40010] shadow sm:px-2.5 sm:text-xs">
              {tr("مجاناً")}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* Eight wedges, banana and peel, like the roulette's own ramp. */
const WHEEL_GRADIENT =
  "conic-gradient(#FFE135 0 45deg,#2b2410 45deg 90deg,#FFC300 90deg 135deg,#E60012 135deg 180deg,#FFE135 180deg 225deg,#2b2410 225deg 270deg,#FFC300 270deg 315deg,#E60012 315deg 360deg)";

function BananaWheelSlide() {
  return (
    <div
      className={`${FRAME} bg-[radial-gradient(120%_140%_at_15%_0%,#4a3b00_0%,#221c06_45%,#0f0d06_100%)] text-white`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 end-10 size-72 rounded-full bg-[#FFE135]/15 blur-3xl"
      />
      <div className="relative z-10 flex w-full items-center justify-between gap-4 sm:gap-10">
        <div className="min-w-0 max-w-[58%] sm:max-w-md">
          <span className="inline-block rounded-full bg-[#FFE135] px-3 py-1 text-[10px] font-black tracking-wide text-[#221c06] sm:text-xs">
            {tr("نقاط الموز")}
          </span>
          <h2 className="mt-2 text-xl font-black leading-tight drop-shadow-md sm:text-4xl">
            {tr("حوّل موزك")}
            <br />
            <span className="text-[#FFE135]">{tr("إلى لعبة")}</span>
          </h2>
          <p className="mt-1.5 text-[11px] font-medium text-white/80 sm:mt-3 sm:text-base">
            {tr("اشترِ تذاكر العجلة بالموز ودوّرها لتربح ألعاباً")}
          </p>
          <span className="mt-3 inline-flex items-center rounded-full bg-[#FFE135] px-4 py-1.5 text-xs font-black text-[#221c06] shadow-lg sm:mt-5 sm:px-6 sm:py-2.5 sm:text-sm">
            {tr("دوّر العجلة")}
          </span>
        </div>

        <div aria-hidden="true" className="relative shrink-0">
          {/* The pointer, fixed at the top while the wheel turns under it. */}
          <div className="absolute -top-1.5 left-1/2 z-10 h-0 w-0 -translate-x-1/2 border-x-[8px] border-t-[14px] border-x-transparent border-t-white drop-shadow sm:border-x-[12px] sm:border-t-[20px]" />
          <div
            className="size-28 rounded-full border-4 border-white/90 shadow-[0_0_40px_rgba(255,225,53,0.35)] motion-safe:animate-[spin_9s_linear_infinite] sm:size-48 sm:border-[6px]"
            style={{ background: WHEEL_GRADIENT }}
          />
          <div className="absolute inset-0 m-auto grid size-9 place-items-center rounded-full bg-white text-lg shadow-md sm:size-14 sm:text-2xl">
            🍌
          </div>
        </div>
      </div>
    </div>
  );
}
