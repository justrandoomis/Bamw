import { randomId } from "./crypto.server";
import {
  appendMessage,
  findUserById,
  getStore,
  getAdminAvailabilityStatus,
  saveOrder,
  saveThread,
  d1Run,
  d1First,
  getOrder,
  d1Batch,
  d1All,
  createAuditLog,
} from "./db.server";
import { getUserTelegramChatId } from "./telegram-notifications.server";
import { sendTelegramMessage } from "./telegram.server";
import {
  checkCoupon,
  couponDiscount,
  isPhysicalKind,
  rowToCoupon,
  type CouponCheckItem,
  type CouponRow,
} from "./coupons";
import { claimCouponUse, readCouponUsage, releaseCouponUse } from "./coupon-usage.server";
import { isAwaitingRelease, releaseDayISO } from "./release";
import { bundleAccountLabel, resolveBundleUnitPrice } from "./bundles";
import { resolveUnitPrice } from "./productPricing";
import { applyDealToProduct, liveDealOf, readDealsConfig, type DealsConfig } from "./deals";
import { resolveReferralForCheckout } from "./referral/checkout.server";
import {
  bindReferrerIfUnbound,
  claimFirstReferralDiscount,
  releaseReferralDiscount,
} from "./referral/binding.server";
import { insertRewardStatement, markAttributionConverted } from "./referral/rewards.server";
import { memberAllowsNotification } from "./notification-preferences.server";
/*
  Still imported — for FULFILMENT, which is the question it actually answers.
  It used to decide whether an order had been PAID for as well; those were one
  boolean and they are two now.
*/
import { isFullyDigitalOrder } from "./delivery-kinds";
import { resolveDeliveryPrice } from "./delivery-fee";
import { cashOnDeliveryAllowed, resolvePaymentMethod } from "./payment-method";
import { isUnderMaintenance } from "./maintenance";
import { normalizePromotions, quoteBuy3Get1, withoutFreeUnits } from "./promotions";
import type {
  Address,
  Order,
  OrderItem,
  ProductKind,
  User,
  Product,
  AccountBundle,
  WalletTransactionKind,
  WalletTransaction,
  WalletRechargeRequest,
  BananCode,
  Thread,
  ChatMessage,
  Coupon,
} from "./types";

export interface CheckoutLine {
  productId: string | number;
  quantity: number;
  editionId?: string;
  dlcIds?: string[];
  /*
    Which option and type the member picked — the offline or the online account,
    the standard or the DLC edition. The cart has always known this; it simply
    never travelled, so the server could not tell an offline purchase from an
    online one and a coupon restricted to offline accounts had nothing to read.
    Only the *id* is accepted: names are resolved from the catalogue below.
  */
  optionId?: string;
  typeId?: string;
}

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  const digits = String(value ?? "").replace(/[^0-9.]/g, "");
  const parsed = Number.parseFloat(digits);
  return Number.isFinite(parsed) ? parsed : 0;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isInvalidTitle(title: string | undefined | null): boolean {
  if (!title || typeof title !== "string" || !title.trim()) return true;
  const clean = title.trim();
  return (
    UUID_REGEX.test(clean) ||
    clean.toLowerCase() === "undefined" ||
    clean.toLowerCase() === "null" ||
    clean.toLowerCase() === "nan"
  );
}

/**
 * Thrown when a checkout line names a product that has not been released.
 *
 * A distinct type rather than a dropped line: dropping it would empty the cart
 * and report "cart_empty", which tells the customer nothing about why. The
 * order endpoint turns this into a message naming the game and its date.
 */
export class AwaitingReleaseError extends Error {
  readonly productId: string;
  readonly productTitle: string;
  readonly releaseDate: string | null;

  constructor(productId: string, productTitle: string, releaseDate: string | null) {
    super("product_not_released");
    this.name = "AwaitingReleaseError";
    this.productId = productId;
    this.productTitle = productTitle;
    this.releaseDate = releaseDate;
  }
}

/**
 * Server-side validation of a cart line to ensure price and availability are real.
 */
async function validateLine(
  line: CheckoutLine,
  store: { products: Product[]; bundles?: AccountBundle[] },
  deals: DealsConfig = { enabled: false, campaigns: [] },
  pricedAt: number = Date.now(),
): Promise<OrderItem | null> {
  if (!line || !line.productId) return null;
  const product = store.products.find((p) => String(p.id) === String(line.productId));
  const bundle = store.bundles?.find((b) => String(b.id) === String(line.productId));

  if (!product && bundle) {
    if (bundle.isActive === false) return null;
    /*
      The account the buyer picked, priced from the bundle record.

      A bundle can be sold as more than one kind of account — an offline one at
      the listed price, an online one for more — and this branch returns before
      `resolveUnitPrice`, so it had no idea options existed. Only the id
      travels: `resolveBundleUnitPrice` looks it up on the record, and an id
      naming nothing prices as the bundle's own price rather than as whatever
      arrived beside it. Same rule the product branch below applies, for the
      same reason — a customer must not be shown one number and charged
      another.
    */
    const bundlePricing = resolveBundleUnitPrice(bundle, { optionId: line.optionId ?? null });
    const unitPrice = toNumber(bundlePricing.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice <= 0 || isInvalidTitle(bundle.title)) {
      return null;
    }

    /*
      A bundle is only as available as the games in it. This branch returns
      before the product gate below, so without this a bundle carrying an
      unreleased game would sell that game anyway — the same order the gate
      exists to refuse, one indirection further out.
    */
    const unreleasedInBundle = (bundle.gameIds ?? [])
      .map((gameId) => store.products.find((p) => String(p.id) === String(gameId)))
      .find((game) => game && isAwaitingRelease(game));
    if (unreleasedInBundle) {
      throw new AwaitingReleaseError(
        String(unreleasedInBundle.id),
        unreleasedInBundle.title,
        releaseDayISO(unreleasedInBundle),
      );
    }

    /*
      The chosen account named in the title, so the order, the invoice and the
      Telegram card all say which one was bought. The product branch below does
      the same with an edition; without it a fulfiller reading an order for a
      bundle sold two ways cannot tell which to prepare.
    */
    const chosen = bundlePricing.option;
    const bundleTitle = chosen
      ? `${bundle.title.trim()} (${bundleAccountLabel(chosen)})`
      : bundle.title.trim();

    return {
      id: randomId("itm"),
      productId: bundle.id,
      title: bundleTitle,
      ...(bundle.image ? { image: String(bundle.image) } : {}),
      kind: "bundle",
      quantity: Math.max(1, Math.min(99, Math.floor(Number(line.quantity) || 1))),
      unitPrice,
      // Snapshot the cost with the price. See `OrderItem.unitCost`.
      unitCost: toNumber((bundle as any).cost),
      meta: {
        bundleGameIds: bundle.gameIds,
        ...(chosen
          ? { bundleOptionId: chosen.id, bundleOptionName: bundleAccountLabel(chosen) }
          : {}),
      } as any,
    };
  }

  if (!product || product.isActive === false || (product as any).status === "غير نشط") return null;

  /*
    A game that is not out yet cannot be sold, whatever the cart says.

    Pre-orders are ordinary priced products with a future release date, and the
    only thing standing between one and a completed order used to be the
    storefront choosing not to draw a buy button. The cart is client state and
    a checkout request names product ids, so the refusal has to live here —
    every order line, from every surface, is resolved through this function.
    The customer registers for a release alert instead; the moment the date
    passes this stops matching and the same product sells itself.
  */
  if (isAwaitingRelease(product)) {
    throw new AwaitingReleaseError(String(product.id), product.title, releaseDayISO(product));
  }

  /*
    The price, resolved from the catalogue by the same function the storefront
    prices with.

    Two things were wrong here. This block read `product.price` and the
    edition, and never looked at the option or the type — so a buyer who chose
    a differently-priced option was charged the record's headline price
    instead of the one on their screen. And the *storefront* had its own copy
    of the rule, so even the part that agreed only agreed by coincidence. One
    function now decides it for both, and a price the admin changes while the
    cart sits open is picked up here on the next request, because nothing is
    read from the cart at all.
  */
  /*
    A live occasion deal (Black Friday, Eid, …) is applied to the product the
    same way the public catalogue applies it, by the same function and at the
    same cost floor — so the price on the card is the price charged here.
  */
  const dealt = applyDealToProduct(product as unknown as Record<string, unknown>, deals, pricedAt);
  const appliedDeal = dealt === (product as unknown) ? null : liveDealOf(dealt, pricedAt);
  const priced = resolveUnitPrice(dealt, {
    optionId: line.optionId ?? null,
    typeId: line.typeId ?? null,
    editionId: line.editionId ?? null,
    dlcIds: line.dlcIds ?? null,
  });

  const unitPrice = priced.unitPrice;
  let title = product.title;
  if (priced.editionName) title = `${title} (${priced.editionName})`;
  if (priced.dlcNames.length > 0) title = `${title} + ${priced.dlcNames.join(", ")}`;

  if (!Number.isFinite(unitPrice) || unitPrice <= 0 || isInvalidTitle(title)) {
    return null;
  }

  const kind: ProductKind = (product.kind as ProductKind) ?? "account";

  /*
    Resolve the selection against the catalogue, never against the request. The
    client sends an id; the name, and therefore whether this is an offline
    account, is read from the stored product. A line naming an option the
    product does not have resolves to nothing rather than to whatever the
    browser claimed.
  */
  const options = Array.isArray((product as any).options) ? (product as any).options : [];
  const types = Array.isArray((product as any).types)
    ? (product as any).types
    : Array.isArray((product as any).variants)
      ? (product as any).variants
      : [];
  const selectedOption = line.optionId
    ? options.find((option: any) => String(option?.id) === String(line.optionId))
    : undefined;
  const selectedType = line.typeId
    ? types.find((type: any) => String(type?.id) === String(line.typeId))
    : undefined;

  // A removed denomination in a saved cart must never become the cheapest
  // code or silently disappear from an otherwise valid multi-line order.
  if (product.schemaId === "gift_card" && line.typeId && !selectedType) {
    throw new Error("card_value_unavailable");
  }

  /*
    The cost is snapshotted alongside the price, and resolved the same way: a
    variant that carries its own cost is what this line actually cost us, not
    the product's headline figure. Recording it here is what stops a later
    supplier re-price rewriting the margin on orders already placed — see
    `OrderItem.unitCost`.
  */
  const unitCost =
    toNumber((selectedType as any)?.cost) ||
    toNumber((selectedOption as any)?.cost) ||
    toNumber((product as any).cost);

  return {
    id: randomId("itm"),
    productId: product.id,
    title: title.trim(),
    ...(product.image ? { image: String(product.image) } : {}),
    kind,
    quantity: Math.max(1, Math.min(99, Math.floor(Number(line.quantity) || 1))),
    unitPrice,
    unitCost,
    meta: {
      editionId: line.editionId ?? null,
      dlcIds: line.dlcIds ?? null,
      optionId: selectedOption ? String(selectedOption.id) : null,
      optionName: selectedOption ? String(selectedOption.name ?? "") : null,
      typeId: selectedType ? String(selectedType.id) : null,
      typeName: selectedType ? String(selectedType.name ?? "") : null,
      /*
        The platform, snapshotted like everything else here.

        An order line had no record of which console it was for, so the
        fulfilment screen could not say — and reading it back off the product
        later would let an edit to the catalogue rewrite what an old order
        says was sold. Taken from the product now, at the moment of sale.
      */
      platform: productPlatform(product as unknown as Record<string, unknown>),
      /*
        Which occasion priced this line, and what it cost without it — so the
        order, the invoice and the profit report can say "Black Friday, was
        13,000" rather than leaving a lower price unexplained.
      */
      ...(appliedDeal && priced.originalUnitPrice > unitPrice
        ? {
            dealId: appliedDeal.id,
            dealOccasion: appliedDeal.occasion,
            dealLabel: appliedDeal.label,
            dealPercent: appliedDeal.percent,
            regularUnitPrice: priced.originalUnitPrice,
          }
        : {}),
    },
  };
}

