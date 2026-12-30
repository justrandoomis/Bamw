import common from "./arabic/common.json";
import catalogue from "./arabic/catalogue.json";
import { str } from "@/lib/hub";
import { catalogueLanguage } from "@/hub/utils/catalogueLabels";

type Row = Record<string, unknown>;
export type ArabicCopy = Record<string, string>;
const translations = import.meta.glob<ArabicCopy>("./arabic/games/*.json", { import: "default" });

function key(text: string) {
  return text.trim().replace(/\s+/g, " ").replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
}

/** Some older imports have been renamed. The summary can identify a dictionary,
 * but each phrase must still exactly match before it may be replaced. */
export function arabicCopyKey(product: Row) {
  const summary = key(str(product.worldSummary) || str(product.worldSummaryEn)).slice(0, 80);
  for (const value of [str(product.slug), summary]) {
    if (value && Object.hasOwn(catalogue, value)) return (catalogue as ArabicCopy)[value];
  }
}

export function loadArabicCopy(id: string) {
  return translations["./arabic/games/" + id + ".json"]!();
}

function translate(source: string, copy?: ArabicCopy) {
  const phrase = key(source);
  if (!phrase || /[\u0621-\u064a]/.test(phrase)) return source;
  if (copy && Object.hasOwn(copy, phrase)) return copy[phrase]!;
  if (Object.hasOwn(common, phrase)) return (common as ArabicCopy)[phrase]!;
  const commentary = phrase.match(/^(EA SPORTS FC[™®]? \d+) In-Game Commentary - (.+)$/i);
  if (commentary)
    return `التعليق داخل ${commentary[1]} باللغة ${catalogueLanguage(commentary[2]!, "ar")}`;
  return source;
}

const fields = [
  "description",
  "tagline",
  "worldSummary",
  "nintendoNotes",
  "storageNotes",
  "verdictSummary",
  "features",
  "storyChapters",
  "gameplayPillars",
  "fitFor",
  "notFitFor",
  "faq",
  "guides",
  "timeline",
  "patchNotes",
  "verdictPros",
  "verdictCons",
  "switch2Features",
  "devicePerformance",
  "dlc",
  "dlcs",
  "editions",
  "videos",
  "galleryImages",
  "dataSources",
  "sources",
];
const rowFields = [
  "value",
  "title",
  "description",
  "body",
  "text",
  "label",
  "name",
  "alt",
  "caption",
  "q",
  "a",
  "question",
  "answer",
  "summary",
  "details",
  "changes",
  "sourceName",
  "notes",
  "performanceNotes",
  "unavailableReason",
  "loadingNotes",
  "loadingTime",
  "upscaling",
  "rayTracingMode",
  "resolution",
  "outputResolution",
  "renderingResolution",
  "version",
  "contents",
  "handheld",
  "tv",
  "modes",
];

function displayValue(input: unknown, copy?: ArabicCopy): unknown {
  if (typeof input === "string") return translate(input, copy);
  if (Array.isArray(input)) return input.map((entry) => displayValue(entry, copy));
  if (!input || typeof input !== "object") return input;
  return displayFields(input as Row, itemKeys, copy);
}

function aliases(names: string[]) {
  return names.map((name) => {
    const snake = name.replace(/[A-Z]/g, (letter) => "_" + letter.toLowerCase());
    return {
      name,
      keys: [
        ...new Set([
          name + "Ar",
          snake + "_ar",
          name + "_ar",
          name,
          snake,
          name + "En",
          snake + "_en",
        ]),
      ],
    };
  });
}
const productKeys = aliases(fields);
const itemKeys = aliases(rowFields);

/** Work on display fields only, never URLs, identifiers or transaction data. */
function displayFields(input: Row, keys: typeof productKeys, copy?: ArabicCopy): Row {
  const result = { ...input };
  for (const entry of keys) {
    let value: unknown;
    for (const alias of entry.keys) {
      const candidate = input[alias];
      if (candidate == null || (Array.isArray(candidate) && !candidate.length)) continue;
      if (typeof candidate === "string" && !candidate.trim()) continue;
      // Some imports have English content even in the field labelled *_ar.
      if (typeof candidate === "string" && /[\u0621-\u064a]/.test(candidate)) {
        value = candidate;
        break;
      }
      value ??= candidate;
      if (typeof value !== "string") break;
    }
    if (value != null) result[entry.name] = displayValue(value, copy);
  }
  return result;
}

export function arabicDisplayProduct(product: Row, copy?: ArabicCopy) {
  return displayFields(product, productKeys, copy);
}
