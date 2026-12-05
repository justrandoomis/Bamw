/**
 * The shop's own names for ways to buy a game, read in the shopper's language.
 *
 * Option and type names («حساب أوفلاين», «حساب أوفلاين — عادي», «اللعبة مع
 * الإضافات») are stored on the product in Arabic, and the stored string is what
 * the cart, the order, coupons and the staff messages carry. So this module
 * never rewrites a stored value: it only answers "what should this label read
 * on screen", and a caller keeps sending the original.
 *
 * Only names the shop itself writes are known. A name the admin typed freely
 * ("نسخة اليابان", "Deluxe + Pass") is not in the list and comes back exactly as
 * it was — guessing a translation for free text is worse than showing it.
 *
 * A compound name is read part by part: «حساب أوفلاين — عادي» is two known
 * parts joined by a dash, so it reads "Offline Account — Standard". If any part
 * is unknown the whole name stays as stored, so a half-translated label never
 * reaches the screen.
 */

/** Every known name, keyed by the word the dictionaries use for it. */
export const OPTION_NAMES_AR = {
  offlineAccount: "حساب أوفلاين",
  onlineAccount: "حساب أونلاين",
  offline: "أوفلاين",
  online: "أونلاين",
  cartridgeLend: "إقراض كارتلج",
  disc: "قرص",
  newDisc: "قرص جديد",
  usedDisc: "قرص مستعمل",
  standard: "عادي",
  withExtras: "مع الإضافات",
  baseGame: "اللعبة الأساسية",
  gameWithExtras: "اللعبة مع الإضافات",
  sharedAccount: "حساب مشترك",
  ownAccount: "حساب خاص بك",
  playsOfflineAfterSetup: "يُستخدم للعب دون اتصال بعد الإعداد.",
  supportsOnlinePlay: "يدعم اللعب عبر الإنترنت.",
  instantChatDelivery: "تسليم فوري عبر المحادثة",
  chatDelivery: "تسليم عبر المحادثة",
  deliveryInIraq: "توصيل داخل العراق",
} as const;

export type OptionNameKey = keyof typeof OPTION_NAMES_AR;

/**
 * Other spellings of the same names: the English labels older cart lines were
 * saved with, and the spellings the catalogue import has written over time.
 * Arabic variants that differ only in hamza, tatweel or diacritics need no row
 * here — `fold` already treats them as one.
 */
const OTHER_SPELLINGS: Record<string, OptionNameKey> = {
  "offline account": "offlineAccount",
  "online account": "onlineAccount",
  offline: "offline",
  online: "online",
  "cartridge lend": "cartridgeLend",
  disc: "disc",
  "أوف لاين": "offline",
  "أون لاين": "online",
  "حساب أوف لاين": "offlineAccount",
  "حساب أون لاين": "onlineAccount",
  قياسي: "standard",
  أساسي: "standard",
};

/** Same letters, same name: hamza forms, tatweel, diacritics, case and spacing. */
function fold(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[ً-ْٰ]/g, "")
    .replace(/ـ/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const KNOWN = new Map<string, OptionNameKey>();
for (const [key, arabic] of Object.entries(OPTION_NAMES_AR) as [OptionNameKey, string][]) {
  KNOWN.set(fold(arabic), key);
}
for (const [spelling, key] of Object.entries(OTHER_SPELLINGS)) {
  KNOWN.set(fold(spelling), key);
}

/** The key for one whole known name, or undefined for anything else. */
export function optionNameKey(name: string): OptionNameKey | undefined {
  return KNOWN.get(fold(name));
}

/* A dash, slash or bullet with space around it joins two names. A hyphen inside
   a word ("Co-op") does not, which is why the space is required. */
const JOINER = /(\s+[—–\-/•|+]\s+)/;

/**
 * The name to show for a stored option or type name.
 *
 * `translate` returns the shopper-language text for a key. Anything not fully
 * known comes back unchanged.
 */
export function displayOptionName(
  name: string | null | undefined,
  translate: (key: OptionNameKey) => string,
): string {
  if (!name) return name ?? "";
  const whole = optionNameKey(name);
  if (whole) return translate(whole);

  const pieces = name.split(JOINER);
  if (pieces.length < 3) return name;
  const out: string[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    if (i % 2 === 1) {
      out.push(piece);
      continue;
    }
    const key = optionNameKey(piece);
    if (!key) return name;
    out.push(translate(key));
  }
  return out.join("");
}