/**
 * Which console this product is for, as the catalogue records it.
 *
 * Two spellings exist in the data — a `platform` field and a `switch2Enhanced`
 * flag — and `hub.ts` already reconciles them for the storefront. The same
 * reconciliation is needed here so the fulfilment screen and the shop agree.
 */
function productPlatform(product: Record<string, unknown>): string {
  const declared = String(product["platform"] ?? "").trim();
  if (declared) return declared;
  const switch2 = product["switch2"];
  const isSwitch2Edition =
    switch2 && typeof switch2 === "object" && !Array.isArray(switch2)
      ? Boolean((switch2 as Record<string, unknown>)["isSwitch2Edition"])
      : false;
  if (isSwitch2Edition || product["switch2Enhanced"] === true) return "switch2";
  return "";
}

const idempotencyCache = new Map<string, { order: Order; at: number }>();

/*
  AN IDEMPOTENCY KEY BELONGS TO THE MEMBER WHO SENT IT.

  The key comes from the browser — `crypto.randomUUID()` in the cart, but a
  request can carry any string at all — and it was the whole of the lookup:
  the cache was keyed on it alone and the D1 read was
  `WHERE idempotency_key = ?` with no owner. So the key was a claim on
  whatever order had used it, from anybody.

  Send `1` as the key and the first person ever to have used `1` has bought
  you their order: their document comes back as yours, with their items, their
  name, their phone and their address in it, no product is reserved, no coupon
  or referral is spent, and — the part that makes it a money hole rather than
  only a leak — the wallet is never touched, because a cache hit returns before
  any of the payment path runs.

  Scoping the key to the user closes both halves. The retry it exists for is
  the same member sending the same request twice, which still matches.
*/
function scopedIdempotencyKey(userId: string, key?: string): string | undefined {
  if (!key) return undefined;
  return `${userId}\u0000${key}`;
}

function getCachedOrder(key?: string): Order | null {
  if (!key) return null;
  const entry = idempotencyCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > 60_000) {
    idempotencyCache.delete(key);
    return null;
  }
  return entry.order;
}

function setCachedOrder(key: string | undefined, order: Order) {
  if (!key) return;
  idempotencyCache.set(key, { order, at: Date.now() });
  // Clean old entries
  if (idempotencyCache.size > 200) {
    const now = Date.now();
    for (const [k, v] of idempotencyCache.entries()) {
      if (now - v.at > 60_000) idempotencyCache.delete(k);
    }
  }
}

/**
 * How many bananas one dinar of spending mints.
 *
 * TWO admin screens write `bananaPerDinar`, and they mean OPPOSITE things.
 * The banana panel's «معدل كسب الموز لكل 1 دينار» means bananas earned per
 * dinar — the mint rate — and its save writes `banana_reward_rate` too. The
 * pricing screen's «سعر الموزة مقابل الدينار (للمستخدم)» means the dinar
 * VALUE of one banana, the inverse, for redemption; it defaults the field to
 * 1 and writes the whole settings object back.
 *
 * I made `bananaPerDinar` the first key this function reads. Before that it
 * was inert here and the collision cost nothing; after it, saving the pricing
 * screen set the mint rate. At its default of 1 a 50,000-dinar order mints
 * 50,000 bananas instead of 340,000. Typed as a per-banana price of 1,000 it
 * mints 50,000,000 on one order — more than three times every banana in
 * existence. `??` made it worse than `||` ever was, because `??` does not step
 * over a stored 0 or an empty string.
 *
 * So `banana_reward_rate` is authoritative: only the banana panel writes it,
 * and that panel means the mint rate by it. `bananaPerDinar` survives as a
 * fallback for a shop that last saved before the panel wrote both.
 *
 * Both ends are guarded. A non-positive or unparseable rate falls through
 * rather than being obeyed — the guard the `||`→`??` change quietly removed.
 * And a rate above the ceiling is refused outright: nothing between an admin's
 * text input and `users.banana_balance` checked the size of the number, and a
 * mistyped one is indistinguishable from a deliberate one after the fact.
 */
const DEFAULT_BANANA_REWARD_RATE = 6.8;
/** Bananas per dinar. Fifteen times the default is already implausible. */
const MAX_BANANA_REWARD_RATE = 100;

/**
 * The most bananas one order can earn.
 *
 * «اجعل الحد الأقصى للنقاط التي يكسبها من الطلب 1,000,000 لكل طلب» — owner,
 * 2026-11-20. At the default rate a 990,000-dinar Switch would mint about
 * 6.7 million; it earns 1,000,000.
 */
export const MAX_BANANAS_PER_ORDER = 1_000_000;

