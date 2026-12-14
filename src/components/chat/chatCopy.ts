import { tr, useI18n } from "@/i18n";

/**
 * Chat lines that are not in the shared dictionary yet.
 *
 * Each carries its Arabic and its English. An Arabic reader gets the Arabic;
 * anyone else gets the shared table's row for that Arabic when one is added
 * (Kurdish and Turkish included), and the English until then — never the
 * Arabic, which is what a missing `tr()` key would show them.
 */
export type Copy = { ar: string; en: string };

export function say(copy: Copy): string {
  const lang = useI18n.getState().lang;
  if (lang === "ar") return copy.ar;
  const shared = tr(copy.ar);
  return shared && shared !== copy.ar ? shared : copy.en;
}

export const CHAT_COPY = {
  bot: { ar: "الدعم الآلي", en: "Automated support" },
  /*
    Every staff reply is signed by the team, never by the staff member
    (owner, 2026-12-15); the assistant keeps «الدعم الآلي».
  */
  team: { ar: "فريق بنانا ستور", en: "Bananto team" },
  reconnecting: { ar: "جاري إعادة الاتصال…", en: "Reconnecting…" },
  waitingForAdmin: { ar: "بانتظار المشرف", en: "Waiting for an agent" },
  replyHere: { ar: "سيصلك الرد هنا", en: "The reply will arrive here" },
  teamAway: { ar: "فريق الدعم خارج ساعات العمل", en: "The team is outside working hours" },
  workingHours: { ar: "ساعات العمل", en: "Working hours" },
  humanSupport: { ar: "الدعم البشري", en: "Human support" },
  connectingToTeam: { ar: "جاري تحويلك للإدارة", en: "Connecting you to the team" },
  sendFailed: { ar: "لم تُرسل", en: "Not sent" },
  retry: { ar: "إعادة المحاولة", en: "Try again" },
  messageNotSent: { ar: "تعذر إرسال الرسالة. حاول مرة أخرى.", en: "The message was not sent. Try again." },
  reRecord: {
    ar: "لم يكتمل رفع التسجيل. سجّل الرسالة الصوتية من جديد.",
    en: "The recording did not finish uploading. Record it again.",
  },
  olderMessage: {
    ar: "هذه الرسالة أقدم مما هو معروض. اضغط «تحميل الرسائل السابقة» ثم ابحث مجدداً.",
    en: "That message is older than what is shown. Load earlier messages, then search again.",
  },
  alreadyWithBot: { ar: "أنت الآن مع الرد الآلي — اكتب سؤالك هنا.", en: "You're with automated support — ask here." },
  reportIssueTitle: { ar: "مشكلة في التسليم", en: "A delivery problem" },
  reportIssueHint: {
    ar: "صف المشكلة باختصار، وسنوقف الإكمال التلقائي ونحوّل الطلب للإدارة.",
    en: "Describe it briefly; we'll pause auto-completion and pass the order to the team.",
  },
  reportIssueSend: { ar: "إرسال البلاغ", en: "Send report" },
  cancel: { ar: "إلغاء", en: "Cancel" },
  clearSearch: { ar: "مسح البحث", en: "Clear search" },
  close: { ar: "إغلاق", en: "Close" },
  newMessages: { ar: "رسائل جديدة بالأسفل", en: "New messages below" },
} satisfies Record<string, Copy>;
