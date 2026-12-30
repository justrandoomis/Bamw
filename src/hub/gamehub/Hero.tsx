import { useSearchOffer } from "@/components/product-details/searchOfferContext";
import { tr, trOptionName } from "@/i18n";
import { useMemo, useState } from "react";
import { m, useScroll, useTransform } from "motion/react";
import { useRouter } from "@tanstack/react-router";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  Bell,
  BellRing,
  Calendar,
  ChevronLeft,
  Clock,
  Gamepad2,
  HardDrive,
  Heart,
  Languages,
  Play,
  ExternalLink,
  Shapes,
  Share2,
  ShoppingBag,
  Star,
  Trophy,
  Users,
} from "lucide-react";
import { useHub } from "./hubContext";
import type { Game } from "@/hub/types";
import { useI18n } from "@/hub/i18n";
import { useCurrency } from "@/hub/context/CurrencyContext";
import { useNotifications } from "@/hub/context/NotificationContext";
import { PLATFORM_META } from "@/hub/ui/Icons";
import { SmartImage } from "@/hub/ui/Bits";
import { CaseStage } from "./CaseStage";
import { VideoPoster } from "./VideoPoster";
import { videoSource } from "./videoSource";
import { formatBytes, formatDate, formatRange } from "@/hub/utils/format";
import { catalogueGenre, catalogueLanguage } from "@/hub/utils/catalogueLabels";
import { cn } from "@/hub/utils/cn";
import { ShareAndEarnButton } from "@/components/referral/ShareAndEarnButton";
import NintendoCover from "@/components/NintendoCover";
import { DealBanner, useLiveDeal } from "@/components/deals/DealBadge";
import { isAwaitingRelease } from "@/lib/release";
import { readOffers } from "@/lib/hub";
import { hubOptionName } from "@/hub/optionNames";
import { playSound } from "@/hub/utils/audio";
import { cdnImage } from "@/lib/img";

