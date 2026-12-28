import { bool, lines, readOffers, str, type OfferKind } from "@/lib/hub";
import { matchesNintendoPlatformFilter } from "@/lib/nintendoListing";
import { pricingTypeRows, resolveUnitPrice } from "@/lib/productPricing";
import { getProductCategory } from "@/lib/productSection";
import { isProductPurchasable, isVisibleToPublic, toAmount } from "@/lib/purchasable";
import { isAwaitingRelease } from "@/lib/release";
import { classifyTier } from "@/lib/tierPricing";
import { normalize } from "./normalize";

export interface OfferFilters {
  platform?: "switch1" | "switch2";
  edition?: boolean;
  purchase?: "account" | "online" | "offline" | "cartridge" | "code" | "card" | "dlc" | "rental";
  used?: boolean;
  withDlc?: boolean;
  gamesOnly?: boolean;
  minPrice?: number;
  maxPrice?: number;
  exclusiveMax?: boolean;
  cheapest?: boolean;
  region?: "JP" | "US" | "EU" | "GB";
  currency?: "JPY" | "USD" | "EUR" | "GBP";
  value?: number;
  players?: number;
  mode?: "singleConsole" | "wireless" | "online";
  arabicText?: boolean;
  genre?: "Racing";
}

type Row = Record<string, unknown>;
type Purchase = NonNullable<OfferFilters["purchase"]>;
type Mode = NonNullable<OfferFilters["mode"]>;

export interface SearchOffer {
  price: number;
  originalPrice: number;
  label: string;
  optionId?: string;
  typeId?: string;
  editionId?: string;
  hubKind?: OfferKind;
  purchase?: Purchase;
  extras: boolean;
  used: boolean;
  platform: string;
  region: string;
  currency: string;
  value?: number;
}

function numericText(value: unknown) {
  return str(value).replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) % 16));
}

function playerRange(value: unknown): [number, number] | undefined {
  const text = numericText(value);
  const m =
    /^(?:(?:up to|حتى)\s*)?(\d{1,2})(?:\s*(?:[-–—]|to|الى|إلى)\s*(\d{1,2}))?(?:\s*(?:players?|لاعبين|لاعب))?$/i.exec(
      text,
    );
  if (!m || Number(m[1]) < 1) return;
  return [m[2] ? Number(m[1]) : 1, Number(m[2] ?? m[1])];
}

/** Keep only verified mode-specific player ranges, never a count borrowed from another mode. */
export function discoveryFacts(product: Row) {
  const mp = product.multiplayer as Row | undefined;
  const raw = {
    singleConsole: product.mpLocalPlayers ?? mp?.localPlayers ?? mp?.localMultiplayer,
    wireless: product.mpLocalWireless ?? mp?.localWireless,
    online: product.mpOnlinePlayers ?? mp?.onlinePlayers ?? mp?.onlineMultiplayer,
  };
  const split = bool(product.mpSplitScreen ?? mp?.splitScreen);
  const enabled = (mode: Mode) =>
    bool(raw[mode]) || !!playerRange(raw[mode]) || (mode === "singleConsole" && split);
  const modes = (Object.keys(raw) as Mode[]).filter(enabled);
  const facts: Partial<Record<Mode, [number, number] | true>> & { arabicText?: true } = {};
  for (const mode of modes) {
    // A single published range is unambiguous only when there is a single mode.
    const count =
      modes.length === 1 ? playerRange(product.numberOfPlayers ?? product.players) : undefined;
    facts[mode] = playerRange(raw[mode]) ?? count ?? true;
  }
  const languages =
    (product.languagesInfo as Row | undefined)?.textLanguages ??
    product.languagesText ??
    product.textLanguages;
  if (
    lines(languages).some((l) =>
      l.split(/[,،;|/]/).some((s) => /^(?:arabic|ar|العربي[ةه]|عربي[ةه]?)$/i.test(s.trim())),
    )
  )
    facts.arabicText = true;
  return facts;
}

function matchesDiscovery(product: Row, filters: OfferFilters) {
  if (
    filters.genre &&
    !/(?:\bracing\b|سباق)/i.test([product.genres, product.genre, product.genreEn].join(" "))
  )
    return false;
  if (!filters.arabicText && !filters.players && !filters.mode) return true;
  const facts =
    (product.searchFacts as ReturnType<typeof discoveryFacts> | undefined) ??
    discoveryFacts(product);
  if (filters.arabicText && !facts.arabicText) return false;
  if (!filters.mode && !filters.players) return true;
  const modes: Mode[] = filters.mode ? [filters.mode] : ["singleConsole", "wireless", "online"];
  return modes.some((mode) => {
    const range = facts[mode];
    if (!range) return false;
    return (
      !filters.players ||
      (Array.isArray(range) && range[0] <= filters.players && filters.players <= range[1])
    );
  });
}

