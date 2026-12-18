import {bundleProductIndex} from "./bundleIndex";
/**
 * Which games a bundle's picture shows, and when an admin's own picture is
 * used instead.
 *
 * Kept out of `bundles.ts`, which the price helpers pull into every page.
 */
import {
  getNintendoMedia,
  isUsableImageUrl,
  PURCHASE_THUMB_FIELDS,
  resolvePurchaseImage,
  SQUARE_CARD_FIELDS,
} from "./nintendoImages";
import { isVisibleToPublic } from "./purchasable";
import type { AccountBundle, Product } from "./types";

/** One game in the picture: its name, and the pictures to try in order. */
export interface BundleArtGame {
  id: string;
  name: string;
  /** Best first; empty when the game has none, which draws its name instead. */
  pictures: string[];
}

/** What an order keeps of each game in the bundle it sold. */
export interface BundleGameSnapshot {
  id: string;
  name: string;
  image?: string;
}

type Row = Record<string, unknown>;

const nameOf = (product: Row): string =>
  String(
    product["titleEn"] || product["english_name"] || product["title"] || product["titleAr"] || "",
  ).trim();

/** The square card picture first, then any other cover the game has. */
function picturesOf(product: Row): string[] {
  const square = getNintendoMedia(product, "square-card");
  const cover = resolvePurchaseImage(product);
  const urls = [square, cover].flatMap((hit) =>
    hit.isPlaceholder ? [] : [hit.url, ...(hit.fallbackUrls ?? [])],
  );
  return [...new Set(urls)];
}

/*
  One index per catalogue array. The home strip draws ~84 bundles at once and
  each used to walk all ~2,200 products to find its games.
*/
/**
 * Every game of the bundle once, in the order the admin put them in.
 *
 * A game the catalogue at hand does not carry is one the shop keeps hidden; the
 * public catalogue sends its name and picture on `pendingGames`
 * ({@link publicBundles}). An id with neither a record nor a name is a product
 * that was deleted — there is nothing to draw or to call it, so it is left out
 * unless `keepUnknown` (the admin's own screen, where it should be noticed).
 */
export function bundleArtGames(
  bundle: AccountBundle | null | undefined,
  products: Product[] | null | undefined,
  options: { keepUnknown?: boolean } = {},
): BundleArtGame[] {
  if (!bundle) return [];
  const index = Array.isArray(products) ? bundleProductIndex(products) : new Map<string, Product>();
  const pending = new Map(
    (Array.isArray(bundle.pendingGames) ? bundle.pendingGames : []).map((p) => [String(p.id), p]),
  );
  const ids = Array.isArray(bundle.gameIds) ? bundle.gameIds : [];
  const games: BundleArtGame[] = [];
  for (const id of new Set(ids.map(String))) {
    const product = index.get(id) as Row | undefined;
    const named = pending.get(id);
    const name = (product && nameOf(product)) || String(named?.name ?? "").trim();
    if (!product && !name && !options.keepUnknown) continue;
    const pictures = product ? picturesOf(product) : [];
    if (pictures.length === 0 && isUsableImageUrl(named?.image)) pictures.push(named.image.trim());
    games.push({ id, name: name || `#${id}`, pictures });
  }
  return games;
}

