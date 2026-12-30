/**
 * Maps our own product record (as saved by the admin panel, see
 * `src/lib/hub-schema.ts` for the exact field keys) onto the reference Game
 * Hub model (`src/hub/types.ts`).
 */

import {
  lines,
  rows,
  youtubeEmbed,
  youtubeThumbnail,
  readOffers,
  str,
  slugify,
  num,
  bool,
  getTextValue,
} from "@/lib/hub";
import { isUsableImageUrl, resolveNintendoImage, resolveCaseSleeve } from "@/lib/nintendoImages";
import { buildFitFor, buildFeatures } from "./mappers";
import { arabicDisplayProduct, type ArabicCopy } from "./arabicCopy";
import { catalogueGenre } from "@/hub/utils/catalogueLabels";
import { toAmount, isVisibleToPublic } from "@/lib/purchasable";
import { liveDealOf } from "@/lib/deals";
import { gb } from "@/hub/utils/format";
import { getDevicePerformanceList, normalizePlatform } from "@/lib/devicePerformance";
import { getProductSlug } from "@/lib/productRouting";
import { hubOptionName } from "@/hub/optionNames";
import { resolveCategoryType } from "@/lib/productSection";
import { slugifyTitle, normalizeName } from "@/lib/gameData/identity";
import {
  resolveOptionStandardDescription,
  resolveTypeStandardDescription,
} from "@/lib/productOptionDescriptions";
import type {
  Game,
  GameImage,
  GameVideo,
  GameEdition,
  GameplayPillar,
  GameplayPillarId,
  StorySection,
  PerformanceProfile,
  StorageInfo,
  LanguageSupport,
  MultiplayerInfo,
  Dlc,
  Guide,
  CompletionInfo,
  FaqItem,
  TimelineEvent,
  PatchNote,
  Soundtrack,
  GameSeries,
  SimilarGame,
  SimilarityKind,
  NintendoDetail,
  PlayMode,
  Switch2Enhancement,
  EditorVerdict,
  StoreOffer,
  Money,
  PlatformId,
  Fact,
} from "@/hub/types";

export function localizedValue(
  p: Record<string, unknown>,
  arKey: string,
  enKey: string,
  locale: "ar" | "en",
) {
  if (locale === "ar") {
    return str(p[arKey]) || str(p[enKey]);
  }
  return str(p[enKey]) || str(p[arKey]);
}

const hasNum = (v: unknown) => str(v) !== "" && Number.isFinite(toAmount(v)) && toAmount(v) !== 0;

const confirmed = <T>(value: T, source = "لوحة الإدارة"): Fact<T> => ({
  value,
  status: "confirmed",
  source,
});

function buildCore(p: Record<string, unknown>, locale: "ar" | "en") {
  const englishTitle = str(p["titleEn"]) || str(p["english_name"]) || str(p["title"]);
  /*
    The import schema stores the Arabic name under `titleAr` (template keys
    title_ar / name_ar), and legacy rows carry it in `title` when that differs
    from `titleEn`. Neither was ever read, so every Arabic page showed the
    English name while the Arabic one sat in the document.
  */
  const arabicTitle =
    str(p["titleAr"]) ||
    str(p["title_ar"]) ||
    (str(p["title"]) !== str(p["titleEn"]) ? str(p["title"]) : "");
  const title = locale === "ar" ? arabicTitle || englishTitle : englishTitle;

  // Arabic aliases were resolved on the display copy.
  const desc =
    locale === "en"
      ? str(p["descriptionEn"]) || str(p["description_en"]) || str(p["description"])
      : str(p["description"]);

  const tag =
    locale === "en"
      ? str(p["taglineEn"]) || str(p["tagline_en"]) || str(p["tagline"])
      : str(p["tagline"]);

  return {
    title: title || "Product",
    description: desc || undefined,
    tagline: tag || undefined,
  };
}

const imageCategories: NonNullable<GameImage["category"]>[] = [
  "screenshot",
  "gameplay",
  "characters",
  "world",
  "combat",
  "ui",
  "art",
];
const videoKinds: GameVideo["kind"][] = [
  "announcement",
  "trailer",
  "launch-trailer",
  "gameplay",
  "direct",
  "review",
  "tips",
  "walkthrough",
];

