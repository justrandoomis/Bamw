import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";

import NintendoCover from "@/components/NintendoCover";
import { adminApi } from "@/lib/api";
import {
  CONTEST_LIMITS,
  ENTRY_METHOD_LABELS,
  type ContestEntryMethod,
  type ContestSettings,
} from "@/lib/contests";
import { isUnderMaintenance } from "@/lib/maintenance";
import { buildProductIndex, searchProducts } from "@/lib/search/products";
import type { Product } from "@/lib/types";

import {
  Button,
  Field,
  FormSection,
  IconButton,
  LoadingLabel,
  Panel,
  SaveBar,
  SelectInput,
  StickyFooter,
  StickyFooterSpacer,
  Switch,
  TextArea,
  TextInput,
} from "../kit";
import { ChoiceRow, Note } from "../marketing/parts";
import { fromShopInput, toShopInput } from "../marketing/time";
import IgFiltersFields from "./IgFiltersFields";

const METHODS: { id: ContestEntryMethod; hint: string }[] = [
  { id: "free", hint: "تذكرة واحدة مجانية لكل عضو." },
  { id: "bananas", hint: "يشتري العضو تذاكر بالموز." },
  { id: "ticket", hint: "كود تذكرة تنشئه وتسلّمه يدوياً (مثلاً مقابل شروط إنستغرام)." },
  { id: "referral", hint: "تذكرة عن كل صديق جلبه برابط إحالته بعد بدء المسابقة." },
];

const num = (value: string, fallback: number) => Number(value) || fallback;

/**
 * Everything the admin decides about one contest, on one page.
 *
 * The prize is picked from the catalogue rather than typed: its title,
 * picture and value are read off the product on the server, so a contest can
 * only ever give away a game the shop actually sells. An existing contest
 * saves through the SaveBar; a new one has its own «إنشاء» bar.
 */
