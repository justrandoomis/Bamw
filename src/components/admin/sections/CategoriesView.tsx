import { useState } from "react";
import { Folder, Plus, Trash2 } from "lucide-react";

import {
  AdminPage,
  Button,
  DataList,
  EmptyState,
  Field,
  IconButton,
  Sheet,
  TextInput,
  Toolbar,
  formatCount,
  useConfirm,
} from "@/components/admin/kit";

/**
 * The shop's sections. A short list the owner rarely touches: add one, remove
 * one. Saving is the dashboard's — a change to `categories` is written to the
 * store document as it always was.
 */
export function CategoriesView({
  categories,
  setCategories,
}: {
  categories: any[];
  setCategories: any;
}) {
  const { confirm, dialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const rows = (Array.isArray(categories) ? categories : []).filter(
    (c: any) => c && typeof c === "object",
  );
  const q = search.trim().toLowerCase();
  const shown = q
    ? rows.filter((c: any) =>
        String(c.title ?? "")
          .toLowerCase()
          .includes(q),
      )
    : rows;

  const closeAdd = () => {
    setAdding(false);
    setNewCat("");
  };

  const handleAdd = () => {
    if (!newCat.trim()) return;
    setCategories([...categories, { id: Date.now().toString(), title: newCat.trim() }]);
    closeAdd();
  };

  const remove = async (ids: string[]) => {
    if (!ids.length) return;
    const one = ids.length === 1 ? rows.find((c: any) => String(c.id) === ids[0]) : null;
    const ok = await confirm({
      title: one ? `حذف قسم «${one.title}»؟` : `حذف ${formatCount(ids.length)} أقسام؟`,
      description: "يختفي من قائمة الأقسام. منتجاته لا تُحذف لكنها تبقى بلا قسم.",
      confirmLabel: "حذف",
    });
    if (!ok) return;
    const drop = new Set(ids);
    setCategories(categories.filter((c: any) => !drop.has(String(c.id))));
    setSelected(new Set());
  };

  return (
    <AdminPage
      title="الأقسام"
      count={formatCount(rows.length)}
      subtitle="أقسام المتجر التي تُرتَّب فيها المنتجات."
      width="narrow"
      primaryAction={{ label: "قسم جديد", icon: Plus, onClick: () => setAdding(true) }}
      toolbar={
        rows.length > 6 ? (
          <Toolbar search={{ value: search, onChange: setSearch, placeholder: "ابحث عن قسم" }} />
        ) : undefined
      }
    >
      <DataList<any>
        label="الأقسام"
        rows={shown}
        rowKey={(c) => String(c.id)}
        selection={{
          selected,
          onChange: setSelected,
          actions: (ids) => (
            <Button size="sm" variant="dangerQuiet" icon={Trash2} onClick={() => void remove(ids)}>
              حذف
            </Button>
          ),
        }}
        empty={
          q ? undefined : (
            <EmptyState
              icon={Folder}
              title="لا أقسام بعد"
              description="أضف قسماً لترتيب المنتجات فيه."
              action={
                <Button icon={Plus} onClick={() => setAdding(true)}>
                  قسم جديد
                </Button>
              }
            />
          )
        }
        columns={[
          {
            key: "title",
            header: "القسم",
            cell: (c) => (
              <span className="block truncate text-right font-semibold" dir="auto">
                {c.title}
              </span>
            ),
          },
          {
            key: "id",
            header: "المعرّف",
            hideBelow: "lg",
            width: "w-[180px]",
            cell: (c) => (
              <span className="block truncate text-muted-foreground" dir="ltr">
                {String(c.id)}
              </span>
            ),
          },
          {
            key: "actions",
            header: <span className="sr-only">إجراءات</span>,
            width: "w-[60px]",
            align: "end",
            cell: (c) => (
              <IconButton
                icon={Trash2}
                label={`حذف ${c.title}`}
                onClick={() => void remove([String(c.id)])}
              />
            ),
          },
        ]}
        card={(c) => ({
          leading: (
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-muted text-muted-foreground">
              <Folder className="h-4 w-4" aria-hidden="true" />
            </span>
          ),
          title: (
            <span className="block truncate text-right" dir="auto">
              {c.title}
            </span>
          ),
          meta: <span dir="ltr">{String(c.id)}</span>,
        })}
      />

      <Sheet
        open={adding}
        onOpenChange={(open) => (open ? setAdding(true) : closeAdd())}
        title="قسم جديد"
        description="يظهر في قائمة الأقسام وفي محرر المنتج."
        footer={
          <>
            <Button variant="ghost" onClick={closeAdd}>
              إلغاء
            </Button>
            <Button variant="primary" block disabled={!newCat.trim()} onClick={handleAdd}>
              إضافة القسم
            </Button>
          </>
        }
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            handleAdd();
          }}
        >
          <Field label="اسم القسم" required>
            <TextInput
              value={newCat}
              onChange={(event) => setNewCat(event.target.value)}
              placeholder="مثال: Nintendo Switch Games"
              dir="auto"
            />
          </Field>
        </form>
      </Sheet>

      {dialog}
    </AdminPage>
  );
}
