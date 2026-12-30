import { isDigitalOrderKind } from "./delivery-kinds";
import { isVideoUploadUrl } from "./uploads";
import { looksLikeSecret } from "./support/sensitive";
import { readOrderItemSelection, selectionSummary } from "./orderItemSelection";
import { telegramAdminIds } from "./telegram-admin.server";
import {
  adminRoute,
  fallbackRoute,
  findForbiddenSecret,
  redactSecrets,
  routeOptions,
  withRoutePrefix,
  type AdminRoute,
  type AdminNotificationKind,
} from "./telegram-admin-routing.server";
import { recordSendFailure } from "./telegram-send-log.server";
import {
  sendTelegramMessage,
  escapeHtml,
  telegramMiniAppDeepLink,
  telegramPublicOrigin,
} from "./telegram.server";
import { buildRechargeReviewKeyboard } from "./telegram-wallet.server";
import { d1First } from "./d1.server";
import { normalizePhone } from "./phone";
import { gameRequestLabel } from "./gameDetailRequest";
import type { Order, ProductRequest } from "./types";
import { isDollarRechargeMethod, rechargeCredit } from "./exchange-rate";

/**
 * Primary admin Telegram Chat ID.
 *
 * `TELEGRAM_ADMIN_CHAT_ID` may name several operators, comma separated — that
 * is what `telegramAdminIds()` has always documented and what authorisation
 * reads. This function did not: it returned the raw setting, so an owner who
 * added a second operator turned every fallback notification into a send to
 * the chat id `"111111111, 222222222"`, which Telegram answers with "Bad
 * Request: chat not found". Every order, top-up and support message would have
 * been lost for as long as the admin group binding was missing — and the
 * fallback exists precisely for when it is missing.
 *
 * So the parsing rule lives in one place now, and the first configured
 * operator is the primary. Falls back to 6404042791 (@levo_4li) so a fresh
 * deployment still notifies somebody.
 */
export function getAdminTelegramChatId(): string {
  return telegramAdminIds()[0] ?? "6404042791";
}

/**
 * Look up a user's Telegram Chat ID from users table or telegram_links table.
 */
export async function getUserTelegramChatId(userId: string): Promise<string | undefined> {
  if (!userId) return undefined;

  /*
    `telegram_links` is where the mapping actually lives — the table the login
    flow writes when a member connects their account.

    It used to be consulted second, after `SELECT telegram_id FROM users`, and
    `users` has no `telegram_id` column: that statement threw "no such column",
    the one try/catch around both queries swallowed it, and the function
    returned undefined every time it was called. Every per-user Telegram
    message in the app depended on it — order status, game-request updates,
    release alerts — so none of them ever reached anybody. The real table is
    read first now, and the legacy column is its own attempt so a schema that
    lacks it cannot abort the lookup.
  */
  try {
    const link = await d1First<{ telegram_chat_id: string | number }>(
      "SELECT telegram_chat_id FROM telegram_links WHERE user_id = ?",
      userId,
    );
    if (link?.telegram_chat_id) return String(link.telegram_chat_id);
  } catch (err) {
    console.warn("[telegram:notify] telegram_links lookup failed:", err);
  }

  try {
    const user = await d1First<{ telegram_id?: string | number }>(
      "SELECT telegram_id FROM users WHERE id = ?",
      userId,
    );
    if (user?.telegram_id) return String(user.telegram_id);
  } catch {
    // Deployments without the legacy column: not an error, just nothing here.
  }

  /*
    The member is linked, and the link is filed under a phone.

    `telegram_links.user_id` is not always a user id. Someone who verifies
    Telegram before their account exists is filed under the owner key
    `guest:<phone>`, and `adoptGuestTelegramLink` re-keys it when they sign in.
    That adoption runs on the OTP paths only, so a member who arrived another
    way keeps a row nothing will ever look up: linked as far as they can tell,
    and unreachable. Production is carrying such a row right now.

    Matching the member's own phone against the link's is the same criterion
    `adoptGuestTelegramLink` already uses to recognise their row, so this
    recognises exactly what adoption would have — without waiting for a sign-in
    that may never happen, and without rewriting anybody's data.
  */
  try {
    const owner = await d1First<{ phone?: string | null }>(
      "SELECT phone FROM users WHERE id = ?",
      userId,
    );
    const phone = owner?.phone ? normalizePhone(String(owner.phone)) : undefined;
    if (phone) {
      const byPhone = await d1First<{ telegram_chat_id: string | number }>(
        `SELECT telegram_chat_id FROM telegram_links
          WHERE telegram_phone = ? AND telegram_chat_id IS NOT NULL
          ORDER BY updated_at DESC LIMIT 1`,
        phone,
      );
      if (byPhone?.telegram_chat_id) return String(byPhone.telegram_chat_id);
    }
  } catch (err) {
    console.warn("[telegram:notify] phone-keyed link lookup failed:", err);
  }

  return undefined;
}