/** The case and media lead the page. The purchase sheet still owns configuration. */
export function Hero() {
  const searchOffer = useSearchOffer();
  const { t, locale, intlLocale } = useI18n();
  const { formatConverted } = useCurrency();
  const { addNotification } = useNotifications();
  const router = useRouter();
  const {
    game,
    ranked,
    bestOffer,
    isWishlisted,
    toggleWishlist,
    openBuy,
    openAlert,
    openVideo,
    openLightbox,
    priceVerdict,
  } = useHub();

  const raw = useMemo(() => (game.rawProduct ?? {}) as Record<string, unknown>, [game.rawProduct]);
  const awaitingRelease = isAwaitingRelease(raw);
  const deal = useLiveDeal(raw);

  const reduceMotion = useReducedMotion();
  const { scrollY } = useScroll();
  // The wash drifts a little slower than the page; the art and the type do not.
  const washY = useTransform(scrollY, [0, 600], [0, 80]);

  const images = game.images ?? [];
  const bannerUrl = typeof raw.banner === "string" ? raw.banner : undefined;
  const hasCase = Boolean(game.coverUrl || game.coverTextureUrl || game.caseSleeve?.url);
  const isSwitch2 =
    game.nintendo?.switch2Only || game.platforms[0] === "switch2" || raw.platform === "switch2";
  const trailer = useMemo(
    () =>
      game.videos?.find((v) => v.kind === "trailer") ??
      game.videos?.find((v) => v.kind === "launch-trailer") ??
      game.videos?.[0],
    [game.videos],
  );

  /*
    `null` until the visitor actually points at a thumbnail. It used to start at
    0, so the hero opened on the first *gallery screenshot* rather than on the
    game's own hero artwork.
  */
  const [thumbIndex, setThumbIndex] = useState<number | null>(null);

  /*
    The wash behind the hero is the Cover Image role: wide, composition-friendly
    key art meant to be blurred. The Front Box Cover is deliberately absent from
    this chain — it is a tall, tightly-cropped photograph of a box, and stretched
    across a landscape header it looked like a mistake rather than a design.
  */
  const backdropUrl =
    (thumbIndex !== null ? images[thumbIndex]?.url : undefined) ??
    game.detailCoverUrl ??
    (bannerUrl || game.keyArtUrl);

  /*
    The ways to buy this game, cheapest first, named the way the shop names
    them. The hub's ranked offers carry the price in the member's currency; the
    shop's own reading of the product carries the label and the delivery note,
    and the two share an order (`<kind>-<index>`), so each row is matched to its
    own label rather than guessed from its format.
  */
  const purchaseOptions = useMemo(() => {
    const local = readOffers(raw);
    return ranked
      .filter((entry) => entry.offer.firstParty)
      .map((entry) => {
        const index = Number(entry.offer.id.split("-").pop());
        const source = Number.isInteger(index) ? local[index] : undefined;
        return {
          id: entry.offer.id,
          // Read in the page's language; the stored offer keeps its own words.
          label: source?.label ? hubOptionName(source.label, locale) : entry.offer.storeName,
          meta: source?.meta ? hubOptionName(source.meta, locale) : undefined,
          price: entry.offer.price,
          listPrice: entry.offer.listPrice,
          available:
            entry.offer.availability !== "out-of-stock" && entry.offer.availability !== "delisted",
        };
      });
  }, [raw, ranked, locale]);

  const stats = buildQuickStats(game, t, intlLocale);
  const stills = images.slice(0, trailer ? 4 : 5);
  const trailerLink = trailer && videoSource(trailer).type === "link";
  const platforms = game.platforms
    .filter((p) => PLATFORM_META[p])
    .sort((a, b) => nintendoRank(a) - nintendoRank(b));

  const goBack = () => {
    playSound("select");
    if (typeof window !== "undefined" && window.history.length > 1) router.history.back();
    else void router.navigate({ to: "/" });
  };

  const share = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: game.title, url });
        return;
      } catch {
        // Sheet dismissed — fall through to the clipboard path.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      addNotification({ title: t("common.linkCopied"), type: "success" });
    } catch {
      addNotification({ title: t("common.error"), type: "warning" });
    }
  };

  return (
    <header className="relative isolate overflow-hidden">
      {/*
        ---- The wash: the game's own art, blurred, fading into the page ----
        Faded by a mask on the art itself, not by a band of page colour laid
        over it: the page behind is the lit canvas, and a flat band of its base
        colour drew a visible line where the wash ended.
      */}
      <m.div
        aria-hidden
        {...(reduceMotion ? {} : { style: { y: washY } })}
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[30rem] overflow-hidden sm:h-[34rem]"
      >
        {backdropUrl ? (
          /*
            Blurred by 64 px and stretched: 240 px of source is all the wash
            can show (it asked for 400, which our own files rounded up to a
            480 px, 49 KB picture; at 240 it is a quarter of the pixels). Unsized, it pulled the stored original — 700 KB for
            Mario Kart 8 — and, being the largest thing on the page, was the
            page's LCP at 8 s on a throttled phone.

            High priority, said out loud: blurred or not, it is the largest
            picture on the page, so it is the one the browser times the page's
            paint by. Now drawn on the server, it is in the first bytes of the
            HTML and asked for before the scripts.
          */
          <img
            src={cdnImage(backdropUrl, { width: 240 })}
            alt=""
            decoding="async"
            fetchPriority="high"
            style={WASH_MASK}
            className="h-full w-full scale-125 object-cover opacity-50 blur-3xl saturate-150 transition-opacity duration-700 dark:opacity-35"
          />
        ) : null}
      </m.div>

      {/* ---- The page's own controls: back, share, keep ---- */}
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 pt-[max(env(safe-area-inset-top),0.75rem)] lg:px-6">
        <button
          type="button"
          onClick={goBack}
          aria-label={t("common.back")}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--clay-rim)] bg-card/80 text-foreground shadow-sm backdrop-blur-xl"
        >
          <ChevronLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void share()}
            aria-label={t("common.share")}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--clay-rim)] bg-card/80 text-foreground shadow-sm backdrop-blur-xl"
          >
            <Share2 className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={toggleWishlist}
            aria-pressed={isWishlisted}
            aria-label={isWishlisted ? t("hero.inWishlist") : t("hero.addToWishlist")}
            className={cn(
              "flex h-11 w-11 items-center justify-center rounded-full border border-[var(--clay-rim)] bg-card/80 shadow-sm backdrop-blur-xl",
              isWishlisted ? "text-nin" : "text-foreground",
            )}
          >
            <Heart className={cn("h-[18px] w-[18px]", isWishlisted && "fill-current")} />
          </button>
        </div>
      </div>

      <div className="mx-auto grid max-w-6xl items-start gap-5 px-4 pb-5 pt-3 md:grid-cols-[minmax(0,1.35fr)_minmax(320px,1fr)] md:gap-6 lg:gap-10 lg:px-6 lg:pt-5">
        <div className="min-w-0">
          <div className="relative isolate flex h-[clamp(275px,82vw,390px)] items-center justify-center overflow-hidden rounded-3xl border border-[var(--clay-rim)] bg-card shadow-md md:h-[410px] lg:h-[455px]">
            {backdropUrl && (
              <img
                src={cdnImage(backdropUrl, { width: 240 })}
                alt=""
                aria-hidden
                className="pointer-events-none absolute inset-0 -z-10 size-full scale-110 object-cover opacity-75 blur-[9px]"
              />
            )}
            <div
              aria-hidden
              className="absolute inset-0 -z-10 bg-linear-to-t from-black/45 via-black/10 to-black/15"
            />
            <div
              aria-hidden
              className="absolute bottom-[9%] -z-10 h-[4%] w-[42%] rounded-[50%] bg-black/45 blur-md"
            />
            {hasCase ? (
              <CaseStage
                key={[game.slug, game.coverTextureUrl, game.caseSleeve?.url, game.coverUrl].join(
                  "|",
                )}
                coverUrl={game.coverUrl}
                coverTextureUrl={game.coverTextureUrl}
                sleeve={game.caseSleeve}
                title={game.title}
                isSwitch2={isSwitch2}
                platform={isSwitch2 ? "ns2" : "ns"}
              />
            ) : (
              <div className="aspect-square h-[76%] max-w-[85%] overflow-hidden rounded-2xl shadow-2xl">
                <NintendoCover
                  product={raw}
                  usage="square-card"
                  ratio={null}
                  fit="cover"
                  squareFrame
                  sizes="(min-width: 768px) 346px, 65vw"
                  alt={game.title}
                  loading="eager"
                  className="size-full"
                />
              </div>
            )}
          </div>

          {trailer || stills.length ? (
            <div
              className="mt-3 flex h-[clamp(44px,12vw,68px)] justify-center gap-1.5 sm:gap-2.5 md:h-14 lg:h-[68px]"
              onMouseLeave={() => setThumbIndex(null)}
              onBlur={() => setThumbIndex(null)}
            >
              {trailer && (
                <button
                  type="button"
                  aria-label={
                    trailerLink
                      ? t("media.openLink")
                      : trailer.kind === "trailer"
                        ? t("hero.watchTrailer")
                        : trailer.title
                  }
                  onClick={() => {
                    playSound("confirm");
                    openVideo(trailer);
                  }}
                  className="group relative flex h-full min-h-11 min-w-0 max-w-48 flex-[1.45] items-center justify-center gap-1.5 overflow-hidden rounded-xl bg-black text-xs font-bold text-white shadow-sm"
                >
                  <VideoPoster key={trailer.id} video={trailer} compact />
                  <span className="absolute inset-0 bg-black/45 transition-colors group-hover:bg-black/30" />
                  <span className="relative grid size-8 place-items-center rounded-full bg-[var(--brand-red)]">
                    {trailerLink ? (
                      <ExternalLink className="size-4" />
                    ) : (
                      <Play className="ms-0.5 size-3.5 fill-current" />
                    )}
                  </span>
                  {!trailerLink && trailer.kind === "trailer" && (
                    <span className="relative hidden lg:block">{t("hero.watchTrailer")}</span>
                  )}
                </button>
              )}
              {stills.map((image, index) => {
                const more = index === stills.length - 1 && images.length > stills.length;
                return (
                  <button
                    type="button"
                    key={image.id}
                    onMouseEnter={() => setThumbIndex(index)}
                    onFocus={() => setThumbIndex(index)}
                    onClick={() => openLightbox(image.id)}
                    aria-label={
                      more
                        ? t("media.seeAll", { count: images.length })
                        : `${t("media.gallery")} ${index + 1}`
                    }
                    className={cn(
                      "relative h-full min-h-11 min-w-0 max-w-40 flex-1 overflow-hidden rounded-xl shadow-sm",
                      index === thumbIndex &&
                        "ring-2 ring-nin ring-offset-2 ring-offset-background",
                    )}
                  >
                    <SmartImage
                      src={image.thumbUrl ?? image.url}
                      sizes="(min-width: 768px) 120px, 20vw"
                      fetchPriority="low"
                      alt=""
                      wrapperClassName="size-full"
                      className="size-full object-cover"
                    />
                    {more && (
                      <span
                        dir="ltr"
                        className="absolute inset-0 grid place-items-center bg-black/60 text-sm font-extrabold text-white"
                      >
                        +{images.length - stills.length + 1}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="min-w-0">
          <div className="mb-4 min-w-0 text-center md:text-start">
            <h1
              dir="auto"
              className="text-balance text-[26px] font-black leading-tight tracking-[-0.025em] wrap-anywhere text-foreground sm:text-[32px] lg:text-[36px]"
            >
              {game.title}
            </h1>
            {game.subtitle ? (
              <p className="mt-1 text-[16px] font-bold text-nin sm:text-[18px]">{game.subtitle}</p>
            ) : null}

            {game.developer || game.publisher ? (
              <p className="mt-2 text-[13px] font-semibold text-foreground/75">
                {[
                  game.developer?.name,
                  game.publisher && game.publisher.id !== game.developer?.id
                    ? game.publisher.name
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}

            {/* What it runs on, how it ships, and what it scored. */}
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-1.5 md:justify-start">
              {platforms.map((platform, platIdx) => {
                const meta = PLATFORM_META[platform];
                const { Icon } = meta;
                return (
                  <span
                    key={`${platform}-${platIdx}`}
                    className={cn(
                      "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-bold",
                      meta.nintendo
                        ? "bg-nin text-primary-foreground"
                        : "bg-muted/70 text-foreground",
                    )}
                  >
                    <Icon className="h-3 w-3" aria-hidden="true" />
                    {meta.short}
                  </span>
                );
              })}
              {game.criticScore?.metacritic != null ? (
                <span className="inline-flex h-7 items-center gap-1 rounded-full bg-muted/70 px-2.5 text-[11.5px] font-bold text-foreground">
                  <Trophy className="h-3 w-3 text-warn" aria-hidden="true" />
                  <span className="tabular-nums">{game.criticScore.metacritic}</span>
                  <span className="text-muted-foreground">{t("hero.metacritic")}</span>
                </span>
              ) : null}
              {game.userScore != null ? (
                <span className="inline-flex h-7 items-center gap-1 rounded-full bg-muted/70 px-2.5 text-[11.5px] font-bold text-foreground">
                  <Star className="h-3 w-3 fill-warn text-warn" aria-hidden="true" />
                  <span className="tabular-nums">{game.userScore.toFixed(1)}</span>
                </span>
              ) : null}
              {game.ageRating ? (
                <span
                  dir="ltr"
                  title={`${game.ageRating.system} ${game.ageRating.label}`}
                  className="inline-flex h-7 max-w-full items-center truncate rounded-full border border-border px-2.5 text-[11px] font-extrabold text-foreground"
                >
                  {game.ageRating.system} {game.ageRating.label}
                </span>
              ) : null}
            </div>

            {/*
              `dir="auto"`: the tagline is often Nintendo's English pitch. Laid
              out right to left it put its closing «!» first («!CHAIN™»); the
              paragraph now takes its direction from its own first letter.
            */}
            {game.tagline ? (
              <p
                dir="auto"
                className="mx-auto mt-3.5 max-w-xl text-[14px] leading-relaxed text-foreground/85 md:mx-0"
              >
                {game.tagline}
              </p>
            ) : null}
          </div>
          <aside className="min-w-0 rounded-[28px] border border-[var(--clay-rim)] bg-card p-4 shadow-lg sm:p-5">
            {/* The occasion this price belongs to — Black Friday, Eid, 11.11 … */}
            {!searchOffer && deal && bestOffer ? (
              <DealBanner
                deal={deal}
                className="mb-3"
                {...(bestOffer.offer.listPrice &&
                bestOffer.offer.listPrice.amount > bestOffer.offer.price.amount
                  ? {
                      saving:
                        formatConverted({
                          ...bestOffer.offer.price,
                          amount: bestOffer.offer.listPrice.amount - bestOffer.offer.price.amount,
                        }) ?? undefined,
                    }
                  : {})}
              />
            ) : null}
            {searchOffer ? (
              <div data-search-offer="matched" className="space-y-1">
                <p className="text-sm font-bold text-muted-foreground">{tr("العرض المطابق")}</p>
                {searchOffer.label && (
                  <p dir="auto" className="font-bold">
                    {trOptionName(searchOffer.label)}
                  </p>
                )}
                <p className="num text-3xl font-black">
                  {formatConverted({ amount: searchOffer.price, currency: "IQD" })}
                </p>
              </div>
            ) : bestOffer ? (
              <div>
                <p className="text-[12px] font-bold text-muted-foreground">
                  {purchaseOptions.length > 1 ? t("hero.from") : t("hero.bestPrice")}
                </p>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="num text-[32px] font-black leading-none tracking-[-0.03em] text-foreground">
                    {formatConverted(bestOffer.offer.price)}
                  </span>
                  {bestOffer.offer.listPrice &&
                  bestOffer.offer.listPrice.amount > bestOffer.offer.price.amount ? (
                    <span className="num text-[14px] font-semibold text-muted-foreground line-through">
                      {formatConverted(bestOffer.offer.listPrice)}
                    </span>
                  ) : null}
                  {bestOffer.offer.discountPercent != null ? (
                    <span className="num rounded-full bg-good/15 px-2 py-0.5 text-[12px] font-extrabold text-good">
                      −{bestOffer.offer.discountPercent}%
                    </span>
                  ) : null}
                </div>
                {priceVerdict ? (
                  <p
                    className={cn(
                      "mt-1.5 text-[12px] font-bold",
                      priceVerdict.id === "wait" ? "text-warn" : "text-good",
                    )}
                  >
                    {t(`history.verdict${capitalise(priceVerdict.id)}` as never)}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-[14px] text-muted-foreground">{t("prices.noOffers")}</p>
            )}

            {!searchOffer && purchaseOptions.length > 0 ? (
              <div className="mt-4">
                <p className="mb-2 text-[12px] font-bold text-muted-foreground">
                  {t("hero.waysToBuy")}
                </p>
                <ul className="divide-y divide-border/70 overflow-hidden rounded-[20px] bg-muted/50">
                  {purchaseOptions.map((option) => (
                    <li
                      key={option.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-bold text-foreground">
                          {option.label}
                        </p>
                        {option.meta ? (
                          <p className="truncate text-[12px] text-muted-foreground">
                            {option.meta}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 flex-col items-end text-end">
                        <p className="num text-[14px] font-black text-foreground">
                          {formatConverted(option.price)}
                        </p>
                        {option.listPrice && option.listPrice.amount > option.price.amount ? (
                          <p className="num text-[11px] text-muted-foreground line-through">
                            {formatConverted(option.listPrice)}
                          </p>
                        ) : null}
                        {!option.available ? (
                          <p className="text-[11px] font-bold text-muted-foreground">
                            {t("hero.outOfStock")}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <button
              type="button"
              id="hero-buy-button"
              onClick={() => {
                playSound("confirm");
                openBuy();
              }}
              className="btn btn-primary mt-4 h-[52px] w-full rounded-[18px] text-[15px]"
            >
              {/*
                Before launch this opens the release panel rather than the
                purchase sheet, so it must not promise a sale. `openBuy` itself
                is what enforces that; this only tells the truth about what the
                tap will do.
              */}
              {awaitingRelease ? (
                <>
                  <BellRing className="h-4 w-4" aria-hidden="true" />
                  {t("hero.preorder")}
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  {t("hero.buyNow")}
                </>
              )}
            </button>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={toggleWishlist}
                aria-pressed={isWishlisted}
                className={cn(
                  "flex h-11 items-center justify-center gap-1.5 rounded-[16px] border border-[var(--clay-rim)] bg-card text-[12.5px] font-bold shadow-sm",
                  isWishlisted ? "text-nin" : "text-foreground",
                )}
              >
                <Heart
                  className={cn("h-4 w-4", isWishlisted && "fill-current")}
                  aria-hidden="true"
                />
                {isWishlisted ? t("hero.inWishlist") : t("hero.addToWishlist")}
              </button>
              <button
                type="button"
                onClick={openAlert}
                className="flex h-11 items-center justify-center gap-1.5 rounded-[16px] border border-[var(--clay-rim)] bg-card text-[12.5px] font-bold text-foreground shadow-sm"
              >
                <Bell className="h-4 w-4 text-warn" aria-hidden="true" />
                {t("hero.trackPrice")}
              </button>
            </div>

            {/*
              Share and earn — دعوة صديق. The card's quiet control: it carries a
              number worth reading, so it is a chip, not a third button.
            */}
            <div className="mt-3 flex justify-center">
              <ShareAndEarnButton product={raw} />
            </div>
          </aside>
        </div>
      </div>

      {/* ---- The facts, one glance: a strip of pressed tiles ---- */}
      {stats.length > 0 ? (
        <div className="mx-auto max-w-6xl px-4 pb-2 lg:px-6">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
            {stats.map((stat, statIdx) => (
              <div
                key={`${stat.label}-${statIdx}`}
                className="flex min-w-0 flex-1 flex-col gap-1 rounded-[18px] bg-muted/60 px-3.5 py-2.5"
              >
                <span className="flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground">
                  <stat.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{stat.label}</span>
                </span>
                <span
                  dir="auto"
                  title={stat.value}
                  className="truncate text-[14px] font-black text-foreground rtl:text-right"
                >
                  {stat.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </header>
  );
}

type Translate = ReturnType<typeof useI18n>["t"];

/** Quick stats, built only from fields the record actually carries. */
function buildQuickStats(game: Game, t: Translate, locale: string) {
  const items: Array<{ icon: typeof Clock; label: string; value: string }> = [];

  const primary =
    game.platforms.find((p) => p === "switch2" || p === "switch") ?? game.platforms[0];
  if (primary && PLATFORM_META[primary]) {
    items.push({
      icon: Gamepad2,
      label: t("glance.platform"),
      value: PLATFORM_META[primary].label,
    });
  }

  const players = formatRange(game.multiplayer?.players);
  if (players) items.push({ icon: Users, label: t("glance.players"), value: players });

  const size = formatBytes(game.storage?.downloadSizeBytes?.value);
  if (size) items.push({ icon: HardDrive, label: t("glance.downloadSize"), value: size });

  const released = formatDate(game.releaseDate, locale);
  if (released) items.push({ icon: Calendar, label: t("glance.releaseDate"), value: released });

  if (game.languages?.length) {
    const names = game.languages
      .slice(0, 2)
      .map((l) => catalogueLanguage(l.name, locale))
      .join(" / ");
    items.push({
      icon: Languages,
      label: t("glance.languages"),
      value: game.languages.length > 2 ? `${names} +${game.languages.length - 2}` : names,
    });
  }

  const primaryGenre = game.genres?.[0];
  if (primaryGenre) {
    items.push({
      icon: Shapes,
      label: t("glance.genre"),
      value: catalogueGenre(primaryGenre, locale),
    });
  }

  const hours = formatRange(game.completion?.mainStoryHours, t("common.hours"));
  if (hours && items.length < 6) {
    items.push({ icon: Clock, label: t("glance.playTime"), value: hours });
  }

  return items.filter((item) => item.value && item.value.trim().length > 0).slice(0, 6);
}

/** Fades the wash out downwards, so the canvas behind it shows through. */
const WASH_MASK = {
  maskImage: "linear-gradient(to bottom, #000 0%, rgb(0 0 0 / 0.55) 45%, transparent 92%)",
  WebkitMaskImage: "linear-gradient(to bottom, #000 0%, rgb(0 0 0 / 0.55) 45%, transparent 92%)",
} as const;

const nintendoRank = (platform: string) =>
  platform === "switch2" ? 0 : platform === "switch" ? 1 : 2;
const capitalise = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
