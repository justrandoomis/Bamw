import { slugifyDevice } from "./devicePerformance";
import { normalizeName, slugifyTitle } from "./gameData/identity";

// Store revisions and React Query publish a new array on catalogue changes.
// Index only as far as a lookup needs. A one-off ID hit never builds title slugs.
// Weak keys release each snapshot with the store that owned it.
type ProductRow = Record<string, any>;
function lazyLookup(products: ProductRow[], key: (row: ProductRow) => string) {
  const first = new Map<string, ProductRow>();
  let cursor = 0;
  return (wanted: string) => {
    if (!wanted) return undefined;
    const hit = first.get(wanted);
    if (hit) return hit;
    while (cursor < products.length) {
      const row = products[cursor++]!;
      const value = key(row);
      if (value && !first.has(value)) first.set(value, row);
      if (value === wanted) return row;
    }
    return undefined;
  };
}

function makeLookups(products: ProductRow[]) {
  const title = (p: ProductRow) => p.titleEn || p.english_name || p.title || "";
  return {
    size: products.length,
    id: lazyLookup(products, (p) => String(p.id).toLowerCase()),
    slug: lazyLookup(products, (p) => String(p.slug || "").toLowerCase()),
    device: lazyLookup(products, (p) =>
      slugifyDevice(p.slug || p.title || p.shortName || p.titleEn || ""),
    ),
    title: lazyLookup(products, (p) => slugifyTitle(title(p))),
    normalized: lazyLookup(products, (p) => normalizeName(title(p))),
  };
}

const snapshots = new WeakMap<ProductRow[], ReturnType<typeof makeLookups>>();

export function findProductByIdOrSlug(
  products: any[] | undefined,
  idOrSlug: string | undefined,
): any | undefined {
  if (!products?.length || !idOrSlug) return undefined;
  const raw = String(idOrSlug).trim().toLowerCase();
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    // A literal percent sign in a title is valid input.
  }
  if (!decoded) return undefined;
  let index = snapshots.get(products);
  if (!index || index.size !== products.length) {
    index = makeLookups(products);
    snapshots.set(products, index);
  }
  return (
    index.id(decoded) ??
    (raw !== decoded ? index.id(raw) : undefined) ??
    index.slug(decoded) ??
    index.device(slugifyDevice(decoded)) ??
    index.title(slugifyTitle(decoded)) ??
    index.normalized(normalizeName(decoded))
  );
}

/**
 * Generates the canonical URL slug for any product.
 */
export function getProductSlug(product: any): string {
  if (!product) return "";
  if (product.slug) return String(product.slug);
  const deviceSlug = slugifyDevice(product.titleEn || product.english_name || product.title || "");
  if (deviceSlug) return deviceSlug;
  const titleSlug = slugifyTitle(product.titleEn || product.english_name || product.title || "");
  if (titleSlug) return titleSlug;
  return String(product.id || "");
}

/**
 * Generates the canonical route path for a product.
 */
export function getProductPath(product: any): string {
  if (!product) return "/";
  const slug = getProductSlug(product) || String(product.id || "");
  return `/product/${encodeURIComponent(slug)}`;
}
