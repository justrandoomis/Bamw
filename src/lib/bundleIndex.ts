import type { Product } from "./types";
const indexes = new WeakMap<object, Map<string, Product>>();

export function bundleProductIndex(products: Product[]): Map<string, Product> {
  let index = indexes.get(products);
  if (!index || index.size === 0) {
    index = new Map(products.map((p) => [String(p?.id), p]));
    indexes.set(products, index);
  }
  return index;
}