export default function ContestEditor({
  initial,
  locked,
  saving,
  onSave,
  isNew = false,
}: {
  initial: ContestSettings;
  /** published: the draw source can no longer change */
  locked: boolean;
  saving: boolean;
  onSave: (settings: ContestSettings) => Promise<void> | void;
  isNew?: boolean;
}) {
  const [draft, setDraft] = useState<ContestSettings>(initial);
  const [baseline, setBaseline] = useState<ContestSettings>(initial);
  const set = (patch: Partial<ContestSettings>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const toggleMethod = (method: ContestEntryMethod, on: boolean) =>
    set({
      entryMethods: on
        ? [...new Set([...draft.entryMethods, method])]
        : draft.entryMethods.filter((m) => m !== method),
    });
  const instagram = draft.drawSource === "instagram";
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const submit = async () => {
    try {
      await onSave(draft);
      setBaseline(draft);
    } catch {
      // The caller reports the failure; the draft stays as typed.
    }
  };

  return (
    <>
      <Panel>
        <FormSection title="المسابقة">
          <Field label="العنوان">
            <TextInput
              value={draft.title}
              maxLength={CONTEST_LIMITS.title}
              onChange={(event) => set({ title: event.target.value })}
              placeholder="مسابقة ماريو كارت الأسبوعية"
            />
          </Field>
          <Field label="الوصف" hint="يظهر للأعضاء كما تكتبه.">
            <TextArea
              value={draft.description}
              maxLength={CONTEST_LIMITS.description}
              onChange={(event) => set({ description: event.target.value })}
              rows={4}
              placeholder="قصة المسابقة وما يربحه الفائز"
            />
          </Field>
          <Field label="الشروط" hint="شرط في كل سطر.">
            <TextArea
              value={draft.conditions.join("\n")}
              onChange={(event) => set({ conditions: event.target.value.split("\n") })}
              rows={4}
              placeholder={
                "تابع حساب بنانتو على إنستغرام\nعلّق على المنشور وتاغ صديقين\nشارك المنشور في الستوري مع تاغ للبيج"
              }
            />
          </Field>
          <Field
            label="رابط منشور إنستغرام"
            required={instagram}
            hint={
              instagram ? "منه تُسحب التعليقات." : "اختياري. يظهر للأعضاء زر «افتح المنشور»."
            }
          >
            <TextInput
              value={draft.instagramUrl}
              onChange={(event) => set({ instagramUrl: event.target.value })}
              placeholder="https://www.instagram.com/p/…"
              dir="ltr"
              inputMode="url"
            />
          </Field>
        </FormSection>

        <FormSection title="الجائزة" description="لعبة من الكتالوج؛ اسمها وصورتها تُقرأ منه.">
          <ProductPicker
            productId={draft.productId}
            prizeTitle={draft.prizeTitle}
            onPick={(product) =>
              set({
                productId: String(product.id),
                prizeTitle: String(product.title ?? ""),
                prizeImage: String(product.image ?? ""),
              })
            }
          />
          <Field label="ملاحظة الجائزة" hint="النسخة أو نوع الحساب.">
            <TextInput
              value={draft.prizeNote}
              onChange={(event) => set({ prizeNote: event.target.value })}
              placeholder="حساب أونلاين"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="عدد الفائزين">
              <TextInput
                type="number"
                inputMode="numeric"
                dir="ltr"
                min={1}
                max={CONTEST_LIMITS.winners}
                value={draft.winnersCount}
                onChange={(event) => set({ winnersCount: num(event.target.value, 1) })}
              />
            </Field>
            <Field label="عدد الاحتياط" hint="يُرقّى إن استُبعد فائز.">
              <TextInput
                type="number"
                inputMode="numeric"
                dir="ltr"
                min={0}
                max={CONTEST_LIMITS.alternates}
                value={draft.alternatesCount}
                onChange={(event) => set({ alternatesCount: num(event.target.value, 0) })}
              />
            </Field>
          </div>
        </FormSection>

        <FormSection
          title="من أين يُسحب الفائز"
          description={locked ? "لا يتغير مصدر السحب بعد النشر." : undefined}
        >
          <div className="space-y-2" role="radiogroup" aria-label="مصدر السحب">
            <ChoiceRow
              name="drawSource"
              checked={draft.drawSource === "site"}
              disabled={locked}
              onSelect={() => set({ drawSource: "site" })}
              title="تذاكر الموقع"
              hint="يدخل الأعضاء من الموقع بالطرق التي تختارها."
            />
            <ChoiceRow
              name="drawSource"
              checked={draft.drawSource === "instagram"}
              disabled={locked}
              onSelect={() => set({ drawSource: "instagram" })}
              title="تعليقات إنستغرام"
              hint="يُسحب الفائز من تعليقات المنشور حسب شروطك."
            />
          </div>
        </FormSection>

        {instagram ? (
          <FormSection title="شروط التعليقات">
            <IgFiltersFields value={draft.igFilters} onChange={(igFilters) => set({ igFilters })} />
          </FormSection>
        ) : (
          <FormSection title="طرق الدخول">
            {METHODS.map(({ id, hint }) => {
              const on = draft.entryMethods.includes(id);
              return (
                <div key={id} className="space-y-3">
                  <Field label={ENTRY_METHOD_LABELS[id]} inline hint={hint}>
                    <Switch checked={on} onChange={(checked) => toggleMethod(id, checked)} />
                  </Field>
                  {id === "bananas" && on ? (
                    <div className="space-y-3 border-s-2 border-border ps-4">
                      <Field label="سعر التذكرة بالموز">
                        <TextInput
                          type="number"
                          inputMode="numeric"
                          dir="ltr"
                          min={1}
                          value={draft.bananaCost || ""}
                          onChange={(event) => set({ bananaCost: num(event.target.value, 0) })}
                        />
                      </Field>
                      {isUnderMaintenance("bananas") ? (
                        <Note tone="warning">
                          الموز تحت الصيانة الآن: الدخول بالموز يظهر للأعضاء متوقفاً حتى يعود.
                        </Note>
                      ) : null}
                    </div>
                  ) : null}
                  {id === "referral" && on ? (
                    <div className="border-s-2 border-border ps-4">
                      <Field label="متى يُحسب الصديق">
                        <SelectInput
                          value={draft.referralQualifier}
                          onChange={(event) =>
                            set({
                              referralQualifier:
                                event.target.value === "signup" ? "signup" : "purchase",
                            })
                          }
                        >
                          <option value="purchase">عند أول طلب له (أقوى ضد الحسابات الوهمية)</option>
                          <option value="signup">بمجرد أن يسجّل حساباً</option>
                        </SelectInput>
                      </Field>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </FormSection>
        )}

        <FormSection title="الحدود">
          {!instagram ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="أقصى تذاكر للمشارك" hint="كل الطرق معاً.">
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    dir="ltr"
                    min={1}
                    max={CONTEST_LIMITS.entriesPerUser}
                    value={draft.maxEntriesPerUser}
                    onChange={(event) => set({ maxEntriesPerUser: num(event.target.value, 1) })}
                  />
                </Field>
                <Field label="أقصى عدد مشاركين" hint="0 = بلا حد.">
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    dir="ltr"
                    min={0}
                    value={draft.maxParticipants}
                    onChange={(event) => set({ maxParticipants: num(event.target.value, 0) })}
                  />
                </Field>
                <Field label="أقل طلبات مكتملة" hint="0 = للجميع.">
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    dir="ltr"
                    min={0}
                    value={draft.minCompletedOrders}
                    onChange={(event) => set({ minCompletedOrders: num(event.target.value, 0) })}
                  />
                </Field>
                <Field label="أقل عمر للحساب" hint="بالأيام، ضد الحسابات الجديدة الوهمية.">
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    min={0}
                    end="يوم"
                    value={draft.minAccountAgeDays}
                    onChange={(event) => set({ minAccountAgeDays: num(event.target.value, 0) })}
                  />
                </Field>
              </div>
              <Field label="يتطلب حساباً مربوطاً بتلغرام" inline hint="ليصل خبر الفوز.">
                <Switch
                  checked={draft.requireTelegram}
                  onChange={(requireTelegram) => set({ requireTelegram })}
                />
              </Field>
              <Field label="إظهار عدد المشاركين للأعضاء" inline>
                <Switch
                  checked={draft.showEntrants}
                  onChange={(showEntrants) => set({ showEntrants })}
                />
              </Field>
            </>
          ) : null}
          <Field label="فوز واحد لكل مشارك" inline hint="التذاكر الإضافية ترفع الفرصة فقط.">
            <Switch
              checked={draft.oneWinPerUser}
              onChange={(oneWinPerUser) => set({ oneWinPerUser })}
            />
          </Field>
          <Field
            label="تأكيد الفائز يدوياً قبل منحه اللعبة"
            inline
            hint="للتحقق من الستوري والتاغ."
          >
            <Switch
              checked={draft.requireConfirmation}
              onChange={(requireConfirmation) => set({ requireConfirmation })}
            />
          </Field>
        </FormSection>

        <FormSection title="التوقيت" description="بتوقيت بغداد.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="تبدأ" hint="فارغ = عند النشر.">
              <TextInput
                type="datetime-local"
                dir="ltr"
                value={toShopInput(draft.startsAt)}
                onChange={(event) => set({ startsAt: fromShopInput(event.target.value) })}
              />
            </Field>
            <Field label="تنتهي" hint="فارغ = تنهيها يدوياً.">
              <TextInput
                type="datetime-local"
                dir="ltr"
                value={toShopInput(draft.endsAt)}
                onChange={(event) => set({ endsAt: fromShopInput(event.target.value) })}
              />
            </Field>
          </div>
          <Field label="اسحب الفائز تلقائياً عند الانتهاء" inline>
            <Switch checked={draft.autoDraw} onChange={(autoDraw) => set({ autoDraw })} />
          </Field>
        </FormSection>
      </Panel>

      {isNew ? (
        <>
          <StickyFooterSpacer />
          <StickyFooter>
            <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
              تُنشأ كمسودة لا يراها الأعضاء.
            </span>
            <Button variant="primary" loading={saving} onClick={() => void submit()}>
              إنشاء المسودة
            </Button>
          </StickyFooter>
        </>
      ) : (
        <SaveBar
          dirty={dirty}
          saving={saving}
          onSave={() => void submit()}
          onDiscard={() => setDraft(baseline)}
        />
      )}
    </>
  );
}

/** The catalogue, searchable in Arabic and English, to pick the game given away. */
function ProductPicker({
  productId,
  prizeTitle,
  onPick,
}: {
  productId: string;
  prizeTitle: string;
  onPick: (product: Product) => void;
}) {
  const [query, setQuery] = useState("");
  const catalogue = useQuery({
    queryKey: ["admin", "contest-catalogue"],
    queryFn: ({ signal }) => adminApi.catalogue(signal),
    staleTime: 60_000,
  });
  const games = useMemo(
    () =>
      ((catalogue.data?.products ?? []) as Product[]).filter(
        (p) => p.kind !== "hardware" && p.kind !== "accessory" && p.kind !== "device",
      ),
    [catalogue.data?.products],
  );
  const index = useMemo(
    () => buildProductIndex(games as unknown as Record<string, unknown>[]),
    [games],
  );
  const results = useMemo(
    () =>
      query.trim()
        ? searchProducts(index, query, { limit: 12 }).map((r) => r.product as unknown as Product)
        : [],
    [index, query],
  );
  const selected = games.find((p) => String(p.id) === productId);

  return (
    <div className="space-y-3">
      {productId ? (
        <div className="flex items-center gap-3 rounded-lg border border-border bg-[var(--adm-selected)] p-2">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-muted">
            {selected ? (
              <NintendoCover
                product={selected}
                usage="listing-card"
                ratio={null}
                className="h-full w-full"
              />
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14.5px] font-bold">
              {selected?.title || prizeTitle || productId}
            </p>
            <p className="text-[12.5px] text-muted-foreground">اللعبة الجائزة</p>
          </div>
        </div>
      ) : null}
      <TextInput
        type="search"
        aria-label="ابحث عن اللعبة الجائزة"
        start={<Search className="h-4 w-4" aria-hidden="true" />}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={productId ? "تغيير اللعبة — ابحث" : "ابحث عن اللعبة — ماريو كارت، zelda…"}
      />
      {catalogue.isPending && query.trim() ? (
        <LoadingLabel />
      ) : results.length ? (
        <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {results.map((product) => (
            <li key={String(product.id)}>
              <button
                type="button"
                onClick={() => {
                  onPick(product);
                  setQuery("");
                }}
                className="flex min-h-[52px] w-full items-center gap-3 px-2 text-start hover:bg-[var(--adm-hover)]"
              >
                <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-muted">
                  <NintendoCover
                    product={product}
                    usage="listing-card"
                    ratio={null}
                    className="h-full w-full"
                  />
                </div>
                <span className="min-w-0 truncate text-[14px] font-semibold">{product.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : query.trim() ? (
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          لا نتائج.
          <IconButton icon={X} label="مسح البحث" onClick={() => setQuery("")} />
        </div>
      ) : null}
    </div>
  );
}
