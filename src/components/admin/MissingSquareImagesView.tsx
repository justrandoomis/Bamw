import { useCallback, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, ImageOff, Loader2, Search } from "lucide-react";
import { copySilently } from "./inbox/SupplierNameCopy";
import { toast } from "sonner";

import { NotSquareBadge, SquareImage } from "@/components/SquareCover";
import { api } from "@/lib/api";
import { cdnImage } from "@/lib/img";
import type { SquareFraming } from "@/lib/squareCover";
import { ImageUploadField } from "./ImageUploadField";

/**
 * The square-image queue: one job, done many times.
 *
 * «لإضافة الصورة المربعة فقط من دون التفاصيل الثانية» — so every row offers
 * exactly one field, and saving it moves the row off the list. The full
 * product editor is one click away and deliberately not on this screen: a
 * queue of hundreds is worked by doing one small thing repeatedly, and a form
 * with forty fields is how it stops being worked.
 */

interface QueueRow {
  id: string;
  title: string;
  slug: string;
  price: number;
  currentImage: string | null;
  hidden: boolean;
}

/**
 * Google Images for one game cover, opened in a new tab.
 *
 * «زر عند الضغط عليه يذهب الى محرك جوجل لكي يبحث اللعبة بشكل يدوي عن صورة
 *  مربعة للعبة». Every row in this queue is a Switch game — the endpoint
 * filters on `isGameProduct` — so the platform words are a constant rather
 * than a guess, and they earn their place: without them a title like «Split
 * Fiction» returns stock photography instead of cover art.
 *
 * Exported and pure so the query can be tested without rendering anything.
 */
export function googleImagesUrl(title: string): string {
  const query = `${String(title ?? "").trim()} Nintendo Switch cover art`;
  /* `udm=2` is Google's images tab today; `tbm=isch` is the older spelling and
     is still honoured, so sending both survives either. */
  return `https://www.google.com/search?udm=2&tbm=isch&q=${encodeURIComponent(query)}`;
}

type QueueMode = "missing" | "not-square";

/** How many games the «not square» list measures per page. */
const NOT_SQUARE_PAGE = 300;

