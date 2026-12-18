/**
 * Store rows → what the assistant may know.
 *
 * Allow-lists, field by field: a cost, a supplier, a profit or an encrypted
 * password is never copied, so no prompt, no template and no mistake further
 * on can say one. Pure, and shared by the server (`support-context.server.ts`)
 * and the guest assistant in the browser (`lib/support.ts`): the two used to
 * carry their own copies, and both knew one price per product.
 *
 * Prices go through the functions the product card and the till use
 * (`listingPrice`, `resolveUnitPrice`), so the assistant cannot quote a
 * number the customer will not be charged.
 */
import { bundleAccountLabel, bundleAccountOptions, resolveBundleUnitPrice } from "../bundles";
import { looksLikeInternalNote } from "../internalMetadata";
import { listingPrice, pricingTypeRows, resolveUnitPrice } from "../productPricing";
import {
  lineDelivery,
  platformLabel,
  type DeliveryRowLite,
  type OpenIssueLite,
} from "../purchases";
import { isAwaitingRelease, releaseDayISO } from "../release";
import { classifyTier } from "../tierPricing";
import type { AccountBundle, Order, Product } from "../types";
import type { SafeOrder, SafeOrderItem, SafeProduct, SafeProductOption } from "./types";

type Row = Record<string, unknown>;

const MAX_OPTIONS = 6;

const rowsOf = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.filter((row): row is Row => Boolean(row) && typeof row === "object")
    : [];

const text = (value: unknown) => String(value ?? "").trim();

/** Ids and names together, as the tier rules read them: «offline_account حساب أوفلاين». */
function optionOf(names: unknown[], price: number): SafeProductOption | undefined {
  if (!(price > 0)) return undefined;
  const { kind } = classifyTier({ id: "", name: names.map(text).filter(Boolean).join(" ") });
  const tier = kind.startsWith("offline")
    ? "offline"
    : kind.startsWith("online")
      ? "online"
      : "other";
  const extras = kind.endsWith("_extras");
  const own = text(names[names.length - 1]);
  return {
    tier,
    ...(extras ? { extras } : {}),
    ...(tier === "other" && own && !looksLikeInternalNote(own) ? { name: own.slice(0, 60) } : {}),
    price,
  };
}

/** Every priced way to buy a product, cheapest first, one row per kind of account. */
function optionsOf(product: Row): SafeProductOption[] {
  const options = rowsOf(product["options"]);
  const types = rowsOf(pricingTypeRows(product));
  const found: SafeProductOption[] = [];
  const add = (names: unknown[], price: number) => {
    const option = optionOf(names, price);
    if (option) found.push(option);
  };

  for (const option of options) {
    const own = types.filter((type) => {
      const of = text(type["optionId"] ?? type["option_id"]);
      return !of || of === "all" || of === text(option["id"]);
    });
    if (!own.length) {
      const { unitPrice } = resolveUnitPrice(product, { optionId: text(option["id"]) });
      add([option["id"], option["name"]], unitPrice);
    }
    for (const type of own) {
      const { unitPrice } = resolveUnitPrice(product, {
        optionId: text(option["id"]),
        typeId: text(type["id"]),
      });
      // «اللعبة الأساسية» under the offline option: the option names the account.
      add([option["id"], option["name"], type["id"], type["name"]], unitPrice);
    }
  }
  if (!options.length) {
    for (const type of types) {
      const { unitPrice } = resolveUnitPrice(product, { typeId: text(type["id"]) });
      add([type["id"], type["name"]], unitPrice);
    }
  }

  const byKind = new Map<string, SafeProductOption>();
  for (const option of found) {
    const key = `${option.tier}:${option.extras ? 1 : 0}:${option.name ?? ""}`;
    const have = byKind.get(key);
    if (!have || option.price < have.price) byKind.set(key, option);
  }
  return [...byKind.values()].sort((a, b) => a.price - b.price).slice(0, MAX_OPTIONS);
}

function availabilityOf(product: Row, now: Date): SafeProduct["availability"] {
  if (isAwaitingRelease(product, now)) return "coming";
  if (product["isInfiniteStock"] === true) return "available";
  // A row with no stock number says nothing about stock, and neither may the assistant.
  if (product["stock"] === undefined || product["stock"] === null || product["stock"] === "")
    return undefined;
  return Number(product["stock"]) > 0 ? "available" : "sold_out";
}

/** The importer writes «switch1»; everything else is named as the purchases page names it. */
const platformOf = (raw: unknown) => {
  const value = text(raw);
  return platformLabel(/^(nintendo\s*)?switch\s*1$/i.test(value) ? "switch" : value);
};

