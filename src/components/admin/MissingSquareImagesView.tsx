import { useCallback, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  ImagePlus,
} from "lucide-react";
import { copySilently } from "./inbox/SupplierNameCopy";
import { toast } from "sonner";

import { NotSquareBadge, SquareImage } from "@/components/SquareCover";
import { api } from "@/lib/api";
import { cdnImage } from "@/lib/img";
import type { SquareFraming } from "@/lib/squareCover";
import { ImageUploadField } from "./ImageUploadField";
import {
  AdminPage,
  Button,
  EmptyState,
  Segmented,
  Sheet,
  Skeleton,
  StatusBadge,
  Toolbar,
  formatCount,
  formatMoney,
} from "./kit";
import { ProductThumb } from "./catalog/parts";

/**
 * The square-image queue: one job, done many times.
 *
 * «لإضافة الصورة المربعة فقط من دون التفاصيل الثانية» — so every row offers
 * exactly one thing to do, and saving it moves the row off the list. A queue
 * of hundreds is worked by doing one small thing repeatedly: copy the name,
 * find a cover, add it.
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
  /** The row whose picture is being added, in the sheet. */
  const [editing, setEditing] = useState<QueueRow | null>(null);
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

  const { data, isLoading, isError, refetch } = useQuery({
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
      setEditing((current) => (current?.id === input.productId ? null : current));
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
  const rows = notSquareMode ? allRows.filter((row) => measured[keyOf(row)] !== "fill") : allRows;
  const checked = notSquareMode
    ? allRows.filter((row) => measured[keyOf(row)] !== undefined).length
    : 0;
  const notSquareFound = notSquareMode
    ? allRows.filter((row) => measured[keyOf(row)] === "fit").length
    : 0;
  const matched = data?.matched ?? data?.total ?? 0;

  const draft = editing ? (drafts[editing.id] ?? "") : "";
  const busy = Boolean(editing) && save.isPending && save.variables?.productId === editing?.id;

  /*
    Said rather than hidden. A list capped at 200 that does not admit it is a
    list the admin will believe they finished. In the «not square» list the
    pictures are measured as they appear, so the line says how far that got.
  */
  const summary = isLoading
    ? null
    : notSquareMode
      ? `فُحصت ${formatCount(checked)} صورة، ${formatCount(notSquareFound)} ليست مربعة — مرّر لفحص المزيد.`
      : data && data.total > data.shown
        ? `يعرض ${formatCount(data.shown)} من ${formatCount(data.total)} — أضف صوراً أو ابحث لتضييق القائمة.`
        : null;

  let body;
  if (isLoading) {
    body = (
      <ul className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3.5">
            <Skeleton className="h-12 w-12 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </li>
        ))}
      </ul>
    );
  } else if (isError) {
    body = (
      <div className="rounded-xl border border-border bg-card">
        <EmptyState
          title="تعذّر تحميل القائمة"
          description="حاول مرة أخرى."
          action={<Button onClick={() => void refetch()}>إعادة المحاولة</Button>}
        />
      </div>
    );
  } else if (allRows.length === 0 || rows.length === 0) {
    body = (
      <div className="rounded-xl border border-border bg-card">
        <EmptyState
          icon={CheckCircle2}
          title={
            search
              ? "لا نتائج لهذا البحث"
              : allRows.length > 0
                ? "كل الصور في هذه الصفحة مربعة"
                : notSquareMode
                  ? "لا صور غير مربعة"
                  : "كل الألعاب لديها صورة مربعة"
          }
        />
      </div>
    );
  } else {
    body = (
      <ul
        aria-label={notSquareMode ? "صور ليست مربعة" : "ألعاب بلا صورة مربعة"}
        className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card"
      >
        {rows.map((row) => {
          const isNotSquare = measured[keyOf(row)] === "fit";
          /* In the «not square» list, the replace button only once the picture is known not to be. */
          const canAdd = !notSquareMode || isNotSquare;
          return (
            <li key={row.id} className="flex items-center gap-3 px-3 py-2.5 md:px-4">
              {notSquareMode && row.currentImage ? (
                /* The shop's own square frame, measured as it loads. */
                <SquareImage
                  src={cdnImage(row.currentImage, { width: 360, trim: true })}
                  loading="lazy"
                  className="w-14 shrink-0 rounded-lg bg-muted"
                  onFramingChange={(framing) => remember(keyOf(row), framing)}
                />
              ) : (
                <ProductThumb src={row.currentImage} size={48} />
              )}
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => void copyTitle(row.title)}
                  aria-label={`نسخ اسم اللعبة ${row.title}`}
                  title="اضغط لنسخ الاسم"
                  className="-my-1 flex min-h-11 w-full items-center gap-1.5 text-start"
                >
                  <span
                    className="min-w-0 truncate text-right text-[15px] font-bold lg:text-[14px]"
                    dir="auto"
                  >
                    {row.title}
                  </span>
                  <Copy aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
                  <span className="adm-num">{formatMoney(row.price)}</span>
                  {row.hidden ? (
                    <StatusBadge className="h-5 px-2 text-[11px]">مخفي</StatusBadge>
                  ) : null}
                  {notSquareMode && isNotSquare ? <NotSquareBadge /> : null}
                </div>
              </div>
              {/*
                A real link, not a scripted `window.open`: the admin can
                long-press it, and `noopener` keeps the new tab from reaching
                back into this one.
              */}
              <a
                href={googleImagesUrl(row.title)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`ابحث في صور جوجل عن ${row.title}`}
                title="صور جوجل"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-foreground hover:bg-[var(--adm-hover)] md:inline-flex md:w-auto md:gap-1.5 md:px-3 md:text-[13.5px] md:font-bold"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span className="max-md:sr-only">صور جوجل</span>
              </a>
              {canAdd ? (
                <Button
                  size="sm"
                  icon={ImagePlus}
                  onClick={() => setEditing(row)}
                  aria-label={`${notSquareMode ? "استبدال صورة" : "إضافة صورة"} ${row.title}`}
                >
                  <span className="max-sm:sr-only">{notSquareMode ? "استبدال" : "إضافة"}</span>
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    );
  }

  const hasPager = notSquareMode && (offset > 0 || offset + allRows.length < matched);

  return (
    <AdminPage
      title="الصور المربعة"
      count={isLoading ? undefined : formatCount(notSquareMode ? matched : (data?.total ?? 0))}
      subtitle={
        notSquareMode
          ? "صور تظهر فوق خلفية ضبابية لأنها ليست مربعة. الأفضل استبدالها."
          : "ألعاب بلا صورة مربعة — هي ما يظهر على الكارتلج وفي أشرطة الألعاب."
      }
      toolbar={
        <div className="mb-3 space-y-3">
          <Segmented<QueueMode>
            label="القائمة"
            block
            value={mode}
            onChange={(next) => {
              setMode(next);
              setOffset(0);
            }}
            options={[
              { value: "missing", label: "بلا صورة مربعة" },
              { value: "not-square", label: "صور ليست مربعة" },
            ]}
            className="md:max-w-[420px]"
          />
          <Toolbar
            className="mb-0"
            search={{
              value: search,
              onChange: (value) => {
                setSearch(value);
                setOffset(0);
              },
              placeholder: "ابحث عن لعبة بالاسم",
            }}
            summary={summary}
          />
        </div>
      }
    >
      {body}

      {hasPager ? (
        <nav aria-label="الصفحات" className="mt-3 flex items-center justify-between gap-2">
          <Button
            icon={ChevronRight}
            disabled={offset === 0}
            onClick={() => setOffset((current) => Math.max(0, current - NOT_SQUARE_PAGE))}
          >
            السابق
          </Button>
          <span className="adm-num text-[13.5px] font-semibold text-muted-foreground tabular-nums">
            {formatCount(offset + 1)}–{formatCount(offset + allRows.length)} من{" "}
            {formatCount(matched)}
          </span>
          <Button
            disabled={offset + allRows.length >= matched}
            onClick={() => setOffset((current) => current + NOT_SQUARE_PAGE)}
          >
            التالي
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
        </nav>
      ) : null}

      <Sheet
        open={editing !== null}
        onOpenChange={(open) => (open ? null : setEditing(null))}
        title={notSquareMode ? "استبدال الصورة" : "إضافة صورة مربعة"}
        description={editing?.title}
        dismissible={!busy}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>
              إلغاء
            </Button>
            <Button
              variant="primary"
              block
              loading={busy}
              disabled={!draft.trim()}
              onClick={() =>
                editing && save.mutate({ productId: editing.id, imageUrl: draft.trim() })
              }
            >
              حفظ الصورة
            </Button>
          </>
        }
      >
        {editing ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" icon={Copy} onClick={() => void copyTitle(editing.title)}>
                نسخ الاسم
              </Button>
              <a
                href={googleImagesUrl(editing.title)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[14px] font-bold hover:bg-[var(--adm-hover)] lg:h-8 lg:text-[13px]"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                صور جوجل
              </a>
            </div>
            <ImageUploadField
              productId={editing.id}
              imageType="nintendo_card_image"
              label="الصورة المربعة"
              value={draft}
              onChange={(url) => setDrafts((current) => ({ ...current, [editing.id]: url }))}
              folder="covers"
              aspect="square"
              warnIfNotSquare
              helperText="صورة مربعة تقريباً — هي ما يظهر داخل الكارتلج."
            />
          </div>
        ) : null}
      </Sheet>
    </AdminPage>
  );
}