export function bananaRewardRate(settings: Record<string, unknown> | undefined): number {
  const usable = (value: unknown): number => {
    const n = toNumber(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (n > MAX_BANANA_REWARD_RATE) {
      console.error("[orders:banana_rate_rejected]", { rate: n, max: MAX_BANANA_REWARD_RATE });
      return 0;
    }
    return n;
  };
  return (
    usable(settings?.["banana_reward_rate"]) ||
    usable(settings?.["bananaPerDinar"]) ||
    DEFAULT_BANANA_REWARD_RATE
  );
}

/**
 * Takes back the bananas an order earned when the order is cancelled.
 *
 * An admin cancel refunds the wallet; the bananas minted at checkout stayed,
 * so a cancelled order still paid out its reward. With consoles earning up to
 * the 1,000,000 ceiling that is a real leak. The reversal is one ledger row
 * per order ('adjustment', reference 'order_cancel'), so a second cancel finds
 * it and does nothing; it never takes more than the member still holds.
 */
export async function reverseOrderBananaReward(
  userId: string,
  orderId: string,
): Promise<number> {
  if (!userId || !orderId) return 0;
  const reward = await d1First<{ amount: number }>(
    `SELECT amount FROM banana_ledger WHERE user_id = ? AND reference_id = ? AND type = 'reward' LIMIT 1`,
    userId,
    orderId,
  );
  const earned = Math.floor(Number(reward?.amount ?? 0));
  if (!(earned > 0)) return 0;
  const already = await d1First<{ id: string }>(
    `SELECT id FROM banana_ledger WHERE user_id = ? AND reference_id = ? AND type = 'adjustment' AND reference_type = 'order_cancel' LIMIT 1`,
    userId,
    orderId,
  );
  if (already) return 0;
  const row = await d1First<{ banana_balance: number }>(
    `SELECT banana_balance FROM users WHERE id = ? LIMIT 1`,
    userId,
  );
  const before = Math.max(0, Math.floor(Number(row?.banana_balance ?? 0)));
  const take = Math.min(earned, before);
  if (take <= 0) return 0;
  await d1Batch([
    {
      sql: `UPDATE users SET banana_balance = banana_balance - ? WHERE id = ? AND banana_balance >= ?`,
      params: [take, userId, take],
    },
    {
      sql: `INSERT INTO banana_ledger (id, user_id, amount, type, direction, balance_before, balance_after, reference_type, reference_id, created_at)
            SELECT ?, ?, ?, 'adjustment', 'out', ?, ?, 'order_cancel', ?, ? WHERE changes() = 1`,
      params: [randomId("blg"), userId, take, before, before - take, orderId, new Date().toISOString()],
    },
  ]);
  return take;
}

export async function createOrderForUser(
  user: User,
  lines: CheckoutLine[],
  address?: Address,
  couponCode?: string,
  acceptedTerms?: boolean,
  idempotencyKey?: string,
  targetProductId?: string | number,
  source = "checkout_web",
  checkoutSessionId?: string,
  /*
    Everything the referral programme needs, as one optional argument.

    The request is here because the attribution lives in a signed cookie on it
    — the server reads the referrer from that cookie and from the database,
    never from the checkout body, which is why a browser cannot name its own
    referrer or its own discount.
  */
  referralContext?: { request?: Request; referralCode?: string },
  /*
    Wallet, or cash at the door. A REQUEST, not an instruction: the server
    decides from the cart's own contents whether cash is on offer at all, and
    a browser asking for it on a cart that cannot have it is refused rather
    than quietly charged.
  */
  requestedPaymentMethod?: unknown,
): Promise<Order> {
  if (!user || !user.id || typeof user.id !== "string") {
    throw new Error("missing_user");
  }

  if (acceptedTerms === false) {
    throw new Error("terms_required");
  }

  let cleanIdempotencyKey = idempotencyKey?.trim() || undefined;

  if (cleanIdempotencyKey) {
    // 1. Check in-memory cache
    const existingMem = getCachedOrder(scopedIdempotencyKey(user.id, cleanIdempotencyKey));
    if (existingMem) return existingMem;

    // 2. Check D1 for existing order with this idempotency_key — the member's
    //    own, by `user_id`, so a key cannot reach across accounts.
    try {
      const existingRow = await d1First<{ doc: string }>(
        `SELECT doc FROM orders WHERE idempotency_key = ? AND user_id = ? LIMIT 1`,
        cleanIdempotencyKey,
        user.id,
      );
      if (existingRow) {
        const parsed = JSON.parse(existingRow.doc) as Order;
        if (parsed && parsed.id) {
          setCachedOrder(scopedIdempotencyKey(user.id, cleanIdempotencyKey), parsed);
          return parsed;
        }
      }
    } catch {
      // Ignored if query fails
    }

    /*
      3. Somebody else's key.

      `orders_idempotency_idx` is UNIQUE on `idempotency_key` alone, across
      every member. Now that a key no longer hands over another member's
      order, a request carrying one that is already taken would run the whole
      checkout — spending the coupon, debiting the wallet — and then fail to
      insert, falling back to `saveOrder`'s degraded write.

      So a taken key is simply dropped. The order is created normally without
      one, which costs only the retry protection for that single request, and
      the member is not made to pay for a string they did not choose.
    */
    try {
      const owner = await d1First<{ user_id: string }>(
        `SELECT user_id FROM orders WHERE idempotency_key = ? LIMIT 1`,
        cleanIdempotencyKey,
      );
      if (owner && String(owner.user_id) !== String(user.id)) {
        console.warn("[order:idempotency_key_taken]", { userId: user.id });
        cleanIdempotencyKey = undefined;
      }
    } catch {
      // Ignored if query fails
    }
  }

  // The cache key, which is the member's id and the key together — never the
  // key on its own. See `scopedIdempotencyKey`.
  const cacheKey = scopedIdempotencyKey(user.id, cleanIdempotencyKey);

  const store = await getStore();
  const items: OrderItem[] = [];
  // One clock and one deal configuration for every line of this order.
  const deals = readDealsConfig((store.settings ?? {}) as Record<string, unknown>);
  const pricedAt = Date.now();

  for (const line of lines) {
    const validated = await validateLine(line, store, deals, pricedAt);
    if (validated) items.push(validated);
  }

  if (!items.length) throw new Error("cart_empty");

  const itemsTotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  if (!Number.isFinite(itemsTotal) || itemsTotal <= 0 || itemsTotal > 1_000_000_000) {
    throw new Error("invalid_total");
  }

  /*
    «اشتري ثلاثة ألعاب وأحصل على الرابعة مجانا» — priced FIRST, on the
    server's own lines and prices, with the switch the admin set in the shop's
    content. The coupon and the referral below are then priced on the copies
    still being paid for, so neither can discount a game that is already free,
    and a referrer is not paid a share of a gift.
  */
  const buy3get1 = quoteBuy3Get1(
    items.map((item) => ({
      key: item.id,
      productId: String(item.productId),
      title: item.title,
      kind: item.kind,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
    })),
    normalizePromotions((store as { content?: { promotions?: unknown } }).content?.promotions)
      .buy3get1,
  );
  const promotionDiscount = Math.min(buy3get1.discount, itemsTotal);
  const paidItems = withoutFreeUnits(items, (item) => item.id, buy3get1);
  const paidItemsTotal = itemsTotal - promotionDiscount;

  const now = new Date().toISOString();
  let discountAmount = 0;
  let appliedCoupon: Coupon | null = null;
  let appliedTargetProductId: string | null = null;
  /** The option the discounted copy was bought with, for the audit trail. */
  let appliedVariantId: string | null = null;
  // Set once a coupon use has actually been claimed, so it can be handed back
  // if a later step of checkout fails.
  let couponClaimed: { couponId: string; userId: string } | null = null;

  /*
    The referral, priced before the coupon is spent.

    Order matters here. The coupon's use is *claimed* — a one-per-member coupon
    is consumed the moment it is claimed — so the referral has to be priced
    first, the better of the two chosen, and only then is a coupon claimed. The
    old order would have burned a member's single-use coupon on an order the
    referral ended up discounting instead.

    Everything about the referral comes from the server: the attribution from a
    signed cookie, the referrer from the database, the price from the catalogue
    and the rate from the store settings. `referralCode` from the request is
    only a lookup key, and it is put through exactly the same validation as a
    link that was clicked.
  */
  const referralDecision = await resolveReferralForCheckout({
    ...(referralContext?.request ? { request: referralContext.request } : {}),
    buyer: user,
    lines: paidItems.map((item) => ({
      productId: item.productId,
      kind: item.kind,
      quantity: item.quantity,
      unitPriceIqd: item.unitPrice,
      optionId: (item.meta as Record<string, unknown> | undefined)?.["optionId"] as string | null,
      optionName: (item.meta as Record<string, unknown> | undefined)?.["optionName"] as
        string | null,
      typeId: (item.meta as Record<string, unknown> | undefined)?.["typeId"] as string | null,
      typeName: (item.meta as Record<string, unknown> | undefined)?.["typeName"] as string | null,
      /*
        The edition and the add-ons travel too, so the referral prices the copy
        the customer is actually buying. Without them an offline account with
        DLC was discounted by a percentage of the record's headline price
        rather than of what the line was charged.
      */
      editionId: (item.meta as Record<string, unknown> | undefined)?.["editionId"] as string | null,
      dlcIds: (item.meta as Record<string, unknown> | undefined)?.["dlcIds"] as string[] | null,
      title: item.title,
    })),
    storeSettings: store.settings,
    products: store.products,
    bundles: (store.bundles ?? []) as unknown as Record<string, unknown>[],
    ...(referralContext?.referralCode ? { explicitCode: referralContext.referralCode } : {}),
  }).catch((error) => {
    // A referral that could not be resolved must never lose the sale.
    console.error("[order:referral_resolve_failed]", error);
    return undefined;
  });

  const referralQuote = referralDecision?.quote;

  /*
    The order's id, generated here rather than further down, because the claim
    below records which order spent the member's one lifetime discount and
    needs something to record.
  */
  const orderId = randomId("ord");

  /* What the referral is worth if it is the discount that gets used. */
  const quotedReferralDiscount = referralQuote?.applicable ? referralQuote.buyerDiscountIqd : 0;

  /*
    The coupon, validated but not yet spent.

    `checkCoupon` and `couponDiscount` are both pure reads; the claim below is
    the only thing that consumes anything, and it happens after the choice.
  */
  let couponCandidate:
    | { coupon: Coupon; discount: number; targetProductId: string | null; variantId: string | null }
    | undefined;

  if (couponCode) {
    const row = await d1First<CouponRow>(
      "SELECT * FROM coupons WHERE code = ? AND is_active = 1",
      couponCode.trim().toUpperCase(),
    );
    if (!row) throw new Error("coupon_invalid");

    // Mapped through the same reader the validator uses, so what the member was
    // told at the cart is exactly what checkout applies.
    const coupon = rowToCoupon(row);

    /*
      The coupon rules read the *server's* view of the cart: prices taken from
      the catalogue and the option resolved from the product record, not the
      values the browser sent. That is what makes an offline-account
      restriction unspoofable.
    */
    const couponItems: CouponCheckItem[] = paidItems.map((item) => ({
      productId: item.productId,
      kind: item.kind,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      title: item.title,
      optionId: (item.meta as any)?.optionId ?? null,
      optionName: (item.meta as any)?.optionName ?? null,
      typeId: (item.meta as any)?.typeId ?? null,
      typeName: (item.meta as any)?.typeName ?? null,
    }));
    const [usage, lifetimeSingleItem] = await Promise.all([
      readCouponUsage(coupon.id, user.id),
      d1First<{ total: number }>(
        "SELECT COUNT(*) as total FROM coupon_redemptions WHERE user_id = ? AND (coupon_type = 'single_item_percent' OR coupon_type = 'single_game_50')",
        user.id,
      ),
    ]);

    const verdict = checkCoupon({
      coupon,
      userId: user.id,
      orderAmount: paidItemsTotal,
      items: couponItems,
      globalUses: usage.globalUses,
      userUses: usage.userUses,
      lifetimeSingleItemUses: Number(lifetimeSingleItem?.total ?? 0),
      targetProductId,
    });
    if (!verdict.ok) throw new Error("coupon_invalid");

    const discountRes = couponDiscount(coupon, paidItemsTotal, couponItems, targetProductId);
    const discountedLine = discountRes.targetProductId
      ? couponItems.find((item) => String(item.productId) === String(discountRes.targetProductId))
      : undefined;
    couponCandidate = {
      coupon,
      discount: discountRes.discount,
      targetProductId: discountRes.targetProductId ? String(discountRes.targetProductId) : null,
      variantId: discountedLine?.optionId ? String(discountedLine.optionId) : null,
    };
  }

  /*
    A coupon and a referral do not stack by default.

    When both are in play the buyer gets whichever is worth more and the other
    is simply not applied — the coupon is not claimed, so it stays available,
    and the referral is not spent. Stacking is allowed by the shop-wide
    referral setting, or by the coupon's own "قابل للتجميع" flag: that
    checkbox was written to the row, mapped, and shown back in the admin list,
    and nothing had ever read it at checkout. Either switch is enough, so a
    shop that turned stacking on globally keeps the behaviour it has, and a
    coupon ticked individually now does what the tick says.

    A coupon worth nothing is never *used*. It used to be: the candidate
    existed, so `claimCouponUse` ran, so a member's one lifetime redemption
    was spent on a discount of zero.
  */
  let useCoupon = (couponCandidate?.discount ?? 0) > 0;
  let useReferral = quotedReferralDiscount > 0;
  const stackingAllowed = Boolean(
    referralDecision?.settings.stackWithCoupon || couponCandidate?.coupon.isStackable,
  );
  if (useCoupon && useReferral && !stackingAllowed) {
    if ((couponCandidate?.discount ?? 0) >= quotedReferralDiscount) useReferral = false;
    else useCoupon = false;
  }

  /*
    Take the discount, once, for ever — or find it already taken.

    This is the whole of the concurrency rule and of the permanence rule, in
    one conditional UPDATE. Two checkouts running at the same moment both saw
    "not used yet" when they were quoted; only one of them can satisfy
    `referral_discount_used_at IS NULL` in the write, so only one discounts and
    the other simply pays full price. The same statement writes
    `referred_by_user_id` under `IS NULL`, which is what makes the referrer
    permanent: a later link finds the column filled and cannot move it.

    When the discount is already spent there is still work to do — the referrer
    earns 5% on this order too — so the binding is made sure of and the reward
    goes ahead without a discount. That is the second-order case from the
    rules: the buyer pays 10,000 and the referrer is still paid 500.
  */
  let referralClaimed = false;
  if (referralQuote?.applicable && referralQuote.referrerUserId) {
    if (useReferral && referralQuote.buyerDiscountAvailable && referralQuote.buyerDiscountIqd > 0) {
      const claim = await claimFirstReferralDiscount({
        userId: user.id,
        referrerUserId: referralQuote.referrerUserId,
        orderId,
        now,
      });
      referralClaimed = claim.claimed;
    } else {
      await bindReferrerIfUnbound(user.id, referralQuote.referrerUserId);
    }
  }
  const referralDiscount = referralClaimed ? referralQuote!.buyerDiscountIqd : 0;
  // A claim that did not land means no discount, whatever the quote said.
  if (!referralClaimed) useReferral = false;

  if (useCoupon && couponCandidate) {
    /*
      The read above is advisory; this is the decision.

      Between reading the counters and writing the order, another checkout by
      the same member can pass the same read. Claiming the use atomically is
      what makes "one per customer" actually mean one — and it is also where a
      global cap, when one is set, is spent.
    */
    const claim = await claimCouponUse({
      couponId: couponCandidate.coupon.id,
      userId: user.id,
      /*
        A LIFETIME COUPON IS CLAIMED AT ONE, WHATEVER `perUserLimit` SAYS.

        `checkCoupon` refuses a lifetime-only coupon once `userUses >= 1` —
        «It caps the member at one use regardless of `perUserLimit`» — but that
        is a READ, and this is the only statement that decides anything. The
        claim was handed `perUserLimit`, so a coupon flagged lifetime-only with
        a per-user limit of three was enforced at one by the validator and at
        THREE by the claim.

        Two checkouts in the same second both read `userUses = 0`, both pass the
        validator, and both claim — 0→1 and 1→2 — and the member has used their
        one-in-a-lifetime coupon twice. The atomic claim now carries the same
        number the validator applies, so the race has nothing left to win.
      */
      perUserLimit: couponCandidate.coupon.oncePerUserLifetime
        ? 1
        : couponCandidate.coupon.perUserLimit,
      totalLimit: couponCandidate.coupon.usageLimit,
      now,
    });
    if (!claim.ok) throw new Error("coupon_invalid");
    couponClaimed = { couponId: couponCandidate.coupon.id, userId: user.id };

    appliedVariantId = couponCandidate.variantId;
    discountAmount += couponCandidate.discount;
    appliedCoupon = couponCandidate.coupon;
    appliedTargetProductId = couponCandidate.targetProductId;
  }

  if (useReferral) discountAmount += referralDiscount;
  /* The coupon and the referral come off what is paid for; the free game on top. */
  discountAmount = Math.min(discountAmount, paidItemsTotal) + promotionDiscount;

  /*
    Recorded whenever anything is owed, which since the rules changed is no
    longer the same as "a discount was given".

    Deliberately not conditioned on `useReferral`: that flag now means only
    "the buyer's half was taken", and it is false on every order after the
    first and on any order where a coupon was worth more. The referrer earns
    5% of the qualifying products either way — that is the rule — so tying the
    reward to the discount would have silently stopped paying them.
  */
  const appliedReferral =
    referralQuote?.applicable && (referralClaimed || referralQuote.referrerRewardIqd > 0)
      ? {
          ...(referralQuote.referralCode ? { code: referralQuote.referralCode } : {}),
          ...(referralQuote.referralCodeId ? { referralCodeId: referralQuote.referralCodeId } : {}),
          ...(referralQuote.attributionId ? { attributionId: referralQuote.attributionId } : {}),
          referrerUserId: referralQuote.referrerUserId ?? "",
          referredUserId: user.id,
          productId: referralQuote.productId ?? "",
          ...(referralQuote.productTitle ? { productTitle: referralQuote.productTitle } : {}),
          originalPriceIqd: referralQuote.originalPriceIqd,
          // What was actually taken off, which is zero unless this checkout
          // won the claim above.
          buyerDiscountIqd: referralDiscount,
          referrerRewardIqd: referralQuote.referrerRewardIqd,
          buyerPercentBps: referralClaimed ? referralQuote.buyerPercentBps : 0,
          referrerPercentBps: referralQuote.referrerPercentBps,
          rewardStatus: "eligible" as const,
          riskVerdict: referralQuote.riskVerdict,
          riskScore: referralQuote.riskScore,
        }
      : undefined;

  const finalItemsTotal = Math.max(0, itemsTotal - discountAmount);

  /*
    EVERY ORDER IS PAID FROM THE WALLET.

    This was `isFullyDigitalOrder(items)`, and it is the hole the owner
    reported: «عند شراء المنتج لا يخصم من المحفظة».

    One physical line — a console, an accessory, a used disc — made the whole
    cart "not fully digital", and then this single flag decided THREE things at
    once: whether to take the money, what `paymentStatus` to write, and whether
    the referral reward was owed. So an order containing any physical item was
    written `unpaid` and NOTHING was taken, while the cart had just shown the
    member «رصيدك الحالي», «الرصيد المتبقي بعد الدفع: balance − total», a button
    reading «إتمام الدفع عبر المحفظة» and, on success, «تم تأكيد الطلب والدفع
    بنجاح». There is no branch in that screen for a physical cart, and no
    cash-on-delivery option anywhere in it: the shop promised a wallet payment,
    said it had succeeded, and took nothing. Add one cheap accessory to a cart
    of games and the games go with it.

    The gate was answering a different question from the one it was asked.
    Whether an order needs a delivery slot or a shipping address has nothing to
    do with whether it has been paid for, and the two were the same boolean.
    They are separate now: `needsAddress` still decides shipping,
    `isFullyDigitalOrder` still decides delivery slots where fulfilment asks
    it, and payment is simply always taken.

    AND FOR THE FULL AMOUNT. The debit was `finalItemsTotal`, which excludes
    the delivery fee — harmless while only digital orders were charged, since
    those have none. Now that a shipped order is charged, the number taken has
    to be the number the cart showed, or the shop pays the courier out of its
    own pocket on every delivery.
  */
  /*
    CASH ON DELIVERY, AND ONLY WHERE THERE IS A DOOR.

    `cashOnDeliveryAllowed` says yes only when every line is something a
    courier carries. That limit is what makes the option safe: a digital
    account is handed over in the chat as soon as the order is paid, so an
    unpaid digital order is either given away or held forever. A mixed cart is
    refused for the same reason from the other side — the game would wait on
    the van.

    Asking for cash on a cart that cannot have it is an error, not a fallback.
    Falling back to the wallet would charge someone who had just chosen not to
    be charged.
  */
  if (requestedPaymentMethod === "cash_on_delivery" && !cashOnDeliveryAllowed(items)) {
    if (couponClaimed) {
      await releaseCouponUse({ ...couponClaimed, releaseGlobal: true }).catch(() => {});
    }
    if (referralClaimed) await releaseReferralDiscount(orderId);
    throw new Error("cash_on_delivery_not_available");
  }
  const paymentMethod = resolvePaymentMethod(requestedPaymentMethod, items);

  /*
    EVERY OTHER ORDER IS PAID FROM THE WALLET.

    This was `isFullyDigitalOrder(items)`, and it is the hole the owner
    reported: «عند شراء المنتج لا يخصم من المحفظة». One physical line made the
    whole cart "not fully digital" and nothing was taken, while the cart screen
    had promised «إتمام الدفع عبر المحفظة» and shown the balance it would
    leave. Whether an order needs a delivery slot has nothing to do with
    whether it has been paid for, and the two were one boolean.

    They are three things now, and each is asked its own question: `needsAddress`
    decides shipping, `isFullyDigitalOrder` decides fulfilment, and the money is
    taken unless the member chose to pay at the door.
  */
  const needsWalletPayment = paymentMethod === "wallet";

  /*
    The same function the cart calls, so the fee on the screen is the fee in
    the bill. The cart used to show `deliveryBase` for every address while this
    applied the city list, which meant a member in a city the owner had priced
    differently was quoted one number and charged another.
  */
  const deliveryPrice = resolveDeliveryPrice(store.settings, address?.city);

  /*
    The same five kinds that decide a delivery slot is not needed
    (`isDigitalOrderKind`) and that a digital-only coupon refuses. Read from
    one place so the two answers cannot drift: a kind that ships must never be
    a kind the fulfilment code hands over as an account.
  */
  const needsAddress = items.some((item) => isPhysicalKind(item.kind));
  const total = finalItemsTotal + (needsAddress ? deliveryPrice : 0);

  /*
    The balance check moved down here, because it has to be made against the
    amount that will actually be taken — and the delivery fee is only known
    once the address has picked its city.
  */
  if (needsWalletPayment && (user.walletBalance || 0) < total) {
    // The coupon use was claimed a moment ago; give it back rather than
    // burning a member's single use on an order that never happened.
    if (couponClaimed) {
      await releaseCouponUse({ ...couponClaimed, releaseGlobal: true }).catch(() => {});
    }
    // Same for the referral: a discount claimed for an order that cannot be
    // paid for must not be the one the member is allowed once in their life.
    if (referralClaimed) await releaseReferralDiscount(orderId);
    throw new Error("insufficient_balance");
  }

  const threadId = randomId("thr");
  const code = `BN-${Date.now().toString().slice(-6)}`;
  const walletTxId = needsWalletPayment ? randomId("wlt") : undefined;
  const activeSessionId = checkoutSessionId || randomId("chk");

  const order: Order = {
    discountAmount: discountAmount || undefined,
    ...(buy3get1.applied
      ? {
          promotion: {
            id: "buy3get1" as const,
            discountIqd: promotionDiscount,
            freeItems: buy3get1.free.map((unit) => ({
              productId: unit.productId,
              title: unit.title,
              unitPrice: unit.unitPrice,
            })),
          },
        }
      : {}),
    couponCode: appliedCoupon && couponCode ? couponCode.trim().toUpperCase() : undefined,
    // Which line the coupon actually came off, when it was restricted to one.
    // Resolved above to compute the discount; recording it is what lets
    // per-product profit attribute it to the right product.
    ...(appliedTargetProductId ? { couponTargetProductId: appliedTargetProductId } : {}),
    ...(appliedVariantId ? { couponTargetVariantId: appliedVariantId } : {}),
    /*
      The referral, as the server computed it. `rewardStatus` starts at
      `pending` for an order that is paid on the spot and `eligible` for one
      that is not — the same two states the reward row is written with, so the
      order and the row can never disagree about where the money stands.
    */
    ...(appliedReferral
      ? {
          referral: {
            ...appliedReferral,
            rewardStatus: (needsWalletPayment ? "pending" : "eligible") as "pending" | "eligible",
          },
        }
      : {}),
    id: orderId,
    code,
    userId: user.id,
    userName: user.name,
    items,
    total,
    currency: "IQD",
    status: needsWalletPayment ? "processing" : "pending",
    paymentStatus: needsWalletPayment ? "paid" : "unpaid",
    needsAddress,
    ...(address ? { address } : {}),
    paymentMethod,
    threadId,
    createdAt: now,
    updatedAt: now,
    events: [{ type: "order_created", at: now }],
    source,
    checkoutSessionId: activeSessionId,
    paymentReference: walletTxId,
    idempotencyKey: cleanIdempotencyKey,
    createdBy: user.id,
  };

  /*
    The reward row, prepared here so a paid order can commit it atomically with
    the money and an unpaid one can write it straight after the order.
  */
  const rewardStatement = appliedReferral
    ? insertRewardStatement({
        orderId,
        // One reward per order line, and the line is the qualifying game's.
        orderItemId:
          items.find((item) => String(item.productId) === appliedReferral.productId)?.id ??
          `${orderId}:${appliedReferral.productId}`,
        productId: appliedReferral.productId,
        ...(appliedReferral.attributionId ? { attributionId: appliedReferral.attributionId } : {}),
        ...(appliedReferral.referralCodeId
          ? { referralCodeId: appliedReferral.referralCodeId }
          : {}),
        ...(appliedReferral.code ? { referralCode: appliedReferral.code } : {}),
        referrerUserId: appliedReferral.referrerUserId,
        buyerUserId: user.id,
        originalPriceIqd: appliedReferral.originalPriceIqd,
        buyerDiscountIqd: appliedReferral.buyerDiscountIqd,
        referrerRewardIqd: appliedReferral.referrerRewardIqd,
        buyerPercentBps: appliedReferral.buyerPercentBps,
        referrerPercentBps: appliedReferral.referrerPercentBps,
        riskScore: appliedReferral.riskScore,
        riskVerdict: appliedReferral.riskVerdict,
        paid: needsWalletPayment,
        holdDays: referralDecision?.settings.holdDays ?? 0,
        now,
      })
    : undefined;

  if (needsWalletPayment) {
    /*
      GIVE THE CLAIMS BACK WHENEVER THE PAYMENT DOES NOT HAPPEN.

      Both were claimed before the money was tried: `releaseCouponUse` puts a
      single-use coupon back, and `releaseReferralDiscount` clears
      `referral_discount_used_at` — the column that makes the discount once per
      account FOR EVER. The pre-flight balance check releases both. The branch
      that finds the debit did not apply released only the coupon, and a thrown
      error released neither, because nothing wrapped the batch at all.

      So a member with 10,000 and two tabs open, checking out two 8,000 carts
      in the same second, lost the one referral discount of their life to the
      tab that lost the race — with no order, no money moved and nothing on any
      screen to explain it.
    */
    const releaseCheckoutClaims = async () => {
      if (couponClaimed) {
        await releaseCouponUse({ ...couponClaimed, releaseGlobal: true }).catch(() => {});
      }
      if (referralClaimed) await releaseReferralDiscount(orderId).catch(() => {});
    };

    let payment;
    try {
      payment = await d1Batch([
        {
          /*
          The condition belongs in the WHERE clause, not in a CASE.

          It was `SET wallet_balance = CASE WHEN wallet_balance >= ? THEN
          wallet_balance - ? ELSE NULL END`, which relies on the column's NOT
          NULL constraint to abort the batch — so an overdraw surfaced as a raw
          database error rather than «رصيد المحفظة غير كافٍ», and the
          `changes() !== 1` guard below could never fire, because SQLite counts
          a row as changed whenever the UPDATE matched it, whichever branch of
          the CASE ran.

          In the WHERE clause the statement simply matches nothing when the
          money is not there: `changes()` is 0, every chained statement is
          skipped, the order is not written, and the guard reports what
          actually happened.
        */
          sql: `UPDATE users SET wallet_balance = wallet_balance - ? WHERE id = ? AND wallet_balance >= ?`,
          params: [total, user.id, total],
        },
        {
          sql: `INSERT INTO wallet_transactions (id, user_id, kind, amount, description, order_id, created_at)
               SELECT ?, ?, 'payment', ?, ?, ?, ? WHERE changes() = 1`,
          params: [walletTxId, user.id, -total, `شراء طلب ${code}`, orderId, now],
        },
        {
          sql: `INSERT INTO orders (
                id, code, user_id, doc, status, payment_status, total, created_at, updated_at,
                idempotency_key, checkout_session_id, payment_reference, source, created_by
              ) SELECT ?, ?, ?, ?, 'processing', 'paid', ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`,
          params: [
            order.id,
            order.code,
            order.userId,
            JSON.stringify(order),
            order.total,
            now,
            now,
            order.idempotencyKey || null,
            order.checkoutSessionId || null,
            order.paymentReference || null,
            order.source || "checkout_web",
            order.createdBy || user.id,
          ],
        },
        /*
        The reward is written in the same batch as the payment, chained to it by
        `changes() = 1` like every statement before it. A discount the buyer
        received and a reward the referrer is owed are two halves of one
        decision: they are committed together or not at all.
      */
        ...(rewardStatement
          ? [{ sql: rewardStatement.chainedSql, params: rewardStatement.params }]
          : []),
      ]);
    } catch (err) {
      // A constraint abort, a lost connection — the money did not move, so
      // neither claim may stay spent.
      await releaseCheckoutClaims();
      throw err;
    }
    if (Number(payment[0]?.meta?.changes ?? 0) !== 1) {
      await releaseCheckoutClaims();
      throw new Error("insufficient_balance");
    }
  }

  /*
    An unpaid order has no payment batch to ride along with, so the reward is
    written on its own. It sits at `eligible` until the money arrives.
  */
  if (rewardStatement && !needsWalletPayment) {
    try {
      await d1Run(rewardStatement.sql, ...rewardStatement.params);
    } catch (err) {
      console.error("[order:referral_reward_insert_failed]", err);
    }
  }

  /*
    The offer is spent.

    Marking the attribution converted is what stops the same referral
    discounting a second order — the row can only move out of `captured` or
    `eligible` once, so a repeated checkout finds nothing left to apply.

    Only when the discount was actually taken, though. This ran on every order
    carrying a referral, and since the rules changed that is no longer the same
    thing: the referrer earns on every qualifying order, so an order where the
    buyer's half was not taken — their second order, or a first order where a
    coupon was worth at least as much and won — still records a referral.
    Marking those `used` retired an attribution that had never given anybody a
    discount, and the customer's own referral page then showed the invitation
    as converted with nothing taken off. What makes the discount once-in-a-
    lifetime is `referral_discount_used_at` on the member, which only a
    successful claim writes; this row is not a second copy of that fact.
  */
  if (referralClaimed && appliedReferral) {
    await markAttributionConverted(appliedReferral.attributionId ?? null, orderId);
  }

  // Record Coupon Redemption in D1
  if (appliedCoupon) {
    try {
      await d1Run(
        `INSERT INTO coupon_redemptions (id, coupon_id, coupon_type, user_id, order_id, discount_amount, target_product_id, variant_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        randomId("cpr"),
        appliedCoupon.id,
        appliedCoupon.discountType,
        user.id,
        orderId,
        // What the coupon (and a stacked referral) took — not the free game.
        discountAmount - promotionDiscount,
        appliedTargetProductId,
        appliedVariantId,
        now,
      );
    } catch (err) {
      console.error("[order:coupon_redemption_failed]", err);
    }
  }

  try {
    await saveOrder(order);
  } catch (err) {
    console.error("[order:save_fallback]", err);
  }

  // Record Audit Trail
  try {
    await createAuditLog(user.id, "order_created", "order", order.id, null, null, {
      source: order.source,
      checkoutSessionId: order.checkoutSessionId,
      paymentReference: order.paymentReference,
      idempotencyKey: order.idempotencyKey,
      createdBy: user.id,
      total: order.total,
      itemsCount: order.items.length,
      items: order.items.map((i) => ({
        productId: i.productId,
        title: i.title,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        kind: i.kind,
      })),
    });
  } catch (err) {
    console.error("[order:audit_log_failed]", err);
  }

  if (cacheKey) {
    setCachedOrder(cacheKey, order);
  }

  // Snapshot Order Items (Safe)
  try {
    for (const item of items) {
      await d1Run(
        `INSERT INTO order_items_snapshot (
          id, order_id, product_id, title, price_iqd, quantity, options_json, image_url, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        randomId("snap"),
        orderId,
        item.productId,
        item.title,
        item.unitPrice,
        item.quantity,
        JSON.stringify(item.meta || {}),
        item.image || null,
        now,
      );
    }
  } catch (err) {
    console.error("[order:snapshot_failed]", err);
  }

  // Create the canonical order_items relation and one independent D1 delivery
  // row per quantity slot. The admin API retries this idempotently if checkout
  // was interrupted after payment, so a paid order is never dependent on a
  // browser-side draft or a chat message.
  try {
    const { ensureOrderDeliveryRecords } = await import("./order-delivery-items.server");
    await ensureOrderDeliveryRecords(order);
  } catch (err) {
    console.error("[order:delivery_records_create_failed]", {
      orderId: order.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // Reward Banana Calculation (Safe)
  try {
    /*
      Every order earns, consoles included: «نينتندو سويتش بـ 990,000 يكسب
      1,000,000 فقط» (owner, 2026-11-20). The per-order ceiling below is what
      keeps a big purchase in bounds, so hardware no longer needs shutting out.
    */
    /*
      Under maintenance a purchase earns no bananas: earning is half of the
      banana feature, and a balance that grows while it cannot be spent is a
      debt that lands all at once on the day it reopens.
    */
    if (order.paymentStatus === "paid" && !isUnderMaintenance("bananas")) {
      /*
        The rate the admin actually typed.

        This read `banana_reward_rate`, and the admin panel writes
        `bananaPerDinar` — two names for one number, and the only code that
        mints bananas on a purchase was reading the one nothing writes. The
        fault was invisible because the fallback is 6.8 and the owner's
        setting is also 6.8: changing «معدل كسب الموز لكل 1 دينار» to any
        other value did nothing at all, and the panel went on displaying the
        number it had saved.

        `banana_reward_rate` wins, and `bananaPerDinar` is only the legacy
        fallback. I had it the other way round, and it was a mint waiting to
        happen — see `bananaRewardRate` for what that key means on the other
        admin screen.
      */
      const rewardRate = bananaRewardRate(store.settings);

      /*
        A prize is not a purchase.

        Bananas are earned on `itemsTotal`, the price before any discount, and
        for every other coupon that is the shop's existing rule — left alone
        here. The wheel breaks it: a prize pays the whole price, so the order
        costs nothing and would still mint bananas on the full amount. At the
        default rate a 5,000-dinar win pays 34,000 bananas, which buys more
        tickets than it cost to win, which wins more games. The wheel would
        fund itself out of the shop.

        So on a prize order — and only on one, recognised by the code the
        wheel mints — the bananas are earned on what the member actually
        paid. A win that covered the whole price earns nothing; a win against
        a pricier edition still earns on the difference the member paid.
      */
      const isWheelPrize = String(appliedCoupon?.code ?? "").startsWith("WIN-");
      /*
        And a game the 3+1 offer gave away earns nothing either, for the same
        reason: nobody paid for it.
      */
      const bananaBase = isWheelPrize ? finalItemsTotal : paidItemsTotal;
      const bananaReward = Math.min(
        Math.floor(bananaBase * rewardRate),
        MAX_BANANAS_PER_ORDER,
      );

      const existingReward = await d1First(
        `SELECT id FROM banana_ledger WHERE user_id = ? AND reference_id = ? AND type = 'reward'`,
        user.id,
        orderId,
      );

      if (bananaReward > 0 && !existingReward) {
        await d1Batch([
          {
            sql: `UPDATE users SET banana_balance = banana_balance + ? WHERE id = ?`,
            params: [bananaReward, user.id],
          },
          {
            sql: `INSERT INTO banana_ledger (id, user_id, amount, type, direction, balance_before, balance_after, reference_type, reference_id, created_at)
                  SELECT ?, ?, ?, 'reward', 'in', ?, ?, 'order', ?, ? WHERE changes() = 1`,
            params: [
              randomId("blg"),
              user.id,
              bananaReward,
              user.bananaBalance || 0,
              (user.bananaBalance || 0) + bananaReward,
              orderId,
              now,
            ],
          },
        ]);
      }
    }
  } catch (err) {
    console.error("[order:banana_ledger_failed]", err);
  }

  // Initial status history (Safe)
  try {
    await d1Run(
      `INSERT INTO order_status_history (id, order_id, old_status, new_status, changed_by, note, created_at)
       VALUES (?, ?, null, 'pending', 'system', 'Order created', ?)`,
      randomId("osh"),
      orderId,
      now,
    );

    await d1Run(
      `INSERT INTO order_status_history_v2 (
        id, order_id, old_status, new_status, changed_by_user_id, changed_by_role, reason, created_at
      ) VALUES (?, ?, null, 'pending', ?, 'SYSTEM', 'Order created', ?)`,
      randomId("oshv2"),
      orderId,
      user.id,
      now,
    );
  } catch (err) {
    console.error("[order:status_history_failed]", err);
  }

  // If digital, add to queue (Safe)
  if (needsWalletPayment) {
    try {
      await d1Run(
        `INSERT OR IGNORE INTO order_queue (id, order_id, status, created_at, updated_at)
         VALUES (?, ?, 'waiting', ?, ?)`,
        randomId("que"),
        orderId,
        now,
        now,
      );
    } catch (err) {
      console.error("[order:queue_failed]", err);
    }
  }

  // Save Support Thread
  try {
    await saveThread({
      id: threadId,
      userId: user.id,
      userName: user.name,
      orderId,
      chatType: "ORDER_SUPPORT",
      subject: `طلب ${code}`,
      status: "open",
      mode: "ADMIN_ACTIVE",
      lastMessageAt: now,
      createdAt: now,
    });

    // For paid digital orders, send the digital order card directly (no generic welcome message or payment prompt)
    if (needsWalletPayment) {
      await appendMessage(threadId, {
        senderRole: "system",
        kind: "system",
        body: {
          type: "digital_order_card",
          orderId: order.id,
          code: order.code,
          items: order.items.map((it) => ({
            id: it.id,
            productId: it.productId,
            title: it.title,
            unitPrice: it.unitPrice,
            quantity: it.quantity,
            image: it.image || "",
            kind: it.kind,
          })),
          total: order.total,
          currency: order.currency,
          paymentStatus: "paid",
          text: `🎮 تم تأكيد طلبك الرقمي (${order.code}) بنجاح!\nالمبلغ المدفوع من المحفظة: ${order.total.toLocaleString()} د.ع\nيقوم فريق الدعم حالياً بتجهيز بيانات الحساب والرمز وإرسالها لك في هذه المحادثة.`,
        },
      });
    } else if (paymentMethod === "cash_on_delivery") {
      /*
        A CASH ORDER MUST NOT BE ASKED FOR A TRANSFER.

        The `else` below opens with the shop's intro and then a
        `payment_methods_card` — «أرسل المبلغ ثم ارفع صورة الإيصال هنا». That
        card is right for an order awaiting a ZainCash receipt and exactly
        wrong for one the member chose to pay at the door: they would be told
        to transfer the money they had just elected to hand the courier, and
        an uploaded receipt would then be waiting for an admin who has nothing
        to approve.

        So cash orders get their own confirmation, saying what is owed and to
        whom. Nothing about the wallet, because nothing was taken from it.
      */
      await appendMessage(threadId, {
        senderRole: "system",
        kind: "system",
        body: {
          text: `✅ تم تأكيد طلبك (${code}).\nطريقة الدفع: الدفع عند الاستلام.\nالمبلغ المطلوب: ${total.toLocaleString()} د.ع تُسلَّم للمندوب عند وصول الطلب.\nلم يُخصم من محفظتك شيء. سنتابع تجهيز الطلب والشحن معك هنا.`,
        },
      });
    } else {
      const online = await getAdminAvailabilityStatus()
        .then((status) => status.isAvailable)
        .catch(() => store.adminPresence?.online);
      const intro = online
        ? (store.autoReplies?.onlineIntro ?? "")
        : (store.autoReplies?.offlineIntro ?? "");

      await appendMessage(threadId, {
        senderRole: "system",
        kind: "system",
        body: { text: intro || `تم إنشاء الطلب ${code}. سيتم متابعة طلبك هنا.` },
      });

      await appendMessage(threadId, {
        senderRole: "system",
        kind: "payment_methods_card",
        body: {
          total,
          currency: "IQD",
          code,
          methods: store.paymentMethods?.length
            ? store.paymentMethods
            : [
                {
                  id: "zaincash",
                  name: "ZainCash",
                  details: "أرسل المبلغ ثم ارفع صورة الإيصال هنا",
                },
              ],
        },
      });
    }
  } catch (err) {
    console.error("[order:thread_message_failed]", err);
  }

  /*
    Tell the admins, through the outbox.

    The queue takes it off the checkout request — a slow Telegram response was
    up to ten seconds of a customer waiting to see their order — and gives the
    send a retry it never had. The dedupe key is the order id, so a retried
    queue delivery cannot produce a second notification for one order.

    Falls back to sending inline where there is no queue binding, and either
    way the failure is swallowed: an order that exists must not be reported as
    failed because a message about it could not be delivered.
  */
  try {
    const notifyPayload = {
      order,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        username: user.username,
      },
    };
    const { enqueueNotification } = await import("./notification-outbox.server");
    await enqueueNotification(
      {
        type: "telegram_admin_new_order",
        payload: notifyPayload,
        dedupeKey: `order:${order.id}`,
      },
      async () => {
        const { notifyAdminNewOrder } = await import("./telegram-notifications.server");
        return notifyAdminNewOrder(notifyPayload);
      },
    );
  } catch (err) {
    console.error("[order:admin_telegram_notify_failed]", err);
  }

  /*
    `user.telegramId` is always undefined: the `users` table has no telegram
    column and nothing writes one onto the object, so this guard never fired
    and the buyer was never told their order existed. Silently — an `if` that
    is false is not an error.

    This is the bug `getUserTelegramChatId` was written to fix. Its own comment
    says every per-user message in the app depended on the lookup and none of
    them reached anybody; the helper was corrected and the direct readers of
    `user.telegramId` were left behind. This is one of them.
  */
  const buyerChatId = await getUserTelegramChatId(String(user.id ?? ""));
  // The member's own preference, from `/telegram/notifications`. The order is
  // created either way — this is only whether Telegram says so.
  const wantsOrderPush =
    buyerChatId && (await memberAllowsNotification(String(user.id ?? ""), "orders"));
  if (buyerChatId && wantsOrderPush) {
    try {
      const { telegramMiniAppDeepLink } = await import("./telegram.server");
      await sendTelegramMessage(
        buyerChatId,
        `✅ <b>تم إنشاء طلبك بنجاح</b>\n\nرقم الطلب: <code>${code}</code>\nالإجمالي: <b>${total.toLocaleString()} د.ع</b>\n\nاضغط أدناه لمتابعة طلبك مباشرة في تليكرام 👇`,
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: "🎮 متابعة الطلب والمحادثة",
                  url: telegramMiniAppDeepLink(`order_${order.id}`),
                },
              ],
            ],
          },
        },
      );
    } catch (err) {
      console.error("[order:telegram_notify_failed]", err);
    }
  }

  /*
    Tell both sides, without telling either about the other.

    The referrer hears that a friend's order is on its way and what it will be
    worth — never who, never which game. The buyer hears about their own
    discount. Both are best-effort: a notification that fails is not a reason
    to fail a paid order.
  */
  if (appliedReferral) {
    try {
      const { notifyReferralPending, notifyBuyerReferralApplied, notifyReferralUsed } =
        await import("./referral/notifications.server");
      if (needsWalletPayment) await notifyReferralPending(order);
      else await notifyReferralUsed(appliedReferral.referrerUserId);
      await notifyBuyerReferralApplied(order);
    } catch (err) {
      console.warn("[order:referral_notify_failed]", err);
    }
  }

  setCachedOrder(cacheKey, order);

  return order;
}

