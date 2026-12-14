import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bot, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";
import { formatPrice, roundPrice } from "@/lib/banana-price";
import { cn } from "@/lib/utils";

import {
  AdminPage,
  Button,
  EmptyState,
  Field,
  FormSection,
  IconButton,
  Panel,
  SaveBar,
  Section,
  Switch,
  TextInput,
  useConfirm,
} from "../kit";
import {
  BANANA_KEY,
  DEFAULT_MARKET,
  MARKET_FIELDS,
  showFailure,
  toBotPayload,
  useBananaData,
  type MarketFieldKey,
} from "./shared";

const fieldLabel = (key: MarketFieldKey) => MARKET_FIELDS.find((f) => f.key === key)!.label;

/** The engine's numbers, grouped by what they govern. */
const GROUPS: { title: string; description?: string; keys: MarketFieldKey[] }[] = [
  {
    title: "محرك تسعير سوق الموز",
    description: "المحرك يحصر كل سعر بين الأدنى والأعلى.",
    keys: ["basePrice", "minPrice", "maxPrice", "volatilityPercent", "commissionPercent"],
  },
  { title: "عروض البوتات", keys: ["botCount", "botMinQuantity", "botMaxQuantity"] },
  {
    title: "عروض الأعضاء",
    keys: ["minListingQuantity", "maxListingQuantity", "promoRatePerMinute"],
  },
];

/**
 * The market engine (one form, saved with the SaveBar) and its bots (each
 * field saves as it is left, as before).
 */
