/**
 * Where an order really stands, who it is waiting for, and the next step.
 *
 * The status column says «processing» from the moment an order is paid until
 * everything on it is handed over, so «قيد التجهيز» was the answer to a
 * customer whose account had arrived an hour earlier and whose own screenshot
 * was what everyone was waiting for. The stage is read from the lines instead.
 */
import { isDigitalOrderKind } from "../delivery-kinds";
import { pick, type Copy } from "./language";
import type { SafeOrder, SafeOrderItem, SupportLang } from "./types";

export type OrderStage =
  | "unpaid"
  | "payment_review"
  | "payment_rejected"
  | "needs_address"
  | "preparing"
  | "partly"
  | "send_proof"
  | "code_due"
  | "confirm"
  | "problem"
  | "shipping"
  | "done"
  | "cancelled";

export type WaitingOn = "customer" | "shop" | "courier" | "nobody";

const CODE_KINDS = new Set(["digital_code", "code", "gift_card"]);

const handedOver = (item: SafeOrderItem) =>
  item.delivery ? item.delivery === "delivered" : Boolean(item.credsSentAt);

export function orderStage(order: SafeOrder): OrderStage {
  if (order.status === "cancelled") return "cancelled";
  if (order.status === "completed") return "done";
  if (order.status === "delivery_issue" || order.items.some((item) => item.delivery === "problem"))
    return "problem";
  if (!order.cashOnDelivery && order.paymentStatus !== "paid") {
    if (order.paymentStatus === "review") return "payment_review";
    if (order.paymentStatus === "rejected") return "payment_rejected";
    return "unpaid";
  }
  if (order.status === "awaiting_customer_confirmation") return "confirm";

  const digital = order.items.filter((item) => isDigitalOrderKind(item.kind));
  const physical = order.items.filter((item) => !isDigitalOrderKind(item.kind));
  const accounts = digital.filter((item) => !CODE_KINDS.has(item.kind) && item.credsSentAt);

  // What the shop owes comes before what the customer owes.
  if (accounts.some((item) => item.proofAt && !item.codeSentAt && !item.completedAt))
    return "code_due";
  if (accounts.some((item) => !item.proofAt && !item.codeSentAt && !item.completedAt))
    return "send_proof";
  if (digital.length) {
    const ready = digital.filter(handedOver).length;
    if (ready < digital.length)
      return ready > 0 || digital.some((item) => item.delivery === "partial")
        ? "partly"
        : "preparing";
    if (!physical.length) return "confirm";
  }
  if (order.needsAddress && !order.hasAddress) return "needs_address";
  if (physical.length && (order.status === "delivering" || physical.every((item) => item.shippedAt)))
    return "shipping";
  return "preparing";
}

export const WAITING_ON: Record<OrderStage, WaitingOn> = {
  unpaid: "customer",
  payment_review: "shop",
  payment_rejected: "customer",
  needs_address: "customer",
  preparing: "shop",
  partly: "shop",
  send_proof: "customer",
  code_due: "shop",
  confirm: "customer",
  problem: "shop",
  shipping: "courier",
  done: "nobody",
  cancelled: "nobody",
};

/** Still something to do on it. */
export const isOpenOrder = (order: SafeOrder) =>
  order.status !== "completed" && order.status !== "cancelled";

/** Every line is handed over in the chat: the 24-hour rule is about these. */
export const isDigitalOrder = (order: SafeOrder) =>
  order.items.length > 0 &&
  order.items.every((item) => isDigitalOrderKind(item.kind) && item.kind !== "preorder");

/** Titles of an order, short: the first two and how many more. */
export function orderItemsLine(order: SafeOrder, lang: SupportLang): string {
  const names = order.items.map((item) =>
    item.quantity > 1 ? `${item.title} ×${item.quantity}` : item.title,
  );
  const comma = lang === "en" || lang === "tr" ? ", " : "، ";
  const first = names.slice(0, 2).join(comma);
  const more = names.length - 2;
  if (more <= 0) return first;
  return pick(lang, {
    ar: `${first} و${more} غيرها`,
    en: `${first} and ${more} more`,
    ku: `${first} و ${more}ی تر`,
    tr: `${first} ve ${more} ürün daha`,
  });
}

