import { galleryItem } from "./galleryItem.mjs";
import { normalizePlatform } from "@/lib/devicePerformance";

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function productKey(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const key = String(value);
  return /^[a-zA-Z0-9_-]+$/.test(key) ? key : "";
}

/** Only indexed game IDs may become requests, even when the route used a slug. */
export function localResearchUrl(id: unknown, index: unknown): string | undefined {
  const key = productKey(id);
  if (!key || !isRow(index) || !Object.hasOwn(index, key)) return;
  const revision = index[key];
  if (typeof revision !== "string" || !/^[a-f0-9]{1,64}$/i.test(revision)) return;
  return "/game-details/" + encodeURIComponent(key) + ".json?v=" + encodeURIComponent(revision);
}

const localized = [
  "description",
  "tagline",
  "worldSummary",
  "features",
  "faq",
  "gameplayPillars",
  "storyChapters",
  "timeline",
  "fitFor",
  "notFitFor",
  "developer",
  "publisher",
  "nintendoNotes",
  "patchNotes",
  "guides",
];
const displayFields = new Set([
  ...localized.flatMap((key) => [key, key + "En"]),
  "descriptionAr",
  "taglineAr",
  "genres",
  "ageRating",
  "releaseDate",
  "numberOfPlayers",
  "supportedLanguages",
  "languages",
  "languagesAudio",
  "languagesText",
  "languagesInterface",
  "arabicSupport",
  "size",
  "downloadSizeGb",
  "requiredSpaceGb",
  "nintendoPlayModes",
  "nintendoCloudSaves",
  "nintendoOnlineRequired",
  "tvMode",
  "handheldMode",
  "tabletopMode",
  "gameIsOffline",
  "gameIsOnline",
  "gameLanguageLocked",
  "mpLocalPlayers",
  "mpOnlinePlayers",
  "mpLocalWireless",
  "mpCoop",
  "mpCompetitive",
  "mpSharedScreen",
  "mpSplitScreen",
  "switch2Compatible",
  "compatibility",
  "devicePerformance",
  "nintendoGameCode",
  "product_code",
  "nintendoEshopUrl",
  "completionMain",
  "completionExtras",
  "completionAll",
  "bannerImage",
  "coverImage",
  "coverHiResImage",
  "sleeveUrl",
  "cartridgeImage",
  "nintendoCardImage",
  "trailerUrl",
  "galleryImages",
  "screenshots",
  "videos",
  "dataSources",
  "soundtrack",
  "soundtrackComposer",
  "soundtrackTrackCount",
  "dlc",
]);

const appendFields = new Set(["galleryImages", "screenshots", "videos", "dataSources"]);
const entries = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function validDate(value: unknown): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function matchesProduct(product: Row, record: Row): boolean {
  const id = productKey(product.id);
  const platform = normalizePlatform(product.platform);
  if (
    !id ||
    productKey(record.id) !== id ||
    !["switch", "switch2", "both"].includes(platform) ||
    normalizePlatform(record.platform) !== platform ||
    typeof record.checkedAt !== "string" ||
    !validDate(record.checkedAt.slice(0, 10)) ||
    !record.checkedAt.includes("T") ||
    !Number.isFinite(Date.parse(record.checkedAt))
  )
    return false;

  // Some older rows have no slug. Require a matching catalogue title in that case.
  if (product.slug || record.slug)
    return typeof product.slug === "string" && product.slug === record.slug;
  return (
    typeof record.title === "string" &&
    !!record.title.trim() &&
    [product.titleEn, product.title, product.english_name].includes(record.title)
  );
}

/** Make a separate input for the game detail adapter. Never mutate query cache rows. */
export function mergeGameResearch(product: Row, record: unknown): Row {
  if (!isRow(record) || !isRow(record.patch) || !matchesProduct(product, record)) return product;
  const changes: Row = {};
  for (const [key, value] of Object.entries(record.patch)) {
    if (!displayFields.has(key) || value == null || (typeof value === "string" && !value.trim()))
      continue;
    if (key === "releaseDate" && !validDate(value)) continue;
    if (
      key === "sleeveUrl" &&
      (typeof value !== "string" ||
        !/^\/game-details\/sleeves\/[A-Z0-9]{5}-(?:US|EN|JA|ZH)-[0-9a-f]{12}\.jpg$/.test(value))
    )
      continue;
    if (Array.isArray(value) && !value.length) continue;
    // Automatically collected details may supplement, never displace, curated copy.
    const previous = product[key];
    if (
      record.origin === "matched" &&
      !appendFields.has(key) &&
      (Array.isArray(previous) ? previous.length > 0 : previous != null && previous !== "") &&
      !["size", "downloadSizeGb"].includes(key) &&
      !(
        previous === true &&
        ["mpLocalPlayers", "mpOnlinePlayers"].includes(key) &&
        typeof value === "string" &&
        /^\d+\s*[-–]\s*\d+$/.test(value)
      )
    )
      continue;
    if (appendFields.has(key)) {
      if (!Array.isArray(value)) continue;
      const legacy = key === "dataSources" ? entries(product.sources) : [];
      // The adapter coalesces equivalent media and source URLs across schemas.
      const incoming =
        key === "galleryImages" && record.origin === "matched" ? value.flatMap(galleryItem) : value;
      changes[key] = [...entries(product[key]), ...legacy, ...incoming];
    } else if (!isRow(value)) {
      changes[key] = value;
    }
  }
  return Object.keys(changes).length ? { ...product, ...changes } : product;
}