export function MarketScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const { data } = useBananaData();
  const { confirm, dialog } = useConfirm();

  const [marketForm, setMarketForm] = useState<Record<string, any>>(DEFAULT_MARKET);

  useEffect(() => {
    if (data?.marketConfig) setMarketForm({ ...DEFAULT_MARKET, ...data.marketConfig });
  }, [data?.marketConfig]);

  /* What the form was filled from — the SaveBar shows while it differs. */
  const marketBase = useMemo<Record<string, any>>(
    () => (data?.marketConfig ? { ...DEFAULT_MARKET, ...data.marketConfig } : DEFAULT_MARKET),
    [data?.marketConfig],
  );
  const dirty = JSON.stringify(marketForm) !== JSON.stringify(marketBase);

  /**
   * The reason this band cannot produce a usable price, if there is one.
   *
   * Mirrors what the server refuses on save — a base outside its own bounds,
   * and a band that rounds to nothing at the market's precision — so the admin
   * reads the same sentence before pressing the button that they would have
   * read after.
   */
  const marketPriceWarning = (() => {
    const base = Number(marketForm.basePrice);
    const min = Number(marketForm.minPrice);
    const max = Number(marketForm.maxPrice);
    if (![base, min, max].every((n) => Number.isFinite(n))) return null;

    if (min > max) {
      return `أدنى سعر (${min}) أكبر من أعلى سعر (${max}) — لا يوجد نطاق يمكن التسعير داخله.`;
    }
    if (base < min || base > max) {
      return `السعر الأساسي (${base}) خارج حدوده: أدنى ${min} وأعلى ${max}. المحرك يحصر كل سعر داخل الحدين، فالقيمة خارجهما لا أثر لها — وهذا سبب بقاء السعر كما هو بعد الحفظ.`;
    }
    const roundsToZero = [base, min, max].find((n) => !(Math.round(n * 1000) / 1000 > 0));
    if (roundsToZero !== undefined) {
      return `القيمة ${roundsToZero} تُقرَّب إلى صفر عند دقة السوق (٣ خانات) — لذلك يظهر «موزة واحدة 0.000 د.ع». أصغر قيمة قابلة للعرض هي 0.001.`;
    }
    return null;
  })();

  const saveMarketConfigMutation = useMutation({
    mutationFn: (config: Record<string, any>) => adminApi.saveBananaMarketConfig(config),
    onError: showFailure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      toast.success("تم تحديث محرك تسعير السوق");
    },
  });

  const saveBotMutation = useMutation({
    mutationFn: (bot: any) => adminApi.saveBananaBot(bot),
    onError: showFailure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      toast.success("تم حفظ البوت");
    },
  });

  const deleteBotMutation = useMutation({
    mutationFn: (botId: string) => adminApi.deleteBananaBot(botId),
    onError: showFailure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BANANA_KEY });
      toast.success("تم حذف البوت");
    },
  });

  const addBot = () => {
    const rand = (min: number, max: number, step = 1) =>
      Math.round((min + Math.random() * (max - min)) / step) * step;
    const base = Number(data?.livePrice ?? marketForm.basePrice ?? 1) || 1;
    /*
      Rounded the way the engine rounds, not to three decimals.
      A base of 0.0004 through `toFixed(3)` gives a floor and a
      ceiling of 0.000, which is a band no price can sit inside.
    */
    const minPrice = roundPrice(base * (0.6 + Math.random() * 0.25));
    const maxPrice = roundPrice(base * (1.1 + Math.random() * 0.45));
    const maxTrade = rand(1000, 20000, 500);
    saveBotMutation.mutate({
      name: `بوت ${(data?.bots?.length || 0) + 1}`,
      budgetIqd: rand(250000, 3000000, 50000),
      maxTradeBanana: maxTrade,
      dailyLimitBanana: maxTrade * rand(2, 6),
      maxTotalBanana: maxTrade * rand(8, 25),
      minPriceIqd: minPrice,
      maxPurchasePriceIqd: maxPrice,
      isActive: true,
    });
  };

  const removeBot = async (bot: any) => {
    const ok = await confirm({
      title: "حذف البوت؟",
      description: `«${bot.name}» يتوقف عن عرض الموز في السوق.`,
      confirmLabel: "حذف البوت",
    });
    if (ok) deleteBotMutation.mutate(bot.id);
  };

  const directSellOpen = marketForm.directSellEnabled !== false;
  const bots = (data?.bots || []) as any[];

  return (
    <AdminPage
      title="محرك السوق والبوتات"
      width="narrow"
      back={{ label: "اقتصاد الموز", onClick: onBack }}
      subtitle={
        <>
          السعر الحالي: <span className="adm-num font-bold text-foreground">{formatPrice(data?.livePrice ?? 0)}</span> د.ع
        </>
      }
    >
      <div className="space-y-8">
        {/*
          Why the price is what it is.

          «السعر الحالي: 0.000 د.ع» sat above these boxes with nothing to
          explain it, and the reason is not visible in any single field: the
          engine clamps every price between the floor and the ceiling and
          then rounds to three decimals, so a base of 250 under a ceiling of
          0.0003 is priced at the ceiling and shown as zero. Checked against
          the numbers in the form rather than the saved ones, so it answers
          before the save rather than after it.
        */}
        {marketPriceWarning ? (
          <p
            role="status"
            className="rounded-xl border border-[color-mix(in_oklab,var(--adm-warning)_45%,transparent)] bg-[var(--adm-warning-tint)] px-4 py-3 text-[13.5px] font-semibold leading-relaxed text-[var(--adm-warning-ink)]"
          >
            {marketPriceWarning}
          </p>
        ) : null}

        {/*
          «تعطيل/تفعيل البيع المباشر عند الحاجة».

          Its own panel rather than another field, because this is not a
          pricing number: it is the only door between a member's bananas and
          their money now that the member-to-member market is gone, and closing
          it strands every balance in the shop. It says out loud what each
          position does, and it is saved with the rest of the form.
        */}
        <Panel>
          <div className="space-y-3">
            <div>
              <h3 className="text-[15px] font-bold">البيع المباشر للمتجر</h3>
              <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                {directSellOpen
                  ? "مفتوح — يستطيع المستخدم بيع موزه للمتجر بسعر السوق مباشرة."
                  : "مغلق الآن — لا يستطيع أي مستخدم بيع موزه للمتجر، وزر البيع يختفي من صفحة السوق."}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setMarketForm((prev) => ({
                  ...prev,
                  directSellEnabled: !(prev.directSellEnabled !== false),
                }))
              }
              aria-pressed={directSellOpen}
              className={cn(
                "flex h-11 w-full items-center justify-center gap-2 rounded-lg border text-[14.5px] font-bold transition-colors lg:h-10 lg:w-auto lg:px-5 lg:text-[14px]",
                directSellOpen
                  ? "border-[color-mix(in_oklab,var(--adm-success)_45%,transparent)] bg-[var(--adm-success-tint)] text-[var(--adm-success-ink)]"
                  : "border-[color-mix(in_oklab,var(--adm-danger)_40%,transparent)] bg-[var(--adm-danger-tint)] text-[var(--adm-danger-ink)]",
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  directSellOpen ? "bg-[var(--adm-success)]" : "bg-[var(--adm-danger)]",
                )}
                aria-hidden="true"
              />
              {marketForm.directSellEnabled === false
                ? "مُعطَّل — اضغط للتفعيل"
                : "مُفعَّل — اضغط للتعطيل"}
            </button>
          </div>
        </Panel>

        {GROUPS.map((group) => (
          <Panel key={group.title}>
            <FormSection title={group.title} description={group.description}>
              {group.title === "عروض البوتات" ? (
                <Field label="تفعيل عروض البوتات في السوق" inline>
                  <Switch
                    checked={Boolean(marketForm.botsEnabled)}
                    onChange={(botsEnabled) => setMarketForm((prev) => ({ ...prev, botsEnabled }))}
                  />
                </Field>
              ) : null}
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {group.keys.map((key) => (
                  <Field key={key} label={fieldLabel(key)}>
                    <TextInput
                      type="number"
                      step="any"
                      dir="ltr"
                      inputMode="decimal"
                      value={(marketForm as any)[key] ?? 0}
                      onChange={(e) =>
                        setMarketForm((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                      }
                    />
                  </Field>
                ))}
              </div>
            </FormSection>
          </Panel>
        ))}

        <Section
          title="بوتات صناعة السوق"
          description="كل حقل يُحفظ عند الخروج منه."
          actions={
            <Button
              variant="secondary"
              size="sm"
              icon={Plus}
              loading={saveBotMutation.isPending}
              onClick={addBot}
            >
              إضافة بوت
            </Button>
          }
        >
          {bots.length ? (
            <Panel flush>
              <ul className="divide-y divide-border">
                {bots.map((bot: any) => (
                  <li key={bot.id} className="space-y-3 p-4">
                    <div className="flex items-end gap-2">
                      <Field label="الاسم" className="min-w-0 flex-1">
                        <TextInput
                          defaultValue={bot.name}
                          onBlur={(e) => saveBotMutation.mutate({ ...toBotPayload(bot), name: e.target.value })}
                        />
                      </Field>
                      <Switch
                        checked={Boolean(bot.is_active)}
                        label={`${bot.name} نشط`}
                        onChange={(isActive) => saveBotMutation.mutate({ ...toBotPayload(bot), isActive })}
                      />
                      <IconButton icon={Trash2} label={`حذف ${bot.name}`} onClick={() => void removeBot(bot)} />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="الميزانية">
                        <TextInput
                          type="number"
                          inputMode="numeric"
                          end="د.ع"
                          defaultValue={bot.budget_iqd ?? 0}
                          onBlur={(e) =>
                            saveBotMutation.mutate({ ...toBotPayload(bot), budgetIqd: Number(e.target.value) })
                          }
                        />
                      </Field>
                      <Field label="أقصى كمية للصفقة">
                        <TextInput
                          type="number"
                          inputMode="numeric"
                          end="موزة"
                          defaultValue={bot.max_trade_banana ?? 0}
                          onBlur={(e) =>
                            saveBotMutation.mutate({
                              ...toBotPayload(bot),
                              maxTradeBanana: Number(e.target.value),
                            })
                          }
                        />
                      </Field>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : (
            <Panel flush>
              <EmptyState icon={Bot} compact title="لا بوتات بعد." />
            </Panel>
          )}
        </Section>
      </div>

      <SaveBar
        dirty={dirty}
        saving={saveMarketConfigMutation.isPending}
        saveLabel="حفظ إعدادات المحرك"
        onSave={() => saveMarketConfigMutation.mutate(marketForm)}
        onDiscard={() => setMarketForm(marketBase)}
      />
      {dialog}
    </AdminPage>
  );
}
