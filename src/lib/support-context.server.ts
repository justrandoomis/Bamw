import { readDeliveryRows, readOpenIssues } from "./purchases.server";
/**
 * Support data-access layer (allow-list).
 *
 * This is the ONLY place that reads storage for the support engine. It projects
 * a deliberately narrow shape: nothing about cost, profit, purchase price,
 * suppliers, API keys, admin accounts or other users can leave this file,
 * because those fields are never copied into the returned object.
 */

import { getStore, listOrdersByUser, getRecentMessages, findUserById } from "./db.server";
import { emptyMemory } from "./support/types";
import type { SupportContext, SupportMemory } from "./support/types";
import { articlesFromAdmin, articlesFromGuides, BUILTIN_ARTICLES } from "./support/kb";
import type { Product, Thread, User } from "./types";
import { isVisibleToPublic } from "./purchasable";
import { availableMethods } from "../components/wallet/methods";
import { readDeliveryBase, readDeliveryExceptions } from "./delivery-fee";
import { resolvePolicy } from "./sitePolicy";
import { mergeContent, type PolicyData } from "./content";
import { tradePausedFor } from "./disc-exchange";

import { toSafeProduct, toSafeOrder, toSafeBundle } from "./support/facts";
import { applyDealToProduct, readDealsConfig } from "./deals";

type History = Awaited<ReturnType<typeof getRecentMessages>>;

/** Rebuild the conversation memory from the messages already in the thread. */
export async function memoryFromThread(threadId: string): Promise<SupportMemory> {
  // The memory is rebuilt from the latest assistant turns; 60 rows keep a long chat bounded.
  return memoryFromMessages(await getRecentMessages(threadId, 60));
}

function memoryFromMessages(messages: History): SupportMemory {
  const memory = emptyMemory();
  for (const message of messages) {
    if (message.senderRole !== "assistant") continue;
    const meta = message.body["support"] as
      | { articleId?: string; asked?: string; failedAttempts?: number; memory?: SupportMemory }
      | undefined;
    if (meta?.memory) {
      memory.offeredArticles = meta.memory.offeredArticles ?? memory.offeredArticles;
      memory.askedQuestions = meta.memory.askedQuestions ?? memory.askedQuestions;
      memory.failedAttempts = meta.memory.failedAttempts ?? memory.failedAttempts;
      if (meta.memory.focusOrderCode) memory.focusOrderCode = meta.memory.focusOrderCode;
      if (meta.memory.focusProductId) memory.focusProductId = meta.memory.focusProductId;
      memory.lastIntent = meta.memory.lastIntent;
      memory.lastErrorCode = meta.memory.lastErrorCode;
      memory.unknownStreak = meta.memory.unknownStreak ?? 0;
    }
  }
  return memory;
}

/**
 * Build the sanitised support context for one user + one thread.
 * `viewHistory` and `pageContext` come from the client and are helper signals
 * only — the engine never uses them as the sole source for identifying a game.
 */

/**
 * The member's own wallet, reduced to what support may discuss.
 *
 * Read failures are swallowed deliberately: the assistant should degrade to its
 * generic answer rather than fail the whole conversation because one query
 * misbehaved.
 */
async function safeWallet(
  userId: string,
  profile: { walletBalance?: number; bananaBalance?: number },
) {
  try {
    const { d1All } = await import("./d1.server");
    const pending = await d1All<{ amount: number; method: string; created_at: string }>(
      `SELECT amount, method, created_at FROM recharge_requests
       WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 5`,
      userId,
    );
    const recent = await d1All<{ kind: string; amount: number; created_at: string }>(
      `SELECT kind, amount, created_at FROM wallet_transactions
       WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`,
      userId,
    );
    return {
      balance: Number(profile.walletBalance ?? 0),
      currency: "IQD",
      bananaBalance: Number(profile.bananaBalance ?? 0),
      pendingTopUps: pending.map((row) => ({
        amount: Number(row.amount ?? 0),
        method: String(row.method ?? ""),
        createdAt: String(row.created_at ?? ""),
      })),
      // Deliberately no description: an admin adjustment note is staff-facing.
      recentTransactions: recent.map((row) => ({
        kind: String(row.kind ?? ""),
        amount: Number(row.amount ?? 0),
        createdAt: String(row.created_at ?? ""),
      })),
    };
  } catch {
    return undefined;
  }
}

/** The member's own trade-ins, with staff notes and internal valuations stripped. */
async function safeTrades(userId: string) {
  try {
    const { d1All } = await import("./d1.server");
    const rows = await d1All<{
      id: string;
      game_name: string;
      status: string;
      store_offer_total_iqd: number | null;
      final_iqd: number | null;
      created_at: string;
    }>(
      `SELECT id, game_name, status, store_offer_total_iqd, final_iqd, created_at
       FROM disc_trades WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`,
      userId,
    );
    return rows.map((row) => {
      const offer = row.store_offer_total_iqd ?? row.final_iqd;
      return {
        id: String(row.id),
        gameName: String(row.game_name ?? ""),
        status: String(row.status ?? ""),
        ...(offer ? { offerIqd: Number(offer) } : {}),
        createdAt: String(row.created_at ?? ""),
      };
    });
  } catch {
    return undefined;
  }
}

