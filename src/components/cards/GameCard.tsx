import type { SearchOffer } from "@/lib/search/offers";
import { offerSearch } from "@/lib/search/selection";
import React from "react";
import { Link } from "@tanstack/react-router";
import { Star, Sparkles } from "lucide-react";
import NintendoCover from "@/components/NintendoCover";
import { DealRibbon, useLiveDeal } from "@/components/deals/DealBadge";
import { useCurrency } from "@/context/CurrencyContext";
import { isNintendoSwitch2Product } from "@/lib/nintendoListing";
import { listingPricing } from "@/lib/productPricing";
import { getProductSlug } from "@/lib/productRouting";
import { preloadImage } from "@/lib/imagePreloader";
import { getNintendoMedia, type NintendoMediaRole } from "@/lib/nintendoImages";
import { tr, trOptionName } from "@/i18n";

function cardPricing(product: Record<string, unknown>, offer?: SearchOffer) {
  if (offer) return { price: offer.price, originalUnitPrice: offer.originalPrice };
  const { unitPrice: price, originalUnitPrice } = listingPricing(product);
  return { price, originalUnitPrice };
}

/**
 * A game tile.
 *
 * The same component can back surfaces that want genuinely different pictures
 * of the same product, so the picture is not the card's decision to make.
 * `imageRole` is passed to the resolver verbatim; if that role has no artwork
 * the card shows the placeholder rather than borrowing another role's image.
 */
export function GameCard({
  product,
  offer,
  imageRole = "front-box",
  priority = false,
}: {
  product: any;
  offer?: SearchOffer;
  imageRole?: NintendoMediaRole;
  priority?: boolean;
}) {
  const { formatIQDPrice } = useCurrency();
  const slug = getProductSlug(product) || String(product.id || "");
  const title = product.titleEn || product.english_name || product.title || "";
  const subtitle =
    trOptionName(offer?.label) || product.developer || product.publisher || product.category || "";
  /*
    The same price the other card shows, and the same one the buy sheet opens
    on. This read `product.price` raw, which is neither: a product priced
    through its tiers has a `price` that no customer is ever charged, and one
    whose only tier is an online account has a `price` the card was hiding.
    `listingPricing` is the one rule all three surfaces read.
  */
  const { price, originalUnitPrice } = cardPricing(product, offer);
  const deal = useLiveDeal(product);
  const onDeal = Boolean(deal) && originalUnitPrice > price;
  const rating = product.metacriticRating ?? product.rating;
  const isSwitch2 = offer?.platform
    ? isNintendoSwitch2Product({ ...product, platform: offer.platform })
    : product.platform === "switch2" ||
      product.platform === "both" ||
      String(product.tags || "")
        .toLowerCase()
        .includes("switch 2");

  // Warm the same picture the card is actually showing. Reaching across
  // fields here used to preload a different image from the one rendered, so
  // the hover cost was paid twice and bought nothing.
  const handleHover = () => {
    const resolved = getNintendoMedia(product, imageRole);
    if (!resolved.isPlaceholder && resolved.url) {
      preloadImage(resolved.url, { width: 800 });
    }
  };

  return (
    <Link
      to="/product/$productId"
      params={{ productId: slug }}
      search={offerSearch(offer)}
      onMouseEnter={handleHover}
      onPointerDown={handleHover}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card p-3 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-primary/50"
    >
      <div className="relative mb-3 aspect-[3/4] w-full overflow-hidden rounded-xl bg-muted/30">
        <NintendoCover
          product={product}
          usage={imageRole}
          alt={title}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          className="h-full w-full object-cover"
          imgClassName="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />

        {/* Platform tag */}
        <div className="absolute start-2 top-2 z-10 flex flex-wrap gap-1">
          {isSwitch2 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-red-600/90 px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
              <Sparkles className="h-3 w-3" />
              Switch 2
            </span>
          ) : (
            <span className="inline-flex items-center rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
              Switch
            </span>
          )}
        </div>

        {/* Rating tag */}
        {rating && !onDeal ? (
          <div className="absolute bottom-2 end-2 z-10 flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-bold text-amber-400 shadow-sm">
            <Star className="h-3 w-3 fill-current" />
            <span>{rating}</span>
          </div>
        ) : null}

        {/* The occasion deal, in its own colours. */}
        {onDeal && deal ? <DealRibbon deal={deal} /> : null}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2" dir="ltr">
        <div>
          <h2
            className="line-clamp-2 text-sm font-bold leading-snug text-foreground transition-colors group-hover:text-primary sm:text-base"
            title={title}
            dir="auto"
          >
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground" dir="auto">
              {subtitle}
            </p>
          ) : null}
        </div>

        <div className="mt-2 flex items-baseline justify-between border-t border-border/50 pt-2">
          <span className="text-xs text-muted-foreground">{tr("السعر")}</span>
          <span className="flex flex-wrap items-baseline justify-end gap-x-1.5">
            {onDeal ? (
              <span className="text-[11px] font-semibold text-muted-foreground line-through">
                {formatIQDPrice(originalUnitPrice)}
              </span>
            ) : null}
            <span
              className={`text-sm font-extrabold sm:text-base ${onDeal ? "text-[var(--brand-red,#e60012)]" : "text-foreground"}`}
            >
              {formatIQDPrice(price)}
            </span>
          </span>
        </div>
      </div>
    </Link>
  );
}