export async function claimOrderTask(orderId: string, staffId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const {preparationStatement}=await import("./delivery-guarantee.server");
  const start=await preparationStatement(orderId,staffId);
  const result=await d1Batch([
    {sql:`UPDATE order_queue SET assigned_staff_id=?,status='processing',updated_at=?
      WHERE order_id=? AND (status='waiting' OR (status='processing' AND assigned_staff_id=?))`,
      params:[staffId,now,orderId,staffId]},
    {sql:start.sql+" AND changes()=1",params:start.params},
  ], { atomic: true });
  if(Number(result[0]?.meta?.changes ?? 0)!==1) return false;
  await createAuditLog(staffId, "claim_order", "order", orderId, { action: "claimed" });
  return true;
}

export async function completeOrderTask(orderId: string, staffId: string): Promise<boolean> {
  const now = new Date().toISOString();

  const task = await d1First<{ assigned_staff_id: string }>(
    `SELECT assigned_staff_id FROM order_queue WHERE order_id = ?`,
    orderId,
  );

  if (!task || task.assigned_staff_id !== staffId) {
    throw new Error("Task not assigned to this staff member");
  }

  const order = await getOrder(orderId);
  if (order) {
    const { completeDigitalOrderAndNext, getDeliveryOrderState } =
      await import("./order-delivery-items.server");
    const delivery = await getDeliveryOrderState(order);
    if (delivery.progress.total > 0) {
      await completeDigitalOrderAndNext({
        orderId: order.id,
        adminId: staffId,
        adminName: "الإدارة",
      });
      return true;
    }
    const { completeOrder } = await import("./order-completion.server");
    await completeOrder(order, {
      by: staffId,
      role: "ADMIN",
      note: "Order completed by staff",
      message: "تم تسليم وإكمال الطلب بنجاح ✅",
      now,
    });
  }

  await d1Run(
    `UPDATE order_queue SET status = 'completed', updated_at = ? WHERE order_id = ?`,
    now,
    orderId,
  );

  return true;
}