/**
 * The shop's policy as the assistant may quote it: the published clauses
 * (shipped + the admin's edits, as /policy shows them) and any older
 * `settings.policies` entries. Admin notes never leave `resolvePolicy`'s
 * public fields used here.
 */
function supportPolicies(
  settings: Record<string, unknown>,
  stored: PolicyData | undefined,
): NonNullable<SupportContext["policies"]> {
  const legacy = Array.isArray(settings["policies"])
    ? (settings["policies"] as { title?: unknown; body?: unknown }[])
        .filter((row) => typeof row?.title === "string" && typeof row?.body === "string")
        .map((row) => ({ title: String(row.title), body: String(row.body) }))
    : [];
  let sections: NonNullable<SupportContext["policies"]> = [];
  try {
    sections = resolvePolicy(stored).sections.map((section) => ({
      key: section.id,
      title: section.title_ar,
      body: section.body_ar,
      ...(section.summary_ar ? { summary: section.summary_ar } : {}),
      ...(section.anchor ? { anchor: section.anchor } : {}),
    }));
  } catch {
    sections = [];
  }
  return [...sections, ...legacy];
}

/** Delivery fees from the settings the checkout reads (base + per-city list). */
function supportDelivery(settings: Record<string, unknown>): SupportContext["delivery"] {
  const cities = readDeliveryExceptions(settings)
    .map((row) => ({ city: String(row?.city ?? "").trim(), price: Number(row?.price) }))
    .filter((row) => row.city && Number.isFinite(row.price) && row.price >= 0);
  return { base: readDeliveryBase(settings), cities };
}

export async function buildSupportContext(input: {
  user: User;
  thread: Thread;
  history?: History;
  lang?: SupportContext["lang"];
  pageContext?: {
    path?: string;
    productId?: string;
    productTitle?: string;
    lang?: SupportContext["lang"];
  };
  viewHistory?: { productId: string; title: string }[];
}): Promise<SupportContext> {
  const { user, thread } = input;
  const [store, orders, member, history, trades] = await Promise.all([
    getStore(),
    listOrdersByUser(user.id),
    findUserById(user.id),
    input.history ?? getRecentMessages(thread.id, 60),
    safeTrades(user.id),
  ]);
  const settings = (store.settings ?? {}) as Record<string, unknown>;
  const profile = member ?? user;
  const now = new Date();
  const deals = readDealsConfig(settings);

  const activeOrder = thread.orderId
    ? orders.find((order) => order.id === thread.orderId)
    : undefined;

  const articles = [
    ...BUILTIN_ARTICLES,
    ...articlesFromAdmin(settings["kbArticles"] as Parameters<typeof articlesFromAdmin>[0]),
    ...articlesFromGuides(
      settings["guides"] as { title?: string; body?: string; imageUrl?: string }[],
    ),
  ];

  const clientLang = input.lang || input.pageContext?.lang;
  const ids = orders.map((order) => order.id);
  const [wallet, rows, issues] = await Promise.all([
    safeWallet(user.id, profile),
    readDeliveryRows(ids),
    readOpenIssues(ids),
  ]);
  const projected = orders.map((order) =>
    toSafeOrder(order, rows.get(order.id), issues.get(order.id)),
  );

  return {
    lang: clientLang ?? (profile.settings?.language as SupportContext["lang"]) ?? "ar",
    ...(profile.name ? { userName: profile.name } : {}),
    ...(activeOrder ? { activeOrder: projected.find((order) => order.id === activeOrder.id) } : {}),
    orders: projected,
    // Exactly what the storefront shows: hidden, draft and deleted products
    // never reach the assistant or the AI model.
    products: (store.products ?? [])
      .filter(isVisibleToPublic)
      .map((product) =>
        toSafeProduct(
          applyDealToProduct(
            product as unknown as Record<string, unknown>,
            deals,
            now.getTime(),
          ) as unknown as Product,
          now,
        ),
      ),
    bundles: (store.bundles ?? []).filter((b) => b && b.isActive !== false).map(toSafeBundle),
    now: now.toISOString(),
    articles,
    discTradePaused: tradePausedFor(mergeContent(store.content).discTrade),
    policies: supportPolicies(settings, store.content?.policy),
    topUpMethods: availableMethods(settings).map((method) => method.key),
    delivery: supportDelivery(settings),
    ...(wallet ? { wallet } : {}),
    ...(trades?.length ? { trades } : {}),
    memory: memoryFromMessages(history),
    ...(input.pageContext ? { pageContext: input.pageContext } : {}),
    ...(input.viewHistory?.length ? { viewHistory: input.viewHistory.slice(0, 10) } : {}),
  };
}
