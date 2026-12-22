import { assignAccounts } from "./account-match";
/**
 * Extraction and matching of account credentials from supplier lines.
 *
 * Staff receive accounts as a line per account with Chinese labels and noise around them:
 *   ttxx7834 密码 a8dqq9sr 运动switch
 *   游戏 FC26 账号 e8yuh8S9@xiaohu666.com 密码 qw83150220
 *   pptt2207 密码 tk58j6vk 塞尔达传说 买三送一
 *   rrtt8896 密码 45g54pby 朋友收集 梦想生活
 *   bbmm5477 密码 sr2af42m 星球大战 亡命之徒 黄金版
 *
 * Only three things matter: the login (username/email), the password, and the game identifier.
 * Everything else (promotional packaging, Chinese annotations) is stripped and never sent to customers.
 *
 * No AI is used: deterministic parsing and alias-based fuzzy matching.
 */

export interface ParsedAccountLine {
  /** Login: an email or a platform username */
  username: string;
  /** Password */
  password: string;
  /** Cleaned game hint without promotional noise */
  label?: string;
  /** Raw input line */
  raw: string;
}

/** Labels that introduce a value in supplier lines */
const ACCOUNT_MARKERS = [
  "账号",
  "帐号",
  "账户",
  "用户名",
  "account",
  "user",
  "username",
  "id",
  "email",
  "mail",
  "login",
];

const PASSWORD_MARKERS = ["密码", "密碼", "password", "pass", "pwd"];
const GAME_MARKERS = ["游戏", "遊戲", "game", "title", "name"];

/** Chinese / CJK characters pattern */
const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;

/** Supplier marketing noise words to strip completely */
const SUPPLIER_NOISE_TERMS = [
  "买三送一",
  "买二送一",
  "买一送一",
  "买四送一",
  "买5送1",
  "买3送1",
  "国行",
  "港版",
  "日版",
  "美版",
  "欧版",
  "韩版",
  "全区中文",
  "中文版",
  "中文",
  "普通版",
  "标准版",
  "豪华版",
  "终极版",
  "数字版",
  "黄金版",
  "典藏版",
  "季票",
  "本体",
  "独享",
  "共享",
  "主账号",
  "认证版",
  "非认证",
  "一手",
  "二手",
  "包售后",
  "带邮箱",
  "不可改密",
  "可改密",
  "会员",
  "plus",
  "pass",
  "dlc",
];

function isCjk(token: string): boolean {
  return CJK.test(token);
}

function isMarker(token: string, markers: string[]): boolean {
  const lowered = token.toLowerCase().replace(/[:：=]+$/, "");
  return markers.some((marker) => lowered === marker.toLowerCase());
}

/** Check if token looks like a credential (no Chinese, valid chars) */
export function looksLikeCredential(token: string): boolean {
  if (!token || token.length < 3 || token.length > 190) return false;
  if (isCjk(token)) return false;
  // Exclude bare noise tags like 'switch' or 'ps5' if they stand alone without symbols/digits
  const low = token.toLowerCase();
  if (["switch", "ps4", "ps5", "xbox", "steam"].includes(low)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9._%+@-]*$/.test(token);
}

