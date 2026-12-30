import { createFileRoute } from "@tanstack/react-router";
import {
  answerCallbackQuery,
  callTelegram,
  checkChannelSubscription,
  editTelegramMessageText,
  escapeHtml,
  requireWebhookSecret,
  sendTelegramMessage,
  telegramBotStartDeepLink,
  telegramPublicOrigin,
  telegramWebAppUrl,
} from "@/lib/telegram.server";
import { d1First, d1Run, d1RunChanges, ensureTelegramSchema } from "@/lib/d1.server";
import { assignTelegramMemberNo } from "@/lib/member-id.server";
import { constantTimeEqual } from "@/lib/security.server";
import { textBody } from "@/lib/http.server";

/**
 * Telegram Bot webhook.
 */
export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let expected: string;
        try {
          expected = requireWebhookSecret();
        } catch (err) {
          console.error(
            "[telegram:error] webhook rejected: secret not configured.",
            (err as Error).message,
          );
          return new Response("Unauthorized", { status: 401 });
        }

        const provided = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
        if (!provided || !constantTimeEqual(provided, expected)) {
          return new Response("Unauthorized", { status: 401 });
        }

        const length = Number(request.headers.get("content-length") || 0);
        if (length > 1024 * 1024) return new Response("Payload too large", { status: 413 });

        let update: any;
        try {
          update = JSON.parse(await textBody(request, 1024 * 1024));
        } catch (error) {
          return error instanceof Response ? error : new Response("Invalid JSON", { status: 400 });
        }

        try {
          await ensureTelegramSchema();
          await handleUpdate(update);
        } catch (err) {
          console.error("[telegram:error] update handling failed:", (err as Error).message);
          // A non-2xx response asks Telegram to retry instead of silently
          // losing a contact share while D1 is temporarily unavailable.
          return new Response("Temporary failure", { status: 503 });
        }

        return new Response("OK", { status: 200 });
      },
    },
  },
});

/** Replace the subscription prompt in place when the member has just joined. */
async function showMemberMenu(chatId: number, confirmation?: string, messageId?: number) {
  const appUrl = telegramWebAppUrl();
  const text = [
    "🍌 <b>أهلاً بك في بنانتو</b>",
    confirmation,
    "",
    "تابع طلباتك أو راسل فريق الدعم من الأزرار أدناه.",
    "لتصلك تحديثات الطلبات هنا، اربط حسابك من «التحقق عبر تلغرام» في المتجر.",
  ]
    .filter((line) => line !== undefined)
    .join("\n");
  const options = {
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [{ text: "🛍 فتح المتجر", web_app: { url: appUrl } }],
        [
          { text: "📦 طلباتي", web_app: { url: telegramWebAppUrl("orders") } },
          { text: "💬 الدعم", web_app: { url: telegramWebAppUrl("support") } },
        ],
        [
          { text: "🆔 معرّفاتي", callback_data: "get_id" },
          { text: "🌐 فتح الموقع", url: telegramPublicOrigin() },
        ],
      ],
    },
  };
  if (!messageId || !(await editTelegramMessageText(chatId, messageId, text, options))) {
    await sendTelegramMessage(chatId, text, options);
  }
}

// Members may first reach the bot with a verification token or a contest link.
// They should also get the store shortcut without having to send /start again.
async function setMemberMenuButton(chatId: number) {
  const menu = await callTelegram("setChatMenuButton", {
    chat_id: chatId,
    menu_button: { type: "web_app", text: "بنانتو", web_app: { url: telegramWebAppUrl() } },
  });
  if (!menu.ok) console.warn("[telegram:warn] failed to set menu button", menu.error_code);
}

