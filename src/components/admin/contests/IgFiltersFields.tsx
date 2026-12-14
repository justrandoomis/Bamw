import type { IgFilters } from "@/lib/instagramComments";

import { Field, Switch, TextInput } from "../kit";
import { fromShopInput, toShopInput } from "../marketing/time";

/**
 * The rules a comment must meet — the same fields wherever they are set, so
 * the contest's saved rules and the picker's preview are always one thing.
 */
export default function IgFiltersFields({
  value,
  onChange,
}: {
  value: IgFilters;
  onChange: (next: IgFilters) => void;
}) {
  const set = (patch: Partial<IgFilters>) => onChange({ ...value, ...patch });
  const list = (items: string[]) => items.join("، ");
  const parse = (text: string) =>
    text
      .split(/[,،\n]/)
      .map((item) => item.trim())
      .filter(Boolean);

  return (
    <div className="space-y-4">
      <Field label="تعليق واحد لكل حساب" inline hint="المكرر يُحسب مرة.">
        <Switch
          checked={value.oneEntryPerUser}
          onChange={(checked) => set({ oneEntryPerUser: checked })}
        />
      </Field>
      <Field label="التعليق نصّي" inline hint="ليس تاغات وإيموجي فقط.">
        <Switch checked={value.requireText} onChange={(checked) => set({ requireText: checked })} />
      </Field>
      <Field label="احسب الردود على التعليقات" inline>
        <Switch
          checked={value.includeReplies}
          onChange={(checked) => set({ includeReplies: checked })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="أقل عدد تاغات لأصدقاء">
          <TextInput
            type="number"
            inputMode="numeric"
            dir="ltr"
            min={0}
            max={20}
            value={value.minMentions}
            onChange={(event) => set({ minMentions: Number(event.target.value) || 0 })}
          />
        </Field>
        <Field label="أقل طول للنص" hint="دون التاغات.">
          <TextInput
            type="number"
            inputMode="numeric"
            dir="ltr"
            min={0}
            max={500}
            value={value.minLength}
            onChange={(event) => set({ minLength: Number(event.target.value) || 0 })}
          />
        </Field>
      </div>
      <Field label="التعليقات حتى" hint="اختياري. بتوقيت بغداد.">
        <TextInput
          type="datetime-local"
          dir="ltr"
          value={toShopInput(value.before)}
          onChange={(event) => set({ before: fromShopInput(event.target.value) || undefined })}
        />
      </Field>
      <Field label="كلمات أو هاشتاغات مطلوبة كلها" hint="افصل بفاصلة.">
        <TextInput
          defaultValue={list(value.requiredWords)}
          onBlur={(event) => set({ requiredWords: parse(event.target.value) })}
          placeholder="#بنانتو"
        />
      </Field>
      <Field label="كلمات تستبعد التعليق" hint="افصل بفاصلة.">
        <TextInput
          defaultValue={list(value.bannedWords)}
          onBlur={(event) => set({ bannedWords: parse(event.target.value) })}
          placeholder="رابط، اعلان"
        />
      </Field>
      <Field
        label="حسابات مستبعدة"
        hint="حساب المتجر، الموظفون، فائزون سابقون. افصل بفاصلة."
      >
        <TextInput
          defaultValue={list(value.excludeAccounts)}
          onBlur={(event) => set({ excludeAccounts: parse(event.target.value) })}
          placeholder="banan.to, staff_name"
          dir="ltr"
        />
      </Field>
    </div>
  );
}