export async function updateOrderStatus(params: {
  orderId: string;
  newStatus: string;
  changedByUserId: string;
  changedByRole: "USER" | "ADMIN" | "SUPPORT_AGENT" | "SYSTEM";
  reason?: string;
  metadata?: Record<string, any>;
}) {
  const { orderId, newStatus, changedByUserId, changedByRole, reason, metadata } = params;
  const order = await getOrder(orderId);
  if (!order) throw new Error("Order not found");

  const oldStatus = order.status;
  const now = new Date().toISOString();

  if (newStatus === "completed") {
    if (isFullyDigitalOrder(order.items)) {
      const { getDeliveryOrderState } = await import("./order-delivery-items.server");
      const delivery = await getDeliveryOrderState(order);
      if (delivery.progress.total > 0) {
        throw new Error("digital_orders_require_verified_delivery_completion");
      }
    }
    const { completeOrder } = await import("./order-completion.server");
    const completed = await completeOrder(order, {
      by: changedByUserId,
      role: changedByRole === "USER" ? "USER" : changedByRole === "SYSTEM" ? "SYSTEM" : "ADMIN",
      note: reason || "Order status changed to completed",
      message: "تم تسليم وإكمال الطلب بنجاح ✅",
      now,
    });
    await createAuditLog(changedByUserId, "update_order_status", "order", orderId, {
      oldStatus,
      newStatus,
      reason,
      metadata,
    });
    return completed.order;
  }

  const next: Order = {
    ...order,
    status: newStatus as any,
    updatedAt: now,
    events: [
      ...order.events,
      { type: "status_changed", at: now, payload: { oldStatus, newStatus, reason } },
    ],
  };
  await saveOrder(next);

  await d1Run(
    `INSERT INTO order_status_history (id, order_id, old_status, new_status, changed_by, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    randomId("osh"),
    orderId,
    oldStatus,
    newStatus,
    changedByUserId,
    reason || null,
    now,
  );

  await d1Run(
    `INSERT INTO order_status_history_v2 (
      id, order_id, old_status, new_status, changed_by_user_id, changed_by_role, reason, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    randomId("oshv2"),
    orderId,
    oldStatus,
    newStatus,
    changedByUserId,
    changedByRole,
    reason || null,
    JSON.stringify(metadata || {}),
    now,
  );

  await createAuditLog(changedByUserId, "update_order_status", "order", orderId, {
    oldStatus,
    newStatus,
    reason,
  });

  return next;
}

/**
 * Checks whether all delivery items in the order have been fulfilled/sent.
 * For orders with multiple games/accounts, every item must be fulfilled.
 */
export function areAllOrderItemsDelivered(order: Order): boolean {
  if (!order.items || order.items.length === 0) return false;
  return order.items.every((item) => {
    if (item.completedAt || item.deliveredAt) return true;
    if (item.kind === "hardware") return Boolean(item.shippedAt || item.deliveredAt);
    // Shared legacy OrderItem fields cannot prove delivery of quantity > 1.
    // This compatibility helper is intentionally conservative; the canonical
    // async decision lives in order_delivery_items.
    if (Math.max(1, Number(item.quantity) || 1) > 1) return false;
    return Boolean(item.verificationCodeSentAt || item.completedAt);
  });
}

/**
 * Auto-completion moved to `order-completion.server.ts`, which owns every way
 * an order can finish — the admin's button, the customer's confirmation and
 * the hour-long timer — so they cannot disagree and none of them can run twice.
 *
 * Re-exported here because the API routes already import it from this module.
 */
export { evaluateOrderAutoCompletion } from "./order-completion.server";
