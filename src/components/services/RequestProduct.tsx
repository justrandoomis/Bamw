import NintendoCover from "@/components/NintendoCover";
import { listingPricing } from "@/lib/productPricing";
import { useCurrency } from "@/context/CurrencyContext";

type Row = Record<string, unknown>;

export function RequestProduct({ product }: { product: Row }) {
  const { formatIQDPrice } = useCurrency();
  const title = String(
    product.titleEn || product.english_name || product.title || product.titleAr || product.id,
  );
  const price = listingPricing(product).unitPrice;
  return (
    <>
      <span className="size-12 shrink-0 overflow-hidden rounded-lg bg-muted">
        <NintendoCover
          product={product}
          usage="square-card"
          alt=""
          loading="lazy"
          className="size-full"
          imgClassName="size-full object-cover"
        />
      </span>
      <span className="min-w-0 flex-1 space-y-0.5 text-start">
        <bdi className="block text-sm font-bold [overflow-wrap:anywhere]">{title}</bdi>
        {price > 0 && (
          <span className="block text-xs text-muted-foreground">{formatIQDPrice(price)}</span>
        )}
      </span>
    </>
  );
}
