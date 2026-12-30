import { describe, expect, it } from "vitest";
import { DEFAULT_CONTENT, mergeContent, publicContent, type FaqItem } from "./content";
import { serviceSearch } from "./service-search";
import { contactFor, supportContacts } from "./service-contacts";
import { moveRow, serviceContentError } from "./service-editor";
import { faqMoreHref, mergeFaq, shippedFaqItems } from "./siteFaq";
import { applyGuideOverrides, shippedGuides } from "./siteGuides";
import { resolvePolicy, shippedPolicySections } from "./sitePolicy";

describe("customer support pages", () => {
  it("separates the legacy Telegram group from the account and updates the old request label", () => {
    const legacy = {
      support: { telegram: "https://t.me/bananto_community" },
      addGame: { manual_request_cta_ar: "إضافة اللعبة يدوياً" },
    };
    for (const doc of [mergeContent(legacy), publicContent(legacy)]) {
      expect(supportContacts(doc.support).map((c) => c.href)).toEqual([
        "https://instagram.com/banan.to",
        "https://t.me/banan_to",
        "https://t.me/bananto_community",
        "tel:+9647838455220",
      ]);
      expect(doc.addGame.manual_request_cta_ar).toBe("اطلبها");
    }
    expect(legacy.support.telegram).toBe("https://t.me/bananto_community");
    const edited = mergeContent({
      support: { telegram: "@new_shop", telegram_group: "@new_group" },
      addGame: { manual_request_cta_ar: "أرسل طلباً" },
    });
    expect(edited.support.telegram).toBe("@new_shop");
    expect(edited.support.telegram_group).toBe("@new_group");
    expect(edited.addGame.manual_request_cta_ar).toBe("أرسل طلباً");
  });

  it("builds direct contacts even for an older page with empty fields", () => {
    const contacts = supportContacts({
      ...DEFAULT_CONTENT.support,
      phone: "",
      telegram: "",
      instagram: undefined,
      telegram_group: undefined,
    });
    expect(contacts.map((c) => c.href)).toEqual([
      "https://instagram.com/banan.to",
      "https://t.me/banan_to",
      "https://t.me/bananto_community",
      "tel:+9647838455220",
    ]);
    expect(contacts[3].text).toBe("07838455220");
    expect(contactFor("telegram_group", "https://t.me/%xx")).toBeNull();
    expect(contactFor("instagram", "https://example.com/banan.to")).toBeNull();
    expect(contactFor("phone", "٠٧٨٣٨٤٥٥٢٢٠")?.href).toBe("tel:+9647838455220");
  });
  it("matches Arabic variants, separate words, and English without case sensitivity", () => {
    expect(serviceSearch("الحظر ضمان")("ضَمَان", "ضدّ الْحَظْر")).toBe(true);
    expect(serviceSearch("استعاده")("إسـتعادة")).toBe(true);
    expect(serviceSearch("oFfLiNe")("Offline")).toBe(true);
    expect(serviceSearch("طلب جديد")("طلب")).toBe(false);
  });
  it("keeps private draft content and image notes out of the public payload", () => {
    const hidden = { ...shippedGuides()[0], published: false, title_ar: "draft title" };
    const doc = publicContent({
      guides: [hidden],
      faq: [{ id: "x", published: false, answer_ar: "draft answer" }],
      problems: [{ id: "y", images: [{ url: "/pic", hint: "private hint" }] }],
    });
    expect(JSON.stringify(doc)).not.toMatch(/draft title|draft answer|private hint/);
    expect(applyGuideOverrides(shippedGuides(), doc.guides).some((g) => g.id === hidden.id)).toBe(
      false,
    );
    expect(
      applyGuideOverrides(shippedGuides(), [hidden], true).find((g) => g.id === hidden.id),
    ).toEqual(hidden);
    const clause = shippedPolicySections()[0];
    const policy = publicContent({
      policy: { sections: [{ ...clause, published: false }] },
    }).policy;
    expect(resolvePolicy(policy).sections.some((s) => s.id === clause.id)).toBe(false);
  });
  it("preserves ordering and lets the editor recover hidden questions", () => {
    const list = shippedFaqItems();
    const ordered = moveRow(list, 1, 0);
    expect(ordered[0].id).toBe(list[1].id);
    expect(ordered[1].sort_order).toBe(2);
    expect(moveRow(list, 0, -1)).toBe(list);
    ordered[0].published = false;
    expect(mergeFaq(list, ordered)[0].id).toBe(list[0].id);
    expect(mergeFaq(list, ordered, true)[0].published).toBe(false);
    expect(list[1].published).not.toBe(false);
  });
  it("validates edited pages and rejects incomplete or duplicate entries", () => {
    expect(
      serviceContentError({
        guides: shippedGuides(),
        faq: shippedFaqItems(),
        policy: resolvePolicy(undefined),
        support: DEFAULT_CONTENT.support,
      }),
    ).toBeUndefined();
    expect(
      serviceContentError({ faq: [{ id: "a", question_ar: "سؤال", answer_ar: "" } as FaqItem] }),
    ).toBeTruthy();
    expect(serviceContentError({ guides: [shippedGuides()[0], shippedGuides()[0]] })).toBeTruthy();
    expect(
      serviceContentError({
        support: { ...DEFAULT_CONTENT.support, instagram: "https://example.com/a" },
      }),
    ).toBeTruthy();
    expect(faqMoreHref({ ...shippedFaqItems()[0], more_href: "/\\example.org" })).toBeUndefined();
  });
});
