import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, FileSearch, RefreshCw, Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";
import {
  DEFAULT_PRICE_BOUNDARY,
  POPULARITY_LABELS,
  type BucketKey,
  type PopularityTier,
  type PrizeBucketKey,
} from "@/lib/roulette-odds";
/* The catalogue search the bundle picker uses, so one box behaves the same in both. */
import { buildProductIndex, searchProducts } from "@/lib/search/products";
import { cn } from "@/lib/utils";

import {
  AdminPage,
  Button,
  Count,
  EmptyState,
  Field,
  LoadingLabel,
  Money,
  Panel,
  Section,
  TextInput,
  useConfirm,
} from "../kit";
import {
  AUDIT_COLUMNS,
  BUCKET_COLUMNS,
  gameName,
  gamePrice,
  NON_GAME_KINDS,
  percentText,
  POPULARITY_ORDER,
  ROULETTE_ROWS,
  ROULETTE_SEARCH_LIMIT,
  showFailure,
  SKIP_REASONS,
} from "./shared";

/**
 * The roulette: the real curve, the games behind it, and the audit.
 *
 * Three parts on one screen rather than three screens, because they answer
 * one another: the table says four buckets are empty, the list is where the
 * owner fills them, and the search is how a single spin is explained
 * afterwards.
 */
