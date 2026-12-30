/**
 * Shared types for the order-centric support engine.
 *
 * The engine is pure: it receives an already-sanitised context (built on the
 * server by `support-context.server.ts`) and returns a reply. It never reads
 * the database, never calls an external API and never sees admin-only data.
 */

import type { ProductKind } from "../types";

export type SupportLang = "ar" | "en" | "ku" | "tr";

export type Confidence = "high" | "medium" | "low";

export type SupportIntent =
  | "greeting"
  | "order_status"
  | "order_where"
  | "payment_how"
  | "payment_receipt"
  | "delivery_address"
  | "delivery_info"
  | "account_credentials"
  | "site_login"
  | "account_login_problem"
  | "game_not_opening"
  | "primary_device"
  | "verification_code"
  | "refund_cancel"
  | "price_question"
  | "product_search"
  | "banana_wallet"
  | "warranty"
  | "tried_already"
  | "human_agent"
  | "thanks"
  /** «تمام», «اوكي»: nothing is asked */
  | "acknowledge"
  /** offline and online accounts: what each one is */
  | "account_types"
  /** does this game run on that console */
  | "compatibility"
  /** «شنو تنصحني», «اريد لعبة سباق» */
  | "recommend"
  | "bundles"
  /** are the games original */
  | "original"
  | "working_hours"
  /** how long a hand-over takes, and what happens when it is late */
  | "delivery_time"
  /** delete the user, change the password of a delivered account */
  | "account_rules"
  /** paid into the wallet and the balance did not move */
  | "topup_missing"
  | "wallet_withdraw"
  /** taken twice, taken wrongly */
  | "charged_wrong"
  /** a game that is not out yet */
  | "preorder"
  | "unknown";

/** A single game/product the user actually owns through an order. */
export interface SafeOrderItem {
  id: string;
  productId: string;
  title: string;
  /*
    The same union as the catalogue's, by reference rather than by hand. This
    was a copy of `ProductKind` and the copy went stale the moment a new kind
    was named — a type error in a file that only passes the value through.
  */
  kind: ProductKind;
  quantity: number;
  /** delivered account email — only present once it was sent to this user */
  deliveryEmail?: string;
  credsSentAt?: string;
  shippedAt?: string;
  deliveredAt?: string;
  completedAt?: string;
  /** what was bought: «حساب أوفلاين» */
  option?: string;
  /** the member's sign-in screenshot arrived */
  proofAt?: string;
  /** the verification code went out */
  codeSentAt?: string;
  /** where this line stands, from the delivery records when the order has them */
  delivery?: "cancelled" | "waiting" | "partial" | "delivered" | "shipping" | "problem";
  deliveredCount?: number;
  expectedCount?: number;
}

