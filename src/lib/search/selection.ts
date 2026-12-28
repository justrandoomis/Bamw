import type { SearchOffer } from "./offers";

/**
 * Render only public IDs and the price the shopper saw. The product page compares
 * this hint against its own freshly resolved choices. It never trusts URL prices
 * or accepts URL data directly as a selection.
 */
export function offerSearch(offer?: SearchOffer): { offer?: string } {
  if (!offer) return {};
  const {
    optionId,
    typeId,
    editionId,
    hubKind,
    price,
    purchase,
    extras,
    used,
    platform,
    region,
    currency,
    value,
  } = offer;
  return {
    offer:
      "v1." +
      JSON.stringify([
        optionId,
        typeId,
        editionId,
        hubKind,
        price,
        purchase,
        extras,
        used,
        platform,
        region,
        currency,
        value,
      ]),
  };
}

export function productSearch(input: Record<string, unknown>): { offer?: string } {
  const value = input.offer;
  return typeof value === "string" && value.length <= 1024 && value.startsWith("v1.[")
    ? { offer: value }
    : {};
}