function mediaRow(value: unknown): Record<string, unknown> {
  if (typeof value === "string") return { url: value };
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function positiveNumber(value: unknown): number | undefined {
  const number = Number(str(value));
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

function galleryFromProduct(p: Record<string, unknown>, locale: "ar" | "en"): GameImage[] {
  const images: GameImage[] = [];
  const seen = new Set<string>();
  const title = str(p["titleEn"]) || str(p["english_name"]) || str(p["title"]);
  const metadata = mediaRow(p["metadata"]);
  const gallery = p["gallery"];
  // Read the editor's rows first, then fill in missing shots from older imports.
  const sources = [
    p["galleryImages"],
    typeof gallery === "string" ? gallery.split(/,\s*(?=https?:\/\/|\/)/i) : gallery,
    p["galleryDetails"],
    p["screenshots"],
    mediaRow(p["images"])["screenshots"],
    metadata["screenshots"],
    mediaRow(metadata["images"])["screenshots"],
  ];
  for (const source of sources) {
    if (!Array.isArray(source)) continue;
    for (const item of source) {
      const row = mediaRow(item);
      const url = [row.url, row.imageUrl, row.image, row.src].find(isUsableImageUrl)?.trim();
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const category = str(row.category || row.type).toLowerCase();
      images.push({
        id: `img-${images.length}`,
        url,
        alt:
          localizedValue(row, "alt", "altEn", locale) ||
          localizedValue(row, "description", "descriptionEn", locale) ||
          str(row.caption) ||
          str(row.title) ||
          title,
        category: imageCategories.find((key) => key === category),
        thumbUrl: [row.thumbUrl, row.thumbnailUrl, row.thumbnail].find(isUsableImageUrl)?.trim(),
        width: positiveNumber(row.width),
        height: positiveNumber(row.height),
      });
    }
  }
  return images;
}

// Canonicalise watch, short and embed links before checking for duplicate clips.
// The importer also carries direct video files with query strings.
function videoSource(url: string, allowLink = false): string | undefined {
  if (
    /^[\w-]{6,15}$/.test(url) ||
    /^(?:https?:\/\/)?(?:[\w-]+\.)*(?:youtube(?:-nocookie)?\.com|youtu\.be)\//i.test(url)
  ) {
    return youtubeEmbed(url);
  }
  if (!/^(?:https?:\/\/|\/(?!\/))/i.test(url)) return undefined;
  return allowLink || /\.(?:mp4|m4v|webm)(?:[?#]|$)/i.test(url) ? url : undefined;
}

function videosFromProduct(p: Record<string, unknown>, locale: "ar" | "en"): GameVideo[] {
  const trailer = mediaRow(p["trailer"]);
  const trailerUrl = videoSource(
    str(p["trailerUrl"]) ||
      str(p["youtubeTrailer"]) ||
      str(p["trailer_url"]) ||
      str(trailer.youtubeUrl || trailer.url),
    true,
  );
  const entries: unknown[] = Array.isArray(p.videos) ? [...p.videos] : [];
  // If the trailer is already listed, keep that row's custom poster and details.
  if (trailerUrl) entries.push({ ...trailer, url: trailerUrl });

  const trailerLabel = locale === "en" ? "Official Trailer" : "الإعلان الرسمي";
  const videoLabel = locale === "en" ? "Video" : "فيديو";
  const videos: GameVideo[] = [];
  const seen = new Set<string>();
  for (const [i, entry] of entries.entries()) {
    const original = mediaRow(entry);
    const url = str(original.url) || str(original.youtubeUrl) || str(original.embedUrl);
    const embedUrl = videoSource(url, url === trailerUrl);
    if (!embedUrl || seen.has(embedUrl)) continue;
    seen.add(embedUrl);

    const row = {
      url: embedUrl,
      thumbnailUrl: [original.thumbnailUrl, original.thumbnail].find(isUsableImageUrl),
    };
    const poster = embedUrl.startsWith("https://www.youtube.com/embed/")
      ? str(row["thumbnailUrl"]) || youtubeThumbnail(row["url"])
      : row.thumbnailUrl?.trim();
    const type = str(original.kind || original.type).toLowerCase();
    const kind =
      embedUrl === trailerUrl ? "trailer" : (videoKinds.find((key) => key === type) ?? "gameplay");
    const label = kind === "trailer" ? trailerLabel : videoLabel;
    videos.push({
      id: embedUrl === trailerUrl ? "trailer" : `video-${i}`,
      kind,
      title: localizedValue(original, "title", "titleEn", locale) || label,
      embedUrl,
      thumbnailUrl: poster,
      duration: positiveNumber(original.duration),
      channel: str(original.channel) || undefined,
      publishedAt: str(original.publishedAt) || undefined,
    });
  }

  const lead = videos.findIndex((video) =>
    trailerUrl ? video.embedUrl === trailerUrl : video.kind === "trailer",
  );
  if (lead > 0) videos.unshift(...videos.splice(lead, 1));
  return videos;
}

function buildMedia(p: Record<string, unknown>, locale: "ar" | "en") {
  // The hub used to read `coverImage → image → cartridgeImage`, while the home
  // strips read the same three fields in the opposite order — so one product
  // legitimately showed two different covers. Both now ask the resolver.
  const front = resolveNintendoImage(p, "front-box");
  const coverUrl = front.isPlaceholder ? undefined : front.url;
  // The wide detail cover belongs behind the box.
  const detail = resolveNintendoImage(p, "detail-cover");
  const banner = resolveNintendoImage(p, "banner");
  const keyArtUrl = banner.isPlaceholder ? undefined : banner.url;
  const texture = resolveNintendoImage(p, "3d-texture");

  const images = galleryFromProduct(p, locale);
  const videos = videosFromProduct(p, locale);
  const caseSleeve = resolveCaseSleeve(p);

  return {
    coverUrl,
    detailCoverUrl: detail.isPlaceholder ? undefined : detail.url,
    keyArtUrl,
    caseSleeve,
    /** The full printed wrap, never a front-only packshot. */
    coverTextureUrl: texture.isPlaceholder ? undefined : texture.url,
    /** Stored crop for `coverUrl`, when the catalogue carries one. */
    coverTrim: front.trim,
    images: images.length ? images : undefined,
    videos: videos.length ? videos : undefined,
  };
}

function buildGenres(p: Record<string, unknown>): string[] | undefined {
  const genres = Array.isArray(p["genres"])
    ? (p["genres"] as unknown[])
        .map((r) =>
          getTextValue(typeof r === "object" && r !== null && "value" in r ? (r as any).value : r),
        )
        .filter(Boolean)
    : lines(p["genre"]);
  return genres.length ? genres : undefined;
}

function buildAgeRating(p: Record<string, unknown>): Game["ageRating"] | undefined {
  const raw = str(p["ageRating"]);
  if (!raw) return undefined;

  // Catalogue entries usually already name the system ("ESRB E10+ ..."), and
  // prefixing another one produced "ESRB ESRB E10+" on the page. Take the
  // system from the value when it carries one.
  const match = /^\s*(ESRB|PEGI|CERO|USK)\b[\s:.-]*/i.exec(raw);
  if (match) {
    const system = match[1]!.toUpperCase() as NonNullable<Game["ageRating"]>["system"];
    const label = raw.slice(match[0].length).trim();
    return { system, label: label || raw.trim() };
  }
  return { system: "ESRB", label: raw };
}

function buildNintendo(
  p: Record<string, unknown>,
  locale: "ar" | "en",
): NintendoDetail | undefined {
  const normalized = normalizePlatform(p["platform"]);
  const platform = ["ns1", "nintendoswitch1"].includes(normalized) ? "switch" : normalized;
  const switch2Enhanced = optionalFlag(p["switch2Enhanced"]);
  const isSwitch2Only = optionalFlag(p["switch2Exclusive"]);
  const edition = optionalFlag(mediaRow(p["switch2"])["isSwitch2Edition"]);
  const devices = Array.isArray(p["compatibility"])
    ? p["compatibility"].filter((v) => typeof v === "string").map(normalizePlatform)
    : [];
  const confirmedBoth = devices.includes("switch") && devices.includes("switch2");
  // A Switch listing alone says nothing about its compatibility with Switch 2.
  const runsOn: NintendoDetail["runsOn"] = [];
  if (isSwitch2Only) runsOn.push("switch2");
  else if (
    platform === "both" ||
    (confirmedBoth && optionalFlag(p["switch2Compatible"]) !== false) ||
    switch2Enhanced ||
    (platform === "switch" && optionalFlag(p["switch2Compatible"]) === true)
  )
    runsOn.push("switch", "switch2");
  else if (platform === "switch2" || edition) runsOn.push("switch2");
  else if (platform === "switch") runsOn.push("switch");

  const playModesText = lines(p["nintendoPlayModes"]).join(", ");
  const keywords: Record<PlayMode, RegExp> = {
    tv: /تلفاز|تلفزيون|\btv\b|\bdock(?:ed)?\b/i,
    handheld: /محمول|handheld/i,
    tabletop: /طاولة|مكتبي|tabletop/i,
  };
  const playModes = (Object.keys(keywords) as PlayMode[]).filter(
    (mode) => optionalFlag(p[mode + "Mode"]) ?? keywords[mode].test(playModesText),
  );

  const features: NintendoDetail["features"] = [];
  const cloudSaves = optionalFlag(p["nintendoCloudSaves"]);
  if (cloudSaves !== undefined) features.push({ id: "cloud-saves", supported: cloudSaves });
  const keyCard = optionalFlag(p["nintendoGameKeyCard"]);
  const physical = optionalFlag(p["nintendoPhysicalNeedsDownload"]);
  const online = optionalFlag(p["nintendoOnlineRequired"]);

  const featuresRaw = p["switch2Features"];
  const enhancementLines = Array.isArray(featuresRaw)
    ? featuresRaw
        .map((item) => {
          const row = mediaRow(item);
          return localizedValue(row, "value", "valueEn", locale) || getTextValue(item);
        })
        .filter(Boolean)
    : str(featuresRaw)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
  const enhancementMatchers: Array<{ id: Switch2Enhancement["id"]; re: RegExp }> = [
    { id: "resolution", re: /دقة|resolution|4k|1080|1440/i },
    { id: "framerate", re: /إطار|fps|frame ?rate|60|120/i },
    { id: "hdr", re: /hdr/i },
    { id: "loading", re: /تحميل|loading/i },
    { id: "textures", re: /نسيج|texture/i },
    { id: "ray-tracing", re: /ray.?tracing|إضاءة/i },
    { id: "mouse-controls", re: /ماوس|mouse/i },
    { id: "gamechat", re: /gamechat|دردشة/i },
  ];
  const enhancements: Switch2Enhancement[] = enhancementLines.map((label) => {
    const match = enhancementMatchers.find((m) => m.re.test(label));
    return { id: match?.id ?? "effects", label };
  });

  const notes = localizedValue(p, "nintendoNotes", "nintendoNotesEn", locale);
  const detail: NintendoDetail = {
    runsOn,
    ...(notes ? { notes } : {}),
    ...(isSwitch2Only ? { switch2Only: true } : {}),
    ...(edition ? { switch2Edition: { available: true } } : {}),
    ...(switch2Enhanced
      ? { switch2Enhanced: { available: true, ...(enhancements.length ? { enhancements } : {}) } }
      : {}),
    ...(playModes.length ? { playModes } : {}),
    ...(features.length ? { features } : {}),
    ...(keyCard !== undefined ? { gameKeyCard: confirmed(keyCard) } : {}),
    ...(physical !== undefined ? { physicalRequiresDownload: confirmed(physical) } : {}),
    ...(online !== undefined ? { switchOnline: { requiredForOnlinePlay: confirmed(online) } } : {}),
  };

  const hasAnyData =
    runsOn.length ||
    notes ||
    detail.switch2Enhanced ||
    detail.playModes ||
    detail.features?.length ||
    detail.gameKeyCard ||
    detail.physicalRequiresDownload ||
    detail.switchOnline;
  return hasAnyData ? detail : undefined;
}

function buildPerformance(
  p: Record<string, unknown>,
  platform: PlatformId,
  _locale: "ar" | "en",
): PerformanceProfile[] | undefined {
  const records = getDevicePerformanceList(p).filter(
    (record) =>
      record.handheld ||
      record.tv ||
      record.modes?.length ||
      record.loadingTime ||
      record.loadingNotes ||
      record.performanceNotes ||
      record.upscaling ||
      record.rayTracing !== undefined ||
      record.rayTracingMode ||
      record.unavailableReason ||
      record.informationStatus === "not_published" ||
      record.informationStatus === "not_tested",
  );
  if (!records.length) return undefined;

  return records.map((record) => {
    const status =
      record.verificationStatus === "technical_analysis"
        ? "measured"
        : record.verificationStatus === "official" || record.verificationStatus === "verified"
          ? "confirmed"
          : "unconfirmed";
    const source = record.sourceName || record.sourceUrl;
    const fact = <T>(value: T): Fact<T> => ({
      value,
      status,
      source,
      ...(record.verifiedAt ? { capturedAt: record.verifiedAt } : {}),
    });
    const mapMode = (
      mode: "handheld" | "tv",
      values: typeof record.handheld,
    ): NonNullable<PerformanceProfile["modes"]>[number] | undefined => {
      if (!values) return undefined;
      const resolution = values.resolution || values.outputResolution;
      return {
        mode,
        ...(values.supported !== undefined ? { supported: values.supported } : {}),
        ...(resolution ? { resolution: fact(resolution) } : {}),
        ...(values.renderingResolution
          ? { renderingResolution: fact(values.renderingResolution) }
          : {}),
        ...(values.outputResolution ? { outputResolution: fact(values.outputResolution) } : {}),
        ...(values.fps ? { frameRate: fact(values.fps) } : {}),
        ...(values.fpsMin ? { frameRateMin: fact(values.fpsMin) } : {}),
        ...(values.fpsMax ? { frameRateMax: fact(values.fpsMax) } : {}),
        ...(values.refreshRate ? { refreshRate: fact(values.refreshRate) } : {}),
        ...(values.hdr !== undefined ? { hdr: fact(values.hdr) } : {}),
        ...(values.vrr !== undefined ? { vrr: fact(values.vrr) } : {}),
        ...(values.notes ? { notes: values.notes } : {}),
      };
    };
    const modes = [mapMode("handheld", record.handheld), mapMode("tv", record.tv)].filter(
      Boolean,
    ) as NonNullable<PerformanceProfile["modes"]>;
    const device = normalizePlatform(record.deviceSlug);
    const mappedPlatform: PlatformId =
      device === "switch2" || device === "switch" ? device : platform;
    const notes = [...new Set([record.performanceNotes, record.loadingNotes].filter(Boolean))].join(
      "\n",
    );

    return {
      platform: mappedPlatform,
      deviceName: record.device,
      deviceSlug: record.deviceSlug,
      ...(record.deviceModel ? { deviceModel: record.deviceModel } : {}),
      ...(record.hardwareId ? { hardwareId: record.hardwareId } : {}),
      ...(record.informationStatus ? { informationStatus: record.informationStatus } : {}),
      ...(record.unavailableReason ? { unavailableReason: record.unavailableReason } : {}),
      ...(modes.length ? { modes } : {}),
      ...(record.modes?.length ? { performanceModes: record.modes } : {}),
      ...(record.loadingTime ? { loadingTime: fact(record.loadingTime) } : {}),
      ...(record.handheld?.hdr !== undefined || record.tv?.hdr !== undefined
        ? { hdr: fact(record.handheld?.hdr === true || record.tv?.hdr === true) }
        : {}),
      ...(record.upscaling ? { upscaling: record.upscaling } : {}),
      ...(record.rayTracing !== undefined ? { rayTracing: record.rayTracing } : {}),
      ...(record.rayTracingMode ? { rayTracingMode: record.rayTracingMode } : {}),
      ...(record.gameVersion ? { gameVersion: record.gameVersion } : {}),
      ...(record.patchVersion ? { patchVersion: record.patchVersion } : {}),
      ...(record.testedDate ? { testedDate: record.testedDate } : {}),
      ...(record.sourceName ? { sourceName: record.sourceName } : {}),
      ...(record.sourceUrl ? { sourceUrl: record.sourceUrl } : {}),
      ...(record.verifiedAt ? { verifiedAt: record.verifiedAt } : {}),
      verificationStatus: status === "unconfirmed" ? "unverified" : record.verificationStatus,
      ...(notes ? { notes } : {}),
    };
  });
}

function buildStorage(p: Record<string, unknown>, locale: "ar" | "en"): StorageInfo | undefined {
  // The legacy size field is either GB or a number with an explicit unit.
  // Keep differently labelled device sizes separate instead of concatenating digits.
  const sizeGb = (value: unknown) => {
    const size = /^(\d+(?:\.\d+)?)\s*(GB|MB)?$/i.exec(str(value));
    if (!size) return 0;
    const number = Number(size[1]);
    return Number.isFinite(number) ? number / (size[2]?.toUpperCase() === "MB" ? 1024 : 1) : 0;
  };
  const downloadGb = sizeGb(p["downloadSizeGb"]) || sizeGb(p["size"]);
  const requiredGb = sizeGb(p["requiredSpaceGb"]);
  const microSdRecommended = optionalFlag(p["microSdRecommended"]);
  const notes = localizedValue(p, "storageNotes", "storageNotesEn", locale);
  if (!downloadGb && !requiredGb && !notes && microSdRecommended === undefined) return undefined;
  return {
    ...(notes ? { notes } : {}),
    ...(downloadGb ? { downloadSizeBytes: confirmed(gb(downloadGb)) } : {}),
    ...(requiredGb ? { requiredSpaceBytes: confirmed(gb(requiredGb)) } : {}),
    ...(microSdRecommended !== undefined ? { microSdRecommended } : {}),
  };
}

/*
  A language *name*, not a sentence about languages. Templates that had nothing
  to state wrote a referral ("see the official product page…") into the same
  field, and rendering that as a supported language is worse than an empty
  section. Real names — "Traditional Chinese (Taiwan region)" included — fit
  under the cap and never use referral vocabulary.
*/
const REFERRAL_WORDS =
  /\b(see|varies|vary|check|refer|according|official|page|listing|information|details|availability|supported|vocalizations?|voices?|announcer|music|effects)\b/i;
const isLanguageName = (value: string) =>
  value.length <= 48 &&
  /\p{Letter}/u.test(value) &&
  !/^(?:none|n\/a|unknown|not available|null|لا يوجد|غير متوفر)$/i.test(value) &&
  !REFERRAL_WORDS.test(value);

function buildLanguages(p: Record<string, unknown>): LanguageSupport[] | undefined {
  const splitNames = (value: unknown) =>
    lines(value)
      .filter((line) => !/^n\/a$/i.test(line))
      .flatMap((l) => l.split(/[,/|؛]/))
      .map((s) => s.trim())
      .filter(isLanguageName);

  const audioNames = splitNames(p["languagesAudio"]);
  const textNames = splitNames(p["languagesText"]);
  const interfaceNames = splitNames(p["languagesInterface"]);
  // Nintendo lists supported languages without always specifying the channel.
  // Preserve these even alongside a narrower audio list, with no channel claim.
  const rawNames = splitNames(
    p["supportedLanguages"] || p["supported_languages_raw"] || p["supported_languages_details"],
  );

  const byName = new Map<string, LanguageSupport>();
  const upsert = (name: string, channel?: LanguageSupport["channels"][number]) => {
    const key = name.toLowerCase();
    const existing = byName.get(key);
    if (existing) {
      if (channel && !existing.channels.includes(channel)) existing.channels.push(channel);
    } else {
      byName.set(key, { code: key.replace(/\s+/g, "-"), name, channels: channel ? [channel] : [] });
    }
  };
  audioNames.forEach((n) => upsert(n, "audio"));
  textNames.forEach((n) => upsert(n, "subtitles"));
  interfaceNames.forEach((n) => upsert(n, "interface"));
  rawNames.forEach((n) => upsert(n));
  if (optionalFlag(p["arabicSupport"]) && !byName.has("العربية") && !byName.has("arabic")) {
    byName.set("arabic", { code: "ar", name: "Arabic", nativeName: "العربية", channels: [] });
  }
  return byName.size ? Array.from(byName.values()) : undefined;
}

function parseRange(text: string): { min: number; max: number } | undefined {
  const m = /^(\d+)(?:\s*[-–—]\s*(\d+))?$/.exec(text);
  if (!m) return undefined;
  const min = Number(m[1]);
  const max = Number(m[2] ?? m[1]);
  return min > 0 && max >= min && Number.isSafeInteger(max) ? { min, max } : undefined;
}

/** Empty flags have no value. A legacy player count must keep numeric text. */
function optionalFlag(value: unknown, numeric = true): boolean | undefined {
  const text = str(value).toLowerCase();
  if (text === "true" || text === "yes" || (numeric && text === "1")) return true;
  if (text === "false" || text === "no" || (numeric && text === "0")) return false;
  return undefined;
}

function buildMultiplayer(p: Record<string, unknown>): MultiplayerInfo | undefined {
  /*
    `mpLocalPlayers` / `mpOnlinePlayers` are flags: does this game support local
    play, and online play. Products saved while they briefly held a player count
    ("1-4") still parse as a range, so nothing already in the catalogue loses
    its numbers; the player count for new imports lives in `numberOfPlayers`.
  */
  const count = str(p["numberOfPlayers"]);
  // Multi-mode counts must keep their labels. "1–4 local" is not the online limit.
  const players = parseRange(count);
  const notes = !players && /\d/.test(count) && /\p{Letter}/u.test(count) ? count : undefined;
  const localFlag = optionalFlag(p["mpLocalPlayers"], false);
  const onlineFlag = optionalFlag(p["mpOnlinePlayers"], false);
  const localPlayers = localFlag === undefined ? parseRange(str(p["mpLocalPlayers"])) : undefined;
  const onlinePlayers =
    onlineFlag === undefined ? parseRange(str(p["mpOnlinePlayers"])) : undefined;

  const flags = {
    coop: optionalFlag(p["mpCoop"]),
    competitive: optionalFlag(p["mpCompetitive"]),
    splitScreen: optionalFlag(p["mpSplitScreen"]),
    sharedScreen: optionalFlag(p["mpSharedScreen"]),
    localWireless: optionalFlag(p["mpLocalWireless"]),
  };
  const details: MultiplayerInfo = {
    ...(players ? { players } : {}),
    ...(notes ? { notes } : {}),
    ...(localPlayers ? { localPlayers } : {}),
    ...(onlinePlayers ? { onlinePlayers, onlineMultiplayer: true } : {}),
    ...(localFlag === undefined ? {} : { localMultiplayer: localFlag }),
    ...(onlineFlag === undefined ? {} : { onlineMultiplayer: onlineFlag }),
    ...Object.fromEntries(Object.entries(flags).filter(([, value]) => value !== undefined)),
  };
  return Object.keys(details).length ? details : undefined;
}

const money = (amount: number): Money => ({ amount, currency: "IQD" });

function buildEditions(p: Record<string, unknown>, locale: "ar" | "en"): GameEdition[] | undefined {
  const rawList =
    rows(p["editions"]).length > 0
      ? rows(p["editions"])
      : rows(p["types"]).length > 0
        ? rows(p["types"])
        : rows(p["variants"]);
  if (!rawList.length) return undefined;
  return rawList.map((row, i) => {
    const rawContents = rows(row["contents"]);
    const rawDesc = localizedValue(row, "description", "descriptionEn", locale);
    const desc =
      locale === "ar"
        ? resolveTypeStandardDescription(row["name"] || row["id"], rawDesc) || rawDesc
        : hubOptionName(rawDesc, locale);

    const contentsList =
      rawContents.length > 0
        ? rawContents.map((item, j) => ({
            id: `content-${i}-${j}`,
            label: hubOptionName(
              localizedValue(item, "label", "labelEn", locale) || str(item),
              locale,
            ),
            included: true,
          }))
        : desc
          ? [{ id: `content-${i}-0`, label: desc, included: true }]
          : [];

    /* An edition is shown, never sent — the buy sheet sends its id — so its
       name is read in the page's language here. */
    const name =
      hubOptionName(localizedValue(row, "name", "nameEn", locale), locale) ||
      (locale === "en" ? `Edition ${i + 1}` : `نسخة ${i + 1}`);

    return {
      id: str(row["id"]) || `edition-${i}`,
      name,
      tier: "standard" as const,
      contents: contentsList,
      ...(hasNum(row["price"]) ? { msrp: money(num(row["price"])) } : {}),
      ...(hasNum(row["originalPrice"]) ? { listPrice: money(num(row["originalPrice"])) } : {}),
      ...(str(row["coverUrl"] || row["image"])
        ? { coverUrl: str(row["coverUrl"] || row["image"]) }
        : {}),
    };
  });
}

const PILLAR_MATCHERS: Array<{ id: GameplayPillarId; re: RegExp }> = [
  { id: "combat", re: /قتال|combat|battle/i },
  { id: "exploration", re: /استكشاف|explor/i },
  { id: "story", re: /قصة|story|narrative/i },
  { id: "world", re: /عالم|world/i },
  { id: "weapons", re: /سلاح|weapon/i },
  { id: "abilities", re: /قدرات|ability|abilities|skill/i },
  { id: "enemies", re: /أعداء|enemy|enemies/i },
  { id: "bosses", re: /زعيم|boss/i },
  { id: "customization", re: /تخصيص|custom/i },
  { id: "multiplayer", re: /جماعي|multiplayer/i },
  { id: "coop", re: /تعاون|co-?op/i },
  { id: "crafting", re: /صناعة|craft/i },
  { id: "progression", re: /تقدم|progress|level/i },
];

function buildGameplayPillars(
  p: Record<string, unknown>,
  locale: "ar" | "en",
): GameplayPillar[] | undefined {
  const list = rows(p["gameplayPillars"]);
  if (!list.length) return undefined;
  return list.map((row, i) => {
    const title =
      localizedValue(row, "title", "titleEn", locale) ||
      (locale === "en" ? `Pillar ${i + 1}` : `ركيزة ${i + 1}`);
    const match = PILLAR_MATCHERS.find((m) => m.re.test(title));
    return {
      id: match?.id ?? "exploration",
      title,
      description: localizedValue(row, "description", "descriptionEn", locale),
    };
  });
}

function buildStory(p: Record<string, unknown>, locale: "ar" | "en"): StorySection[] | undefined {
  const worldSummary = localizedValue(p, "worldSummary", "worldSummaryEn", locale);
  const chapters = rows(p["storyChapters"]);
  const sections: StorySection[] = [
    ...(worldSummary
      ? [
          {
            id: "world-summary",
            title: locale === "en" ? "Game World" : "عالم اللعبة",
            body: worldSummary,
          },
        ]
      : []),
    ...chapters.map((row, i) => ({
      id: `story-${i}`,
      title:
        localizedValue(row, "title", "titleEn", locale) ||
        (locale === "en" ? `Chapter ${i + 1}` : `فصل ${i + 1}`),
      body:
        localizedValue(row, "body", "bodyEn", locale) ||
        localizedValue(row, "text", "textEn", locale),
      ...(optionalFlag(row["spoiler"]) ? { spoiler: true } : {}),
      ...(str(row["imageUrl"]) ? { imageId: str(row["imageUrl"]) } : {}),
    })),
  ];
  return sections.length ? sections : undefined;
}

function buildDlc(p: Record<string, unknown>, locale: "ar" | "en"): Dlc[] | undefined {
  const list = rows(p["dlc"] || p["dlcs"]);
  if (!list.length) return undefined;
  const filtered = list
    .filter((row) => {
      const name =
        localizedValue(row, "name", "nameEn", locale) ||
        localizedValue(row, "title", "titleEn", locale);
      return Boolean(name && name.trim());
    })
    .map((row, i) => {
      const name =
        localizedValue(row, "name", "nameEn", locale) ||
        localizedValue(row, "title", "titleEn", locale) ||
        (locale === "en" ? `DLC ${i + 1}` : `إضافة ${i + 1}`);
      const cover = str(row["coverUrl"] || row["image"] || row["cartridgeImage"]);
      const desc = localizedValue(row, "description", "descriptionEn", locale);
      return {
        id: str(row["id"]) || `dlc-${i}`,
        name,
        ...(cover ? { coverUrl: cover } : {}),
        ...(desc ? { description: desc } : {}),
      };
    });
  return filtered.length ? filtered : undefined;
}

function buildGuides(p: Record<string, unknown>, locale: "ar" | "en"): Guide[] | undefined {
  const list = rows(p["guides"]);
  if (!list.length) return undefined;
  return list.map((row, i) => ({
    slug: slugify(str(row["title"]) || `guide-${i}`),
    title:
      localizedValue(row, "title", "titleEn", locale) ||
      (locale === "en" ? `Guide ${i + 1}` : `دليل ${i + 1}`),
    category: "tips" as const,
    summary: localizedValue(row, "summary", "summaryEn", locale),
    ...(str(row["url"]) ? { sections: [{ body: str(row["url"]) }] } : {}),
  }));
}

function buildCompletion(p: Record<string, unknown>): CompletionInfo | undefined {
  const main = num(p["completionMain"]);
  const extras = num(p["completionExtras"]);
  const all = num(p["completionAll"]);
  if (!main && !extras && !all) return undefined;
  return {
    ...(main ? { mainStoryHours: { min: main, max: main } } : {}),
    ...(extras ? { mainPlusExtrasHours: { min: extras, max: extras } } : {}),
    ...(all ? { hundredPercentHours: { min: all, max: all } } : {}),
  };
}

function buildFaq(p: Record<string, unknown>, locale: "ar" | "en"): FaqItem[] | undefined {
  const list = rows(p["faq"]);
  if (!list.length) return undefined;
  return list.map((row, i) => ({
    id: `faq-${i}`,
    question:
      localizedValue(row, "q", "qEn", locale) ||
      localizedValue(row, "question", "questionEn", locale),
    answer:
      localizedValue(row, "a", "aEn", locale) || localizedValue(row, "answer", "answerEn", locale),
  }));
}

function normalizeTimelineItem(
  raw: unknown,
  index: number,
  locale: "ar" | "en",
  defaultKind: TimelineEvent["kind"] = "update",
): TimelineEvent | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return null;
    if (text.startsWith("{") && text.endsWith("}")) {
      try {
        const parsed = JSON.parse(text);
        return normalizeTimelineItem(parsed, index, locale, defaultKind);
      } catch {
        // Continue
      }
    }
    const match = text.match(/^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{4})\s*[:\-\u2013]\s*(.*)$/);
    if (match && match[1] && match[2]) {
      const date = match[1].replace(/\./g, "-");
      const title = match[2].trim() || (locale === "en" ? "Event" : "حدث");
      return {
        id: `timeline-${index}`,
        date,
        kind: inferTimelineKind(title, defaultKind),
        title,
      };
    }
    return {
      id: `timeline-${index}`,
      date: "",
      kind: inferTimelineKind(text, defaultKind),
      title: text,
    };
  }

  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const date = str(
      obj["date"] ||
        obj["releaseDate"] ||
        obj["release_date"] ||
        obj["time"] ||
        obj["timestamp"] ||
        obj["createdAt"],
    );
    const title =
      localizedValue(obj, "title", "titleEn", locale) ||
      localizedValue(obj, "name", "nameEn", locale) ||
      str(obj["version"] ? `Version ${obj["version"]}` : "") ||
      (locale === "en" ? "Event" : "حدث");
    const detail =
      localizedValue(obj, "body", "bodyEn", locale) ||
      localizedValue(obj, "details", "detailsEn", locale) ||
      localizedValue(obj, "description", "descriptionEn", locale) ||
      (Array.isArray(obj["changes"]) ? (obj["changes"] as string[]).join("\n") : undefined);
    const kindRaw = str(obj["kind"] || obj["type"] || obj["eventType"] || obj["event_type"]);
    const kind = inferTimelineKind(kindRaw || title || "", defaultKind);
    const version = str(obj["version"]) || undefined;
    const sourceUrl =
      str(obj["sourceUrl"] || obj["url"] || obj["link"] || obj["source"]) || undefined;
    const videoId = str(obj["videoId"] || obj["youtubeId"]) || undefined;

    return {
      id: str(obj["id"]) || `timeline-${index}`,
      date,
      kind,
      title,
      ...(detail ? { detail } : {}),
      ...(version ? { version } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(videoId ? { videoId } : {}),
    };
  }

  return null;
}

function inferTimelineKind(
  strVal: string,
  fallback: TimelineEvent["kind"] = "update",
): TimelineEvent["kind"] {
  const s = strVal.toLowerCase();
  if (s.includes("announce") || s.includes("إعلان") || s.includes("اعلان") || s.includes("كشف"))
    return "announcement";
  if (s.includes("trailer") || s.includes("تريلر") || s.includes("عرض")) return "trailer";
  if (s.includes("demo") || s.includes("تجريبي") || s.includes("نسخة تجريبية")) return "demo";
  if (
    s.includes("launch") ||
    s.includes("release") ||
    s.includes("إصدار") ||
    s.includes("اصدار") ||
    s.includes("إطلاق")
  )
    return "release";
  if (s.includes("expansion") || s.includes("توسعة")) return "expansion";
  if (s.includes("dlc") || s.includes("إضافة") || s.includes("اضافة")) return "dlc";
  if (
    s.includes("patch") ||
    s.includes("update") ||
    s.includes("تحديث") ||
    s.includes("تصحيح") ||
    s.includes("ver") ||
    s.startsWith("v")
  )
    return "update";
  return fallback;
}

function buildTimeline(
  p: Record<string, unknown>,
  locale: "ar" | "en",
): TimelineEvent[] | undefined {
  const events: TimelineEvent[] = [];
  const seenKeys = new Set<string>();

  const addEvent = (event: TimelineEvent | null) => {
    if (!event || !event.title) return;
    const key = `${event.date}_${event.title}`.toLowerCase();
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    events.push(event);
  };

  // 1. Explicit timeline field
  const explicitTimeline = rows(p["timeline"]);
  explicitTimeline.forEach((item) => {
    addEvent(normalizeTimelineItem(item, events.length, locale, "update"));
  });

  // 2. Events / releaseTimeline / milestones / announcements
  const altEvents = rows(
    p["events"] ||
      p["releaseTimeline"] ||
      p["release_timeline"] ||
      p["milestones"] ||
      p["announcements"],
  );
  altEvents.forEach((item) => {
    addEvent(normalizeTimelineItem(item, events.length, locale, "announcement"));
  });

  // 3. Patch notes / updates
  const patchNotes = rows(p["patchNotes"] || p["updates"] || p["patches"]);
  patchNotes.forEach((item) => {
    if (item && typeof item === "object") {
      const row = item as Record<string, unknown>;
      const version = str(row["version"]);
      const date = str(row["date"]);
      const body =
        localizedValue(row, "body", "bodyEn", locale) ||
        localizedValue(row, "changes", "changesEn", locale);
      if (version || date || body) {
        addEvent({
          id: `patch-${events.length}`,
          date: date || "",
          kind: "update",
          title: version
            ? locale === "en"
              ? `Update ${version}`
              : `تحديث ${version}`
            : locale === "en"
              ? "Game Update"
              : "تحديث اللعبة",
          ...(body ? { detail: body } : {}),
          ...(version ? { version } : {}),
        });
      }
    }
  });

  // 4. DLC items as timeline milestones
  const dlcList = rows(p["dlc"] || p["dlcs"] || p["DLC"]);
  dlcList.forEach((item) => {
    if (item && typeof item === "object") {
      const row = item as Record<string, unknown>;
      const title =
        localizedValue(row, "name", "nameEn", locale) ||
        localizedValue(row, "title", "titleEn", locale);
      const date = str(row["releaseDate"] || row["date"]);
      const desc = localizedValue(row, "description", "descriptionEn", locale);
      if (title && date) {
        addEvent({
          id: `dlc-${events.length}`,
          date,
          kind: "dlc",
          title: locale === "en" ? `DLC: ${title}` : `إضافة: ${title}`,
          ...(desc ? { detail: desc } : {}),
        });
      }
    }
  });

  // 5. Official release date event if not already present
  const releaseDate = str(p["releaseDate"] || p["release_date"]);
  if (releaseDate && !events.some((e) => e.kind === "release")) {
    const gameTitle = str(p["titleEn"] || p["title"] || "Game");
    addEvent({
      id: `release-${events.length}`,
      date: releaseDate,
      kind: "release",
      title: locale === "en" ? `Official Release: ${gameTitle}` : `الإطلاق الرسمي: ${gameTitle}`,
    });
  }

  if (!events.length) return undefined;

  // Sort chronologically (newest first)
  return events.sort((a, b) => {
    const timeA = a.date ? new Date(a.date).getTime() : 0;
    const timeB = b.date ? new Date(b.date).getTime() : 0;
    const validA = Number.isFinite(timeA) && timeA > 0;
    const validB = Number.isFinite(timeB) && timeB > 0;
    if (validA && validB) return timeB - timeA;
    if (validA) return -1;
    if (validB) return 1;
    return 0;
  });
}

function buildSimilar(
  p: Record<string, unknown>,
  allProducts: Array<Record<string, unknown>> | undefined,
  locale: "ar" | "en",
): SimilarGame[] | undefined {
  const currentId = String(p["id"] ?? "");
  const currentSlug = getProductSlug(p);
  const currentTitleEn = str(p["titleEn"] || p["english_name"] || p["title"]);
  const currentSlugTitle = slugifyTitle(currentTitleEn);
  const currentSeries = str(p["seriesName"] || p["series"]);
  const currentDeveloper = str(p["developer"] || p["studioName"] || p["developerEn"]);
  const currentPublisher = str(p["publisher"] || p["publisherEn"]);
  const currentGenres = buildGenres(p) ?? [];

  // Eligible products in catalog: must be active Nintendo switch games, not the current game
  const catalog = (Array.isArray(allProducts) ? allProducts : []).filter((cand) => {
    if (!cand || typeof cand !== "object") return false;
    const candId = String(cand["id"] ?? "");
    if (!candId || candId === currentId) return false;
    const candSlug = getProductSlug(cand);
    if (candSlug && candSlug === currentSlug) return false;
    if (
      currentSlugTitle &&
      slugifyTitle(String(cand["titleEn"] || cand["english_name"] || cand["title"] || "")) ===
        currentSlugTitle
    )
      return false;

    // Check if visible to public (not hidden, not draft, not deleted)
    if (!isVisibleToPublic(cand)) return false;

    // Check category: must be a game
    const catId = cand["category"] || cand["categoryId"];
    const catTitle = cand["categoryTitle"] || cand["category_title"];
    const catType = resolveCategoryType(
      String(catId || ""),
      String(catTitle || ""),
      str(cand["kind"]),
      str(cand["schemaId"]),
    );
    return catType === "game";
  });

  const similarList: SimilarGame[] = [];
  const addedIds = new Set<string>();

  const createSimilarGameFromProduct = (
    cand: Record<string, unknown>,
    reasons: Array<{ kind: SimilarityKind; text: string }>,
    matchScore = 0.95,
  ): SimilarGame => {
    const slug = str(cand["id"]) || getProductSlug(cand);
    const title =
      (locale === "ar" && (str(cand.titleAr) || str(cand.title_ar))) ||
      localizedValue(cand, "title", "titleEn", locale) ||
      str(cand["titleEn"]) ||
      str(cand["title"]) ||
      "Game";
    const front = resolveNintendoImage(cand, "front-box");
    const coverUrl = !front.isPlaceholder
      ? front.url
      : str(cand["image"]) || str(cand["coverImage"]) || undefined;
    const priceAmount = toAmount(cand["price"]);
    const candPlatform: PlatformId = str(cand["platform"]) === "switch2" ? "switch2" : "switch";
    const platforms: PlatformId[] = bool(cand["switch2Enhanced"])
      ? ["switch", "switch2"]
      : [candPlatform];

    return {
      slug,
      title,
      ...(coverUrl ? { coverUrl } : {}),
      ...(priceAmount > 0 ? { price: money(priceAmount) } : {}),
      rating: num(cand["metacriticRating"]) || num(cand["playerScore"]) || undefined,
      platforms,
      reasons: reasons.length
        ? reasons
        : [
            {
              kind: "genre",
              text: locale === "en" ? "Similar Nintendo Game" : "لعبة نينتندو مشابهة",
            },
          ],
      matchScore: Math.min(0.99, Math.max(0.6, matchScore)),
    };
  };

  // Helper to find in catalog
  const findInCatalog = (ref: unknown): Record<string, unknown> | undefined => {
    if (!ref) return undefined;
    const refStr =
      typeof ref === "string"
        ? ref.trim()
        : typeof ref === "object" && ref !== null
          ? str((ref as any).id || (ref as any).slug || (ref as any).title)
          : "";
    if (!refStr) return undefined;
    const refLower = refStr.toLowerCase();
    const refSlug = slugifyTitle(refStr);
    const refNorm = normalizeName(refStr);

    return catalog.find((cand) => {
      if (String(cand["id"]).toLowerCase() === refLower) return true;
      if (cand["slug"] && String(cand["slug"]).toLowerCase() === refLower) return true;
      const cTitle = str(cand["titleEn"] || cand["english_name"] || cand["title"]);
      if (slugifyTitle(cTitle) === refSlug) return true;
      if (normalizeName(cTitle) === refNorm) return true;
      return false;
    });
  };

  // 1. Explicit similar_games from product record
  const explicitRaw = rows(
    p["similar_games"] ||
      p["similarGames"] ||
      p["similarIds"] ||
      p["similar_ids"] ||
      p["similarGamesInfo"] ||
      p["similar"] ||
      p["related_games"] ||
      p["relatedGames"],
  );

  for (const item of explicitRaw) {
    if (!item) continue;
    const matched = findInCatalog(item);
    if (matched) {
      const matchedId = String(matched["id"]);
      if (addedIds.has(matchedId)) continue;
      addedIds.add(matchedId);

      const itemObj =
        typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
      const customReason = str(
        itemObj["reason"] || itemObj["description"] || itemObj["matchReason"],
      );
      const customScore =
        num(itemObj["score"] || itemObj["matchScore"] || itemObj["similarityScore"]) || 0.95;

      const reasons: Array<{ kind: SimilarityKind; text: string }> = [];
      if (customReason) {
        reasons.push({ kind: "gameplay", text: customReason });
      } else {
        const candGenres = Array.isArray(matched["genres"]) ? (matched["genres"] as string[]) : [];
        const sharedGenre = currentGenres.find((g) => candGenres.includes(g));
        if (currentSeries && str(matched["seriesName"] || matched["series"]) === currentSeries) {
          reasons.push({
            kind: "story",
            text:
              locale === "en"
                ? `Same series: ${currentSeries}`
                : `من نفس السلسلة: ${currentSeries}`,
          });
        } else if (sharedGenre) {
          reasons.push({
            kind: "genre",
            text:
              locale === "en"
                ? `Similar genre: ${sharedGenre}`
                : `نوع مشابه: ${catalogueGenre(sharedGenre, locale)}`,
          });
        } else if (
          currentDeveloper &&
          str(matched["developer"] || matched["studioName"]) === currentDeveloper
        ) {
          reasons.push({
            kind: "gameplay",
            text:
              locale === "en"
                ? `From the same developer: ${currentDeveloper}`
                : `من نفس المطور: ${currentDeveloper}`,
          });
        } else {
          reasons.push({
            kind: "nintendo",
            text: locale === "en" ? "Recommended Nintendo Switch title" : "لعبة مميزة مقترحة",
          });
        }
      }

      similarList.push(createSimilarGameFromProduct(matched, reasons, customScore));
    }
  }

  // 2. Fallback matching algorithm if we need more candidates (aim for 4 to 8 games)
  if (similarList.length < 5 && catalog.length > 0) {
    const scoredCandidates: Array<{
      cand: Record<string, unknown>;
      score: number;
      reasons: Array<{ kind: SimilarityKind; text: string }>;
    }> = [];

    for (const cand of catalog) {
      const candId = String(cand["id"]);
      if (addedIds.has(candId)) continue;

      let score = 0;
      const reasons: Array<{ kind: SimilarityKind; text: string }> = [];

      // Series match (+40)
      const candSeries = str(cand["seriesName"] || cand["series"]);
      if (currentSeries && candSeries && currentSeries.toLowerCase() === candSeries.toLowerCase()) {
        score += 40;
        reasons.push({
          kind: "story",
          text:
            locale === "en" ? `Same series: ${currentSeries}` : `من نفس السلسلة: ${currentSeries}`,
        });
      }

      // Genre overlap (+15 per genre)
      const candGenres = Array.isArray(cand["genres"])
        ? (cand["genres"] as string[])
        : str(cand["genre"])
          ? [str(cand["genre"])]
          : [];
      const sharedGenres = currentGenres.filter((g) =>
        candGenres.some((cg) => cg.toLowerCase() === g.toLowerCase()),
      );
      if (sharedGenres.length > 0) {
        score += sharedGenres.length * 15;
        const mainShared = sharedGenres
          .slice(0, 2)
          .map((name) => catalogueGenre(name, locale))
          .join(locale === "en" ? " & " : " و");
        reasons.push({
          kind: "genre",
          text: locale === "en" ? `Similar genre: ${mainShared}` : `نوع مشابه: ${mainShared}`,
        });
      }

      // Developer match (+20)
      const candDev = str(cand["developer"] || cand["studioName"] || cand["developerEn"]);
      if (currentDeveloper && candDev && currentDeveloper.toLowerCase() === candDev.toLowerCase()) {
        score += 20;
        reasons.push({
          kind: "gameplay",
          text:
            locale === "en"
              ? `Same developer: ${currentDeveloper}`
              : `من نفس المطور: ${currentDeveloper}`,
        });
      }

      // Publisher match (+10)
      const candPub = str(cand["publisher"] || cand["publisherEn"]);
      if (
        currentPublisher &&
        candPub &&
        currentPublisher.toLowerCase() === candPub.toLowerCase() &&
        reasons.length < 2
      ) {
        score += 10;
        reasons.push({
          kind: "nintendo",
          text: locale === "en" ? `Published by ${currentPublisher}` : `من نشر ${currentPublisher}`,
        });
      }

      // Switch 2 enhancement similarity (+5)
      if (bool(p["switch2Enhanced"]) && bool(cand["switch2Enhanced"])) {
        score += 5;
        if (reasons.length < 2) {
          reasons.push({
            kind: "nintendo",
            text: locale === "en" ? "Enhanced for Switch 2" : "محسنة لجهاز Switch 2",
          });
        }
      }

      if (score > 0) {
        scoredCandidates.push({ cand, score, reasons });
      }
    }

    // Sort by score descending
    scoredCandidates.sort((a, b) => b.score - a.score);

    const needed = 8 - similarList.length;
    for (const item of scoredCandidates.slice(0, needed)) {
      const candId = String(item.cand["id"]);
      addedIds.add(candId);
      const normalizedScore = 0.7 + Math.min(0.28, (item.score / 100) * 0.28);
      similarList.push(createSimilarGameFromProduct(item.cand, item.reasons, normalizedScore));
    }
  }

  return similarList.length ? similarList : undefined;
}

function buildPatchNotes(p: Record<string, unknown>, locale: "ar" | "en"): PatchNote[] | undefined {
  const list = rows(p["patchNotes"]);
  if (!list.length) return undefined;
  return list.map((row) => ({
    version: str(row["version"]),
    date: str(row["date"]),
    ...(/^https?:[/][/]/i.test(str(row["url"])) ? { url: str(row["url"]) } : {}),
    ...(str(row["body"])
      ? {
          [row["kind"] === "fix" ? "fixed" : "added"]:
            locale === "en" && row["bodyEn"] ? lines(row["bodyEn"]) : lines(row["body"]),
        }
      : {}),
  }));
}

function buildSoundtrack(p: Record<string, unknown>, locale: "ar" | "en"): Soundtrack | undefined {
  const list = rows(p["soundtrack"]).filter((row) => /^https?:[/][/]/i.test(str(row["url"])));
  const composer = str(p["soundtrackComposer"]);
  const trackCount = positiveNumber(p["soundtrackTrackCount"]);
  if (!list.length && !composer) return undefined;
  return {
    ...(composer ? { composer } : {}),
    ...(trackCount ? { trackCount } : {}),
    links: list.map((row) => ({
      label: localizedValue(row, "title", "titleEn", locale),
      url: str(row["url"]),
    })),
  };
}

function buildSeries(p: Record<string, unknown>, locale: "ar" | "en"): GameSeries | undefined {
  const name = localizedValue(p, "seriesName", "seriesNameEn", locale);
  const entries = rows(p["seriesEntries"]);
  if (!name && !entries.length) return undefined;
  const mappedEntries = entries
    .map((row) => {
      const v =
        locale === "en" && row["valueEn"]
          ? row["valueEn"]
          : row["value"] !== undefined
            ? row["value"]
            : row["title"] || row["name"] || row;
      const title = getTextValue(
        typeof v === "object" && v !== null && "value" in v ? (v as any).value : v,
      );
      if (!title) return null;
      return { slug: slugify(title), title };
    })
    .filter((e): e is { slug: string; title: string } => Boolean(e));
  if (!mappedEntries.length && !name) return undefined;
  return {
    id: slugify(name || "series"),
    name: name || (locale === "en" ? "Series" : "السلسلة"),
    entries: mappedEntries,
  };
}

function buildVerdict(p: Record<string, unknown>, locale: "ar" | "en"): EditorVerdict | undefined {
  const score = num(p["verdictScore"]);
  const summary = localizedValue(p, "verdictSummary", "verdictSummaryEn", locale);
  const pros = rows(p["verdictPros"])
    .map((r) => {
      const v =
        locale === "en" && r["valueEn"] ? r["valueEn"] : r["value"] !== undefined ? r["value"] : r;
      return getTextValue(
        typeof v === "object" && v !== null && "value" in v ? (v as any).value : v,
      );
    })
    .filter(Boolean);
  const cons = rows(p["verdictCons"])
    .map((r) => {
      const v =
        locale === "en" && r["valueEn"] ? r["valueEn"] : r["value"] !== undefined ? r["value"] : r;
      return getTextValue(
        typeof v === "object" && v !== null && "value" in v ? (v as any).value : v,
      );
    })
    .filter(Boolean);
  if (!score && !summary && !pros.length && !cons.length) return undefined;
  return {
    overall: score || 0,
    scores: {},
    ...(summary ? { summary } : {}),
    buyIf: pros,
    skipIf: cons,
  };
}

function buildCatalogOptions(p: Record<string, unknown>, locale: "ar" | "en") {
  const rawOptions = rows(p["options"]);
  if (rawOptions.length) {
    const list = rawOptions
      .map((opt, i) => {
        const name = getTextValue(
          locale === "en" && opt["nameEn"]
            ? opt["nameEn"]
            : (opt["name"] ?? opt["title"] ?? opt["value"] ?? opt),
        );
        if (!name) return null;
        const rawDesc = localizedValue(opt, "description", "descriptionEn", locale);
        const desc =
          locale === "ar"
            ? resolveOptionStandardDescription(opt["name"] || opt["id"] || name, rawDesc) || rawDesc
            : hubOptionName(rawDesc, locale);

        return {
          id: str(opt["id"]) || `opt-${i}`,
          /* `name` is the stored name, and it is what the cart line carries;
             `label` is the same name read in the page's language. */
          name,
          label: hubOptionName(name, locale),
          originalPrice: num(opt["originalPrice"]) || undefined,
          price: num(opt["price"]) || undefined,
          cost: num(opt["cost"]) || undefined,
          description: desc || undefined,
          available: opt["available"] !== false && opt["active"] !== false,
        };
      })
      .filter((opt): opt is NonNullable<typeof opt> => Boolean(opt && opt.available !== false));
    if (list.length) return list;
  }

  const hubOffers = readOffers(p);
  if (hubOffers.length) {
    const OFFER_NAMES_AR: Record<string, string> = {
      account: "حساب أوفلاين",
      accountOnline: "حساب أونلاين",
      lend: "إقراض كارتلج",
      disc: "قرص",
    };
    const OFFER_NAMES_EN: Record<string, string> = {
      account: "Offline Account",
      accountOnline: "Online Account",
      lend: "Cartridge Lend",
      disc: "Disc",
    };
    const OFFER_NAMES = locale === "en" ? OFFER_NAMES_EN : OFFER_NAMES_AR;
    const list = hubOffers
      .filter((o) => o.available)
      .map((offer) => {
        const desc =
          locale === "ar"
            ? resolveOptionStandardDescription(offer.kind, offer.note) || offer.note
            : hubOptionName(offer.note, locale);
        return {
          id: offer.kind,
          name: OFFER_NAMES[offer.kind] ?? offer.kind,
          price: offer.price,
          description: desc || undefined,
          available: true,
        };
      });
    if (list.length) return list;
  }

  return undefined;
}

function buildCatalogTypes(p: Record<string, unknown>, locale: "ar" | "en") {
  const rawTypes = rows(Array.isArray(p["types"]) ? p["types"] : p["variants"]);
  if (!rawTypes.length) return undefined;
  const list = rawTypes
    .map((t, i) => {
      const name = getTextValue(
        locale === "en" && t["nameEn"] ? t["nameEn"] : (t["name"] ?? t["title"] ?? t["value"] ?? t),
      );
      if (!name) return null;
      const rawDesc = localizedValue(t, "description", "descriptionEn", locale);
      const desc =
        locale === "ar"
          ? resolveTypeStandardDescription(t["name"] || t["id"] || name, rawDesc) || rawDesc
          : hubOptionName(rawDesc, locale);

      return {
        id: str(t["id"]) || `type-${i}`,
        name,
        label: hubOptionName(name, locale),
        optionId: str(t["optionId"] ?? t["option_id"]) || undefined,
        originalPrice: num(t["originalPrice"]) || undefined,
        price: num(t["price"]) || undefined,
        cost: num(t["cost"]) || undefined,
        stock: num(t["stock"]) || undefined,
        description: desc || undefined,
      };
    })
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
  return list.length ? list : undefined;
}

function buildOffers(
  p: Record<string, unknown>,
  platform: PlatformId,
  locale: "ar" | "en",
): StoreOffer[] | undefined {
  const hubOffers = readOffers(p);
  if (!hubOffers.length) return undefined;
  const now = new Date().toISOString();
  const dealEndsAt = liveDealOf(p)?.endsAt;
  const formatByKind = {
    account: "digital-account",
    accountOnline: "digital-account",
    lend: "physical",
    disc: "physical",
  } as const;
  const REGIONS = ["US", "JP", "EU", "UK", "HK", "AU", "CA", "BR", "SA", "AE"] as const;
  const named = str(p["accountRegion"]).toUpperCase();
  const accountRegion = (REGIONS as readonly string[]).includes(named)
    ? (named as (typeof REGIONS)[number])
    : "JP";
  return hubOffers.map((offer, i) => {
    const originalPrice =
      offer.kind === "account"
        ? num(p["originalPrice"])
        : offer.kind === "accountOnline"
          ? num(p["accountOnlineOriginalPrice"])
          : offer.kind === "lend"
            ? num(p["lendOriginalPrice"])
            : num(p["discOriginalPrice"]);
    const hasMarkdown = originalPrice > offer.price;

    return {
      id: `${offer.kind}-${i}`,
      storeId: "banam",
      storeName: locale === "en" ? "Bananto" : "بنانتو",
      firstParty: true,
      official: true,
      region:
        offer.kind === "account" || offer.kind === "accountOnline"
          ? accountRegion
          : ("SA" as const),
      format: formatByKind[offer.kind],
      platform,
      price: money(offer.price),
      ...(hasMarkdown
        ? {
            listPrice: money(originalPrice),
            discountPercent: Math.round(((originalPrice - offer.price) / originalPrice) * 100),
            // An occasion deal (applied server-side) says when the price ends.
            ...(dealEndsAt ? { saleEndsAt: dealEndsAt } : {}),
          }
        : {}),
      availability: offer.available
        ? "in-stock"
        : offer.kind === "lend" && offer.preorder
          ? "preorder"
          : "out-of-stock",
      updatedAt: now,
      ...(offer.note ? { notes: offer.note } : {}), // Might need localization on offer.note later
    };
  });
}

export function gameFromProduct(
  product: Record<string, unknown>,
  locale: "ar" | "en" = "ar",
  allProducts?: Array<Record<string, unknown>>,
  arabicCopy?: ArabicCopy,
): Game {
  const p = locale === "ar" ? arabicDisplayProduct(product, arabicCopy) : product;
  const id = String(p["id"] ?? "");
  const nintendo = buildNintendo(p, locale);
  const platform: PlatformId =
    normalizePlatform(p["platform"]) === "switch2" || nintendo?.switch2Only ? "switch2" : "switch";
  const platforms: PlatformId[] = nintendo?.runsOn.length ? nintendo.runsOn : [platform];

  const core = buildCore(p, locale);
  const media = buildMedia(p, locale);

  const developerName =
    localizedValue(p, "developer", "developerEn", locale) ||
    localizedValue(p, "studioName", "studioNameEn", locale);
  const publisherName = localizedValue(p, "publisher", "publisherEn", locale);

  const metacritic = num(p["metacriticRating"]);
  const opencritic = num(p["opencriticRating"]);
  /*
    The import schema stores the player score on a 0-10 scale ("تقييم اللاعبين
    (0-10)"), while the hub's star widgets — and the site's own review
    aggregate — are out of 5. An imported 8.1 rendered as "8.1 / 5". Anything
    above 5 can only be the 10-point scale, so it is halved into the site's.
  */
  const rawUserScore = num(p["userScore"]);
  const userScore = rawUserScore > 5 ? Math.round((rawUserScore / 2) * 10) / 10 : rawUserScore;

  const dataSourceRows = rows(p["dataSources"] || p["sources"]);

  const opt = <K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> =>
    value === undefined ? {} : ({ [key]: value } as Partial<Record<K, V>>);

  const ageRating = buildAgeRating(p);
  const releaseDate = str(p["releaseDate"]) || undefined;
  const sources: NonNullable<Game["dataSources"]> = [];
  const seenSources = new Set<string>();
  for (const row of dataSourceRows) {
    const label = getTextValue(
      (locale === "en" && row["nameEn"]) ||
        row["name"] ||
        row["source"] ||
        row["label"] ||
        row["title"] ||
        row,
    ).trim();
    const raw = str(row["url"] || row["link"] || row["sourceUrl"]).trim();
    const url = /^https?:[/][/]/i.test(raw) && URL.canParse(raw) ? new URL(raw).href : undefined;
    const key = url ?? label;
    if (!key || seenSources.has(key)) continue;
    const date = str(row["updatedAt"]).trim();
    seenSources.add(key);
    sources.push({
      label: label || key,
      ...opt("url", url),
      ...opt("updatedAt", Number.isFinite(Date.parse(date)) ? date : undefined),
    });
  }
  const dataSources = sources.length ? sources : undefined;

  const game: Game = {
    id,
    slug: id,
    title: core.title,
    platforms,
    ...opt("description", core.description),
    ...opt("tagline", core.tagline),
    ...opt("caseSleeve", media.caseSleeve),
    ...opt(
      "nintendoGameCode",
      str(p["nintendoGameCode"]) || str(p["gameCode"]) || str(p["game_code"]) || undefined,
    ),
    ...opt("coverUrl", media.coverUrl),
    ...opt("detailCoverUrl", media.detailCoverUrl),
    ...opt("coverTextureUrl", media.coverTextureUrl),
    ...opt("coverTrim", media.coverTrim),
    ...opt("keyArtUrl", media.keyArtUrl),
    ...opt("images", media.images),
    ...opt("videos", media.videos),
    ...opt("genres", buildGenres(p)),
    ...(developerName ? { developer: { id: slugify(developerName), name: developerName } } : {}),
    ...(publisherName ? { publisher: { id: slugify(publisherName), name: publisherName } } : {}),
    ...opt("releaseDate", releaseDate),
    ...opt("ageRating", ageRating),
    ...(metacritic || opencritic
      ? {
          criticScore: {
            ...(metacritic ? { metacritic } : {}),
            ...(opencritic ? { opencritic } : {}),
          },
        }
      : {}),
    ...opt("userScore", userScore || undefined),
    ...opt("audienceTags", buildFitFor(p, locale)),
    ...opt("nintendo", nintendo),
    ...opt("performance", buildPerformance(p, platform, locale)),
    ...opt("storage", buildStorage(p, locale)),
    ...opt("languages", buildLanguages(p)),
    ...opt("multiplayer", buildMultiplayer(p)),
    ...opt("editions", buildEditions(p, locale)),
    ...opt("offers", buildOffers(p, platform, locale)),
    ...opt("features", buildFeatures(p, locale)),
    ...opt("story", buildStory(p, locale)),
    ...opt("gameplayPillars", buildGameplayPillars(p, locale)),
    ...opt("dlc", buildDlc(p, locale)),
    ...opt("guides", buildGuides(p, locale)),
    ...opt("completion", buildCompletion(p)),
    ...opt("faq", buildFaq(p, locale)),
    ...opt("timeline", buildTimeline(p, locale)),
    ...opt("similar", buildSimilar(p, allProducts, locale)),
    ...opt("patchNotes", buildPatchNotes(p, locale)),
    ...opt("soundtrack", buildSoundtrack(p, locale)),
    ...opt("series", buildSeries(p, locale)),
    ...opt("verdict", buildVerdict(p, locale)),
    ...opt("dataSources", dataSources),
    ...opt("gameIsOffline", optionalFlag(p["gameIsOffline"])),
    ...opt("gameIsOnline", optionalFlag(p["gameIsOnline"])),
    ...opt("gameLanguageLocked", optionalFlag(p["gameLanguageLocked"])),
    ...opt("options", buildCatalogOptions(p, locale)),
    ...opt("types", buildCatalogTypes(p, locale)),
    rawProduct: product,
  };

  return game;
}
