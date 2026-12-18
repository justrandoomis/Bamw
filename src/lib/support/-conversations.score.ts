/**
 * Plays the fixture conversations against an answerer and scores it.
 *
 * Two scores per turn. **Facts**: what the turn expects is in the answer, and
 * nothing it forbids. **Manners**: the rules every answer follows whatever was
 * asked: the customer's language, no raw status word, no price the shop does
 * not charge, no promise of speed, no greeting in the middle of a chat, no
 * answer sent twice, and chips that add something.
 */
import {
  CONVERSATIONS,
  PRODUCTS,
  type Conversation,
  type Expect,
} from "./-conversations.fixture";
import type { SupportMemory, SupportReply } from "./types";

export interface Turn {
  role: "user" | "assistant";
  text: string;
}

export interface Answerer {
  answer(
    input: { say?: string; picture?: string; pictures: number },
    conversation: Conversation,
    memory: SupportMemory | undefined,
    recent: Turn[],
  ): SupportReply | Promise<SupportReply>;
}

export interface TurnResult {
  say: string;
  reply: SupportReply;
  facts: string[];
  manners: string[];
}
export interface ConversationResult {
  name: string;
  group: string;
  turns: TurnResult[];
  facts: boolean;
  manners: boolean;
}

const digits = (text: string) =>
  text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));

/** Every amount the shop really charges or holds in these conversations. */
function realAmounts(conversation: Conversation): Set<number> {
  const amounts = new Set<number>([5000, 8000, 7000, 21000, 12000, 899000]);
  for (const product of PRODUCTS as unknown as Record<string, unknown>[]) {
    if (product["isHidden"]) continue;
    amounts.add(Number(product["price"]));
    for (const option of (product["options"] as { price: number }[] | undefined) ?? [])
      amounts.add(option.price);
  }
  for (const amount of conversation.pendingTopUps ?? []) amounts.add(amount);
  return amounts;
}

const SORANI = /[\u06ce\u06d5\u06c6\u06b5\u0695\u06a9\u06af\u06cc\u067e\u0686]/;

function language(say: string, conversation: Conversation): "ar" | "en" | "ku" {
  if (SORANI.test(say)) return "ku";
  if (/[\u0600-\u06ff]/.test(say)) return "ar";
  // Arabizi is Arabic in Latin letters: answered in Arabic.
  if (conversation.group === "arabizi") return "ar";
  if (/[a-z]{3}/i.test(say)) return "en";
  return conversation.lang === "en" || conversation.lang === "ku" ? conversation.lang : "ar";
}

function manners(
  say: string,
  reply: SupportReply,
  conversation: Conversation,
  earlier: Turn[],
  earlierChips: string[],
): string[] {
  const out: string[] = [];
  const text = digits(reply.text);
  const want = language(say, conversation);
  const arabic = (text.match(/[\u0600-\u06ff]/g) ?? []).length;
  const latin = (text.match(/[a-z]/gi) ?? []).length;
  if (want === "en" && arabic > latin * 0.2) out.push("answered an English message in Arabic");
  if (want !== "en" && arabic === 0) out.push("answered without a word of the customer's script");
  if (want === "ku" && !/[\u06ce\u06d5\u06c6\u06b5\u0695]/.test(text))
    out.push("answered a Sorani message in another language");
  if (want === "ar" && /[\u06ce\u06d5\u06c6\u06b5\u0695]/.test(text))
    out.push("answered Arabic in Sorani");

  if (/awaiting_customer|delivery_issue|\bunpaid\b.*[\u0600-\u06ff]/.test(text))
    out.push("a raw status word");
  if (/فور[يا]|فوراً|خلال دقائق|لحظة بلحظة|instant|immediately/i.test(text))
    out.push("promises speed nobody measured");

  const amounts = realAmounts(conversation);
  for (const match of text.matchAll(/(\d[\d,٬]{3,})\s*(?:د\.ع|دينار|IQD)/g)) {
    const value = Number(match[1]!.replace(/[,٬]/g, ""));
    if (!amounts.has(value)) out.push(`an amount the shop does not have: ${value}`);
  }

  const greets = /سلام|هلو|هلا|مرحبا|سڵاو|hello|\bhi\b/i.test(say);
  if (earlier.length && !greets && /^(أهلاً|اهلا|مرحبا|هلا|Hello|Welcome)/i.test(text))
    out.push("greets again in the middle of the conversation");
  if (earlier.some((turn) => turn.role === "assistant" && turn.text === reply.text))
    out.push("the same answer twice");

  const chips = reply.suggestions;
  if (chips.length > 4) out.push("more than four chips");
  if (!reply.escalate && chips.length < 2) out.push("fewer than two chips");
  if (new Set(chips).size !== chips.length) out.push("the same chip twice");
  const bare = (value: string) => value.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (say && chips.some((chip) => bare(chip) === bare(say)))
    out.push("a chip repeats the question just asked");
  if (earlierChips.length && chips.length > 1 && chips.join("|") === earlierChips.join("|"))
    out.push("the same chips as last time");
  return out;
}

