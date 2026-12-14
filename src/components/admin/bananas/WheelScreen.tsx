import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";
import { LOSING_LABEL, oddsBreakdown, tierCounts } from "@/lib/wheel-odds";
import { cn } from "@/lib/utils";

import {
  AdminPage,
  Count,
  Field,
  FormSection,
  Panel,
  SaveBar,
  SkeletonText,
  TextInput,
} from "../kit";
import { BANANA_KEY, Bananas, pct, useBananaData } from "./shared";

type WheelForm = {
  tiers: { upTo: number | null; weight: number; label: string }[];
  losingPercent: number;
  ticketPriceBananas: number;
};

/** The form as the server's odds would fill it. */
function seedFrom(odds: any): WheelForm {
  return {
    tiers: (odds.tiers ?? []).map((tier: any) => ({
      upTo: tier.upTo ?? null,
      weight: Number(tier.weight ?? 0),
      label: String(tier.label ?? ""),
    })),
    losingPercent: Number(odds.losingPercent ?? 0),
    ticketPriceBananas: Number(odds.ticketPriceBananas ?? 0),
  };
}

/**
 * The wheel's bands, its losing chance and what a ticket costs — with the
 * percentage each number actually produces, worked out while typing.
 */
export function WheelScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const { data } = useBananaData();

  /*
    The wheel's bands, its losing chance and what a ticket costs.

    Seeded empty and filled from the server once the query lands — never from a
    local default. The market form's own defaults taught that lesson: pressing
    save before the GET resolves writes the component's guesses over the shop's
    real numbers.
  */
  const [wheelForm, setWheelForm] = useState<{
    tiers: { upTo: number | null; weight: number; label: string }[];
    losingPercent: number;
    ticketPriceBananas: number;
  } | null>(null);
  const [wheelError, setWheelError] = useState("");

  /*
    Filled from the server, never from a local default, and only once — an
    admin mid-edit must not have their typing replaced by a refetch.
  */
  useEffect(() => {
    const odds = (data as Record<string, any> | undefined)?.["wheelOdds"];
    if (odds && !wheelForm) {
      setWheelForm(seedFrom(odds));
    }
  }, [data, wheelForm]);

  const serverOdds = (data as Record<string, any> | undefined)?.["wheelOdds"];
  const seeded = useMemo(() => (serverOdds ? seedFrom(serverOdds) : null), [serverOdds]);
  const dirty = Boolean(wheelForm && seeded && JSON.stringify(wheelForm) !== JSON.stringify(seeded));

  /*
    What the owner is actually setting, as percentages, while they type.

    A weight is not a chance: a band's chance is its weight times the number of
    games in it, and that multiplier runs from one game to nine hundred and
    eighty-four across this catalogue. Typing 100 into the cheapest band and
    120 into «حظ أوفر» reads as "a little more likely" and produces a
    thousandth of it.

    Computed from the pool's prices with the wheel's own `tierCounts` and
    `oddsBreakdown` — the same two functions `/api/wheel` serves the member
    screen from — so what the owner reads here is what a member will read
    there, for the bands as they are being typed rather than as they were last
    saved.
  */
  const wheelPreview = useMemo(() => {
    const prices = ((data as Record<string, any> | undefined)?.["wheelPoolPrices"] ??
      []) as number[];
    if (!wheelForm) return null;
    const odds = {
      tiers: wheelForm.tiers,
      losingPercent: wheelForm.losingPercent,
      ticketPriceBananas: wheelForm.ticketPriceBananas,
    };
    const rows = oddsBreakdown(odds, tierCounts(wheelForm.tiers, prices));
    return {
      poolSize: prices.length,
      rows,
      byTier: rows.slice(0, wheelForm.tiers.length),
      losing: rows.find((row) => row.label === LOSING_LABEL) ?? null,
    };
  }, [data, wheelForm]);

  const saveWheelOddsMutation = useMutation({
    mutationFn: (odds: NonNullable<typeof wheelForm>) => adminApi.saveWheelOdds(odds),
    onError: (error: unknown) => {
      /*
        The server's own sentence, not a generic one. Every refusal names which
        number is wrong and why — «حدود الفئات يجب أن تكون تصاعدية», «نسبة حظ
        أوفر يجب أن تكون بين 0 و 95» — and replacing that with "failed" would
        throw away the only thing that tells the owner what to change.
      */
      setWheelError(
        error instanceof Error && error.message ? error.message : "تعذّر الحفظ — حاول مرة أخرى",
      );
    },
    onSuccess: () => {
      setWheelError("");
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      toast.success("تم حفظ نسب عجلة الحظ وسعر التذكرة");
    },
  });

  return (
    <AdminPage
      title="عجلة الحظ — النسب وسعر التذكرة"
      width="narrow"
      back={{ label: "اقتصاد الموز", onClick: onBack }}
      subtitle="فئات الأسعار، وزن كل فئة، نسبة «حظ أوفر»، وسعر التذكرة بالموز."
    >
      {!wheelForm ? (
        <Panel>
          <SkeletonText lines={4} />
        </Panel>
      ) : (
        <div className="space-y-6">
          <Panel>
            <FormSection title="التذكرة و«حظ أوفر»">
              <Field
                label="سعر التذكرة الواحدة"
                hint={
                  wheelForm.ticketPriceBananas > 0 ? (
                    <>
                      الزبون يدفع <Bananas value={wheelForm.ticketPriceBananas} className="font-bold text-foreground" /> مقابل دورة واحدة.
                    </>
                  ) : (
                    <span className="font-semibold text-[var(--adm-warning-ink)]">
                      صفر يعني أن التذاكر غير معروضة للبيع — لن يتمكن أحد من الشراء حتى تحدد سعرًا.
                    </span>
                  )
                }
              >
                <TextInput
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  end="موزة"
                  value={wheelForm.ticketPriceBananas}
                  onChange={(e) =>
                    setWheelForm({
                      ...wheelForm,
                      ticketPriceBananas: parseInt(e.target.value) || 0,
                    })
                  }
                />
              </Field>

              <Field
                label="نسبة «حظ أوفر» — الدورة التي لا تربح شيئًا"
                hint={
                  <>
                    من كل 100 دورة،{" "}
                    <span className="adm-num font-bold text-foreground">{Math.round(wheelForm.losingPercent)}</span> لا تربح لعبة. التذكرة تُخصم في كل الحالات.
                    {wheelPreview?.losing && wheelPreview.byTier[0] ? (
                      <span
                        className={cn(
                          "mt-1 block font-semibold",
                          wheelPreview.losing.chance > wheelPreview.byTier[0].chance
                            ? "text-[var(--adm-success-ink)]"
                            : "text-[var(--adm-warning-ink)]",
                        )}
                      >
                        {wheelPreview.losing.chance > wheelPreview.byTier[0].chance
                          ? `«حظ أوفر» ${pct(wheelPreview.losing.chance)} — أعلى من «${wheelPreview.byTier[0].label}» (${pct(wheelPreview.byTier[0].chance)}).`
                          : `«حظ أوفر» ${pct(wheelPreview.losing.chance)} — ما زالت أقل من «${wheelPreview.byTier[0].label}» (${pct(wheelPreview.byTier[0].chance)}).`}
                      </span>
                    ) : null}
                  </>
                }
              >
                <TextInput
                  type="number"
                  min={0}
                  max={95}
                  step={1}
                  inputMode="decimal"
                  end="%"
                  value={wheelForm.losingPercent}
                  onChange={(e) =>
                    setWheelForm({ ...wheelForm, losingPercent: parseFloat(e.target.value) || 0 })
                  }
                />
              </Field>
            </FormSection>
          </Panel>

          <Panel>
            <FormSection
              title="فئات الأسعار وأوزانها"
              description={
                <>
                  الوزن لكل <b>لعبة</b> وليس للفئة: فرصة الفئة = وزنها × عدد ألعابها. اترك الحد الأعلى فارغًا في الفئة الأخيرة لتشمل كل ما فوقها.
                </>
              }
            >
              <ol className="space-y-3">
                {wheelForm.tiers.map((tier, index) => (
                  <li key={index} className="rounded-lg border border-border p-3">
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,1fr)_140px_110px]">
                      <Field label="الاسم" className="col-span-2 md:col-span-1">
                        <TextInput
                          value={tier.label}
                          placeholder="الاسم"
                          onChange={(e) => {
                            const tiers = [...wheelForm.tiers];
                            tiers[index] = { ...tier, label: e.target.value };
                            setWheelForm({ ...wheelForm, tiers });
                          }}
                        />
                      </Field>
                      <Field label="حتى سعر">
                        <TextInput
                          type="number"
                          inputMode="numeric"
                          end="د.ع"
                          placeholder="بلا حد"
                          value={tier.upTo ?? ""}
                          onChange={(e) => {
                            const tiers = [...wheelForm.tiers];
                            tiers[index] = {
                              ...tier,
                              upTo: e.target.value === "" ? null : parseInt(e.target.value) || 0,
                            };
                            setWheelForm({ ...wheelForm, tiers });
                          }}
                        />
                      </Field>
                      <Field label="الوزن">
                        <TextInput
                          type="number"
                          min={0}
                          dir="ltr"
                          inputMode="decimal"
                          value={tier.weight}
                          onChange={(e) => {
                            const tiers = [...wheelForm.tiers];
                            tiers[index] = { ...tier, weight: parseFloat(e.target.value) || 0 };
                            setWheelForm({ ...wheelForm, tiers });
                          }}
                        />
                      </Field>
                    </div>
                    {wheelPreview?.byTier[index] ? (
                      <p className="mt-2 text-[13px] text-muted-foreground">
                        <span className="adm-num font-bold text-foreground">
                          {pct(wheelPreview.byTier[index].chance)}
                        </span>{" "}
                        من الدورات · <Count value={wheelPreview.byTier[index].games} /> لعبة في هذه الفئة
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </FormSection>
          </Panel>

          <Panel
            title={
              wheelPreview && wheelPreview.poolSize > 0
                ? `النتيجة على ${wheelPreview.poolSize.toLocaleString("en-US")} لعبة في العجلة الآن`
                : "النتيجة"
            }
            flush
          >
            {wheelPreview && wheelPreview.poolSize > 0 ? (
              <ul className="divide-y divide-border">
                {wheelPreview.rows.map((row, index) => (
                  <li
                    key={`${index}-${row.label}`}
                    className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-[14px]"
                  >
                    <span className={cn("min-w-0 truncate", row.label === LOSING_LABEL && "font-bold")}>
                      {row.label}
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="text-[13px] text-muted-foreground">
                        {row.games ? (
                          <>
                            <Count value={row.games} /> لعبة
                          </>
                        ) : (
                          "—"
                        )}
                      </span>
                      <span className="adm-num w-16 text-end font-bold tabular-nums">{pct(row.chance)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-4 text-[13.5px] font-semibold text-[var(--adm-warning-ink)]">
                لا توجد ألعاب في العجلة الآن، فلا يمكن حساب النسب.
              </p>
            )}
          </Panel>

          {wheelError && (
            <p
              role="alert"
              className="rounded-xl bg-[var(--adm-danger-tint)] px-4 py-3 text-[13.5px] font-semibold text-[var(--adm-danger-ink)]"
            >
              {wheelError}
            </p>
          )}

          <SaveBar
            dirty={dirty}
            saving={saveWheelOddsMutation.isPending}
            error={wheelError || null}
            saveLabel="حفظ النسب"
            onSave={() => saveWheelOddsMutation.mutate(wheelForm)}
            onDiscard={() => {
              setWheelError("");
              if (seeded) setWheelForm(seeded);
            }}
          />
        </div>
      )}
    </AdminPage>
  );
}
