// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  applyKbAction,
  checkDraft,
  countKb,
  findSameQuestion,
  kbStatusOf,
  mergeMinedPairs,
  parseKbAction,
  type MinedPair,
  type StoredKbArticle,
} from "./kb-articles";
import { minePairs, pairsInConversation, sanitizeTextForKnowledge } from "./kb-mining.server";
import { articlesFromAdmin, BUILTIN_ARTICLES } from "./kb";
import { supportAnswer } from "./engine";
import { emptyMemory, type SupportContext } from "./types";
import type { ChatMessage } from "../types";

/**
 * Answers the bot learns from the team's chats wait for an admin, and the
 * admin's own words are kept as written.
 */

let n = 0;
const msg = (
  senderRole: ChatMessage["senderRole"],
  text: string,
  extra: Partial<ChatMessage> = {},
): ChatMessage => ({
  id: `m${++n}`,
  threadId: "t1",
  senderRole,
  kind: "text",
  body: { text },
  createdAt: `2026-12-10T10:${String(n).padStart(2, "0")}:00.000Z`,
  ...extra,
});

const pair = (question: string, messageId: string, steps = ["شغّل وضع الطيران ثم افتح اللعبة"]) =>
  ({
    question,
    steps,
    source: { threadId: "t1", messageId, at: "2026-12-10T10:00:00.000Z" },
  }) satisfies MinedPair;

let ids = 0;
const makeId = () => `kb_new_${++ids}`;
const NOW = "2026-12-15T09:00:00.000Z";

describe("pairs come from what a person from the shop typed", () => {
  it("pairs the customer's question with the staff reply, across the bot's own messages", () => {
    const messages = [
      msg("user", "اللعبة تطلب انترنت كل مرة شسوي"),
      msg("assistant", "سأحوّلك للإدارة"),
      msg("system", "تم تحويلك"),
      msg("admin", "شغل وضع الطيران قبل فتح اللعبة وراح تشتغل"),
      msg("admin", "وإذا ما اشتغلت أعد تشغيل الجهاز"),
      msg("user", "تمام شكرا"),
    ];
    const pairs = pairsInConversation("t1", messages, { from: "", until: "￿" });
    expect(pairs).toHaveLength(1);
    expect(pairs[0]!.question).toBe("اللعبة تطلب انترنت كل مرة شسوي");
    expect(pairs[0]!.answer).toContain("وضع الطيران");
    expect(pairs[0]!.answer).toContain("أعد تشغيل الجهاز");
    expect(pairs[0]!.answerId).toBe(messages[3]!.id);
  });

  it("ignores the bot's answers, the shop's cards, reminders and internal notes", () => {
    const messages = [
      msg("user", "ما اكدر افتح اللعبة ابد"),
      msg("assistant", "جرّب إعادة تشغيل الجهاز من زر الطاقة"),
      msg("admin", "", { kind: "item_credentials", body: { email: "a@b.c", password: "x" } }),
      msg("admin", "⏳ تنبيه من المشرف: نرجو الرد لتأكيد البيانات وإكمال تسليم طلبك"),
      msg("admin", "ملاحظة داخلية للفريق: الزبون مستعجل جداً", {
        body: { text: "x", internal: true },
      }),
    ];
    expect(pairsInConversation("t1", messages, { from: "", until: "￿" })).toEqual([]);
  });

  it("an assistant-only conversation gives nothing", () => {
    const messages = [
      msg("user", "شلون اشحن المحفظة مالتي"),
      msg("assistant", "من صفحة المحفظة اختر طريقة الشحن واتبع الخطوات"),
    ];
    expect(minePairs({ id: "t1", userName: "زبون" }, messages)).toEqual([]);
  });

  it("only replies inside the window count; earlier messages are context", () => {
    const messages = [
      msg("user", "التحميل واقف من ساعة شنو الحل"), // 10:xx before the window
      msg("admin", "اوقف التحميل مؤقتاً ثم شغله مرة ثانية من الشاشة الرئيسية", {
        createdAt: "2026-12-12T09:00:00.000Z",
      }),
    ];
    const window = { from: "2026-12-11T00:00:00.000Z", until: "2026-12-13T00:00:00.000Z" };
    expect(pairsInConversation("t1", messages, window)).toHaveLength(1);
    const earlier = { from: "2026-12-12T10:00:00.000Z", until: "2026-12-13T00:00:00.000Z" };
    expect(pairsInConversation("t1", messages, earlier)).toHaveLength(0);
  });
});