export function toSafeProduct(product: Product, now: Date = new Date()): SafeProduct {
  const row = product as unknown as Row;
  const options = optionsOf(row);
  const availability = availabilityOf(row, now);
  const releaseDate = availability === "coming" ? releaseDayISO(row) : null;
  const platform = platformOf(row["platform"]);
  const rank = Number(row["sales"] ?? row["soldCount"]) || 0;
  return {
    id: String(product.id),
    title: String(product.title ?? product.titleEn ?? ""),
    ...(product.titleEn ? { titleEn: String(product.titleEn) } : {}),
    price: listingPrice(row),
    ...(options.length ? { options } : {}),
    ...(availability ? { availability } : {}),
    ...(releaseDate ? { releaseDate } : {}),
    ...(platform ? { platform } : {}),
    ...(rank ? { rank } : {}),
    kind: (product.kind as SafeProduct["kind"]) ?? "account",
    ...(product.genre ? { genre: String(product.genre) } : {}),
    ...(product.publisher ? { publisher: String(product.publisher) } : {}),
    ...(product.size ? { size: String(product.size) } : {}),
    ...(product.players ? { players: String(product.players) } : {}),
    ...(product.image ? { image: String(product.image) } : {}),
    ...(Array.isArray(product.tags) ? { tags: product.tags.map(String) } : {}),
  };
}

export function toSafeBundle(bundle: AccountBundle): SafeProduct {
  const options = bundleAccountOptions(bundle)
    .map((option) =>
      optionOf(
        [option.kind, bundleAccountLabel(option)],
        resolveBundleUnitPrice(bundle, { optionId: option.id }).unitPrice,
      ),
    )
    .filter((option): option is SafeProductOption => Boolean(option));
  const limited = bundle.stock !== undefined && bundle.isInfiniteStock !== true;
  return {
    id: String(bundle.id),
    title: String(bundle.title ?? bundle.titleEn ?? ""),
    ...(bundle.titleEn ? { titleEn: String(bundle.titleEn) } : {}),
    price: Number(bundle.price) || 0,
    ...(options.length > 1 ? { options } : {}),
    availability: limited && Number(bundle.stock) <= 0 ? "sold_out" : "available",
    kind: "bundle",
    ...(bundle.image ? { image: String(bundle.image) } : {}),
  };
}

const SENT = ["sent", "proof_received", "otp_sent", "completed"];

function toSafeItem(
  order: Order,
  item: Order["items"][number],
  rows: DeliveryRowLite[],
  issues: OpenIssueLite[],
): SafeOrderItem {
  // `deliveryPasswordEnc`, `verificationCode`, `unitCost` and the proof's URL are not copied.
  const mine = rows.filter((row) => row.orderItemId === item.id);
  const state = lineDelivery(order, item, rows, issues);
  const option = text(item.meta?.optionName) || text(item.edition);
  const reached = (statuses: string[]) =>
    mine.some((row) => statuses.includes(row.status)) ? order.updatedAt : "";
  const creds = item.credsSentAt || reached(SENT);
  const proof = item.loginProofAt || reached(["proof_received", "otp_sent"]);
  const code = item.verificationCodeSentAt || reached(["otp_sent", "completed"]);
  return {
    id: item.id,
    productId: String(item.productId),
    title: item.title,
    kind: item.kind,
    quantity: item.quantity,
    ...(item.deliveryEmail && creds ? { deliveryEmail: item.deliveryEmail } : {}),
    ...(creds ? { credsSentAt: creds } : {}),
    ...(item.shippedAt ? { shippedAt: item.shippedAt } : {}),
    ...(item.deliveredAt ? { deliveredAt: item.deliveredAt } : {}),
    ...(item.completedAt ? { completedAt: item.completedAt } : {}),
    ...(option && !looksLikeInternalNote(option) ? { option } : {}),
    ...(proof ? { proofAt: proof } : {}),
    ...(code ? { codeSentAt: code } : {}),
    delivery: state.delivery,
    deliveredCount: state.delivered,
    expectedCount: state.expected,
  };
}

export function toSafeOrder(
  order: Order,
  rows: DeliveryRowLite[] = [],
  issues: OpenIssueLite[] = [],
): SafeOrder {
  return {
    id: order.id,
    code: order.code,
    status: order.status,
    paymentStatus: order.paymentStatus,
    total: order.total,
    currency: order.currency,
    needsAddress: order.needsAddress,
    hasAddress: Boolean(order.address),
    ...(order.address
      ? { addressSummary: [order.address.city, order.address.area].filter(Boolean).join(" - ") }
      : {}),
    items: (order.items ?? []).map((item) => toSafeItem(order, item, rows, issues)),
    ...(order.threadId ? { threadId: order.threadId } : {}),
    ...(order.paymentMethod === "cash_on_delivery" ? { cashOnDelivery: true } : {}),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}