function regionCode(value: unknown): string {
  const name = normalize(str(value));
  if (/(?:\b(?:jp|jpn|japan|japanese)\b|يابان)/.test(name)) return "JP";
  if (/(?:\b(?:us|usa|america|american|united states)\b|امريك)/.test(name)) return "US";
  if (/(?:\b(?:eu|europe|european)\b|اوروب)/.test(name)) return "EU";
  if (/(?:\b(?:gb|uk|britain|british|united kingdom)\b|بريطان)/.test(name)) return "GB";
  return "";
}

function moneyCode(value: unknown): string {
  const name = str(value);
  if (/¥|￥|JPY|yen|ين(?:\s|$)/i.test(name)) return "JPY";
  if (/\$|USD|دولار/i.test(name)) return "USD";
  if (/€|EUR|يورو/i.test(name)) return "EUR";
  if (/£|GBP|باوند/i.test(name)) return "GBP";
  return "";
}

function faceValue(value: unknown): number | undefined {
  const amounts = numericText(value)
    .replace(/[,٬]/g, "")
    .match(/\d+(?:\.\d+)?/g);
  if (amounts?.length === 1) return Number(amounts[0]);
}

function cardFacts(rows: Row[], card: boolean) {
  let region = "",
    currency = "";
  let value: number | undefined;
  for (const row of rows) {
    const stated = str(row.cardRegion || row.region || row.accountRegion);
    region ||= stated ? regionCode(stated) || stated : regionCode(row.name ?? row.title);
    if (card) {
      const c = str(row.cardCurrency || row.currency);
      currency ||= c ? moneyCode(c) || c : moneyCode(row.name ?? row.title);
      value ??= faceValue(row.cardValue ?? row.denomination ?? row.value ?? row.name ?? row.title);
    }
  }
  return { region, currency, ...(value != null ? { value } : {}) };
}

function open(row: Row) {
  return (
    isVisibleToPublic(row) &&
    !row._deleted &&
    row.enabled !== false &&
    row.available !== false &&
    row.inStock !== false &&
    row.soldOut !== true &&
    !/^(?:sold[_ -]?out|out[_ -]?of[_ -]?stock|unavailable|discontinued|نفد|غير متوفر)$/i.test(
      str(row.availability ?? row.status),
    )
  );
}

function hasStock(row: Row) {
  return bool(row.isInfiniteStock) || Number(row.stock) > 0;
}

