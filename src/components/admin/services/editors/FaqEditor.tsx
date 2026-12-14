import { HelpCircle, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import type { FaqCategory, FaqItem } from "@/lib/content";
import type { FaqParseResultData, ServiceParseResult } from "@/lib/servicesImport";

import {
  Button,
  DataList,
  EmptyState,
  Field,
  IconButton,
  Panel,
  Segmented,
  SelectInput,
  Sheet,
  TextArea,
  TextInput,
  Toolbar,
  useConfirm,
} from "../../kit";
import ServiceImportModal from "../ServiceImportModal";
import { ItemSheetFooter, ListActions } from "./editorParts";
import { firstLine, plural } from "./editorText";

interface FaqEditorProps {
  categories: FaqCategory[];
  faq: FaqItem[];
  onChangeCategories: (cats: FaqCategory[]) => void;
  onChangeFaq: (faqs: FaqItem[]) => void;
}

const NO_CATEGORY = "__none";

/**
 * The questions and the sections they sit in.
 *
 * A list to scan (search, filter by section), one question at a time in a
 * sheet. Everything edits the screen's copy; the page's SaveBar saves.
 */
export function FaqEditor({ categories, faq, onChangeCategories, onChangeFaq }: FaqEditorProps) {
  const [activeTab, setActiveTab] = useState<"questions" | "categories">("questions");
  const [showImportModal, setShowImportModal] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [newId, setNewId] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name_ar || "";

  // --- Categories Management ---
  const addCategory = () => {
    onChangeCategories([
      ...categories,
      { id: "cat-" + Date.now(), name_ar: "", sort_order: categories.length + 1, published: true },
    ]);
  };
  const updateCategory = (id: string, name: string) => {
    onChangeCategories(categories.map((c) => (c.id === id ? { ...c, name_ar: name } : c)));
  };
  const removeCategory = async (category: FaqCategory) => {
    const used = faq.filter((f) => f.category_id === category.id).length;
    const ok = await confirm({
      title: `حذف قسم «${category.name_ar || "بلا اسم"}»؟`,
      description: used
        ? `${plural(used, { zero: "", one: "سؤال واحد", two: "سؤالان", few: "أسئلة", many: "سؤالاً" })} في هذا القسم ${used === 1 ? "يبقى" : "تبقى"} بلا قسم.`
        : "القسم فارغ.",
      confirmLabel: "حذف القسم",
    });
    if (ok) onChangeCategories(categories.filter((c) => c.id !== category.id));
  };

  // --- FAQs Management ---
  const addFaq = () => {
    const id = "faq-" + Date.now();
    onChangeFaq([
      ...faq,
      {
        id,
        category_id: categories[0]?.id || "",
        question_ar: "",
        answer_ar: "",
        keywords: "",
        sort_order: faq.length + 1,
        featured: false,
        published: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);
    setActiveTab("questions");
    setNewId(id);
    setOpenId(id);
  };
  const updateFaq = (id: string, field: keyof FaqItem, value: any) => {
    onChangeFaq(faq.map((f) => (f.id === id ? { ...f, [field]: value } : f)));
  };
  const removeFaq = (id: string) => {
    onChangeFaq(faq.filter((f) => f.id !== id));
  };

  const handleImportResult = (result: ServiceParseResult<FaqParseResultData>) => {
    if (result.data) {
      if (result.data.categories && result.data.categories.length > 0) {
        // Merge categories without duplicating IDs
        const existingCatIds = new Set(categories.map((c) => c.id));
        const newCats = result.data.categories.filter((c) => !existingCatIds.has(c.id));
        onChangeCategories([...categories, ...newCats]);
      }
      if (result.data.faqs && result.data.faqs.length > 0) {
        const mappedFaqs: FaqItem[] = result.data.faqs.map((f) => ({
          ...f,
          keywords: f.keywords || "",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }));
        onChangeFaq([...faq, ...mappedFaqs]);
      }
    }
  };

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filter = categoryFilter[0];
    return faq.filter((f) => {
      if (filter === NO_CATEGORY && categories.some((c) => c.id === f.category_id)) return false;
      if (filter && filter !== NO_CATEGORY && f.category_id !== filter) return false;
      if (!term) return true;
      return `${f.question_ar} ${f.answer_ar} ${f.keywords ?? ""}`.toLowerCase().includes(term);
    });
  }, [faq, categories, search, categoryFilter]);

  const open = faq.find((f) => f.id === openId) ?? null;

  const closeSheet = () => {
    // A question opened by «سؤال جديد» and left blank is not kept.
    if (open && open.id === newId && !open.question_ar.trim() && !open.answer_ar.trim()) {
      removeFaq(open.id);
    }
    setOpenId(null);
    setNewId(null);
  };

  const deleteOpen = async () => {
    if (!open) return;
    const ok = await confirm({
      title: "حذف السؤال؟",
      description: open.question_ar || undefined,
      confirmLabel: "حذف السؤال",
    });
    if (!ok) return;
    removeFaq(open.id);
    setOpenId(null);
    setNewId(null);
  };

  return (
    <div className="space-y-4">
      <Segmented<"questions" | "categories">
        label="القسم المعروض"
        value={activeTab}
        onChange={setActiveTab}
        block
        className="md:max-w-md"
        options={[
          { value: "questions", label: "الأسئلة", count: faq.length },
          { value: "categories", label: "الأقسام", count: categories.length },
        ]}
      />

      {activeTab === "questions" && (
        <div className="space-y-3">
          <ListActions
            phone
            addLabel="سؤال جديد"
            onAdd={addFaq}
            onImport={() => setShowImportModal(true)}
          />
          <Toolbar
            search={{
              value: search,
              onChange: setSearch,
              placeholder: "ابحث في الأسئلة والأجوبة",
            }}
            extra={
              <SelectInput
                aria-label="القسم"
                value={categoryFilter[0] ?? ""}
                onChange={(e) => setCategoryFilter(e.target.value ? [e.target.value] : [])}
              >
                <option value="">كل الأقسام</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name_ar || "بلا اسم"} ({faq.filter((f) => f.category_id === c.id).length})
                  </option>
                ))}
                <option value={NO_CATEGORY}>بدون قسم</option>
              </SelectInput>
            }
            actions={
              <ListActions
                addLabel="سؤال جديد"
                onAdd={addFaq}
                onImport={() => setShowImportModal(true)}
              />
            }
          />

          <DataList<FaqItem>
            label="الأسئلة الشائعة"
            rows={rows}
            rowKey={(f) => f.id}
            onRowClick={(f) => setOpenId(f.id)}
            activeKey={openId}
            columns={[
              {
                key: "q",
                header: "السؤال",
                cell: (f) => (
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{f.question_ar || "سؤال بلا نص"}</p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {firstLine(f.answer_ar) || "بلا إجابة"}
                    </p>
                  </div>
                ),
              },
              {
                key: "cat",
                header: "القسم",
                width: "w-[230px]",
                cell: (f) => categoryName(f.category_id) || "—",
              },
              {
                key: "more",
                header: "رابط الشرح",
                width: "w-[200px]",
                hideBelow: "xl",
                cell: (f) =>
                  f.more_href ? (
                    <span dir="ltr" className="block truncate text-[13px] text-muted-foreground">
                      {f.more_href}
                    </span>
                  ) : (
                    "—"
                  ),
              },
            ]}
            card={(f) => ({
              title: f.question_ar || "سؤال بلا نص",
              subtitle: firstLine(f.answer_ar, 70) || "بلا إجابة",
              meta: categoryName(f.category_id) || "بدون قسم",
            })}
            empty={
              faq.length === 0 ? (
                <EmptyState
                  icon={HelpCircle}
                  title="لا أسئلة بعد"
                  description="أضف أول سؤال يسأله الزبائن."
                  action={
                    <Button variant="secondary" icon={Plus} onClick={addFaq}>
                      سؤال جديد
                    </Button>
                  }
                  compact
                />
              ) : (
                <EmptyState title="لا أسئلة تطابق البحث" compact />
              )
            }
          />
        </div>
      )}

      {activeTab === "categories" && (
        <Panel
          title="أقسام الأسئلة"
          description="تجمع الأسئلة في صفحة الأسئلة الشائعة."
          flush
          actions={
            <Button variant="secondary" size="sm" icon={Plus} onClick={addCategory}>
              قسم جديد
            </Button>
          }
        >
          {categories.length === 0 ? (
            <EmptyState title="لا أقسام بعد" compact />
          ) : (
            <ul className="divide-y divide-border">
              {categories.map((c) => {
                const used = faq.filter((f) => f.category_id === c.id).length;
                return (
                  <li key={c.id} className="flex items-center gap-2 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <TextInput
                        aria-label="اسم القسم"
                        value={c.name_ar}
                        onChange={(e) => updateCategory(c.id, e.target.value)}
                        placeholder="اسم القسم"
                      />
                    </div>
                    <span className="hidden w-20 shrink-0 text-[13px] text-muted-foreground sm:block">
                      {plural(used, {
                        zero: "فارغ",
                        one: "سؤال واحد",
                        two: "سؤالان",
                        few: "أسئلة",
                        many: "سؤالاً",
                      })}
                    </span>
                    <IconButton
                      icon={Trash2}
                      label={`حذف قسم ${c.name_ar}`}
                      onClick={() => void removeCategory(c)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      )}

      <Sheet
        open={open !== null}
        onOpenChange={(v) => (!v ? closeSheet() : undefined)}
        title={open && open.id === newId ? "سؤال جديد" : "تعديل السؤال"}
        description="يظهر في صفحة الأسئلة الشائعة."
        size="lg"
        footer={
          <ItemSheetFooter
            onDone={closeSheet}
            onDelete={() => void deleteOpen()}
            deleteLabel="حذف السؤال"
          />
        }
      >
        {open ? (
          <div className="space-y-4">
            <Field label="السؤال" required>
              <TextInput
                value={open.question_ar}
                onChange={(e) => updateFaq(open.id, "question_ar", e.target.value)}
              />
            </Field>
            <Field label="القسم">
              <SelectInput
                value={open.category_id}
                onChange={(e) => updateFaq(open.id, "category_id", e.target.value)}
              >
                <option value="">بدون قسم</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name_ar || "بلا اسم"}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field
              label="الإجابة"
              hint="جواب قصير. الشرح الكامل في الدليل أو السياسة، ورابطه في الحقل التالي."
            >
              <TextArea
                rows={5}
                value={open.answer_ar}
                onChange={(e) => updateFaq(open.id, "answer_ar", e.target.value)}
              />
            </Field>
            {/*
              Where the long answer lives.

              Writing it here as well means two copies of every rule,
              and the copy nobody remembers to update is the one a
              customer reads. Same-origin only — an FAQ answer is not a
              place from which to send somebody off the site.
            */}
            <Field
              label="رابط الشرح الكامل (داخل الموقع)"
              hint="اختياري. مثال: صفحة دليل أو بند سياسة."
            >
              <TextInput
                dir="ltr"
                value={(open as { more_href?: string }).more_href || ""}
                onChange={(e) => updateFaq(open.id, "more_href" as never, e.target.value)}
                placeholder="/account_guides#login-method-1"
              />
            </Field>
          </div>
        ) : null}
      </Sheet>

      {showImportModal && (
        <ServiceImportModal
          type="faq"
          onClose={() => setShowImportModal(false)}
          onImport={handleImportResult}
        />
      )}
      {dialog}
    </div>
  );
}