/** Order data allowed inside a support answer (no cost, no supplier, no profit). */
export interface SafeOrder {
  id: string;
  code: string;
  status: string;
  paymentStatus: string;
  total: number;
  currency: string;
  needsAddress: boolean;
  hasAddress: boolean;
  addressSummary?: string;
  items: SafeOrderItem[];
  threadId?: string;
  /** paid at the door, so "unpaid" is not a problem to solve */
  cashOnDelivery?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** One way to buy a product, and what it costs. */
export interface SafeProductOption {
  tier: "offline" | "online" | "other";
  /** the edition with the add-ons */
  extras?: boolean;
  /** the shop's own name for it, only when the tier says too little */
  name?: string;
  price: number;
}

/** Catalogue data allowed inside a support answer (public fields only). */
export interface SafeProduct {
  id: string;
  title: string;
  titleEn?: string;
  /** what the product's card shows: the cheapest way to buy it */
  price: number;
  /** every priced way to buy it, as checkout charges it */
  options?: SafeProductOption[];
  /** "coming" is announced and not out: it cannot be bought yet */
  availability?: "available" | "sold_out" | "coming";
  /** YYYY-MM-DD, only for a product that is not out yet */
  releaseDate?: string;
  /** "Switch", "Switch 2" or "Switch · Switch 2" */
  platform?: string;
  /** what sells, for ordering suggestions; never said */
  rank?: number;
  kind: ProductKind;
  genre?: string;
  publisher?: string;
  size?: string;
  players?: string;
  image?: string;
  tags?: string[];
}

/** Knowledge-base article (built-in list + admin managed guides). */
export interface KbArticle {
  id: string;
  title: string;
  /** words/phrases that point at this article (any language/dialect) */
  match: string[];
  /** clarifying question asked when the article is a weak match */
  ask?: string;
  steps: string[];
  /** device/error codes that map to this article */
  errorCodes?: string[];
  imageUrl?: string;
  /** escalate straight away instead of answering */
  escalate?: boolean;
}

/** What the engine remembers from the current conversation. */
export interface SupportMemory {
  /** kb article ids already offered in this thread */
  offeredArticles: string[];
  /** questions already asked, to avoid repeating them */
  askedQuestions: string[];
  /** last product/game the conversation focused on */
  focusProductId?: string;
  /** last order the conversation focused on */
  focusOrderCode?: string;
  /** the user said the previous solution did not work */
  failedAttempts: number;
  /** last device error code seen in this thread (typed or from a screenshot) */
  lastErrorCode?: string;
  /** replies in a row the engine could not place; the second one hands over */
  unknownStreak?: number;
  /** what the last answer was about, for «والاونلاين؟» and «شكد؟» */
  lastIntent?: SupportIntent;
  /** the chips offered last time, so the next set is not the same one */
  lastChips?: string[];
  /** the same answer was about to go out again; the next time a person takes it */
  repeats?: number;
}

/**
 * The member's own wallet, as far as support is allowed to discuss it.
 *
 * Balances and their own pending top-ups only — never another member's data,
 * never an admin adjustment note, never a payment proof URL.
 */
export interface SafeWallet {
  balance: number;
  currency: string;
  bananaBalance: number;
  /** Top-up requests this member filed that staff have not settled yet. */
  pendingTopUps: { amount: number; method: string; createdAt: string }[];
  recentTransactions: { kind: string; amount: number; createdAt: string }[];
}

/** A trade-in this member submitted, with the staff notes stripped. */
export interface SafeTrade {
  id: string;
  gameName: string;
  status: string;
  offerIqd?: number;
  createdAt: string;
}

export interface SupportContext {
  lang: SupportLang;
  userName?: string;
  currencySymbol?: string;
  /** the order this thread belongs to (order chat) */
  activeOrder?: SafeOrder;
  orders: SafeOrder[];
  products: SafeProduct[];
  /** built-in + admin managed troubleshooting articles */
  articles: KbArticle[];
  /**
   * The shop's policy clauses. `key` is the clause id when it came from the
   * published policy (e.g. `policy_no_refund`), `summary` its one-line form.
   */
  policies?: { title: string; body: string; key?: string; summary?: string; anchor?: string }[];
  /** wallet top-up method keys the shop takes right now, in the owner's order */
  topUpMethods?: string[];
  /** delivery fees from the shop settings (physical items only) */
  delivery?: { base: number; cities: { city: string; price: number }[] };
  /** the member's own wallet — absent when it could not be read */
  wallet?: SafeWallet;
  /** Store-wide availability of new disc exchanges. */
  discTradePaused?: boolean;
  /** the member's own trade-ins */
  trades?: SafeTrade[];
  memory: SupportMemory;
  /** the current instant, ISO; the device clock when absent */
  now?: string;
  /** bundles on sale, with every way to buy each */
  bundles?: SafeProduct[];
  /** whether the team is on, and its hours as the admin wrote them */
  team?: { available: boolean; hours?: string };
  /** the last messages of this conversation, oldest first, secrets removed */
  recent?: { role: "user" | "assistant"; text: string }[];
  /** page the user is on right now, sent by the client */
  pageContext?: { path?: string; productId?: string; productTitle?: string };
  /** recently viewed products (localStorage, client supplied — helper only) */
  viewHistory?: { productId: string; title: string }[];
}

export type SupportCard =
  | { kind: "product"; id: string; name: string; text: string; image?: string }
  | { kind: "order"; code: string; text: string }
  | { kind: "image"; url: string; text: string };

/** Admin-only decision trace. Never rendered to the user. */
export interface SupportTrace {
  intent: SupportIntent;
  candidates: SupportIntent[];
  confidence: Confidence;
  articleId?: string;
  orderCode?: string;
  productId?: string;
  errorCode?: string;
  reason: string;
}

export interface SupportReply {
  text: string;
  cards: SupportCard[];
  suggestions: string[];
  /** hand over to a human */
  escalate: boolean;
  /** memory to persist on the thread for the next turn */
  memory: SupportMemory;
  trace: SupportTrace;
}

export const emptyMemory = (): SupportMemory => ({
  offeredArticles: [],
  askedQuestions: [],
  failedAttempts: 0,
});