function facts(expect: Expect, reply: SupportReply): string[] {
  const out: string[] = [];
  const text = digits(reply.text);
  // A fact on the card under the bubble is read with the bubble.
  const seen = `${text}\n${reply.cards
    .map((card) => ("name" in card ? `${card.name} ${card.text}` : card.text))
    .join("\n")}`;
  for (const pattern of expect.has ?? []) if (!pattern.test(digits(seen))) out.push(`missing ${pattern}`);
  for (const pattern of expect.not ?? []) if (pattern.test(digits(seen))) out.push(`must not say ${pattern}`);
  if (expect.person !== undefined && reply.escalate !== expect.person)
    out.push(expect.person ? "no person was fetched" : "a person was fetched for nothing");
  const cards = reply.cards.flatMap((card) => (card.kind === "product" ? [card.id] : []));
  for (const id of expect.cards ?? []) if (!cards.includes(id)) out.push(`no card for ${id}`);
  return out;
}

export async function play(answerer: Answerer): Promise<ConversationResult[]> {
  const results: ConversationResult[] = [];
  for (const conversation of CONVERSATIONS) {
    let memory: SupportMemory | undefined;
    const recent: Turn[] = [];
    let chips: string[] = [];
    let pictures = 0;
    const turns: TurnResult[] = [];
    for (const turn of conversation.turns) {
      const say = "say" in turn ? turn.say : turn.picture;
      if ("picture" in turn) pictures += 1;
      const reply = await answerer.answer(
        "say" in turn ? { say: turn.say, pictures } : { picture: turn.picture, pictures },
        conversation,
        memory,
        [...recent],
      );
      turns.push({
        say,
        reply,
        facts: facts(turn, reply),
        manners: manners(say, reply, conversation, recent, chips),
      });
      memory = reply.memory;
      chips = reply.suggestions;
      if (say) recent.push({ role: "user", text: say });
      recent.push({ role: "assistant", text: reply.text });
    }
    results.push({
      name: conversation.name,
      group: conversation.group,
      turns,
      facts: turns.every((turn) => turn.facts.length === 0),
      manners: turns.every((turn) => turn.manners.length === 0),
    });
  }
  return results;
}

export function scoreTable(results: ConversationResult[]) {
  const groups = [...new Set(results.map((row) => row.group))];
  const line = (rows: ConversationResult[]) => ({
    of: rows.length,
    facts: rows.filter((row) => row.facts).length,
    manners: rows.filter((row) => row.manners).length,
    both: rows.filter((row) => row.facts && row.manners).length,
  });
  return {
    total: line(results),
    groups: Object.fromEntries(
      groups.map((group) => [group, line(results.filter((row) => row.group === group))]),
    ),
  };
}