/** The stage in two or three words, for staff and for the model's facts. */
export const STAGE_LABEL: Record<OrderStage, Copy> = {
  unpaid: { ar: "بانتظار الدفع", en: "waiting for payment" },
  payment_review: { ar: "الدفع قيد المراجعة", en: "payment proof under review by the team" },
  payment_rejected: { ar: "إثبات الدفع مرفوض", en: "payment proof rejected" },
  needs_address: { ar: "ينقصه عنوان التوصيل", en: "delivery address missing" },
  preparing: { ar: "قيد التجهيز عند الفريق", en: "paid, the team is preparing it" },
  partly: { ar: "تسلّم جزء منه", en: "partly delivered, the team is preparing the rest" },
  send_proof: {
    ar: "البيانات مُرسلة، بانتظار صورة شاشة الرمز من الزبون",
    en: "account details sent; the customer must sign in and send a photo of the code screen",
  },
  code_due: {
    ar: "وصلت صورة الزبون، بانتظار إرسال رمز التحقق",
    en: "the customer's photo arrived; the team owes the verification code",
  },
  confirm: {
    ar: "مسلَّم، بانتظار تأكيد الاستلام",
    en: "fully delivered; the customer can confirm receipt or report a problem",
  },
  problem: { ar: "بلاغ مشكلة مفتوح", en: "a reported problem is open with the team" },
  shipping: { ar: "طلع للتوصيل", en: "out for delivery" },
  done: { ar: "مكتمل", en: "completed" },
  cancelled: { ar: "ملغى", en: "cancelled" },
};