/** Split a line into tokens, treating separators as boundaries */
function tokenize(line: string): string[] {
  return line
    .replace(/[|,،;؛\t/]+/g, " ")
    .replace(/([:：=])/g, " $1 ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .filter((token) => !/^[:：=]$/.test(token));
}

/** Clean Chinese promotional and edition noise from game label */
export function cleanGameHint(rawHint: string): string {
  let cleaned = rawHint;
  for (const term of SUPPLIER_NOISE_TERMS) {
    const re = new RegExp(term, "gi");
    cleaned = cleaned.replace(re, " ");
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

/**
 * Parse one supplier line into credentials and game hint.
 */
export function parseAccountLine(line: string): ParsedAccountLine | null {
  const raw = line.trim();
  if (!raw || raw.startsWith("#")) return null;

  const tokens = tokenize(raw);
  if (tokens.length === 0) return null;

  let username = "";
  let password = "";
  const labelParts: string[] = [];
  let sawPasswordMarker = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    const next = tokens[i + 1];

    if (isMarker(token, PASSWORD_MARKERS)) {
      sawPasswordMarker = true;
      if (next && looksLikeCredential(next) && !password) {
        password = next;
        i += 1;
      }
      continue;
    }

    if (isMarker(token, ACCOUNT_MARKERS)) {
      if (next && looksLikeCredential(next) && !username) {
        username = next;
        i += 1;
      }
      continue;
    }

    if (isMarker(token, GAME_MARKERS)) {
      if (next && !isMarker(next, PASSWORD_MARKERS) && !isMarker(next, ACCOUNT_MARKERS)) {
        labelParts.push(next);
        i += 1;
      }
      continue;
    }

    if (looksLikeCredential(token)) {
      // Before password marker, an unlabelled credential is username; after, it's password
      if (!sawPasswordMarker && !username) {
        username = token;
      } else if (sawPasswordMarker && !password) {
        password = token;
      } else {
        labelParts.push(token);
      }
      continue;
    }

    labelParts.push(token);
  }

  // Handle plain 'login pass' or 'login:pass' without markers
  if (username && !password && !sawPasswordMarker) {
    const candidate = labelParts.find((part) => looksLikeCredential(part));
    if (candidate) {
      password = candidate;
      labelParts.splice(labelParts.indexOf(candidate), 1);
    }
  }

  if (!username || !password) return null;

  const rawLabel = labelParts.join(" ").trim();
  const label = cleanGameHint(rawLabel);

  return {
    username,
    password,
    ...(label ? { label } : {}),
    raw,
  };
}

export interface ParsedAccountPaste {
  accounts: ParsedAccountLine[];
  /** Lines that carried something but no usable pair */
  skipped: { line: number; raw: string }[];
  /** Logins that appeared more than once (kept when the supplier lines differ). */
  duplicates: string[];
}

/** Parse a whole multi-line paste — one account per line */
export function parseAccountPaste(input: string): ParsedAccountPaste {
  const accounts: ParsedAccountLine[] = [];
  const skipped: { line: number; raw: string }[] = [];
  const duplicates: string[] = [];
  const seenLogins = new Set<string>();
  const seenLines = new Set<string>();

  input.split(/\r?\n/).forEach((raw, index) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) return;

    const parsed = parseAccountLine(trimmed);
    if (!parsed) {
      skipped.push({ line: index + 1, raw: trimmed });
      return;
    }
    const loginKey = parsed.username.normalize("NFKC").trim().toLowerCase();
    // Passwords are case-sensitive, so the exact-line key must preserve case.
    const lineKey = parsed.raw.trim().replace(/\s+/g, " ");
    if (seenLogins.has(loginKey)) {
      duplicates.push(parsed.username);
    }
    // A repeated username can be valid for two different products. Preserve
    // those independent supplier lines; only an exact repeated line is ignored
    // so it cannot collide with the server's source-fingerprint uniqueness.
    if (seenLines.has(lineKey)) {
      return;
    }
    seenLogins.add(loginKey);
    seenLines.add(lineKey);
    accounts.push(parsed);
  });

  return { accounts, skipped, duplicates };
}

export interface OrderItemMatchTarget {
  supplierName?: string;
  id: string;
  title: string;
  quantity: number;
  kind?: string;
  /**
   * What was actually sold on this line, for the admin who has to read the
   * match. Two lines of the same game — one offline, one online — are
   * indistinguishable by title alone, which is exactly when a wrong mapping
   * gets confirmed.
   */
  selectionLabel?: string;
}

export interface MatchedAccountResult {
  account: ParsedAccountLine;
  matchedItemId?: string;
  matchedItemTitle?: string;
  slotNumber?: number; // 1, 2, ... for items with quantity > 1
  matchStatus: "matched" | "needs_matching";
  confidence: number;
}

/**
 * A match below this threshold is deliberately left for a human.
 *
 * Supplier text is noisy and a false positive leaks one account to the wrong
 * game.  A missed match only asks the admin to choose a chip, which is the safe
 * side of that trade-off.
 */
export const ACCOUNT_GAME_MATCH_MIN_CONFIDENCE = 0.7;

/**
 * Match a game hint against a list of order items using alias clusters and string similarity.
 */
export function matchHintToOrderItems(
  hint: string,
  orderItems: OrderItemMatchTarget[],
): { item: OrderItemMatchTarget | null; confidence: number } {
  const result = assignAccounts([hint], orderItems)[0];
  const item = orderItems.find((i) => i.id === result?.itemId) ?? null;
  return { item, confidence: item ? result!.score : 0 };
}

/**
 * Match a batch of parsed accounts against all items in an order,
 * distributing copies across multiple quantities.
 */
export function matchAccountsToOrder(
  parsedAccounts: ParsedAccountLine[],
  orderItems: OrderItemMatchTarget[],
): MatchedAccountResult[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const account of parsedAccounts) {
    const key = account.username.normalize("NFKC").trim().toLowerCase();
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  const assigned = assignAccounts(
    parsedAccounts.map((a) => a.label || ""),
    orderItems,
  );
  const items = new Map(orderItems.map((i) => [i.id, i]));
  return parsedAccounts.map((account, index) => {
    if (duplicates.has(account.username.normalize("NFKC").trim().toLowerCase()))
      return { account, matchStatus: "needs_matching", confidence: 0 };
    const match = assigned[index]!;
    const item = match.itemId && items.get(match.itemId);
    return item
      ? {
          account,
          matchedItemId: item.id,
          matchedItemTitle: item.title,
          slotNumber: match.slotNumber,
          matchStatus: "matched",
          confidence: match.score,
        }
      : { account, matchStatus: "needs_matching", confidence: 0 };
  });
}
