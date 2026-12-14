/** What the admin's search across every chat sends and gets back. Client-safe. */

export type ChatSearchKind = "all" | "credentials" | "text" | "media" | "delivery";

export const CHAT_SEARCH_KINDS: readonly ChatSearchKind[] = [
  "all",
  "credentials",
  "text",
  "media",
  "delivery",
];

export interface ChatSearchRequest {
  q: string;
  kind?: ChatSearchKind;
  /** `YYYY-MM-DD`, Baghdad days, inclusive. */
  from?: string;
  to?: string;
  /** A member's user id: only their conversations and orders. */
  member?: string;
  /** An order id: only that order's conversation and deliveries. */
  order?: string;
  cursor?: string;
  limit?: number;
}

/** A piece of text with the matched parts marked: [start, end) offsets. */
export interface ChatSearchSnippet {
  text: string;
  marks: Array<[number, number]>;
}

export interface ChatSearchMember {
  id: string;
  name: string;
  phone?: string;
}

export interface ChatSearchOrderRef {
  id: string;
  code: string;
}

interface HitBase {
  /** Unique across the list (`m:<messageId>` / `d:<deliveryId>`). */
  key: string;
  threadId: string | null;
  createdAt: string;
  member: ChatSearchMember | null;
  order: ChatSearchOrderRef | null;
  snippet: ChatSearchSnippet;
  /** Which part matched: `text`, `email`, `code`, `title`, `account`, `game` … */
  field: string;
  /** The matched account/code itself, for the copy button — credentials only. */
  copy?: string;
}

export interface ChatSearchMessageHit extends HitBase {
  type: "message";
  messageId: string;
  kind: string;
  senderRole: string;
  senderName?: string;
}

export interface ChatSearchDeliveryHit extends HitBase {
  type: "delivery";
  deliveryId: string;
  game: string;
  account: string;
  status: string;
  slot: number | null;
  archived: boolean;
}

export type ChatSearchHit = ChatSearchMessageHit | ChatSearchDeliveryHit;

/** A conversation found by its member's name, phone or email, or its order code. */
export interface ChatSearchThreadHit {
  threadId: string;
  member: ChatSearchMember | null;
  order: ChatSearchOrderRef | null;
  subject: string;
  status: string;
  lastMessageAt: string;
  /** What it matched on. */
  via: "name" | "phone" | "email" | "order";
}

export interface ChatSearchResponse {
  results: ChatSearchHit[];
  /** First page only. */
  threads: ChatSearchThreadHit[];
  nextCursor: string | null;
  /** `index`: the full-text index; `scan`: a bounded read of the newest rows. */
  mode: "index" | "scan";
  /** True when only part of the history was searched (the scan, or a short word). */
  partial: boolean;
  /** Why the scan answered: the index is not there yet, or every word is under three letters. */
  scanReason?: "no_index" | "short_word";
  /** Rows read by the scan for this page, when `mode` is `scan`. */
  scanned?: number;
}