/** Keep pasted names on one line so they cannot add a fake payment status. */
function customerLine(
  user: { id: string; name?: string; username?: string; phone?: string; email?: string },
  label = "الزبون",
) {
  const rawName = user.name || user.username || "";
  const rawContact = user.phone || user.email || user.id;
  const name = findForbiddenSecret(rawName) ? "" : rawName.replace(/\s+/g, " ").trim();
  const contact = findForbiddenSecret(rawContact)
    ? "محجوب"
    : rawContact.replace(/\s+/g, " ").trim();
  const identity = name && name !== contact ? `${escapeHtml(name)} · ` : "";
  return `${label}  ${identity}<code>${escapeHtml(contact)}</code>`;
}

/** Browser-only admin sections have one action, pointing directly at their queue. */
function reviewButton(text: string, path: string) {
  return {
    inline_keyboard: [[{ text, url: `${telegramPublicOrigin()}${path}`, style: "primary" }]],
  };
}

/** Staff can open the authenticated inbox directly or use the Mini App. */
function conversationButtons(threadId: string, orderId?: string) {
  const inbox = threadId
    ? `/admin?tab=messages&thread=${encodeURIComponent(threadId)}`
    : "/admin?tab=orders";
  return [
    {
      text: threadId ? "فتح المحادثة" : "إدارة الطلبات",
      url: `${telegramPublicOrigin()}${inbox}`,
      style: "primary",
    },
    {
      text: orderId ? "عرض الطلب" : "فتح بالتطبيق",
      url: telegramMiniAppDeepLink(orderId ? `order_${orderId}` : `chat_${threadId}`),
    },
  ];
}

/* =========================================================================
   1. ADMIN NOTIFICATIONS
   ========================================================================= */

/**
 * Notify Admin when a customer places a new order (especially digital accounts).
 */
/**
 * Send one admin notification to wherever its kind belongs.
 *
 * Every admin notification goes through here, so the routing, the topic, the
 * prefix and the secret check are decided once rather than in eight places
 * that would drift.
 *
 * Never throws. A Telegram outage must not fail an order, a top-up or a
 * customer's message — the send is a notification about the thing, not the
 * thing itself.
 */
export interface AdminNotificationResult {
  ok: boolean;
  /** Where it landed, so a reply to it can be traced back. */
  chatId?: string;
  messageId?: number;
  /**
   * Nothing was due, as opposed to something being lost.
   *
   * A notification for an event that does not warrant one is not a failure,
   * and the queue must not retry it five times before giving up.
   */
  skipped?: boolean;
}

/**
 * How to name a destination in a diagnostics table.
 *
 * Not the chat id and not a hash of it. The only thing the table is ever
 * asked is which of the three destinations was chosen — the group with a
 * topic, the group without one, or the single private chat the routing falls
 * back to — and that answer needs no identifier at all.
 */
function routeLabel(route: AdminRoute): string {
  if (!route.isGroup) return "legacy-private-chat";
  return route.messageThreadId ? "group-topic" : "group-no-topic";
}