function rowsForSelection(raw: unknown): Row[] {
  if (!Array.isArray(raw)) return [];
  const counts = new Map<string, number>();
  for (const row of raw) {
    const id = str(row?.id);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return raw.filter(
    (row) =>
      row &&
      str(row.id) &&
      str(row.id).length <= 128 &&
      counts.get(str(row.id)) === 1 &&
      str(row.id) === String(row.id) &&
      str(row.name) &&
      open(row) &&
      (row.stock == null || hasStock(row)),
  );
}

function bound(row: Row, field: string, id: unknown) {
  const owner = str(row[field] ?? row[field.replace("Id", "_id")]);
  return !owner || owner === "all" || owner === str(id);
}

function stockConfirmed(product: Row, chain: Row[]) {
  return hasStock(product) || chain.some((row) => hasStock(row));
}

const hubPurchase: Record<OfferKind, Purchase> = {
  account: "offline",
  accountOnline: "online",
  lend: "rental",
  disc: "cartridge",
};
const hasRows = (value: unknown) => Array.isArray(value) && value.length > 0;
const editionMarker = /(?:switch[\s_-]*2[\s_-]*edition|نسخ[هة]\s+سوي[ت]?ش\s*2)/i;
const addOn = /\b(?:dlc|expansion pass|booster course pass|add[ -]?on)\b|اضاف(?:ات|ه|ة)/i;

function purchaseKind(product: Row, chain: Row[], card: boolean) {
  if (card) return { purchase: "card" as const, extras: false };
  const text = normalize(
    chain.map((row) => [row.id, row.name, row.kind, row.format].join(" ")).join(" "),
  );
  const format = normalize([product.kind, product.format, product.purchaseType].join(" "));
  const tiers = chain.map((row) => classifyTier(row).kind);
  const online = tiers.some((t) => t.startsWith("online_"));
  const offline = tiers.some((t) => t.startsWith("offline_"));
  const extras =
    chain.some((row) => row.includesDlc === true || row.withDlc === true) ||
    product.includesDlc === true ||
    product.withDlc === true ||
    tiers.some((t) => t.endsWith("_extras")) ||
    (addOn.test(text) && !/without|بدون/.test(text));
  const separate =
    product.isDlc === true ||
    /\bdlc\b/.test(format) ||
    (addOn.test(normalize(str(product.titleEn ?? product.title))) &&
      !/\b(?:with|includes)\b|مع /.test(normalize(str(product.titleEn ?? product.title))));
  let purchase: Purchase | undefined;
  if (separate) purchase = "dlc";
  else if (/\b(?:lend|rent|rental|loan)\b|اعار|اقراض|استعار|ايجار/.test(text || format))
    purchase = "rental";
  else if (online || offline) {
    if (online !== offline) purchase = online ? "online" : "offline";
  } else if (/\b(?:cartridge|disc|physical)\b|شريط|قرص|كارت[رل]د?ج/.test(text))
    purchase = "cartridge";
  else if (/\bcode\b|كود/.test(text)) purchase = "code";
  else if (/\b(?:account|accounts)\b|حساب/.test(text)) purchase = "account";
  else if (product.kind === "online_account") purchase = "online";
  else if (product.kind === "offline_account") purchase = "offline";
  else if (product.kind === "account") purchase = "account";
  else if (/\b(?:cartridge|disc|physical)\b/.test(format)) purchase = "cartridge";
  else if (/\bcode\b/.test(format)) purchase = "code";
  return { ...(purchase ? { purchase } : {}), extras: extras && !separate };
}

function matchesOffer(offer: SearchOffer, filters: OfferFilters) {
  const p = offer.purchase;
  if (
    filters.purchase === "account"
      ? p !== "offline" && p !== "online" && p !== "account"
      : filters.purchase && filters.purchase !== p
  )
    return false;
  if ((filters.used && !offer.used) || (filters.withDlc && !offer.extras)) return false;
  if (
    (filters.region && offer.region !== filters.region) ||
    (filters.currency && offer.currency !== filters.currency) ||
    (filters.value != null && filters.value !== offer.value)
  )
    return false;
  if (filters.minPrice != null && offer.price < filters.minPrice) return false;
  return (
    filters.maxPrice == null ||
    (filters.exclusiveMax ? offer.price < filters.maxPrice : offer.price <= filters.maxPrice)
  );
}

/**
 * Enumerate only choices exposed by the product's own selector. A free-standing
 * DLC record is not an included add-on. The game buy sheet has no DLC picker.
 * Never pass a missing ID or an unpriced leaf through resolveUnitPrice's
 * intentional inheritance behaviour to prove a constrained match.
 */
export function* availableSearchOffers(
  product: Row,
  filters: OfferFilters = {},
): Generator<SearchOffer> {
  if (!open(product) || !isProductPurchasable(product) || isAwaitingRelease(product)) return;
  const section = getProductCategory(product);
  const game = section === "game";
  const card = section === "gift_card";
  const options = section === "hardware" ? undefined : product.options;
  const types = section === "hardware" ? undefined : pricingTypeRows(product);
  const editions = game ? product.editions : undefined;
  const productEdition =
    (product.switch2 as Row | undefined)?.isSwitch2Edition === true ||
    editionMarker.test([product.title, product.titleEn, product.tags].join(" "));
  const platform = str(product.platform);
  const used =
    section === "used" ||
    product.isUsed === true ||
    /^(?:used|preowned|مستعمل)/i.test(str(product.condition));
  const hasHub =
    game &&
    !hasRows(options) &&
    !hasRows(types) &&
    !hasRows(editions) &&
    ["accountEnabled", "accountOnlineEnabled", "discEnabled", "lendEnabled"].some(
      (field) => field in product,
    );
  if (hasHub) {
    if (
      (filters.platform && !matchesNintendoPlatformFilter(product, filters.platform)) ||
      (filters.edition && !productEdition)
    )
      return;
    const base = resolveUnitPrice(product);
    for (const offer of readOffers(product)) {
      // A generated account from the bare headline price is not purchase evidence.
      // Distinct hub-only prices cannot be charged by the current checkout resolver.
      if (
        !bool(product[offer.kind + "Enabled"]) ||
        !offer.available ||
        offer.preorder ||
        offer.price <= 0 ||
        offer.price !== base.unitPrice
      )
        continue;
      if (
        offer.kind === "account" &&
        product.accountStock != null &&
        Number(product.accountStock) <= 0 &&
        !bool(product.accountInfinite)
      )
        continue;
      const candidate: SearchOffer = {
        hubKind: offer.kind,
        label: offer.label,
        purchase: hubPurchase[offer.kind],
        price: offer.price,
        originalPrice: base.originalUnitPrice,
        platform,
        extras: false,
        used: offer.kind === "disc" && (used || product.discCondition === "used"),
        ...cardFacts([product], false),
      };
      if (matchesOffer(candidate, filters)) yield candidate;
    }
    return;
  }
  const optionList = hasRows(options) ? rowsForSelection(options) : [undefined];
  const typeList = rowsForSelection(types);
  const editionList = hasRows(editions) ? rowsForSelection(editions) : [undefined];
  for (const option of optionList) {
    const matchingTypes = typeList.filter((row) => bound(row, "optionId", option?.id));
    if (!matchingTypes.length && hasRows(types) && (!option || !toAmount(option.price))) continue;
    for (const type of matchingTypes.length ? matchingTypes : [undefined]) {
      for (const edition of editionList) {
        if (
          edition &&
          (!bound(edition, "optionId", option?.id) || !bound(edition, "typeId", type?.id))
        )
          continue;
        if (
          (type && !bound(type, "editionId", edition?.id)) ||
          (option && !bound(option, "editionId", edition?.id))
        )
          continue;
        const chain = [type, option, edition].filter((r): r is Row => !!r);
        const leaf = type ?? option ?? edition ?? product;
        if (
          toAmount(leaf.price) <= 0 ||
          /^\s*-/.test(str(leaf.price)) ||
          !stockConfirmed(product, chain)
        )
          continue;
        const rowPlatforms = chain.filter((r) => str(r.platform));
        const device = rowPlatforms[0] ?? product;
        if (
          filters.platform &&
          !(rowPlatforms.length ? rowPlatforms : [product]).every((r) =>
            matchesNintendoPlatformFilter(r, filters.platform!),
          )
        )
          continue;
        if (
          filters.edition &&
          !productEdition &&
          !chain.some((r) => r.isSwitch2Edition === true || editionMarker.test(str(r.name)))
        )
          continue;
        const ids = {
          ...(option ? { optionId: str(option.id) } : {}),
          ...(type ? { typeId: str(type.id) } : {}),
          ...(edition ? { editionId: str(edition.id) } : {}),
        };
        const resolved = resolveUnitPrice(product, ids);
        if (resolved.source !== (type ? "type" : option ? "option" : edition ? "edition" : "base"))
          continue;
        const kind = purchaseKind(product, chain, card);
        if (!game && section !== "used" && kind.purchase === "cartridge") delete kind.purchase;
        const label = [option?.name, type?.name, edition?.name].filter(Boolean).join(" / ");
        const candidate: SearchOffer = {
          ...ids,
          ...kind,
          price: resolved.unitPrice,
          originalPrice: resolved.originalUnitPrice,
          label: label || (card ? str(product.cardValue) : ""),
          platform: str(device.platform),
          used:
            used ||
            chain.some(
              (row) =>
                row.isUsed === true || /\bused\b|مستعمل/i.test(str(row.condition ?? row.name)),
            ),
          ...cardFacts([...chain, product], card),
        };
        if (matchesOffer(candidate, filters)) yield candidate;
      }
    }
  }
}

/** null rejects a product, undefined keeps its standard listing price. */
export function findSearchOffer(
  product: Row,
  filters: OfferFilters,
): SearchOffer | null | undefined {
  if (filters.gamesOnly && getProductCategory(product) !== "game") return null;
  if (!matchesDiscovery(product, filters)) return null;
  const constrained =
    filters.purchase ||
    filters.used ||
    filters.withDlc ||
    filters.edition ||
    filters.minPrice != null ||
    filters.maxPrice != null ||
    filters.cheapest ||
    filters.region ||
    filters.currency ||
    filters.value != null;
  if (!constrained) {
    if (!filters.platform) return;

    const hasPlatformRows = [product.options, pricingTypeRows(product), product.editions].some(
      (list) => Array.isArray(list) && list.some((row) => row?.platform),
    );
    if (!hasPlatformRows)
      return matchesNintendoPlatformFilter(product, filters.platform) ? undefined : null;
  }
  let best: SearchOffer | null = null;
  for (const offer of availableSearchOffers(product, filters)) {
    if (!best || offer.price < best.price) best = offer;
  }
  return best;
}
