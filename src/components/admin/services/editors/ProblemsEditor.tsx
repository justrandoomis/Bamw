import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ImageIcon } from "lucide-react";
import { toast } from "sonner";

import type { ProblemEntry } from "@/lib/content";
import { mergeProblems, problemToEntry } from "@/lib/problems/merge";
import { importProblems, placeProblem } from "@/lib/problems/edit";
import { CATEGORIES, CATEGORY_MAP, type Problem } from "@/lib/problems/types";
import { normalize } from "@/lib/search/normalize";
import {
  Button,
  DataList,
  EmptyState,
  SelectInput,
  Skeleton,
  StatusBadge,
  Toolbar,
} from "../../kit";
import ServiceImportModal from "../ServiceImportModal";
import { ListActions } from "./editorParts";
import { ProblemSheet } from "./ProblemSheet";

function imageOf(problem: Problem) {
  return (
    problem.slots?.find((slot) => slot.url)?.url ??
    problem.steps.flatMap((step) => step.slots ?? []).find((slot) => slot.url)?.url
  );
}

function thumbnail(problem: Problem) {
  const url = imageOf(problem);
  return url ? (
    <img
      loading="lazy"
      className="size-11 shrink-0 rounded-lg border border-border object-contain"
      src={url}
      alt=""
    />
  ) : (
    <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
      <ImageIcon className="size-5" aria-hidden />
    </span>
  );
}

function badge(problem: Problem) {
  if (!problem.published) return <StatusBadge tone="neutral">مخفي</StatusBadge>;
  if (!problem.steps.length) return <StatusBadge tone="warning">ينقصه حل</StatusBadge>;
  return <StatusBadge tone="success">{problem.featured ? "شائع" : "ظاهر"}</StatusBadge>;
}

export function ProblemsEditor({
  entries,
  onChange,
}: {
  entries: ProblemEntry[];
  onChange: (entries: ProblemEntry[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [filters, setFilters] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [draft, setDraft] = useState<ProblemEntry | null>(null);
  const base = useQuery({
    queryKey: ["admin", "shippedProblems"],
    staleTime: Infinity,
    queryFn: async () => (await import("@/lib/problems/repository")).getPublishedProblems(),
  });

  const all = useMemo(() => mergeProblems(base.data ?? [], entries), [base.data, entries]);
  const rows = useMemo(() => {
    const term = normalize(query.trim());
    return all.filter((p) => {
      if (category && p.category !== category) return false;
      if (filters.includes("hidden") && p.published) return false;
      if (filters.includes("no-image") && imageOf(p)) return false;
      if (filters.includes("featured") && !p.featured) return false;
      const words = [
        p.title,
        p.description,
        ...p.keywords,
        ...p.relatedErrors,
        ...p.aliases,
        CATEGORY_MAP[p.category].label,
      ];
      return !term || normalize(words.join(" ")).includes(term);
    });
  }, [all, query, category, filters]);

  if (base.isError)
    return (
      <EmptyState
        title="تعذّر تحميل الحلول"
        action={<Button onClick={() => void base.refetch()}>إعادة المحاولة</Button>}
      />
    );
  if (!base.data) return <Skeleton className="h-44 w-full" />;

  function reset() {
    setQuery("");
    setFilters([]);
    setCategory("");
  }

  const actions = {
    addLabel: "مشكلة جديدة",
    onAdd: () =>
      setDraft({
        id: "SHOP_" + crypto.randomUUID().replaceAll("-", "").toUpperCase(),
        title: "",
        description: "",
        category: category || "other",
        published: true,
        steps: [{ title: "", description: "" }],
      }),
    onImport: () => setImporting(true),
  };
  const initial = all.findIndex((p) => p.id === draft?.id);
  const original = base.data.find((p) => p.id === draft?.id);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
        <span>اختر مشكلة لتعديل صورها وخطوات حلّها وموضعها في القائمة.</span>
        <a
          href="/problem"
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center font-bold text-foreground underline underline-offset-4"
        >
          فتح صفحة الحلول
        </a>
      </div>
      <ListActions phone {...actions} />
      <Toolbar
        search={{ value: query, onChange: setQuery, placeholder: "عنوان المشكلة أو رمز الخطأ" }}
        filters={{
          label: "عرض المشاكل",
          value: filters,
          onChange: setFilters,
          single: true,
          options: [
            { id: "no-image", label: "بلا صور مرفوعة" },
            { id: "featured", label: "شائعة" },
            { id: "hidden", label: "مخفية" },
          ],
        }}
        extra={
          <SelectInput
            value={category}
            aria-label="التصنيف"
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">كل التصنيفات</option>
            {CATEGORIES.map(({ id, label }) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
          </SelectInput>
        }
        summary={`عرض ${rows.length} من ${all.length}${category ? " · " + CATEGORIES.find((c) => c.id === category)?.label : ""}`}
        actions={<ListActions {...actions} />}
      />
      <DataList
        label="المشاكل وحلولها"
        rows={rows}
        rowKey={(p) => p.id}
        onRowClick={(p) => setDraft(problemToEntry(p))}
        activeKey={draft?.id}
        columns={[
          {
            key: "title",
            header: "المشكلة",
            cell: (p) => (
              <div className="flex min-w-0 items-center gap-3">
                {thumbnail(p)}
                <div className="min-w-0">
                  <p className="truncate font-semibold">{p.title}</p>
                  <p className="truncate text-[13px] text-muted-foreground">{p.steps[0]?.title}</p>
                </div>
              </div>
            ),
          },
          {
            key: "category",
            header: "التصنيف",
            width: "w-36",
            cell: (p) => CATEGORY_MAP[p.category].label,
          },
          {
            key: "steps",
            header: "الخطوات",
            width: "w-24",
            hideBelow: "lg",
            cell: (p) => p.steps.length,
          },
          { key: "state", header: "الظهور", width: "w-24", cell: badge },
        ]}
        card={(p) => ({
          leading: thumbnail(p),
          title: p.title,
          subtitle: p.steps[0]?.title,
          meta: CATEGORY_MAP[p.category].label,
          badge: badge(p),
        })}
        empty={
          <EmptyState
            compact
            title="لا توجد نتائج"
            action={
              <Button variant="secondary" onClick={reset}>
                إظهار الكل
              </Button>
            }
          />
        }
      />
      {draft && (
        <ProblemSheet
          entry={draft}
          original={original}
          initialPosition={initial}
          all={all}
          onClose={() => setDraft(null)}
          onApply={(item, position) => {
            onChange(placeProblem(entries, all, item, position));
            reset();
            setDraft(null);
          }}
          onRemove={() => {
            onChange(entries.filter((p) => p?.id !== draft.id));
            setDraft(null);
          }}
        />
      )}
      {importing && (
        <ServiceImportModal
          type="troubleshooting"
          onClose={() => setImporting(false)}
          onImport={({ data }) => {
            if (!Array.isArray(data)) return;
            const added = importProblems(data, all);
            if (added.length) {
              onChange([...entries, ...added]);
              reset();
            }
            if (added.length !== data.length)
              toast.warning(`تجاوزنا ${data.length - added.length} من المشاكل المكررة أو الناقصة.`);
          }}
        />
      )}
    </div>
  );
}