export async function sendAdminNotification(
  kind: AdminNotificationKind,
  text: string,
  options: Record<string, unknown> = {},
): Promise<AdminNotificationResult> {
  const route = await adminRoute(kind);
  if (!route.chatId) return { ok: false };

  const first = await sendToAdminRoute(kind, route, text, options);
  if (first.ok) return first;

  /*
    One more destination before giving up: the private chat when the group
    refused, the group when the private chat did (an owner who never pressed
    Start, or blocked the bot). The failure above is already recorded.
  */
  const next = await fallbackRoute(kind, route);
  if (!next) return first;
  console.warn("[telegram:admin_notification_fallback]", {
    kind,
    from: routeLabel(route),
    to: routeLabel(next),
  });
  return sendToAdminRoute(kind, next, text, options);
}

async function sendToAdminRoute(
  kind: AdminNotificationKind,
  route: AdminRoute,
  text: string,
  options: Record<string, unknown>,
): Promise<AdminNotificationResult> {
  /*
    Telegram refuses a message over 4096 characters, and refuses it whole.

    A customer's own text is interpolated into these bodies, and the chat input
    accepts up to 4000 characters — so one long message pushed the notification
    past the limit and the admin was told nothing at all. Trimming costs the
    tail of a message the admin can still open in the app; not trimming costs
    the whole notification.
  */
  const TELEGRAM_MESSAGE_LIMIT = 4096;
  const limit = TELEGRAM_MESSAGE_LIMIT - withRoutePrefix(route, "").length;
  let body = text;
  if (body.length > limit) {
    /*
      Cut on a line boundary, and never inside a tag or an entity: a slice
      through `<b>…` or `&amp;` is a message Telegram refuses whole with
      "can't parse entities" — the same total loss the trim exists to avoid.
    */
    let cut = body.slice(0, limit - 60).replace(/[\uD800-\uDBFF]$/u, "");
    const lastBreak = cut.lastIndexOf("\n");
    if (lastBreak > cut.length * 0.6) cut = cut.slice(0, lastBreak);
    cut = cut.replace(/<[^>]*$/, "").replace(/&[^;\s]*$/, "");
    const open = (cut.match(/<(b|i|code|u|s|blockquote)>/g) ?? []).length;
    const closed = (cut.match(/<\/(b|i|code|u|s|blockquote)>/g) ?? []).length;
    if (open !== closed) cut = cut.replace(/<\/?(b|i|code|u|s|blockquote)>/g, "");
    body = `${cut}\n\n… <i>(اختُصرت)</i>`;
  }

  /*
    A group is forwardable, searchable, and joined by whoever is added next.
    A message carrying a password, a one-time code or a key is dropped rather
    than trimmed: one that has to be censored to be sent was assembled wrongly,
    and sending the censored half would hide that.

    The owner's private chat is not that risk, and dropping an order card there
    because a customer's name looked like "password:" loses the order. There
    the text is redacted and sent.
  */
  if (!route.isGroup) body = redactSecrets(body);
  const forbidden = route.isGroup ? findForbiddenSecret(body) : undefined;
  if (forbidden) {
    console.error("[telegram:admin_notification_blocked]", { kind, forbidden });
    await recordSendFailure({
      kind,
      route: routeLabel(route),
      description: `blocked: ${forbidden}`,
    });
    return { ok: false };
  }

  try {
    const res = await sendTelegramMessage(route.chatId, withRoutePrefix(route, body), {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...routeOptions(route),
      ...options,
    });
    if (!res.ok) {
      /*
        `res.error` is only set for the failures this app invents — a missing
        token, a timeout, a socket error. A refusal from Telegram itself
        arrives as `error_code` and `description`, and logging `error` alone
        printed `{ kind: "wallet", error: undefined }`: the one line naming
        which notification was lost said nothing about why. "Bad Request:
        chat not found" and "bot was kicked from the supergroup chat" are
        different problems with different fixes, and neither survived.
      */
      console.warn("[telegram:admin_notification_failed]", {
        kind,
        status: res.status,
        error_code: res.error_code,
        description: res.description,
        error: res.error,
      });
      await recordSendFailure({
        kind,
        route: routeLabel(route),
        ...(typeof res.status === "number" ? { status: res.status } : {}),
        ...(typeof res.error_code === "number" ? { errorCode: res.error_code } : {}),
        description: res.description ?? res.error,
      });
      return { ok: false };
    }
    /*
      The message id is what a reply in Telegram carries back, and it is the
      only thing that can say which customer an admin is answering. Discarding
      it — which this used to do, returning a bare boolean — is what made
      replying from Telegram impossible.
    */
    const messageId = Number((res as { result?: { message_id?: unknown } }).result?.message_id);
    return {
      ok: true,
      chatId: route.chatId,
      ...(Number.isSafeInteger(messageId) && messageId > 0 ? { messageId } : {}),
    };
  } catch (err) {
    console.error("[telegram:admin_notification_threw]", { kind, err });
    await recordSendFailure({
      kind,
      route: routeLabel(route),
      description: `threw: ${err instanceof Error ? err.message : String(err)}`,
    });
    return { ok: false };
  }
}