async function handleUpdate(update: any) {
  /*
    Whoever is talking to the bot has not blocked it. A chat recorded as gone
    (`telegram-reach.server.ts`) is reachable again from this message on.
  */
  const heardFrom = update?.message?.chat ?? update?.callback_query?.message?.chat;
  if (heardFrom?.type === "private") {
    const { noteTelegramHeard } = await import("@/lib/telegram-reach.server");
    await noteTelegramHeard(heardFrom.id);
  }

  // 1. Contact sharing (Phone verification)
  const contact = update?.message?.contact;
  if (contact) {
    const tgUserId = String(contact.user_id);
    const tgChatId = update.message.chat.id;
    const tgPhone = contact.phone_number;

    if (
      update.message.chat?.type !== "private" ||
      String(tgChatId) !== String(update.message.from?.id)
    ) {
      return;
    }

    // Verify contact.user_id matches the message sender to prevent fraud
    const senderId = String(update.message.from?.id);
    if (senderId !== tgUserId) {
      return;
    }

    const { processVerificationContact } = await import("@/lib/telegram-link.server");
    const result = await processVerificationContact(tgUserId, tgChatId, tgPhone);

    if (result?.matches) {
      await sendTelegramMessage(tgChatId, "✅ تم التحقق من رقمك. ارجع إلى الموقع لإكمال العملية.", {
        reply_markup: { remove_keyboard: true },
      });
    } else if (result && !result.matches) {
      await sendTelegramMessage(
        tgChatId,
        "رقم تلغرام لا يطابق الرقم الذي أدخلته. تأكد من الرقم والحساب ثم أعد المحاولة.",
        { reply_markup: { remove_keyboard: true } },
      );
    } else {
      await sendTelegramMessage(
        tgChatId,
        "لا توجد جلسة تحقق نشطة. اختر «التحقق عبر تلغرام» في الموقع ثم أعد المحاولة.",
        { reply_markup: { remove_keyboard: true } },
      );
    }
    return;
  }

  // 2. Inline button callbacks
  const callback = update?.callback_query;
  if (callback) {
    // The operator's console gets first refusal on every press, and answers
    // even the ones that are not theirs, so no member's bot ever behaves as if
    // an administrative button exists.
    const { handleAdminCallback } = await import("@/lib/telegram-admin-console.server");
    if (await handleAdminCallback(callback)) return;

    const chatId = callback.message?.chat?.id;
    const userId = callback.from?.id;
    // Member buttons, including old forwarded keyboards, belong in the sender's private chat.
    if (
      !chatId ||
      callback.message?.chat?.type !== "private" ||
      String(chatId) !== String(userId)
    ) {
      if (callback.id) await answerCallbackQuery(callback.id);
      return;
    }

    if (callback.data?.startsWith("verify_sub_")) {
      const target = callback.data.replace("verify_sub_", "");
      const { isMember, error } = await checkChannelSubscription(userId, "@banan_to");
      if (!isMember) {
        if (callback.id) {
          await answerCallbackQuery(callback.id, {
            text: error
              ? "تعذّر التحقق من الاشتراك الآن. حاول مرة أخرى بعد قليل."
              : "اشترك في قناة @banan_to ثم اضغط «تحققت من اشتراكي».",
            show_alert: true,
          });
        }
        return;
      }

      if (callback.id) {
        await answerCallbackQuery(callback.id, {
          text: "✅ تأكّد اشتراكك",
        });
      }

      /*
        The whole reason the member is here.

        They pressed "ربط حساب تلغرام" on the site, opened the deep link, and
        were stopped by the subscription gate — which carried their link token
        into this button. Confirming the subscription and then only opening the
        app is what left them believing they had linked. Resume the token
        first; the welcome below is for a member who arrived with no token to
        resume.
      */
      if (!(await resumeLinkToken(chatId, callback.from, target))) {
        await showMemberMenu(
          chatId,
          "تم التحقق من اشتراكك في القناة بنجاح.",
          callback.message.message_id,
        );
      }
      await setMemberMenuButton(chatId);
      return;
    }

    if (callback.id) await answerCallbackQuery(callback.id);
    if (callback.data === "get_id") {
      const linked = await d1First<{ member_no: string | null }>(
        `SELECT u.member_no FROM telegram_links l JOIN users u ON u.id = l.user_id
         WHERE l.telegram_chat_id = ? AND l.telegram_user_id = ? AND l.verified = 1 LIMIT 1`,
        String(chatId),
        String(userId),
      ).catch(() => null);
      const memberNo = linked?.member_no;
      const id = String(chatId);
      await sendTelegramMessage(
        chatId,
        [
          ...(memberNo ? [`رقم عضويتك في بنانتو  <code>${escapeHtml(memberNo)}</code>`, ""] : []),
          `معرّف تلغرام  <code>${escapeHtml(id)}</code>`,
          "",
          memberNo
            ? "استخدم رقم العضوية مع كلمة المرور لتسجيل الدخول إلى المتجر."
            : "للعثور على رقم عضويتك، راجع حسابك في المتجر أو اربطه بتلغرام.",
        ].join("\n"),
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              ...(memberNo ? [[{ text: "نسخ رقم العضوية", copy_text: { text: memberNo } }]] : []),
              [{ text: "نسخ معرّف تلغرام", copy_text: { text: id } }],
            ],
          },
        },
      );
    }
    return;
  }

  // 3. Messages
  const msg = update?.message;
  if (!msg || !msg.chat?.id) return;

  const chatId = msg.chat.id as number;
  const fromId = msg.from?.id || chatId;
  const text = String(msg.text || "").trim();

  /*
    Group traffic, handled before the private-only gate below drops it.

    That gate is right for the member flow — a bot that answers in a group is a
    bot anyone can make talk — but the admin group is where the operators now
    work, and everything they send there arrived here and was thrown away. The
    binding commands and the support replies both live in this branch.
  */
  if (msg.chat.type === "group" || msg.chat.type === "supergroup") {
    const { handleBindingCommand } = await import("@/lib/telegram-binding-commands.server");
    const bind = await handleBindingCommand(msg);
    if (bind.handled) {
      if (bind.reason !== "bound") {
        console.warn("[telegram:bind] refused", { reason: bind.reason });
      }
      return;
    }

    /*
      Before the reply path: `/selftest` is a command, not a reply to a
      customer, and it must not be forwarded to anyone.
    */
    const { handleSelfTestCommand } = await import("@/lib/telegram-selftest.server");
    const selftest = await handleSelfTestCommand(msg);
    if (selftest.handled) {
      if (selftest.reason !== "sent") {
        console.warn("[telegram:selftest] refused", { reason: selftest.reason });
      }
      return;
    }

    const { handleAdminGroupReply } = await import("@/lib/telegram-support-reply.server");
    await handleAdminGroupReply(msg, update?.update_id);
    return;
  }

  if (msg.chat.type !== "private" || String(msg.from?.id) !== String(chatId)) return;

  /*
    An operator replying to an order or customer card in their private chat.
    Order cards arrive here now, one message per order, and replying to one is
    how the owner answers that customer. Handled before the commands and the
    subscription gate, which are about members, not operators; anything that is
    not such a reply falls through untouched.
  */
  if (msg.reply_to_message) {
    const { handleAdminPrivateReply } = await import("@/lib/telegram-support-reply.server");
    const outcome = await handleAdminPrivateReply(msg, update?.update_id);
    if (outcome === "posted") {
      await sendTelegramMessage(chatId, "✅ وصل ردّك إلى الزبون في محادثة الطلب.", {
        reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
      });
      return;
    }
    if (outcome === "duplicate" || outcome === "empty") return;
  }

  // Operator commands run before the member flow — including the channel
  // subscription gate, which is a member onboarding step and must never stand
  // between the operator and a pending top-up.
  const { handleAdminCommand } = await import("@/lib/telegram-admin-console.server");
  if (await handleAdminCommand(msg)) return;

  const [command, param] = text.split(/\s+/, 2);
  const isStart = /^\/start(?:@\w+)?$/i.test(command);
  const tokenCandidate = isStart ? param : undefined;
  const subCheck = await checkChannelSubscription(fromId, "@banan_to");
  if (!subCheck.isMember) {
    // Telegram limits callback_data to 64 bytes. A longer, valid /start payload
    // can still be replayed intact via the bot link after the member joins.
    const target =
      tokenCandidate && /^[A-Za-z0-9_-]{8,64}$/.test(tokenCandidate) ? tokenCandidate : "main";
    const callbackData = `verify_sub_${target}`;
    const verify =
      callbackData.length <= 64
        ? { callback_data: callbackData }
        : { url: telegramBotStartDeepLink(target) };
    const prompt = subCheck.error
      ? "تعذّر التحقق من الاشتراك الآن. إذا كنت مشتركاً، حاول مرة أخرى بعد قليل."
      : "اشترك في قناة بنانتو ثم اضغط «تحققت من اشتراكي» للمتابعة.";
    await sendTelegramMessage(chatId, `🍌 <b>أهلاً بك في بنانتو</b>\n\n${prompt}`, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "📢 الاشتراك في قناة بنانتو", url: "https://t.me/banan_to" }],
          [{ text: "✅ تحققت من اشتراكي", ...verify }],
        ],
      },
    });
    return;
  }

  if (isStart || /^\/menu(?:@\w+)?$/i.test(command)) {
    if (!(await resumeLinkToken(chatId, msg.from, tokenCandidate))) {
      await showMemberMenu(chatId);
    }
    await setMemberMenuButton(chatId);
    return;
  }

  if (text.toLowerCase() === "test" || text === "اختبار" || text.startsWith("/test")) {
    await sendTelegramMessage(
      chatId,
      `نظام تليجرام يعمل بنجاح! ✅\n\nمعرف الدردشة الخاص بك: <code>${escapeHtml(String(chatId))}</code>`,
      { parse_mode: "HTML" },
    );
  }
}

