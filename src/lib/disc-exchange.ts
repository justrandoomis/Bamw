import { isUnderMaintenance } from "./maintenance";
import { isOfflineAccountSelection } from "./offlineAccount";
import { isProductPurchasable } from "./purchasable";
import { groupRulesByCategory, orderedCategories, type TradeRule } from "./trade-calc";
import { parseSelections } from "./tradeConditionView";
import type { DiscTradeData } from "./content";
import type { Product } from "./types";

export function tradePausedFor(config: Pick<DiscTradeData, "enabled" | "accepting_requests">) {
  // The old enabled flag predates maintenance and was true even while paused.
  return (
    config.enabled === false ||
    (config.accepting_requests === undefined
      ? isUnderMaintenance("discTrade")
      : config.accepting_requests !== true)
  );
}

export function tradePhotoLimit(value: number) {
  return Math.max(1, Math.min(10, Math.floor(Number(value) || 5)));
}

export function conditionCategories(rules: TradeRule[], selections: Record<string, string>) {
  return orderedCategories(rules).filter(
    (key) =>
      key !== "payout_method" && !(key === "box_condition" && selections.box_presence === "no_box"),
  );
}

/** Discard obsolete answers and all client-supplied payout metadata. */
export function conditionAnswers(rules: TradeRule[], selections: Record<string, string>) {
  const grouped = groupRulesByCategory(rules);
  const answers: Record<string, string> = {};
  for (const category of conditionCategories(rules, selections)) {
    const key = selections[category];
    if (!key || !grouped[category]?.some((rule) => rule.key === key)) return null;
    answers[category] = key;
  }
  return answers;
}

export type ExchangeGame = { id: string; title: string };

/** A trade is a request, never an inventory reservation. Staff confirm availability. */
export function offlineExchangeGame(product?: Product): ExchangeGame | null {
  if (!product?.id || !product.title || !isProductPurchasable(product)) return null;
  if (!["game", "account", "offline_account", ""].includes(product.kind ?? "")) return null;
  if (!product.isInfiniteStock && product.stock != null && Number(product.stock) <= 0) return null;
  const eligible = [product.options, product.types].some(
    (entries) =>
      Array.isArray(entries) &&
      entries.some(
        (entry) =>
          entry &&
          entry.active !== false &&
          entry.isActive !== false &&
          entry.hidden !== true &&
          (entry.stock == null || Number(entry.stock) > 0 || entry.isInfiniteStock) &&
          isOfflineAccountSelection({
            optionId: entry.optionId || entry.id,
            optionName: entry.name,
            typeId: entry.id,
            kind: product.kind,
          }),
      ),
  );
  return eligible || product.kind === "offline_account"
    ? { id: String(product.id), title: product.title }
    : null;
}

/** Snapshotted by the server so a title change never rewrites an accepted offer. */
export function exchangeGameOf(raw: unknown): ExchangeGame | null {
  const selections = parseSelections(raw);
  const id = selections.offline_game_id;
  const title = selections.offline_game_title;
  return selections.payout_method === "offline_game" && id && title ? { id, title } : null;
}

/** Legacy admin notes and history actors are private. Only explicitly public replies travel. */
export function tradeReply(raw: unknown): string {
  try {
    const entries = JSON.parse(String(raw));
    if (!Array.isArray(entries)) return "";
    const latest = entries.reverse().find((entry) => typeof entry?.publicReply === "string");
    return latest?.publicReply ?? "";
  } catch {
    return "";
  }
}