describe("privacy: a pair with anything personal is dropped whole", () => {
  const thread = { id: "t1", userName: "محمد جاسم" };
  it.each([
    [
      "the account's password",
      "ما اكدر ادخل للحساب",
      "الايميل ali.k@gmail.com والباسورد: Banana 2024 xyz! جرب هسه",
    ],
    ["an address", "ممكن توصلوه للبيت", "اكيد، عنوانك بغداد الكرادة شارع 62 قرب جامع الرحمن"],
    ["a phone number", "شلون اتواصل وياكم", "اتصل على 07701234567 اي وقت ونرد عليك بسرعة"],
    ["a card number", "دفعت بالبطاقة وما وصل", "رقم البطاقة 4111 1111 1111 1111 وصلنا وراح نأكد"],
    ["the customer's name", "متى يوصل الطلب مالتي", "هلا محمد، طلبك يوصل باجر الصبح ان شاء الله"],
    [
      "an email in the question",
      "هذا ايميلي kid1999@gmail.com شوفوه",
      "تمام وصلنا وراح نفحص الحساب ونرد عليك",
    ],
  ])("%s", (_label, question, answer) => {
    expect(minePairs(thread, [msg("user", question), msg("admin", answer)])).toEqual([]);
  });

  it("keeps a safe pair, scrubbed of order codes", () => {
    const out = minePairs(thread, [
      msg("user", "طلبي BN-482913 ما وصل الكود"),
      msg("admin", "الأكواد ترسل خلال ساعة من تأكيد الدفع، إذا تأخر اكتب لنا هنا"),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.question).not.toContain("482913");
  });

  it("drops greetings that are not questions", () => {
    expect(
      minePairs(thread, [msg("user", "شكراً"), msg("admin", "العفو، بخدمتك بأي وقت تحتاج شي")]),
    ).toEqual([]);
  });
});

describe("folding learned answers into the list", () => {
  it("a new question becomes a pending article, never an approved one", () => {
    const { list, added } = mergeMinedPairs(
      [],
      [pair("اللعبة تطلب انترنت كل مرة", "m1")],
      NOW,
      makeId,
    );
    expect(added).toBe(1);
    expect(list[0]).toMatchObject({ status: "pending_review", origin: "mined", usageCount: 1 });
    expect(list[0]!.sources?.[0]?.messageId).toBe("m1");
  });

  it("the same question again bumps the article instead of adding a copy", () => {
    const first = mergeMinedPairs([], [pair("اللعبة تطلب انترنت كل مرة", "m1")], NOW, makeId);
    const second = mergeMinedPairs(
      first.list,
      [pair("اللعبة تطلب انترنت كل مرة شنو الحل", "m2"), pair("اللعبه تطلب انترنت كل مره", "m3")],
      NOW,
      makeId,
    );
    expect(second.added).toBe(0);
    expect(second.merged).toBe(2);
    expect(second.list).toHaveLength(1);
    expect(second.list[0]!.usageCount).toBe(3);
    // A pending one gathers the new phrasing for the admin to see.
    expect(second.list[0]!.match).toContain("شنو الحل");
  });

  it("the same staff reply is never counted twice", () => {
    const first = mergeMinedPairs([], [pair("الجهاز يطلب رمز تحقق", "m1")], NOW, makeId);
    const again = mergeMinedPairs(first.list, [pair("الجهاز يطلب رمز تحقق", "m1")], NOW, makeId);
    expect(again.repeated).toBe(1);
    expect(again.list[0]!.usageCount).toBe(1);
  });

  it("a rejected question stays rejected, and an approved one is not widened", () => {
    const rows: StoredKbArticle[] = [
      {
        id: "off",
        title: "سعر الشحن للبصرة",
        match: "سعر الشحن للبصرة",
        steps: "x",
        status: "disabled",
      },
      { id: "live", title: "التحميل واقف", match: "التحميل واقف", steps: "y", status: "approved" },
    ];
    const { list } = mergeMinedPairs(
      rows,
      [pair("سعر الشحن للبصرة", "m1"), pair("التحميل واقف ما يكمل", "m2")],
      NOW,
      makeId,
    );
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ status: "disabled", usageCount: 2 });
    expect(list[1]).toMatchObject({ status: "approved", match: "التحميل واقف", usageCount: 2 });
  });

  it("a short word inside a long question is not the same question", () => {
    const rows: StoredKbArticle[] = [{ id: "a", title: "الدفع", match: "الدفع", steps: "x" }];
    expect(findSameQuestion(rows, "شلون الدفع بزين كاش من خارج العراق")).toBeUndefined();
  });
});