/** The stage in full, as the customer is told it: what it is, who acts, what comes next. */
export function stageText(order: SafeOrder, lang: SupportLang): string {
  const code = order.code;
  const items = orderItemsLine(order, lang);
  const isCode = order.items.length > 0 && order.items.every((item) => CODE_KINDS.has(item.kind));
  const digital = order.items.every((item) => isDigitalOrderKind(item.kind));
  const where = order.addressSummary ?? "";
  const ready = order.items.reduce((sum, item) => sum + (item.deliveredCount ?? 0), 0);
  const all = order.items.reduce((sum, item) => sum + (item.expectedCount ?? item.quantity), 0);

  switch (orderStage(order)) {
    case "unpaid":
      return pick(lang, {
        ar: `طلبك ${code} (${items}) بعده ما اندفع، فما يبدأ تجهيزه. الدفع من رصيد محفظتك: عبّيها من (/wallet) وبعدها كمّل الطلب من «طلباتي» (/orders).`,
        en: `Order ${code} (${items}) isn't paid yet, so preparation hasn't started. It's paid from your wallet balance: top up at (/wallet), then finish it from "My orders" (/orders).`,
        ku: `داواکاری ${code} (${items}) هێشتا پارەی نەدراوە، بۆیە ئامادەکردنی دەستی پێ نەکردووە. پارەکە لە جزدانەکەتەوە دەدرێت: لە (/wallet) پڕی بکەرەوە، پاشان لە «داواکارییەکانم» (/orders) تەواوی بکە.`,
        tr: `${code} numaralı siparişiniz (${items}) henüz ödenmedi, hazırlık başlamadı. Cüzdanınızı (/wallet) sayfasından doldurup siparişi (/orders) sayfasından tamamlayın.`,
      });
    case "payment_review":
      return pick(lang, {
        ar: `إثبات الدفع مال طلبك ${code} (${items}) وصلنا وهو قيد المراجعة عند الفريق. أول ما يتأكد يبدأ التجهيز، وما مطلوب منك شي هسه.`,
        en: `We have the payment proof for order ${code} (${items}) and the team is checking it. Preparation starts once it's confirmed; nothing is needed from you now.`,
        ku: `بەڵگەی پارەدانی داواکاری ${code} (${items}) گەیشتووە و تیمەکە پێداچوونەوەی بۆ دەکات. کە پشتڕاست کرایەوە ئامادەکردن دەست پێ دەکات، ئێستا هیچ پێویست نییە بیکەیت.`,
        tr: `${code} siparişinin ödeme belgesi bize ulaştı, ekip kontrol ediyor. Onaylanınca hazırlık başlar; şu an yapmanız gereken bir şey yok.`,
      });
    case "payment_rejected":
      return pick(lang, {
        ar: `إثبات الدفع مال طلبك ${code} انرفض. دز بمحادثة الطلب صورة أوضح يبين بيها المبلغ والتاريخ ورقم العملية.`,
        en: `The payment proof for order ${code} was rejected. Send a clearer picture in the order chat, showing the amount, the date and the transaction number.`,
        ku: `بەڵگەی پارەدانی داواکاری ${code} ڕەتکرایەوە. لە چاتی داواکارییەکە وێنەیەکی ڕوونتر بنێرە کە بڕ و بەروار و ژمارەی مامەڵەکەی تێدا دیار بێت.`,
        tr: `${code} siparişinin ödeme belgesi reddedildi. Sipariş sohbetine tutarın, tarihin ve işlem numarasının göründüğü daha net bir görsel gönderin.`,
      });
    case "needs_address":
      return pick(lang, {
        ar: `طلبك ${code} (${items}) ينقصه عنوان التوصيل. دز: المحافظة، المنطقة، أقرب نقطة دالة، ورقم الهاتف.`,
        en: `Order ${code} (${items}) needs a delivery address. Send your city, area, nearest landmark and phone number.`,
        ku: `داواکاری ${code} (${items}) ناونیشانی گەیاندنی نییە. پارێزگا، ناوچە، نزیکترین شوێنی ناسراو و ژمارەی مۆبایل بنێرە.`,
        tr: `${code} siparişi (${items}) için teslimat adresi gerekli: il, ilçe, yakın bir nokta ve telefon yazın.`,
      });
    case "preparing":
      return digital
        ? pick(lang, {
            ar: `طلبك ${code} (${items}) مدفوع وقيد التجهيز عند الفريق. أول ما يجهز ${isCode ? "يوصلك الكود" : "توصلك بيانات الحساب"} بمحادثة الطلب، وما مطلوب منك شي هسه.`,
            en: `Order ${code} (${items}) is paid and the team is preparing it. ${isCode ? "The code" : "The account details"} will be in the order chat once it's ready; nothing is needed from you now.`,
            ku: `داواکاری ${code} (${items}) پارەی دراوە و تیمەکە ئامادەی دەکات. کە ئامادە بوو ${isCode ? "کۆدەکە" : "زانیاریی هەژمارەکە"} لە چاتی داواکارییەکە دەگات، ئێستا هیچ پێویست نییە بیکەیت.`,
            tr: `${code} siparişi (${items}) ödendi, ekip hazırlıyor. Hazır olunca ${isCode ? "kod" : "hesap bilgileri"} sipariş sohbetine gelir; şu an yapmanız gereken bir şey yok.`,
          })
        : pick(lang, {
            ar: `طلبك ${code} (${items}) قيد التجهيز للتوصيل${where ? ` إلى ${where}` : ""}. ما مطلوب منك شي هسه.`,
            en: `Order ${code} (${items}) is being prepared for delivery${where ? ` to ${where}` : ""}. Nothing is needed from you now.`,
            ku: `داواکاری ${code} (${items}) بۆ گەیاندن ئامادە دەکرێت${where ? ` بۆ ${where}` : ""}. ئێستا هیچ پێویست نییە بیکەیت.`,
            tr: `${code} siparişi (${items}) teslimat için hazırlanıyor${where ? ` (${where})` : ""}. Şu an yapmanız gereken bir şey yok.`,
          });
    case "partly":
      return pick(lang, {
        ar: `طلبك ${code}: تسلّم ${ready} من ${all}، والباقي قيد التجهيز عند الفريق ويوصلك بمحادثة الطلب.`,
        en: `Order ${code}: ${ready} of ${all} delivered. The team is preparing the rest and it will arrive in the order chat.`,
        ku: `داواکاری ${code}: ${ready} لە ${all} گەیشتووە، ئەوانی تر تیمەکە ئامادەیان دەکات و لە چاتی داواکارییەکە دەگەن.`,
        tr: `${code} siparişi: ${all} üründen ${ready} tanesi teslim edildi, kalanı hazırlanıyor ve sipariş sohbetine gelecek.`,
      });
    case "send_proof":
      return pick(lang, {
        ar: `بيانات الحساب مال طلبك ${code} (${items}) وصلتك بمحادثة الطلب. الخطوة الجاية عندك: سجّل الدخول بالجهاز، ولما تطلع شاشة الرمز خلّ الشاشة مفتوحة ودز لقطة شاشة بمحادثة الطلب حتى يوصلك رمز التحقق.`,
        en: `The account details for order ${code} (${items}) are in the order chat. The next step is yours: sign in on the console, and when the code screen appears send a photo of it in the order chat so the team can send the verification code.`,
        ku: `زانیاریی هەژماری داواکاری ${code} (${items}) لە چاتی داواکارییەکە گەیشتووە. هەنگاوی داهاتوو لای تۆیە: لە ئامێرەکە بچۆ ژوورەوە، کە شاشەی کۆد دەرکەوت وێنەکەی لە چاتی داواکارییەکە بنێرە تا کۆدی پشتڕاستکردنەوەت بۆ بنێردرێت.`,
        tr: `${code} siparişinin hesap bilgileri sipariş sohbetinde. Sıradaki adım sizde: konsolda giriş yapın, kod ekranı çıkınca fotoğrafını sipariş sohbetine gönderin, ekip doğrulama kodunu yollasın.`,
      });
    case "code_due":
      return pick(lang, {
        ar: `صورتك لطلب ${code} (${items}) وصلت، والدور علينا: الفريق يرسل رمز التحقق بمحادثة الطلب. خلّي شاشة الرمز مفتوحة ولا تضغط Resend.`,
        en: `We have your photo for order ${code} (${items}) and it's our turn: the team sends the verification code in the order chat. Keep the code screen open and don't press Resend.`,
        ku: `وێنەکەت بۆ داواکاری ${code} (${items}) گەیشت و نۆرەی ئێمەیە: تیمەکە کۆدی پشتڕاستکردنەوە لە چاتی داواکارییەکە دەنێرێت. شاشەی کۆد بە کراوەیی بهێڵەرەوە و Resend دامەگرە.`,
        tr: `${code} siparişi için fotoğrafınız ulaştı, sıra bizde: ekip doğrulama kodunu sipariş sohbetine gönderecek. Kod ekranını açık tutun, Resend'e basmayın.`,
      });
    case "confirm":
      return pick(lang, {
        ar: `طلبك ${code} (${items}) تسلّم كامل. إذا كلشي يشتغل وياك اضغط «تم استلام الطلب» بمحادثة الطلب، وإذا أكو مشكلة اضغط «لدي مشكلة في التسليم».`,
        en: `Order ${code} (${items}) is fully delivered. If everything works, tap "Confirm order received" in the order chat; if not, tap "Report a delivery issue".`,
        ku: `داواکاری ${code} (${items}) بە تەواوی گەیشتووە. ئەگەر هەموو شتێک کار دەکات لە چاتی داواکارییەکە دوگمەی وەرگرتن دابگرە، ئەگەر کێشەیەک هەبوو دوگمەی کێشەی ڕادەستکردن دابگرە.`,
        tr: `${code} siparişi (${items}) tamamen teslim edildi. Her şey çalışıyorsa sipariş sohbetinde teslim aldığınızı onaylayın; sorun varsa teslimat sorunu bildirin.`,
      });
    case "problem":
      return pick(lang, {
        ar: `بلاغ المشكلة على طلبك ${code} (${items}) مفتوح عند الفريق، والرد يجيك بمحادثة الطلب. إذا عندك تفاصيل أو صورة زيادة، دزها هناك.`,
        en: `The problem reported on order ${code} (${items}) is open with the team, and the reply comes in the order chat. If you have more details or a photo, send them there.`,
        ku: `کێشەی ڕاپۆرتکراوی داواکاری ${code} (${items}) لای تیمەکە کراوەیە و وەڵام لە چاتی داواکارییەکە دێت. ئەگەر وردەکاری یان وێنەی زیاترت هەیە لەوێ بینێرە.`,
        tr: `${code} siparişi için bildirilen sorun ekipte açık, yanıt sipariş sohbetine gelecek. Ek bilgi veya görseliniz varsa oraya gönderin.`,
      });
    case "shipping":
      return pick(lang, {
        ar: `طلبك ${code} (${items}) طلع للتوصيل وهو بالطريق${where ? ` إلى ${where}` : ""}. خلّي هاتفك قريب منك.`,
        en: `Order ${code} (${items}) is out for delivery${where ? ` to ${where}` : ""}. Keep your phone nearby.`,
        ku: `داواکاری ${code} (${items}) لە ڕێگادایە${where ? ` بۆ ${where}` : ""}. مۆبایلەکەت لە نزیکت بێت.`,
        tr: `${code} siparişi (${items}) yolda${where ? ` (${where})` : ""}. Telefonunuz yakınınızda olsun.`,
      });
    case "done":
      return pick(lang, {
        ar: `طلبك ${code} (${items}) مكتمل ومسلَّم. إذا بيه مشكلة، كلّي شنو يطلعلك.`,
        en: `Order ${code} (${items}) is completed and delivered. If something is wrong with it, tell me what you see.`,
        ku: `داواکاری ${code} (${items}) تەواو بووە و ڕادەست کراوە. ئەگەر کێشەیەکی هەیە، پێم بڵێ چیت بۆ دەردەکەوێت.`,
        tr: `${code} siparişi (${items}) tamamlandı ve teslim edildi. Bir sorun varsa ne gördüğünüzü yazın.`,
      });
    case "cancelled":
      return pick(lang, {
        ar: `طلبك ${code} (${items}) ملغى. الطلب المدفوع من المحفظة يرجع مبلغه لنفس المحفظة، وتشوفه بصفحة المحفظة (/wallet).`,
        en: `Order ${code} (${items}) is cancelled. An order paid from the wallet goes back to the same wallet; you can see it on the wallet page (/wallet).`,
        ku: `داواکاری ${code} (${items}) هەڵوەشێنراوەتەوە. پارەی داواکارییەک کە لە جزدانەوە درابێت بۆ هەمان جزدان دەگەڕێتەوە، لە پەڕەی جزدان (/wallet) دەیبینیت.`,
        tr: `${code} siparişi (${items}) iptal edildi. Cüzdandan ödenen siparişin tutarı aynı cüzdana döner; (/wallet) sayfasında görebilirsiniz.`,
      });
  }
}
