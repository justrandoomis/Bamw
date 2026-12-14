import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { api } from "@/lib/api";
import {
  normalizePromotions,
  quoteBuy3Get1,
  type Buy3Get1Settings,
  type PromotionsData,
} from "@/lib/promotions";
import { cn } from "@/lib/utils";

import {
  AdminPage,
  Button,
  EmptyState,
  Field,
  formatMoney,
  KeyValue,
  Money,
  Panel,
  SaveBar,
  SkeletonText,
  StatusBadge,
  Switch,
  TextInput,
} from "./kit";
import { ChoiceRow } from "./marketing/parts";

/** The admin's own read: never the browser's copy of a public answer. */
async function readPromotions(): Promise<PromotionsData> {
  const res = await fetch("/api/promotions", { credentials: "include", cache: "no-store" });
  if (!res.ok) throw new Error("تعذّر تحميل العروض");
  return normalizePromotions(await res.json());
}

/**
 * «عرض 3+1» — an offer that applies on its own, with no code to type.
 *
 * «اشترِ ثلاث ألعاب واحصل على الرابعة مجاناً». The switch is the whole of it;
 * the rest of the page says exactly what the switch does, so an admin never
 * has to turn it on to find out — what counts as a game, how it sits with a
 * coupon, and a worked example with numbers they can change. Saved through
 * `/api/content` as before.
 */
export default function PromotionsManager() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["admin", "promotions"], queryFn: readPromotions });
  const [draft, setDraft] = useState<Buy3Get1Settings | null>(null);

  useEffect(() => {
    if (query.data && !draft) setDraft(query.data.buy3get1);
  }, [query.data, draft]);

  const saved = query.data?.buy3get1;
  const dirty =
    Boolean(draft && saved) &&
    (draft!.enabled !== saved!.enabled || draft!.repeat !== saved!.repeat);

  const save = useMutation({
    mutationFn: async (next: Buy3Get1Settings) => {
      const answer = await api.saveContent({ promotions: { buy3get1: next } });
      return normalizePromotions(answer.data?.promotions);
    },
    onSuccess: (stored) => {
      queryClient.setQueryData(["admin", "promotions"], stored);
      void queryClient.invalidateQueries({ queryKey: ["promotions"] });
      setDraft(stored.buy3get1);
      toast.success(stored.buy3get1.enabled ? "العرض يعمل الآن في السلة" : "أُوقف العرض");
    },
    onError: (error: Error) => toast.error(error.message || "تعذّر حفظ العرض. حاول مرة أخرى."),
  });

  return (
    <AdminPage
      title="عرض 3+1"
      width="narrow"
      subtitle="يُطبَّق وحده في السلة وعند الدفع، دون كود. الخادم يحسبه من جديد عند كل طلب."
    >
      {query.isError ? (
        <EmptyState
          title="تعذّر تحميل العرض"
          description="تحقق من الاتصال ثم أعد المحاولة."
          action={
            <Button variant="secondary" onClick={() => void query.refetch()}>
              إعادة المحاولة
            </Button>
          }
        />
      ) : !draft ? (
        <Panel>
          <SkeletonText lines={4} />
        </Panel>
      ) : (
        <div className="space-y-8">
          <Panel>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 flex-1 text-[16px] font-extrabold">
                  اشترِ 3 ألعاب واحصل على الرابعة مجاناً
                </h2>
                <StatusBadge tone={saved?.enabled ? "success" : "neutral"} dot>
                  {saved?.enabled ? "يعمل الآن" : "متوقف"}
                </StatusBadge>
              </div>
              <Field
                label="العرض يعمل"
                inline
                hint="أربع ألعاب في السلة: أرخصها مجاناً، وتظهر باسمها في السلة وعلى الطلب."
              >
                <Switch
                  checked={draft.enabled}
                  onChange={(enabled) => setDraft({ ...draft, enabled })}
                />
              </Field>
              <fieldset className="space-y-2">
                <legend className="mb-2 text-[14px] font-bold">كم لعبة مجانية في الطلب؟</legend>
                <ChoiceRow
                  name="buy3get1-repeat"
                  checked={draft.repeat}
                  onSelect={() => setDraft({ ...draft, repeat: true })}
                  title="لعبة مجانية لكل 4 ألعاب"
                  hint="8 ألعاب = لعبتان مجانيتان، الأرخص بينها."
                />
                <ChoiceRow
                  name="buy3get1-repeat"
                  checked={!draft.repeat}
                  onSelect={() => setDraft({ ...draft, repeat: false })}
                  title="لعبة مجانية واحدة لكل طلب"
                  hint="مهما زاد عدد الألعاب."
                />
              </fieldset>
            </div>
          </Panel>

          <Panel title="القواعد" flush>
            <div className="px-4">
              <KeyValue
                items={[
                  {
                    label: "ما يُحسب لعبة",
                    value: "الألعاب والحسابات (أوفلاين وأونلاين) والطلبات المسبقة.",
                    hint: "لا تُحسب الحزم، ولا بطاقات الشحن والأكواد، ولا الأجهزة والإكسسوارات والمستعمل.",
                  },
                  {
                    label: "مع الكوبون ودعوة صديق",
                    value: "يُحسبان على الألعاب المدفوعة فقط.",
                    hint: "لا تُخصم اللعبة المجانية مرتين، ولا يُحتسب للداعي نصيب منها.",
                  },
                  { label: "الموز", value: "لا موز على اللعبة المجانية — فقط على ما دُفع." },
                ]}
              />
            </div>
          </Panel>

          <Example settings={draft} />
        </div>
      )}

      <SaveBar
        dirty={dirty}
        saving={save.isPending}
        onSave={() => draft && save.mutate(draft)}
        onDiscard={() => saved && setDraft(saved)}
      />
    </AdminPage>
  );
}