function paymentLabel(order: Order) {
  if (order.isGift) return "هدية";
  const cash = order.paymentMethod === "cash_on_delivery";
  if (order.paymentStatus === "paid") return cash ? "مدفوع" : "مدفوع من المحفظة";
  if (order.paymentStatus === "rejected") return "الدفع مرفوض";
  if (order.paymentStatus === "review") return "الدفع قيد المراجعة";
  return cash ? "الدفع عند الاستلام" : "بانتظار تأكيد الدفع";
}

export async function notifyAdminNewOrder(params: {
  order: Order;
  user: { id: string; name?: string; phone?: string; email?: string; username?: string };
}): Promise<AdminNotificationResult> {
  const { order, user } = params;

  const currency = !order.currency || order.currency === "IQD" ? "د.ع" : escapeHtml(order.currency);

  const itemsList = order.items
    .map((item, index) => {
      const delivery = isDigitalOrderKind(item.kind) ? "رقمي" : "شحن";
      const edition = item.edition ? ` (${escapeHtml(item.edition)})` : "";
      const selection = selectionSummary(readOrderItemSelection(item.meta));
      return [
        `${index + 1}. <b>${escapeHtml(item.title)}</b>${edition}`,
        selection && escapeHtml(selection),
        `${delivery} · ${item.quantity || 1} × ${item.unitPrice.toLocaleString("en-US")} ${currency}`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");

  const messageText = [
    `<b>طلب جديد</b>  <code>${escapeHtml(order.code)}</code>`,
    `<b>${order.total.toLocaleString("en-US")} ${currency}</b> · ${paymentLabel(order)}`,
    customerLine(user),
    "",
    itemsList,
    ...(order.threadId ? ["", "استخدم «رد» هنا لتوصيل رسالتك إلى الزبون."] : []),
  ].join("\n");

  // The callback prefix takes eight of Telegram's 64 bytes. Longer ids
  // still get both navigation links without making the keyboard invalid.
  const canAcknowledge = order.threadId && /^[A-Za-z0-9_-]{3,56}$/.test(order.id);
  const replyMarkup = {
    inline_keyboard: [
      conversationButtons(order.threadId, order.id),
      ...(canAcknowledge
        ? [[{ text: "إبلاغ الزبون باستلام الطلب", callback_data: `ord:ack:${order.id}` }]]
        : []),
    ],
  };

  const sent = await sendAdminNotification("order", messageText, { reply_markup: replyMarkup });

  /*
    Remember which order this card is about, so replying to it in Telegram —
    private chat or group — reaches this order's conversation and nobody
    else's (telegram-support-reply.server.ts).
  */
  if (sent.ok && sent.chatId && sent.messageId && order.threadId) {
    try {
      const { rememberSupportLink } = await import("./telegram-support-reply.server");
      await rememberSupportLink({
        telegramChatId: sent.chatId,
        telegramMessageId: sent.messageId,
        conversationId: order.threadId,
        userId: user.id,
        orderId: order.id,
      });
    } catch (err) {
      // The card is delivered; losing the reply link must not report it as lost.
      console.warn("[telegram:order_link_not_saved]", err);
    }
  }

  return sent;
}

// Extra cases in customer chat, including pasted logins without field labels.
const PRIVATE_CHAT_PATTERNS = [
  /^\s*\d{4,8}\s*$/m,
  /(?:رمز|كود|\bcode)\s*[:=-]?\s*\d{4,8}(?!\d|-\d)/i,
  /(?:كلم[ةه]\s*(?:السر|المرور)|باسو+رد|\b(?:pass|passwd|pwd|pin|passcode)\b)\s*[:=]/i,
  /[^\s@]@[^\s@]+\.[^\s@]+|(?:密码|密碼|\bbearer\b)\s*\S+/i,
  /(?:^|\s)[\w.-]{3,}[|:;,][\w@!#$%*-]{4,}(?=\s|$)/,
  /(?:^|\s)[\w.-]{3,}\s+(?=\S*[a-z])(?=\S*\d)[\w@!#$%*]{5,}(?=\s|$)/i,
];

/**
 * Check the whole message before escaping or shortening it. A login and its
 * password can span lines, and redacting just the label can expose the value.
 */
function customerMessagePreview(value?: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "";

  const normalized = text
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
  if (
    findForbiddenSecret(normalized) ||
    looksLikeSecret(normalized) ||
    PRIVATE_CHAT_PATTERNS.some((pattern) => pattern.test(normalized))
  ) {
    return "🔒 قد تحتوي الرسالة على بيانات حساسة. افتحها من لوحة الإدارة.";
  }
  // Clip the raw text by code point before HTML escaping to keep entities
  // and emoji intact. Inspect the full message for secrets above.
  const chars = Array.from(text);
  const quote = escapeHtml(chars.slice(0, 420).join(""));
  const suffix = chars.length > 420 ? "… <i>(اختُصرت)</i>" : "";
  return `<blockquote>${quote}${suffix}</blockquote>`;
}

/**
 * Notify Admin when a customer sends a message in human/order/support chat.
 */
export async function notifyAdminCustomerMessage(params: {
  thread: { id: string; subject?: string; orderId?: string; chatType?: string };
  message: { text?: string; imageUrl?: string; senderRole: string };
  user: { id: string; name?: string; phone?: string; username?: string };
}): Promise<AdminNotificationResult> {
  const { thread, message, user } = params;
  /*
    Only a customer's own message is worth telling the admins about. Nothing
    failed here, so it is marked skipped: the queue's retry exists for a
    notification that was lost, not for one that was never due.
  */
  if (message.senderRole !== "user") return { ok: false, skipped: true };

  // Attachments stay behind the authenticated inbox, even when captioned.
  const path = message.imageUrl;
  const attachmentLine = !path
    ? ""
    : isVideoUploadUrl(path)
      ? "🎬 مقطع فيديو — افتحه من لوحة الإدارة."
      : "📎 مرفق — افتحه من لوحة الإدارة.";

  const heading = thread.orderId
    ? `<b>رسالة عن الطلب</b>  <code>${escapeHtml(thread.orderId)}</code>`
    : "<b>رسالة دعم جديدة</b>";
  const content = [attachmentLine, customerMessagePreview(message.text)].filter(Boolean).join("\n");
  const messageText = [
    `${heading}\n${customerLine(user)}`,
    content,
    "استخدم «رد» هنا لتوصيل رسالتك إلى الزبون.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const sent = await sendAdminNotification("support", messageText, {
    reply_markup: { inline_keyboard: [conversationButtons(thread.id, thread.orderId)] },
  });

  /*
    Remember which customer this card is about.

    `reply_to_message.message_id` is the only thing an admin's reply in Telegram
    carries that says which conversation they are answering. Without this row a
    reply has nowhere to go, and guessing from the topic would send one customer
    another customer's answer.
  */
  if (sent.ok && sent.chatId && sent.messageId) {
    const { rememberSupportLink } = await import("./telegram-support-reply.server");
    await rememberSupportLink({
      telegramChatId: sent.chatId,
      telegramMessageId: sent.messageId,
      conversationId: thread.id,
      userId: user.id,
      ...(thread.orderId ? { orderId: thread.orderId } : {}),
    });
  }

  return sent;
}

export { buildRechargeReviewKeyboard };

/**
 * A customer asked to speak to a person.
 *
 * This was the one admin-facing event that notified nobody at all. The
 * escalation created a `GENERAL_SUPPORT` thread with `needsAdmin: true` and
 * returned, and an admin only found out if the customer then typed something
 * into it — so a request that went unanswered looked, from the shop's side,
 * exactly like a request that was never made.
 */
export async function notifyAdminHumanSupportRequest(params: {
  threadId: string;
  user: { id: string; name?: string; username?: string };
  /** What the customer was talking about when they asked. Optional. */
  lastUserText?: string;
}): Promise<AdminNotificationResult> {
  const { threadId, user } = params;
  const text = [
    `<b>طلب التحدث مع موظف</b>\n${customerLine(user)}`,
    customerMessagePreview(params.lastUserText),
  ]
    .filter(Boolean)
    .join("\n\n");

  return sendAdminNotification("support", text, {
    reply_markup: { inline_keyboard: [conversationButtons(threadId)] },
  });
}

export async function notifyAdminWalletTopUp(params: {
  requestId: string;
  amount: number;
  method: string;
  user: { id: string; name?: string; phone?: string };
  proofUrl?: string;
  hasEshopCode?: boolean;
}): Promise<AdminNotificationResult> {
  const { requestId, amount, method, user, proofUrl } = params;
  const hasEshopCode = method === "eshop_card" && params.hasEshopCode === true;

  const methodLabel =
    method === "zain_cash"
      ? "زين كاش"
      : method === "rafidain"
        ? "مصرف الرافدين / الماستر"
        : method === "crypto"
          ? "باينانس باي / USDT"
          : method === "eshop_card"
            ? "بطاقة eShop"
            : method;

  /*
    A card or a crypto transfer is entered in dollars; labelling it «د.ع» told
    the reviewer a $20 card was twenty dinars. Show the dollars and what the
    wallet will actually receive (bonus included) at the shop's rate.
  */
  let amountLine = `<b>${amount.toLocaleString("en-US")} د.ع</b>`;
  let expectedIqd: number | undefined;
  if (isDollarRechargeMethod(method)) {
    // Imported here: db.server imports this module, so a static import would be a cycle.
    const settings = await import("./db.server")
      .then((db) => db.getStoreSettings())
      .catch(() => ({}) as Record<string, unknown>);
    const credit = rechargeCredit(method, amount, settings);
    if (credit.dollars) {
      expectedIqd = credit.credited;
      amountLine =
        `<b>$${amount.toLocaleString("en-US")}</b> · يضاف للمحفظة <b>${Math.floor(credit.credited).toLocaleString("en-US")} د.ع</b>\n` +
        `سعر الصرف ${credit.rate.toLocaleString("en-US")} د.ع` +
        (credit.bonusPercent ? ` · مكافأة ${credit.bonusPercent}%` : "");
    }
  }

  const messageText = [
    `<b>طلب تعبئة المحفظة</b> · ${escapeHtml(methodLabel)}`,
    amountLine,
    customerLine(user),
    hasEshopCode && "راجع كود eShop قبل الموافقة.",
    proofUrl && "إيصال الدفع مرفق بالطلب.",
    `رقم الطلب  <code>${escapeHtml(requestId)}</code>`,
  ]
    .filter(Boolean)
    .join("\n");

  const replyMarkup = buildRechargeReviewKeyboard(requestId, hasEshopCode, expectedIqd);

  return sendAdminNotification("wallet", messageText, { reply_markup: replyMarkup });
}

/**
 * Notify Admin when a user submits a game request.
 */
/* Game requests are an administrative ask, not an order. They go to General. */
export async function notifyAdminGameRequest(params: {
  request: ProductRequest;
  user: { id: string; name?: string; phone?: string };
}): Promise<AdminNotificationResult> {
  const { request, user } = params;

  /*
    What was actually asked for.

    Every request used to arrive headed «طلب توفير لعبة» — a request to stock
    something the shop does not sell — which was true while that was the only
    kind. It is not any more: a listing published with a name and a price
    carries three buttons, and «أضف تفاصيل اللعبة» on a game already on sale is
    not a sourcing request. An admin reading a queue of them could not tell one
    from another, or from a genuine «please stock this».
  */
  const heading = gameRequestLabel(request.requestType) || "طلب توفير لعبة / منتج";
  const messageText = [
    `<b>${escapeHtml(heading)}</b>`,
    `${escapeHtml(redactSecrets(request.productName))} · ${escapeHtml(request.platform || "Nintendo Switch")}`,
    customerLine(user),
    request.notes && `\n${escapeHtml(redactSecrets(request.notes))}`,
  ]
    .filter(Boolean)
    .join("\n");

  // The admin queue selects this specific request after sign-in.
  return sendAdminNotification("general", messageText, {
    reply_markup: reviewButton(
      "مراجعة طلب اللعبة",
      `/admin?tab=game_requests&gameRequest=${encodeURIComponent(request.id)}`,
    ),
  });
}

/**
 * Notify Admin when a customer submits a disc trade / exchange request.
 */
export async function notifyAdminDiscTrade(params: {
  tradeId: string;
  gameName: string;
  platform: string;
  finalIqd?: number | null;
  isCustom?: boolean;
  user: { id: string; name?: string; phone?: string };
}): Promise<AdminNotificationResult> {
  const { tradeId, gameName, platform, finalIqd, isCustom, user } = params;

  const valuationText =
    isCustom || finalIqd == null
      ? "بانتظار التسعير اليدوي"
      : `التقييم  <b>${finalIqd.toLocaleString("en-US")} د.ع</b>`;
  const messageText = [
    `<b>طلب مقايضة</b>  <code>${escapeHtml(tradeId)}</code>`,
    `${escapeHtml(redactSecrets(gameName))} · ${escapeHtml(platform)}`,
    valuationText,
    customerLine(user),
  ].join("\n");

  return sendAdminNotification("general", messageText, {
    reply_markup: reviewButton("مراجعة المقايضات", "/admin?tab=services_disc_trades"),
  });
}

/**
 * Tell the store a member has put a second-hand item up for review.
 *
 * The listing is already paid for and already waiting; this only shortens the
 * time before someone looks at it. A Telegram failure is logged and swallowed —
 * the submission is the transaction, and losing it because a bot token expired
 * would be absurd.
 */
export async function notifyAdminUsedListing(params: {
  listingId: string;
  title: string;
  priceIqd: number;
  conditionGrade?: string | null;
  usedType?: string | null;
  user: { id: string; name?: string; phone?: string };
}): Promise<AdminNotificationResult> {
  const { listingId, title, priceIqd, conditionGrade, usedType, user } = params;

  const details = [usedType, conditionGrade].filter(Boolean).join(" · ");
  const messageText = [
    `<b>عرض مستعمل للمراجعة</b>  <code>${escapeHtml(listingId)}</code>`,
    `${escapeHtml(redactSecrets(title))} · <b>${Math.round(priceIqd).toLocaleString("en-US")} د.ع</b>`,
    details && escapeHtml(details),
    customerLine(user, "البائع"),
  ]
    .filter(Boolean)
    .join("\n");

  return sendAdminNotification("general", messageText, {
    reply_markup: reviewButton("مراجعة عروض المستعمل", "/admin?tab=used_listings"),
  });
}

/* =========================================================================
   2. USER NOTIFICATIONS
   ========================================================================= */

/**
 * An order moved, and its customer is told: the admin routes' door into
 * `notifyMember`, which decides the channel, sends it once and retries it.
 *
 * `statusText` is the state in the customer's words; a cancellation that gave
 * the money back says so in it. Returns whether the notice was accepted.
 */
export async function notifyUserOrderStatus(params: {
  userId: string;
  order: Order;
  statusText?: string;
}): Promise<boolean> {
  const { userId, order, statusText } = params;
  const { notifyMember } = await import("./member-notify.server");
  const ref = { userId, orderId: order.id, orderCode: String(order.code ?? "") };
  const refunded = /تمت إعادة/.test(statusText ?? "");

  const outcome = await notifyMember(
    refunded
      ? // «ملغى ❌ — تمت إعادة …»: the title already says it was cancelled.
        { ...ref, type: "order_refunded", statusText: String(statusText).replace(/^.*?—\s*/, "") }
      : order.status === "cancelled"
        ? { ...ref, type: "order_cancelled" }
        : order.status === "completed"
          ? { ...ref, type: "order_completed" }
          : {
              ...ref,
              type: "order_status",
              ...(statusText ? { statusText: `الحالة الآن: ${statusText}` } : {}),
            },
  );
  return outcome === "sent" || outcome === "duplicate";
}

/**
 * Tells the owner that WhatsApp verification has stopped working.
 *
 * Signup can die silently. The provider rejects the store's credential, every
 * customer who picks WhatsApp is told to «try later», the failure is written
 * to a Worker log nobody reads, and the first the owner hears of it is a
 * customer complaining — which is exactly how the outage this was written for
 * came to light.
 *
 * Deliberately narrow about what it carries: the failure kind and the HTTP
 * status the provider answered with. No API key, no phone number, no code, no
 * customer identity — a message about broken authentication must not become a
 * second place credentials live.
 */
export async function notifyAdminOtpChannelDown(params: {
  channel: "whatsapp" | "telegram";
  errorCode?: string;
  status?: number;
}): Promise<AdminNotificationResult> {
  const { channel, errorCode, status } = params;

  /*
    A rejected credential and a provider outage need different actions from the
    owner, so they are not collapsed into one sentence.
  */
  const rejected = status === 401 || status === 403;
  const otpiqCause: Record<string, string> = {
    OTPIQ_AUTH_FAILED: "otpiq رفض المفتاح — تحقّق من OTPIQ_API_KEY في Cloudflare.",
    OTPIQ_NO_CREDIT: "رصيد otpiq لا يكفي — اشحن الرصيد من app.otpiq.com.",
    OTPIQ_SPENDING_LIMIT: "وصل مشروع otpiq إلى حد الصرف — ارفع الحد من app.otpiq.com.",
    OTPIQ_TRIAL_MODE:
      "حساب otpiq تجريبي ويرسل إلى رقمك فقط — أضف رصيداً من app.otpiq.com ليصل إلى الزبائن.",
  };
  const cause =
    channel === "telegram"
      ? "راجع إعدادات البوت وسجل أخطاء الإرسال."
      : (otpiqCause[errorCode ?? ""] ??
        (rejected
          ? "رفض المزوّد مفتاح الخدمة. راجع اشتراك WaSender واتصال جلسة واتساب."
          : "لم يقبل المزوّد الإرسال. قد تكون الخدمة متوقفة مؤقتاً."));

  const text = [
    `<b>تعذّر إرسال رمز التحقق عبر ${channel === "whatsapp" ? "واتساب" : "تلغرام"}</b>`,
    cause,
    "",
    `رمز الخطأ  <code>${escapeHtml(errorCode ?? "UNKNOWN")}</code>`,
    ...(status ? [`حالة المزوّد  <code>${status}</code>`] : []),
    ...(channel === "whatsapp" ? ["", "يُوجَّه الزبائن تلقائياً إلى التحقق عبر تلغرام."] : []),
  ].join("\n");

  return sendAdminNotification("general", text);
}