export function RouletteScreen({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirm();

  /*
    The price line this preview was drawn on.

    Empty means "the engine's own", which is what the roulette really runs on.
    Typing a number here asks the server what the curve WOULD look like on a
    different line — the route computes and returns, it stores nothing — so the
    box says so rather than letting the owner think they have moved the shop.
  */
  const [boundaryInput, setBoundaryInput] = useState("");
  const [boundaryApplied, setBoundaryApplied] = useState<number | null>(null);

  const [gameSearch, setGameSearch] = useState("");
  /*
    What the server said after each save, by product id.

    Not a copy of the database: there is no read action for these flags, and
    inventing one in the browser would mean a tier drawn from an assumption. So
    a row shows «غير مشهورة» — the tier every unclassified game already has on
    the server — until a save comes back, and from then on it shows the reply.
    The proof that a classification landed is the bucket counts in the table
    above, which are refetched after every write.
  */
  const [savedFlags, setSavedFlags] = useState<
    Record<string, { popularity?: PopularityTier; excluded?: boolean }>
  >({});

  /* The query the four audit tables belong to — typing is not searching. */
  const [auditInput, setAuditInput] = useState("");
  const [auditQuery, setAuditQuery] = useState("");

  /*
    Read only while this screen is open: it walks the whole catalogue and
    rebuilds the pool on the server. Refetched after every classification,
    because the bucket counts are the only honest confirmation that a tier
    actually landed.
  */
  const rouletteOddsQuery = useQuery({
    queryKey: ["admin_roulette_odds", boundaryApplied],
    queryFn: () => adminApi.rouletteOdds(boundaryApplied ?? undefined),
    staleTime: 30_000,
  });

  /*
    The catalogue, once, and only for this screen.

    `adminApi.catalogue()` is what the bundle picker uses — `/api/data?slim=1`,
    which for an admin carries hidden products and the Arabic name. The admin
    products table holds one page of fifty rows, and a screen for classifying
    1,707 games cannot be built on fifty of them.
  */
  const catalogueQuery = useQuery({
    queryKey: ["admin", "roulette-catalogue"],
    queryFn: ({ signal }) => adminApi.catalogue(signal),
    staleTime: 60_000,
  });

  const rouletteOdds = rouletteOddsQuery.data;

  /*
    The curve as a table reads it: one row per ticket count, the percentage
    looked up by bucket key. `oddsRows` sorts by size, which is right for a list
    and wrong for a grid — a column has to mean the same thing in every row.
    Nothing is recomputed here; the percentages are the server's own numbers,
    re-indexed.
  */
  const oddsRowsByTickets = useMemo(() => {
    return (rouletteOdds?.curve ?? []).map((row) => ({
      tickets: row.tickets,
      percentOf: Object.fromEntries(row.rows.map((cell) => [cell.key, cell.percent])) as Record<
        BucketKey,
        number
      >,
    }));
  }, [rouletteOdds]);

  /*
    Buckets with nothing in them, named by the server. A bucket's population
    does not depend on how many tickets were bought, so the first entry of the
    curve is the whole answer.
  */
  const emptiedBuckets = (rouletteOdds?.curve?.[0]?.emptied ?? []) as PrizeBucketKey[];

  /*
    Games worth offering a tier to. Hidden products are kept: the importer saves
    every game hidden, so they are exactly the ones an owner sits down to
    classify — the pool skips them while they stay hidden, and the skipped list
    says so.
  */
  const rouletteGames = useMemo(() => {
    const products = (catalogueQuery.data?.products ?? []) as unknown as Record<string, unknown>[];
    return products.filter(
      (product) => !NON_GAME_KINDS.includes(String(product["kind"] ?? "").toLowerCase()),
    );
  }, [catalogueQuery.data?.products]);

  /* Built once per catalogue; folding 1,700 products on every keystroke stutters. */
  const rouletteIndex = useMemo(() => buildProductIndex(rouletteGames), [rouletteGames]);

  const matchedGames = useMemo(() => {
    const query = gameSearch.trim();
    if (!query) return rouletteGames;
    return searchProducts(rouletteIndex, query, { limit: ROULETTE_SEARCH_LIMIT }).map(
      (hit) => hit.product,
    );
  }, [gameSearch, rouletteGames, rouletteIndex]);

  const visibleGames = matchedGames.slice(0, ROULETTE_ROWS);

  const auditResults = useQuery({
    queryKey: ["admin_roulette_audit", auditQuery],
    queryFn: () => adminApi.rouletteAudit(auditQuery),
    enabled: auditQuery.length > 0,
    staleTime: 0,
  });

  /*
    One field, one write.

    The route treats an omitted field as "leave it alone" — that is what lets a
    tier and an exclusion be two separate commercial decisions — so pressing a
    tier sends the tier and NOTHING else, and the switch sends the switch. The
    reply is merged into `savedFlags` exactly as it arrives.
  */
  const setGameFlagsMutation = useMutation({
    mutationFn: (payload: { productId: string; popularity?: PopularityTier; excluded?: boolean }) =>
      adminApi.setRouletteGameFlags(payload),
    onError: showFailure,
    onSuccess: (result) => {
      setSavedFlags((prev) => ({
        ...prev,
        [result.productId]: {
          ...(prev[result.productId] ?? {}),
          ...(result.popularity === undefined ? {} : { popularity: result.popularity }),
          ...(result.excluded === undefined ? {} : { excluded: result.excluded }),
        },
      }));
      queryClient.invalidateQueries({ queryKey: ["admin_roulette_odds"] });
    },
  });

  /*
    The same write, down a list.

    «كل لعبة افتراضياً غير مشهورة» over seventeen hundred games is not a form
    that classifies one product at a time. So the search narrows — «mario»,
    «zelda» — and one press gives every row on screen the same tier.

    Sequential on purpose. Seventeen hundred parallel writes against one D1
    database is a way to lose the lot; a loop that stops at the first refusal
    and says how far it got is one the owner can resume.
  */
  const bulkClassifyMutation = useMutation({
    mutationFn: async ({
      productIds,
      popularity,
    }: {
      productIds: string[];
      popularity: PopularityTier;
    }) => {
      const done: string[] = [];
      for (const productId of productIds) {
        await adminApi.setRouletteGameFlags({ productId, popularity });
        done.push(productId);
        setSavedFlags((prev) => ({
          ...prev,
          [productId]: { ...(prev[productId] ?? {}), popularity },
        }));
      }
      return { count: done.length, popularity };
    },
    onError: showFailure,
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["admin_roulette_odds"] });
      toast.success(`تم تصنيف ${result.count} لعبة على أنها «${POPULARITY_LABELS[result.popularity]}»`);
    },
  });

  /*
    One press for everything on screen. Deliberately bound to the rows the
    admin can SEE — «صنّف كل النتائج الظاهرة» over a search they have just read
    is a decision; the same press over seventeen hundred unseen rows would not be.
  */
  const classifyVisible = async (tier: PopularityTier) => {
    const ok = await confirm({
      title: `تصنيف ${visibleGames.length} لعبة؟`,
      description: `كل الألعاب الظاهرة الآن ستصبح «${POPULARITY_LABELS[tier]}».`,
      confirmLabel: `تصنيفها «${POPULARITY_LABELS[tier]}»`,
      tone: "default",
    });
    if (!ok) return;
    bulkClassifyMutation.mutate({
      productIds: visibleGames.map((game) => String(game["id"])),
      popularity: tier,
    });
  };

  return (
    <AdminPage
      title="الروليت"
      back={{ label: "اقتصاد الموز", onClick: onBack }}
      subtitle="النسب كما يحسبها الخادم، شهرة الألعاب، وتدقيق الدورات."
    >
      <div className="space-y-8">
        {/* ---- the odds, as the engine will really run them ---- */}
        <Section
          title="النسب الفعلية للروليت — من تذكرة واحدة إلى عشر"
          description="كل رقم هو النسبة النهائية بعد إعادة التوزيع، كما يستخدمها الخادم في الدورة نفسها. لا حساب داخل المتصفح."
          actions={
            <Button
              variant="ghost"
              size="sm"
              icon={RefreshCw}
              loading={rouletteOddsQuery.isFetching}
              onClick={() => void rouletteOddsQuery.refetch()}
            >
              إعادة الحساب
            </Button>
          }
        >
          {rouletteOddsQuery.isLoading ? (
            <Panel>
              <LoadingLabel />
            </Panel>
          ) : rouletteOddsQuery.isError ? (
            <ErrorLine>
              {rouletteOddsQuery.error instanceof Error && rouletteOddsQuery.error.message
                ? rouletteOddsQuery.error.message
                : "تعذّر حساب النسب — حاول مرة أخرى"}
            </ErrorLine>
          ) : rouletteOdds ? (
            <>
              <div className="grid grid-cols-2 overflow-clip rounded-xl border border-border bg-card">
                <Fact label="ألعاب مؤهلة للجوائز" value={<Count value={rouletteOdds.poolSize} />} />
                <Fact
                  label="حدّ فصل السعر"
                  value={<Money value={rouletteOdds.priceBoundary} />}
                  className="border-s border-border"
                />
              </div>

              {/*
                A what-if, said to be one. `roulette_odds` answers on whatever
                line it is given and saves nothing, so this moves the preview
                and not the shop.
              */}
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const value = Number(boundaryInput);
                  setBoundaryApplied(Number.isFinite(value) && value > 0 ? value : null);
                }}
              >
                <Field label="جرّب حدّ سعر آخر" hint="معاينة فقط — لا يُحفظ." className="min-w-0 flex-1 md:max-w-[240px]">
                  <TextInput
                    type="number"
                    min={1}
                    step={500}
                    inputMode="numeric"
                    end="د.ع"
                    value={boundaryInput}
                    onChange={(e) => setBoundaryInput(e.target.value)}
                    placeholder={String(DEFAULT_PRICE_BOUNDARY)}
                  />
                </Field>
                <div className="flex gap-2 pb-[26px]">
                  <Button type="submit" variant="secondary">
                    اعرض
                  </Button>
                  {boundaryApplied !== null ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setBoundaryInput("");
                        setBoundaryApplied(null);
                      }}
                    >
                      الحد الفعلي
                    </Button>
                  ) : null}
                </div>
              </form>

              {/*
                The scroll belongs to this box, never to the page: ten rows by
                seven outcomes does not fit a phone, and a table that widens the
                document makes mobile Safari shrink every screen in the panel.
                The ticket count stays pinned while the outcomes slide.
              */}
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full min-w-[720px] border-collapse text-[13px]" aria-label="النسب الفعلية حسب عدد التذاكر">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th scope="col" className="sticky start-0 z-[1] bg-card px-3 py-2 text-start font-bold">
                        التذاكر
                      </th>
                      <th scope="col" className="whitespace-nowrap px-3 py-2 text-end font-bold">
                        <div className="text-foreground">حظ أوفر</div>
                        <div className="text-[12px] font-semibold">لا تربح شيئاً</div>
                      </th>
                      {BUCKET_COLUMNS.map((column) => {
                        const games = Number(rouletteOdds.population?.[column.key] ?? 0);
                        return (
                          <th key={column.key} scope="col" className="whitespace-nowrap px-3 py-2 text-end font-bold">
                            <div className={games > 0 ? "text-foreground" : "text-[var(--adm-danger-ink)]"}>
                              {column.tier}
                            </div>
                            <div className="text-[12px] font-semibold">{column.band}</div>
                            <div className="adm-num text-[12px] font-semibold tabular-nums">
                              {games.toLocaleString("en-US")}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {oddsRowsByTickets.map((row) => (
                      <tr key={row.tickets}>
                        <th scope="row" className="adm-num sticky start-0 z-[1] bg-card px-3 py-2 text-start font-extrabold tabular-nums">
                          {row.tickets}
                        </th>
                        <td className="adm-num px-3 py-2 text-end font-bold tabular-nums">
                          {percentText(row.percentOf["lose"])}
                        </td>
                        {BUCKET_COLUMNS.map((column) => {
                          const empty = Number(rouletteOdds.population?.[column.key] ?? 0) === 0;
                          return (
                            <td
                              key={column.key}
                              className={cn(
                                "adm-num px-3 py-2 text-end tabular-nums",
                                empty ? "text-muted-foreground/70" : "font-semibold text-foreground",
                              )}
                            >
                              {percentText(row.percentOf[column.key])}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {emptiedBuckets.length > 0 && (
                <p className="rounded-xl border border-[color-mix(in_oklab,var(--adm-warning)_45%,transparent)] bg-[var(--adm-warning-tint)] px-4 py-3 text-[13.5px] font-semibold leading-relaxed text-[var(--adm-warning-ink)]">
                  {`فئات فارغة لا توجد فيها لعبة واحدة مؤهلة: ${emptiedBuckets
                    .map((key) => {
                      const column = BUCKET_COLUMNS.find((entry) => entry.key === key);
                      return column ? `«${column.tier} — ${column.band}»` : `«${key}»`;
                    })
                    .join("، ")}. نصيب كل فئة فارغة يُعاد توزيعه على الفئات التي تستطيع أن تدفع، بنسبها بينها، و«حظ أوفر» يحتفظ بنصيبه كما هو. الأرقام في الجدول هي النسب بعد إعادة التوزيع — وتُملأ هذه الفئات من تصنيف الألعاب في الأسفل.`}
                </p>
              )}

              {Object.keys(rouletteOdds.skipped ?? {}).length > 0 && (
                <Panel title="ألعاب خارج الجوائز، ولماذا" flush>
                  <ul className="divide-y divide-border">
                    {Object.entries(rouletteOdds.skipped).map(([reason, count]) => (
                      <li key={reason} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-[14px]">
                        <span className="text-muted-foreground">{SKIP_REASONS[reason] ?? reason}</span>
                        <span className="adm-num font-bold tabular-nums">{Number(count).toLocaleString("en-US")}</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </>
          ) : null}
        </Section>

        {/* ---- classifying the catalogue ---- */}
        <Section
          title="شهرة الألعاب والاستبعاد"
          description="كل لعبة لم تُصنَّف بعد تُحسب «غير مشهورة» — ولهذا تظهر فئات فارغة أعلاه. ابحث عن لعبة أو سلسلة كاملة وحدّد شهرتها. الاستبعاد يخرج اللعبة من الجوائز دون حذفها من المتجر."
        >
          <TextInput
            type="search"
            start={<Search className="h-4 w-4" aria-hidden="true" />}
            placeholder="ابحث باسم اللعبة بالعربية أو بالإنجليزية"
            aria-label="ابحث عن لعبة"
            value={gameSearch}
            onChange={(e) => setGameSearch(e.target.value)}
          />

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-muted-foreground">
              صنّف الظاهرة (<Count value={visibleGames.length} />):
            </span>
            {POPULARITY_ORDER.map((tier) => (
              <Button
                key={tier}
                variant="secondary"
                size="sm"
                disabled={visibleGames.length === 0 || bulkClassifyMutation.isPending}
                onClick={() => void classifyVisible(tier)}
              >
                {POPULARITY_LABELS[tier]}
              </Button>
            ))}
            {bulkClassifyMutation.isPending && (
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                جارٍ الحفظ لعبة بعد لعبة…
              </span>
            )}
          </div>

          {catalogueQuery.isLoading ? (
            <Panel>
              <LoadingLabel />
            </Panel>
          ) : catalogueQuery.isError ? (
            <ErrorLine>تعذّر تحميل قائمة الألعاب — حاول التحديث.</ErrorLine>
          ) : (
            <>
              {visibleGames.length ? (
                <ul className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card">
                  {visibleGames.map((game) => {
                    const productId = String(game["id"] ?? "");
                    const flags = savedFlags[productId];
                    const excluded = flags?.excluded === true;
                    const price = gamePrice(game);
                    return (
                      <li
                        key={productId}
                        /* Named, like the bundle picker's rows, so a test can press one game's tier and not another's. */
                        data-testid="roulette-game-row"
                        data-id={productId}
                        className={cn(
                          "space-y-2.5 px-4 py-3 lg:flex lg:items-center lg:gap-3 lg:space-y-0",
                          excluded && "bg-[var(--adm-danger-tint)]",
                        )}
                      >
                        <div className="min-w-0 lg:flex-1">
                          <div className="truncate text-[15px] font-semibold lg:text-[14px]">{gameName(game)}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted-foreground">
                            <Money value={price} />
                            {flags?.popularity === undefined && (
                              <span>· لم تُصنَّف بعد (تُحسب «غير مشهورة»)</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <div
                            role="group"
                            aria-label={`شهرة ${gameName(game)}`}
                            className="flex min-w-0 flex-1 rounded-lg border border-border bg-muted p-0.5 lg:flex-none"
                          >
                            {POPULARITY_ORDER.map((tier) => {
                              const chosen = flags?.popularity === tier;
                              return (
                                <button
                                  key={tier}
                                  type="button"
                                  onClick={() =>
                                    /* Only the tier. An `excluded` sent alongside would overwrite a decision nobody touched. */
                                    setGameFlagsMutation.mutate({ productId, popularity: tier })
                                  }
                                  disabled={setGameFlagsMutation.isPending}
                                  aria-pressed={chosen}
                                  className={cn(
                                    "h-10 min-w-0 flex-1 whitespace-nowrap rounded-md px-2 text-[13px] font-bold transition-colors disabled:opacity-60 lg:h-8 lg:flex-none lg:px-3",
                                    chosen
                                      ? "bg-card text-foreground ring-1 ring-border"
                                      : "text-muted-foreground hover:text-foreground",
                                  )}
                                >
                                  {POPULARITY_LABELS[tier]}
                                </button>
                              );
                            })}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              /* Only the switch, for the same reason. */
                              setGameFlagsMutation.mutate({ productId, excluded: !excluded })
                            }
                            disabled={setGameFlagsMutation.isPending}
                            aria-pressed={excluded}
                            aria-label={excluded ? "إرجاع إلى الروليت" : "استبعاد من الروليت"}
                            title={excluded ? "إرجاع إلى الروليت" : "استبعاد من الروليت"}
                            className={cn(
                              "flex h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-bold transition-colors disabled:opacity-60 lg:h-9",
                              excluded
                                ? "border-[color-mix(in_oklab,var(--adm-danger)_40%,transparent)] text-[var(--adm-danger-ink)]"
                                : "border-border text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <Ban className="h-4 w-4" aria-hidden="true" />
                            <span className="max-sm:sr-only">
                              {excluded ? "مستبعدة — اضغط للإرجاع" : "استبعاد من الروليت"}
                            </span>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Panel flush>
                  <EmptyState compact title="لا لعبة مطابقة لبحثك." />
                </Panel>
              )}

              {matchedGames.length > visibleGames.length && (
                <p className="text-[13px] font-semibold text-muted-foreground">
                  يُعرض <Count value={visibleGames.length} /> من <Count value={matchedGames.length} /> نتيجة — ضيّق البحث لترى البقية.
                </p>
              )}
            </>
          )}
        </Section>

        {/* ---- the audit ---- */}
        <Section
          title="تدقيق الروليت"
          description="صندوق واحد لكل المعرّفات: الدورات، الجوائز، مبيعات الموز المباشرة، وحركة التذاكر. للقراءة فقط."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAuditQuery(auditInput.trim());
            }}
            className="flex items-center gap-2"
          >
            <div className="min-w-0 flex-1">
              <TextInput
                type="search"
                start={<FileSearch className="h-4 w-4" aria-hidden="true" />}
                placeholder="ابحث بمعرّف مستخدم أو دورة أو جائزة أو طلب"
                aria-label="معرّف للتدقيق"
                value={auditInput}
                onChange={(e) => setAuditInput(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              variant="secondary"
              disabled={!auditInput.trim() || auditResults.isFetching}
              loading={auditResults.isFetching}
            >
              ابحث
            </Button>
          </form>

          {auditResults.isError && (
            <ErrorLine>
              {auditResults.error instanceof Error && auditResults.error.message
                ? auditResults.error.message
                : "تعذّر البحث — حاول مرة أخرى"}
            </ErrorLine>
          )}

          {auditQuery && auditResults.data && (
            <div className="space-y-3">
              <AuditTable title="الدورات" rows={auditResults.data.spins ?? []} />
              <AuditTable title="الجوائز" rows={auditResults.data.prizes ?? []} />
              <AuditTable title="مبيعات الموز المباشرة" rows={auditResults.data.sales ?? []} />
              <AuditTable title="حركة التذاكر" rows={auditResults.data.tickets ?? []} />
            </div>
          )}
        </Section>
      </div>
      {dialog}
    </AdminPage>
  );
}

function Fact({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={cn("px-4 py-3", className)}>
      <div className="text-[13px] font-semibold text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-[20px] font-extrabold tabular-nums">{value}</div>
    </div>
  );
}

function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="rounded-xl bg-[var(--adm-danger-tint)] px-4 py-3 text-[13.5px] font-semibold text-[var(--adm-danger-ink)]"
    >
      {children}
    </p>
  );
}

/**
 * One audit table: whatever the server returned, printed.
 *
 * Columns come from the rows themselves rather than from a list written here,
 * because three of these four queries name their columns and the fourth does
 * not — and an audit that silently drops a column the server added is worse
 * than one with an untranslated heading. On a phone each row is a small block
 * of label/value lines instead of a table that would scroll sideways.
 *
 * Every value is LTR: ids, amounts and timestamps read left to right even on a
 * right-to-left page.
 */
function AuditTable({ title, rows }: { title: string; rows: Record<string, unknown>[] }) {
  const columns = rows.length > 0 ? Object.keys(rows[0] ?? {}) : [];
  const show = (value: unknown) =>
    value === null || value === undefined || value === "" ? "—" : String(value);

  return (
    <Panel
      title={title}
      flush
      actions={
        <span className="text-[13px] font-semibold text-muted-foreground">
          <Count value={rows.length} /> صف
        </span>
      }
    >
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-[13.5px] text-muted-foreground">لا توجد نتائج هنا.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((row, index) => (
            <li key={String(row["id"] ?? index)} className="px-4 py-3">
              <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">
                {columns.map((column) => (
                  <div key={column} className="flex min-w-0 items-baseline justify-between gap-3">
                    <dt className="shrink-0 text-[12.5px] text-muted-foreground">
                      {AUDIT_COLUMNS[column] ?? column}
                    </dt>
                    <dd className="min-w-0 truncate font-mono text-[12.5px]" dir="ltr">
                      {show(row[column])}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