export default function MissingSquareImagesView() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /*
    «صور ليست مربعة» — the second list on the same screen: games that have a
    square card picture which is not actually square (a 16:9 banner, a tall
    box shot). Nothing stores a picture's shape, so the server hands over the
    pictures and each one is measured here as it loads, the way the shop's own
    frame measures it; the square ones drop out of the list.
  */
  const [mode, setMode] = useState<QueueMode>("missing");
  const [offset, setOffset] = useState(0);
  const [measured, setMeasured] = useState<Record<string, SquareFraming>>({});
  const notSquareMode = mode === "not-square";

  const { data, isLoading } = useQuery({
    queryKey: ["missing-square-images", mode, search, notSquareMode ? offset : 0],
    queryFn: () =>
      api.fetch<{
        total: number;
        matched?: number;
        shown: number;
        products: QueueRow[];
      }>(
        notSquareMode
          ? `/api/admin/missing-square-images?mode=not-square&limit=${NOT_SQUARE_PAGE}&offset=${offset}${search ? `&q=${encodeURIComponent(search)}` : ""}`
          : `/api/admin/missing-square-images?limit=200${search ? `&q=${encodeURIComponent(search)}` : ""}`,
      ),
  });

  /* Keyed by product AND picture, so a replaced picture is measured afresh. */
  const remember = useCallback((key: string, framing: SquareFraming | null) => {
    if (!framing) return;
    setMeasured((current) => (current[key] === framing ? current : { ...current, [key]: framing }));
  }, []);

  const save = useMutation({
    mutationFn: (input: { productId: string; imageUrl: string }) =>
      api.fetch("/api/admin/missing-square-images", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: (_result, input) => {
      toast.success(notSquareMode ? "تم استبدال الصورة" : "تمت إضافة الصورة المربعة");
      setDrafts((current) => {
        const next = { ...current };
        delete next[input.productId];
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ["missing-square-images"] });
      // The shelf sorts by the same predicate, so its order changed too.
      void queryClient.invalidateQueries({ queryKey: ["admin-products"] });
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ الصورة");
    },
  });

  /*
    «عند الضغط على اسم اللعبة ينسخ». The clipboard helper is the one the
    supplier-name copy already uses — `navigator.clipboard` first, then an
    off-screen textarea, because a hidden element cannot be selected and that
    is why the obvious version of this silently does nothing on Safari. It
    reports whether it worked, so the toast only claims what happened.
  */
  const copyTitle = async (title: string) => {
    const name = String(title ?? "").trim();
    if (!name) return;
    const ok = await copySilently(name);
    if (!ok) {
      toast.error("تعذّر النسخ — انسخ الاسم يدويًا");
      return;
    }
    toast.success("تم نسخ اسم اللعبة");
  };

  const allRows = data?.products ?? [];
  const keyOf = (row: QueueRow) => `${row.id}|${row.currentImage ?? ""}`;
  /* In the «not square» list a row leaves once its picture measures square. */
  const rows = notSquareMode
    ? allRows.filter((row) => measured[keyOf(row)] !== "fill")
    : allRows;
  const checked = notSquareMode
    ? allRows.filter((row) => measured[keyOf(row)] !== undefined).length
    : 0;
  const notSquareFound = notSquareMode
    ? allRows.filter((row) => measured[keyOf(row)] === "fit").length
    : 0;
  const matched = data?.matched ?? data?.total ?? 0;

  return (
    <div className="space-y-4" dir="rtl">
      <header className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
        <span className="rounded-xl bg-amber-500/10 p-2 text-amber-600 dark:text-amber-400">
          <ImageOff className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-foreground">
            {notSquareMode ? "صور ليست مربعة" : "ألعاب بلا صورة مربعة"}
          </h2>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {notSquareMode
              ? "صورة اللعبة تظهر داخل مربع في البطاقات وصفحة اللعبة. هذه الصور ليست مربعة — تظهر كاملة فوق خلفية ضبابية، والأفضل استبدالها بصورة مربعة."
              : "الصورة المربعة هي التي تظهر على الكارتلج وفي أشرطة الألعاب. أضفها هنا فقط — لا شيء آخر مطلوب."}
          </p>
        </div>
        <span className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground">
          {notSquareMode ? `${notSquareFound} من ${checked} فُحصت` : `${data?.total ?? 0} لعبة`}
        </span>
      </header>

      <div role="tablist" className="flex gap-1.5">
        {(
          [
            ["missing", "بلا صورة مربعة"],
            ["not-square", "صور ليست مربعة"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            onClick={() => {
              setMode(id);
              setOffset(0);
            }}
            className={`min-h-11 rounded-xl px-3 text-xs font-bold transition-colors ${
              mode === id
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="relative">
        <Search className="absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setOffset(0);
          }}
          placeholder="ابحث عن لعبة بالاسم..."
          className="w-full rounded-xl border border-border bg-card px-3 py-2.5 pe-9 text-[16px] text-start outline-none sm:text-xs"
        />
      </div>

      {isLoading ? (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : allRows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-card p-10 text-center">
          <CheckCircle2 className="h-8 w-8 text-emerald-500" />
          <p className="text-xs font-bold text-foreground">
            {search ? "لا توجد نتائج مطابقة" : "كل الألعاب لديها صورة مربعة"}
          </p>
        </div>
      ) : (
        <>
          {notSquareMode && rows.length === 0 ? (
            /* Every picture on this page measured square; the pager below moves on. */
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-card p-10 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-500" />
              <p className="text-xs font-bold text-foreground">كل الصور في هذه الصفحة مربعة</p>
            </div>
          ) : null}
          {notSquareMode ? (
            <p className="text-[11px] font-bold text-muted-foreground">
              تُفحص الصور عند ظهورها — مرّر للأسفل لفحص المزيد. الصفحة{" "}
              <span dir="ltr">
                {offset + 1}–{offset + allRows.length}
              </span>{" "}
              من {matched}.
            </p>
          ) : data && data.total > data.shown ? (
            /*
              Said rather than hidden. A list capped at 200 that does not admit
              it is a list the admin will believe they finished.
            */
            <p className="text-[11px] font-bold text-muted-foreground">
              يعرض {data.shown} من {data.total} — أضف صوراً أو ابحث لتضييق القائمة.
            </p>
          ) : null}

          <div className="space-y-2.5">
            {rows.map((row) => {
              const draft = drafts[row.id] ?? "";
              const busy = save.isPending && save.variables?.productId === row.id;
              return (
                <article
                  key={row.id}
                  className="space-y-2.5 rounded-2xl border border-border bg-card p-3.5"
                >
                  <div className="flex items-start gap-3">
                    {notSquareMode && row.currentImage ? (
                      /* The shop's own square frame, measured as it loads. */
                      <SquareImage
                        src={cdnImage(row.currentImage, { width: 360, trim: true })}
                        loading="lazy"
                        className="w-16 shrink-0 rounded-xl bg-muted"
                        onFramingChange={(framing) => remember(keyOf(row), framing)}
                      />
                    ) : row.currentImage ? (
                      <img
                        src={row.currentImage}
                        alt=""
                        loading="lazy"
                        className="h-12 w-12 shrink-0 rounded-xl object-cover"
                      />
                    ) : (
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                        <ImageOff className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="min-w-0 text-xs font-bold text-foreground">
                        <button
                          type="button"
                          onClick={() => void copyTitle(row.title)}
                          aria-label={`نسخ اسم اللعبة ${row.title}`}
                          title="اضغط لنسخ الاسم"
                          className="flex min-h-11 w-full cursor-pointer items-center gap-1.5 text-start"
                        >
                          <span className="truncate">{row.title}</span>
                          <Copy aria-hidden="true" className="h-3 w-3 shrink-0 text-muted-foreground" />
                        </button>
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-mono text-[10px] text-muted-foreground">
                          {row.price.toLocaleString()} د.ع{row.hidden ? " • مخفي" : ""}
                        </p>
                        {notSquareMode && measured[keyOf(row)] === "fit" ? <NotSquareBadge /> : null}
                        {/*
                          A real link, not a scripted `window.open`: the admin
                          can long-press it, and `noopener` keeps the new tab
                          from reaching back into this one.
                        */}
                        <a
                          href={googleImagesUrl(row.title)}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`ابحث في صور جوجل عن ${row.title}`}
                          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[10.5px] font-bold text-primary underline"
                        >
                          <Search aria-hidden="true" className="h-3 w-3" />
                          صور جوجل
                        </a>
                      </div>
                    </div>
                  </div>

                  {/* In the «not square» list, the replace form only once the picture is known not to be. */}
                  {notSquareMode && measured[keyOf(row)] !== "fit" ? null : (
                  <>
                  <ImageUploadField
                    productId={row.id}
                    imageType="nintendo_card_image"
                    label="الصورة المربعة"
                    value={draft}
                    onChange={(url) => setDrafts((current) => ({ ...current, [row.id]: url }))}
                    folder="covers"
                    aspect="square"
                    warnIfNotSquare
                    helperText="صورة مربعة تقريباً — هي ما يظهر داخل الكارتلج."
                  />

                  <button
                    type="button"
                    disabled={!draft.trim() || busy}
                    onClick={() => save.mutate({ productId: row.id, imageUrl: draft.trim() })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-[11.5px] font-bold text-white disabled:opacity-40 cursor-pointer"
                  >
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    حفظ الصورة
                  </button>
                  </>
                  )}
                </article>
              );
            })}
          </div>

          {notSquareMode && (offset > 0 || offset + allRows.length < matched) ? (
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset((current) => Math.max(0, current - NOT_SQUARE_PAGE))}
                className="min-h-11 rounded-xl border border-border bg-card px-4 text-xs font-bold text-foreground disabled:opacity-40"
              >
                السابق
              </button>
              <button
                type="button"
                disabled={offset + allRows.length >= matched}
                onClick={() => setOffset((current) => current + NOT_SQUARE_PAGE)}
                className="min-h-11 rounded-xl border border-border bg-card px-4 text-xs font-bold text-foreground disabled:opacity-40"
              >
                التالي
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
