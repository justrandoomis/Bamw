/**
 * The record a page was drawn from on the server, handed to the browser so it
 * draws the same thing when it takes over.
 *
 * Only on the page that was asked for from the server. A tap from one page to
 * another inside the app answers null here and the page loads in the browser
 * as it always has — a round trip to the server for its HTML's sake would
 * only slow a navigation that already has the catalogue in hand.
 *
 * See src/lib/page-seed.server.ts for where the records come from.
 */
import { createIsomorphicFn } from "@tanstack/react-start";

export interface ProductSeed {
  /** The id or slug the page was asked for, as it appeared in the URL. */
  lookup: string;
  /** The product exactly as `/api/product` answers a shopper. */
  product: Record<string, unknown>;
  /** When the server read it, for the product query's freshness. */
  at: number;
}

export interface CategorySeed {
  categoryId: string;
  /** The first screen of the shelf, in its default order (slim records). */
  cards: any[];
  /** How many products stand on the whole shelf. */
  total: number;
  /** The shop's genres some product on the shelf has. */
  genreIds: string[];
  /** The pictures behind the header. */
  banners: string[];
}

export const loadProductSeed = createIsomorphicFn()
  .server(async (lookup: string): Promise<ProductSeed | null> => {
    const { productSeed } = await import("./page-seed.server");
    return productSeed(lookup).catch(() => null);
  })
  .client(async (_lookup: string): Promise<ProductSeed | null> => null);

export const loadCategorySeed = createIsomorphicFn()
  .server(async (categoryId: string): Promise<CategorySeed | null> => {
    const { categorySeed } = await import("./page-seed.server");
    return categorySeed(categoryId).catch(() => null);
  })
  .client(async (_categoryId: string): Promise<CategorySeed | null> => null);
