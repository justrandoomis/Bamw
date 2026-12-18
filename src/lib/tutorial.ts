/**
 * A tutorial, read out of whatever an `instructions` message holds.
 *
 * Three shapes exist and all of them render in the same card:
 *
 *  1. a guide sent from «أرسل شرح طريقة» now — every step with its own title,
 *     text, warning and pictures (`guideSteps`);
 *  2. the same guide sent before that existed — one block of text,
 *     `1. heading — detail` a line. It is read back into steps here, so the
 *     conversations customers already have need no migration;
 *  3. words an admin typed, with or without pictures — kept as they are, as a
 *     note, unless they numbered their own steps.
 *
 * Pure: the customer's card, the admin's view of it, the preview before
 * sending and the tests all go through this one reading.
 */
import { localized } from "./content";
import { guidePath } from "./guideMessage";

export interface TutorialStep {
  title: string;
  text: string;
  note?: string;
  warning?: string;
  images: string[];
}

export interface Tutorial {
  title: string;
  intro: string;
  /** The consoles it applies to. Every guide the shop publishes fits both. */
  device: "both" | "switch1" | "switch2";
  steps: TutorialStep[];
  note?: string;
  warning?: string;
  /** Pictures that belong to the message and not to one step. */
  images: string[];
  /** The same guide on /account_guides, or "" for words an admin typed. */
  href: string;
  guideId: string;
}

/** The guides where one wrong tap on the game's user loses the game. */
const ACCOUNT_GUIDES = new Set([
  "login_method_1",
  "login_method_2",
  "online_license",
  "download_game",
  "offline_play",
  "online_play",
]);
export function needsAccountRule(guideId: string): boolean {
  return ACCOUNT_GUIDES.has(guideId);
}

const STORED_FOLDERS = /^(guides|content|uploads|chat|products|images|legacy)\//;

/**
 * A picture's address as the browser can load it, or "" when it never could.
 *
 * Stored keys without their route (`guides/x.webp`) get it back. Addresses of
 * the old builder's private asset host (`/__l5e/…`) answer only inside that
 * builder, so they count as missing and the step shows its drawing.
 */
export function pictureUrl(raw: unknown): string {
  const url = typeof raw === "string" ? raw.trim() : "";
  if (!url || url.includes("/__l5e/")) return "";
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("//")) return `https:${url}`;
  if (url.startsWith("/")) return url;
  if (STORED_FOLDERS.test(url)) return `/api/files/${url}`;
  if (url.startsWith("api/files/")) return `/${url}`;
  return "";
}

/** Every picture a message body carries, whichever field it was stored in. */
export function bodyPictures(body: Record<string, unknown>): string[] {
  const raw: unknown[] = [body["imageUrl"]];
  if (Array.isArray(body["images"])) raw.push(...body["images"]);
  // Pictures from before the move to our own storage are kept by id.
  if (!body["imageUrl"] && typeof body["mediaId"] === "string" && body["mediaId"]) {
    raw.push(`/api/files/legacy/${body["mediaId"]}`);
  }
  const urls = raw
    .map((item) =>
      pictureUrl(item && typeof item === "object" ? (item as { url?: unknown }).url : item),
    )
    .filter(Boolean);
  return [...new Set(urls)];
}

const EASTERN = "٠١٢٣٤٥٦٧٨٩";
/** `1. …`, `2) …`, `٣- …`, «الخطوة 4: …» */
const NUMBERED = /^\s*(?:الخطوة|خطوة|step)?\s*([0-9٠-٩]{1,2})\s*(?:[.)\-–:،]|\s—)\s*(\S.*)$/i;

function numberOf(digits: string): number {
  return Number(digits.replace(/[٠-٩]/g, (d) => String(EASTERN.indexOf(d))));
}

/** `heading — detail` back into its two halves. */
function splitHeading(line: string): { title: string; text: string } {
  const at = line.search(/\s[—–]\s/);
  if (at < 0) return { title: line.trim(), text: "" };
  return { title: line.slice(0, at).trim(), text: line.slice(at + 3).trim() };
}

/** Numbered lines as steps; null when the text is not a list that starts at one. */
export function stepsFromText(
  text: string,
): { before: string[]; steps: { title: string; text: string }[] } | null {
  const before: string[] = [];
  const steps: { title: string; text: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = NUMBERED.exec(line);
    if (match && numberOf(match[1]!) === steps.length + 1) {
      steps.push(splitHeading(match[2]!));
    } else if (line.trim()) {
      const last = steps[steps.length - 1];
      if (last) last.text = [last.text, line.trim()].filter(Boolean).join("\n");
      else before.push(line.trim());
    }
  }
  return steps.length >= 2 ? { before, steps } : null;
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function deviceOf(text: string): Tutorial["device"] {
  const two = /(switch|سويتش|سويج)\s*(2|٢)/i.test(text);
  const one = /(switch|سويتش|سويج)\s*(1|١)/i.test(text);
  if (two && !one) return "switch2";
  if (one && !two) return "switch1";
  return "both";
}

export function readTutorial(
  body: Record<string, unknown> | null | undefined,
  lang = "ar",
): Tutorial | null {
  if (!body || typeof body !== "object") return null;
  const say = (record: unknown, key: string) =>
    record && typeof record === "object"
      ? str(localized(record as Record<string, unknown>, key, lang))
      : "";

  const text = str(body["text"]) || str(body["instructions"]);
  const anchor = str(body["guideAnchor"]);
  const guideId = str(body["guideId"]);
  const images = bodyPictures(body);
  const base = {
    device: deviceOf(text),
    href: anchor ? guidePath(anchor) : "",
    guideId,
  };

  const stored = Array.isArray(body["guideSteps"]) ? (body["guideSteps"] as unknown[]) : [];
  const steps = stored.flatMap((raw): TutorialStep[] => {
    if (!raw || typeof raw !== "object") return [];
    const step = raw as Record<string, unknown>;
    const title = say(step, "title");
    const detail = say(step, "description");
    if (!title && !detail) return [];
    const note = say(step, "note");
    const warning = say(step, "warning");
    return [
      {
        title: title || detail,
        text: title ? detail : "",
        ...(note ? { note } : {}),
        ...(warning ? { warning } : {}),
        images: bodyPictures({ images: step["images"] }),
      },
    ];
  });
  if (steps.length) {
    const meta = body["guide"];
    const note = say(meta, "note");
    const warning = say(meta, "warning");
    return {
      ...base,
      title: say(meta, "title") || str(body["guideTitle"]),
      intro: say(meta, "description"),
      steps,
      images,
      ...(note ? { note } : {}),
      ...(warning ? { warning } : {}),
    };
  }

  if (!text && !images.length) return null;

  const parsed = stepsFromText(text);
  if (!parsed) {
    return { ...base, title: str(body["guideTitle"]), intro: text, steps: [], images };
  }
  const guideTitle = str(body["guideTitle"]);
  const before = [...parsed.before];
  // The text of a sent guide starts with its title; said once, in the header.
  let title = guideTitle;
  if (guideTitle ? before[0] === guideTitle : (before[0]?.length ?? 99) <= 70) {
    title = before.shift() ?? guideTitle;
  }
  /* As many pictures as steps is one picture a step; any other number belongs to the whole. */
  const perStep = images.length === parsed.steps.length;
  return {
    ...base,
    title,
    intro: before.join("\n"),
    steps: parsed.steps.map((step, index) => ({
      ...step,
      images: perStep ? [images[index]!] : [],
    })),
    images: perStep ? [] : images,
  };
}
