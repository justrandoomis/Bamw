import { normalizeTitle } from "./gameData/identity";
import { isProductPurchasable } from "./purchasable";

type ProductLike = Record<string, unknown>;

// Only an exact title can stop a request. In particular, a fuzzy match for
// another sequel or edition is useful as a suggestion but never a decision.
export function requestTitleKey(title: string) {
  return normalizeTitle(title)
    .normalize("NFC")
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 1632))
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/\s+/g, "");
}

export function requestProductPath(id: string) {
  return "/product/" + encodeURIComponent(id);
}

export function listedTitles(products: readonly ProductLike[]) {
  const byName = new Map<string, ProductLike[]>();
  for (const product of products) {
    if (!product?.id || !isProductPurchasable(product)) continue;
    for (const title of [product.title, product.titleAr, product.titleEn, product.english_name]) {
      if (typeof title !== "string") continue;
      const key = requestTitleKey(title);
      if (!key) continue;
      const group = byName.get(key) ?? [];
      if (!group.includes(product)) group.push(product);
      byName.set(key, group);
    }
  }
  return byName;
}