/** The same picture, however its address was written: proxied, resized or plain. */
function pictureKey(url: unknown): string {
  let text = String(url ?? "").trim();
  const proxied = /^(?:https?:\/\/[^/]+)?\/api\/img\?(.*)$/i.exec(text);
  if (proxied) text = new URLSearchParams(proxied[1]).get("u") ?? text;
  return text
    .replace(/\/cdn-cgi\/image\/[^/]+/i, "")
    .replace(/^https?:\/\/(?:www\.)?banan\.to(?=\/)/i, "")
    .replace(/^https?:/i, "")
    .replace(/[?#].*$/, "")
    .toLowerCase();
}

const COVER_FIELDS = [...new Set<string>([...SQUARE_CARD_FIELDS, ...PURCHASE_THUMB_FIELDS])];

/**
 * Does the bundle use a picture of its own, rather than its games' pictures?
 *
 * The admin's answer («صورة خاصة» / «صورة تلقائية») when the bundle carries
 * one. Bundles saved before the question existed are read from the picture: an
 * empty one, or one that is merely a cover of a game inside the bundle — 17
 * bundles were given their first game's square because no collage could be
 * made — stands for no choice at all, and shows every game.
 */
export function hasCustomPicture(
  bundle: AccountBundle | null | undefined,
  products: Product[] | null | undefined,
): boolean {
  if (!bundle || !isUsableImageUrl(bundle.image)) return false;
  if (bundle.imageMode === "auto") return false;
  if (bundle.imageMode === "custom") return true;
  return !isGameCover(bundle, products);
}

/** Is the bundle's stored picture the cover of one of its own games? */
export function isGameCover(
  bundle: AccountBundle,
  products: Product[] | null | undefined,
): boolean {
  const wanted = pictureKey(bundle.image);
  if (!wanted) return false;
  const index = Array.isArray(products) ? bundleProductIndex(products) : new Map<string, Product>();
  return (
    (bundle.gameIds ?? []).some((id) => {
      const product = index.get(String(id)) as Row | undefined;
      return product && COVER_FIELDS.some((field) => pictureKey(product[field]) === wanted);
    }) || (bundle.pendingGames ?? []).some((game) => pictureKey(game.image) === wanted)
  );
}

/**
 * The bundles as a shopper's browser gets them.
 *
 * The public catalogue leaves hidden games out, so a bundle holding one could
 * not show it — a four-game bundle drew three pictures, and one made only of
 * hidden games drew none. Each hidden game's name and picture (nothing else)
 * ride on `pendingGames`, and the own-picture question is answered here, where
 * the hidden games' covers can still be compared.
 */
export function publicBundles(bundles: AccountBundle[], products: Product[]): AccountBundle[] {
  const wanted = new Set(bundles.flatMap((b) => (b?.gameIds ?? []).map(String)));
  const inBundles = (products ?? []).filter((p) => wanted.has(String(p?.id)));
  const byId = new Map(inBundles.map((p) => [String(p.id), p]));
  return bundles.map((bundle) => {
    const named = new Map((bundle.pendingGames ?? []).map((p) => [String(p.id), p]));
    for (const id of (bundle.gameIds ?? []).map(String)) {
      const product = byId.get(id) as Row | undefined;
      if (!product || isVisibleToPublic(product) || product["isDeleted"] || product["deleted"]) {
        continue;
      }
      const name = String(named.get(id)?.name ?? "").trim() || nameOf(product);
      const image = picturesOf(product)[0];
      if (name) named.set(id, { id, name, ...(image ? { image } : {}) });
    }
    return {
      ...bundle,
      ...(named.size > 0 ? { pendingGames: [...named.values()] } : {}),
      ...(bundle.image
        ? { imageMode: hasCustomPicture(bundle, inBundles) ? ("custom" as const) : ("auto" as const) }
        : {}),
    };
  });
}

/**
 * What an order remembers of the bundle's games, so its picture can be drawn
 * on the order, in the chat and among the purchases without the catalogue —
 * and stays what was bought when the bundle changes later.
 */
export function bundleSnapshot(
  bundle: AccountBundle,
  products: Product[],
): BundleGameSnapshot[] {
  const ids = new Set((bundle.gameIds ?? []).map(String));
  const inBundle = (products ?? []).filter((p) => ids.has(String(p?.id)));
  return bundleArtGames(bundle, inBundle).map(({ id, name, pictures }) => ({
    id,
    name,
    // An address, never a picture pasted in as text: this is stored on the order.
    ...(pictures[0] && !pictures[0].startsWith("data:") ? { image: pictures[0] } : {}),
  }));
}

/** The games in a stored snapshot, ready to draw; empty for anything else. */
export function snapshotGames(value: unknown): BundleArtGame[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    const name = String((row as BundleGameSnapshot | null)?.name ?? "").trim();
    if (!name) return [];
    const image = (row as BundleGameSnapshot).image;
    return [
      {
        id: String((row as BundleGameSnapshot).id ?? name),
        name,
        pictures: isUsableImageUrl(image) ? [image.trim()] : [],
      },
    ];
  });
}