describe("admin actions touch only the article they name", () => {
  const base: StoredKbArticle[] = [
    { id: "a", title: "أ", match: "", steps: "x", status: "pending_review" },
    { id: "b", title: "ب", match: "", steps: "y", status: "pending_review" },
    { id: "c", title: "ج", match: "", steps: "z" },
  ];
  const ctx = { now: NOW, by: "مشرف", makeId };

  it("approve, reject and delete", () => {
    const approved = applyKbAction(base, { action: "approve", id: "a" }, ctx);
    expect(approved.ok && approved.list.map(kbStatusOf)).toEqual([
      "approved",
      "pending_review",
      "approved",
    ]);
    if (!approved.ok) return;
    // The others are the same objects: nothing else was rewritten.
    expect(approved.list[1]).toBe(base[1]);
    const rejected = applyKbAction(base, { action: "reject", id: "b" }, ctx);
    expect(rejected.ok && kbStatusOf(rejected.list[1])).toBe("disabled");
    const deleted = applyKbAction(base, { action: "delete", id: "c" }, ctx);
    expect(deleted.ok && deleted.list.map((row) => row.id)).toEqual(["a", "b"]);
    expect(applyKbAction(base, { action: "approve", id: "zz" }, ctx)).toMatchObject({
      ok: false,
      status: 404,
    });
  });

  it("edit then approve keeps the admin's text and makes it live", () => {
    const out = applyKbAction(
      base,
      {
        action: "update",
        id: "a",
        approve: true,
        article: {
          title: "خطأ 2124-4508",
          match: "يطلع خطأ 2124-4508",
          steps: "اضغط 2 ثم 1234\nأعد التشغيل",
        },
      },
      ctx,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.list[0]).toMatchObject({
      status: "approved",
      title: "خطأ 2124-4508",
      steps: "اضغط 2 ثم 1234\nأعد التشغيل",
      reviewedBy: "مشرف",
    });
    // The old save scrubbed admin text with the chat scrubber, which ate these numbers.
    expect(sanitizeTextForKnowledge("اضغط 2 ثم 1234")).not.toContain("1234");
  });

  it("an article written by hand is approved straight away", () => {
    const out = applyKbAction(
      base,
      { action: "create", article: { title: "جديد", steps: "خطوة" } },
      ctx,
    );
    expect(out.ok && out.list[0]).toMatchObject({ status: "approved", origin: "admin" });
  });

  it("bulk approve and reject", () => {
    const out = applyKbAction(base, { action: "bulk", op: "approve", ids: ["a", "b"] }, ctx);
    expect(out.ok && countKb(out.list)).toMatchObject({ approved: 3, pending: 0 });
  });

  it("admin text is checked, not scrubbed: card numbers and passwords are refused", () => {
    expect(checkDraft({ title: "x", steps: "اكتب كلمة السر Ahmed@2024 وادخل" })).toMatchObject({
      ok: false,
      field: "steps",
    });
    expect(checkDraft({ title: "ادفع للبطاقة 4111 1111 1111 1111", steps: "x" })).toMatchObject({
      ok: false,
      field: "title",
    });
    expect(checkDraft({ title: "", steps: "x" })).toMatchObject({ ok: false, field: "title" });
    expect(checkDraft({ title: "x", steps: "" })).toMatchObject({ ok: false, field: "steps" });
    expect(checkDraft({ title: "x", steps: "", escalate: true }).ok).toBe(true);
  });

  it("the request body is read strictly: no whole-list replace", () => {
    expect(parseKbAction({ articles: [] })).toEqual({ error: "unknown_action" });
    expect(parseKbAction({ action: "save", article: {} })).toEqual({ error: "unknown_action" });
    expect(parseKbAction({ action: "approve" })).toEqual({ error: "missing_id" });
    expect(parseKbAction({ action: "bulk", op: "approve", ids: [] })).toEqual({
      error: "missing_ids",
    });
    expect(
      parseKbAction({
        action: "bulk",
        op: "approve",
        ids: Array.from({ length: 201 }, (_, i) => `k${i}`),
      }),
    ).toEqual({ error: "too_many_ids" });
  });
});

describe("the bot serves a learned answer only after approval", () => {
  const row: StoredKbArticle = {
    id: "kb_mined_x",
    title: "تطلع شاشة بنفسجية",
    match: "شاشه بنفسجيه",
    steps: "افصل الشاحن، ثم شغّل الجهاز من جديد\nإذا بقيت اكتب لنا",
    status: "pending_review",
  };
  // A problem the rules engine answers from articles («game not opening»).
  const ASKED = "اللعبة ما تفتح تطلع شاشة بنفسجية";
  const ctx = (articles: SupportContext["articles"]): SupportContext => ({
    lang: "ar",
    orders: [],
    products: [],
    articles,
    memory: emptyMemory(),
  });

  it("pending: not offered", () => {
    const reply = supportAnswer(ASKED, ctx([...BUILTIN_ARTICLES, ...articlesFromAdmin([row])]));
    expect(reply.text).not.toContain("افصل الشاحن");
  });

  it("approved: offered, with a comma inside a step kept as one step", () => {
    const live = articlesFromAdmin([{ ...row, status: "approved" }]);
    expect(live[0]!.steps).toEqual(["افصل الشاحن، ثم شغّل الجهاز من جديد", "إذا بقيت اكتب لنا"]);
    const reply = supportAnswer(ASKED, ctx([...BUILTIN_ARTICLES, ...live]));
    expect(reply.text).toContain("افصل الشاحن");
  });
});