/**
 * Continue an account link from wherever the member ended up.
 *
 * The linking flow is `/start <token>`, and the `@banan_to` subscription gate
 * sits in front of it. A member who is not yet in the channel never reaches
 * the handler: the gate answers with a subscribe prompt, carries the token
 * into a `verify_sub_<token>` button, and the callback that button fires
 * confirms membership, says "✅ تم التحقق من اشتراكك بنجاح" — and opens the
 * app. The token it was carrying is dropped there. Nothing is written to
 * `telegram_links`, the challenge expires unused, and the member has been
 * told, in as many words, that it worked.
 *
 * That is why members report being linked while no message ever reaches them.
 *
 * So the token's handling lives here, and both entry points call it: `/start`
 * for a member already in the channel, and the subscription callback for one
 * who has just joined. Returns false when there is no token to resume, so the
 * caller can fall through to its ordinary welcome.
 */
async function resumeLinkToken(
  chatId: number,
  from: any,
  tokenCandidate: string | undefined,
): Promise<boolean> {
  const token =
    tokenCandidate && /^[A-Za-z0-9_-]{8,128}$/.test(tokenCandidate) ? tokenCandidate : null;
  // "main" is the placeholder for a plain menu launch.
  if (!token || token === "main") return false;

  // A contest link is a start parameter too, and it is not an account-linking
  // token: without this it fell through to the link handler and the member
  // was told their token was invalid instead of being entered.
  if (/^contest_[a-z0-9]{8,64}$/i.test(token)) {
    const { enterContest } = await import("@/lib/telegram-contests.server");
    const entry = await enterContest(token, from);
    const reply = !entry.ok
      ? entry.reason === "closed"
        ? "⌛ انتهت هذه المسابقة، ترقّب القادمة!"
        : "⚠️ لم نعثر على هذه المسابقة."
      : entry.reason === "already_entered"
        ? `✅ أنت مشارك بالفعل في «${escapeHtml(entry.title ?? "")}».\n👥 عدد المشاركين: ${entry.entries}`
        : `🎉 تم تسجيل مشاركتك في «${escapeHtml(entry.title ?? "")}»!\n🏆 الجائزة: ${escapeHtml(entry.prize ?? "")}\n👥 عدد المشاركين: ${entry.entries}`;
    await sendTelegramMessage(chatId, reply, { parse_mode: "HTML" });
    return true;
  }

  const { bindSessionChat } = await import("@/lib/telegram-link.server");
  const session = await bindSessionChat(token, String(from?.id), chatId);

  if (session) {
    // 1. Send the Mini App button for verified launch
    await sendTelegramMessage(
      chatId,
      "<b>إثبات ملكية الهاتف</b>\nافتح التطبيق ووافق على مشاركة رقمك لإكمال التحقق.",
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: "🍌 فتح إثبات الملكية", web_app: { url: telegramWebAppUrl(token) } }],
          ],
        },
      },
    );

    // 2. Send the native contact sharing button as a persistent fallback
    await sendTelegramMessage(
      chatId,
      "إذا لم يفتح التطبيق، اضغط «مشاركة رقم هاتفي مباشرة» أسفل المحادثة.",
      {
        reply_markup: {
          keyboard: [[{ text: "📱 مشاركة رقم هاتفي مباشرة", request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      },
    );
    return true;
  }

  await handleLinkToken(chatId, from, token);
  return true;
}

async function handleLinkToken(chatId: number, from: any, token: string) {
  const { readLinkToken } = await import("@/lib/telegram-link.server");
  const linkToken = await readLinkToken(token);

  if (!linkToken) {
    await sendTelegramMessage(
      chatId,
      "❌ لم يتم العثور على رمز الربط هذا. يرجى التأكد من الرمز الصحيح أو طلب رمز جديد من الموقع.",
    );
    return;
  }

  if ((linkToken.status ?? "pending") !== "pending") {
    await sendTelegramMessage(chatId, "❌ رمز الربط مستخدم مسبقاً. اطلب رمزاً جديداً من الموقع.");
    return;
  }

  if (Date.parse(linkToken.expires_at) < Date.now()) {
    await d1Run("UPDATE telegram_link_tokens SET status = 'expired' WHERE token = ?", token);
    await sendTelegramMessage(chatId, "❌ رمز الربط انتهت صلاحيته. يرجى طلب رمز جديد من الموقع.");
    return;
  }

  const banantoUserId = linkToken.user_id;

  const owner = await d1First<{ user_id: string }>(
    "SELECT user_id FROM telegram_links WHERE telegram_chat_id = ?",
    chatId,
  );
  if (owner && owner.user_id !== banantoUserId && !owner.user_id.startsWith("guest:")) {
    await d1Run("UPDATE telegram_link_tokens SET status = 'rejected' WHERE token = ?", token);
    await sendTelegramMessage(chatId, "⚠️ حساب Telegram مرتبط مسبقاً بحساب Bananto آخر.");
    return;
  }
  if (owner && owner.user_id !== banantoUserId) {
    await d1Run("DELETE FROM telegram_links WHERE telegram_chat_id = ?", chatId);
  }

  const claimed = await d1RunChanges(
    `UPDATE telegram_link_tokens
        SET status = 'processing', telegram_chat_id = ?, telegram_user_id = ?
      WHERE token = ? AND status = 'pending' AND expires_at > ?`,
    chatId,
    from?.id ? String(from.id) : null,
    token,
    new Date().toISOString(),
  );
  if (claimed !== 1) {
    await sendTelegramMessage(chatId, "❌ رمز الربط مستخدم أو منتهي. اطلب رمزاً جديداً من الموقع.");
    return;
  }

  try {
    const stamp = new Date().toISOString();
    await d1Run(
      `INSERT INTO telegram_links (user_id, telegram_chat_id, telegram_user_id, telegram_username, telegram_phone, verified, linked_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         telegram_chat_id = excluded.telegram_chat_id,
         telegram_user_id = excluded.telegram_user_id,
         telegram_username = excluded.telegram_username,
         telegram_phone = COALESCE(excluded.telegram_phone, telegram_links.telegram_phone),
         verified = 1,
         updated_at = excluded.updated_at`,
      banantoUserId,
      chatId,
      from?.id ? String(from.id) : null,
      from?.username || null,
      null, // phone is not known yet in this flow
      stamp,
      stamp,
    );

    await d1Run(
      `UPDATE telegram_link_tokens
         SET status = 'used', used_at = ?, telegram_chat_id = ?, telegram_user_id = ?
       WHERE token = ? AND status = 'processing'`,
      stamp,
      chatId,
      from?.id ? String(from.id) : null,
      token,
    );

    let memberNo: string | null = null;
    if (!banantoUserId.startsWith("guest:")) {
      try {
        memberNo = await assignTelegramMemberNo(banantoUserId, chatId);
      } catch (err) {
        console.error("[telegram:error] member id derivation failed:", (err as Error).message);
      }
    }

    await sendTelegramMessage(
      chatId,
      memberNo
        ? `✅ <b>تم ربط حسابك ببنانتو</b>\nرقم العضوية  <code>${escapeHtml(memberNo)}</code>\n\nاستخدم هذا الرقم مع كلمة المرور لتسجيل الدخول.`
        : banantoUserId.startsWith("guest:")
          ? "✅ <b>تم ربط تلغرام</b>\n\nارجع إلى المتجر واطلب رمز التحقق لإكمال التسجيل."
          : "✅ <b>تم ربط حسابك ببنانتو</b>\n\nستصلك رموز التحقق وتحديثات طلباتك هنا.",
      {
        parse_mode: "HTML",
        ...(memberNo
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: "نسخ رقم العضوية", copy_text: { text: memberNo } }]],
              },
            }
          : {}),
      },
    );
  } catch (err) {
    console.error("[telegram:error] link failed:", (err as Error).message);
    await sendTelegramMessage(chatId, "❌ حدث خطأ أثناء ربط الحساب. يرجى المحاولة لاحقاً.");
  }
}