const SAMPLE = [12_000, 10_000, 9_000, 8_000];

/** The rule on numbers the admin can change — the same function the cart runs. */
function Example({ settings }: { settings: Buy3Get1Settings }) {
  const [prices, setPrices] = useState<number[]>(SAMPLE);
  const quote = useMemo(
    () =>
      quoteBuy3Get1(
        prices.map((price, i) => ({
          key: String(i),
          productId: String(i),
          title: `لعبة ${i + 1}`,
          kind: "game",
          unitPrice: price,
          quantity: 1,
        })),
        { ...settings, enabled: true },
      ),
    [prices, settings],
  );
  const total = prices.reduce((sum, price) => sum + (price > 0 ? price : 0), 0);
  const freeIndex = quote.free[0] ? Number(quote.free[0].key) : -1;

  return (
    <Panel
      title="جرّبه بأرقام من عندك"
      description="أسعار أربع ألعاب في سلة — غيّر أي سعر لترى أيها يصير مجاناً."
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {prices.map((price, i) => (
          <Field
            key={i}
            label={
              <span className="flex items-center gap-1.5">
                لعبة {i + 1}
                {i === freeIndex ? <StatusBadge tone="success">مجانية</StatusBadge> : null}
              </span>
            }
          >
            <TextInput
              type="number"
              inputMode="numeric"
              min={0}
              step={500}
              dir="ltr"
              value={price}
              className={cn(i === freeIndex && "border-[var(--adm-success)]")}
              onChange={(event) => {
                const next = [...prices];
                next[i] = Math.max(0, Number(event.target.value) || 0);
                setPrices(next);
              }}
            />
          </Field>
        ))}
      </div>
      <p className="mt-4 text-[14px]" aria-live="polite">
        {quote.applied ? (
          <>
            يدفع الزبون <Money value={total - quote.discount} /> بدل{" "}
            <span className="adm-num text-muted-foreground line-through">{formatMoney(total)}</span>{" "}
            — يوفّر <Money value={quote.discount} />.
          </>
        ) : (
          <span className="text-muted-foreground">أدخل أسعاراً أكبر من صفر لأربع ألعاب.</span>
        )}
      </p>
    </Panel>
  );
}
