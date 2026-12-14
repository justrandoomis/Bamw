/**
 * The full import schema as an editable form — for every section, not just
 * hardware.
 *
 * A template carries 150–300 fields. Rendering them as one flat form is the
 * reason the admin editor was unusable: everything was visible, nothing was
 * prioritised, and a charger asked for Hall-effect stick settings. So the form
 * is built from the same schema the parser and the product page read, and it
 * applies the schema's own metadata:
 *
 *  - **`group`** becomes a collapsible section, in schema order, so the form
 *    reads in the same order as the template file.
 *  - **`level`** drives a completion badge per section — complete, missing
 *    recommended fields, or purely optional — so an admin can see where the
 *    work is without opening all of them.
 *  - **`showFor` + the schema's `conditionalOn`** hide fields that do not apply
 *    to this product. A charger never shows controller fields, and a section
 *    whose every field was hidden is not rendered at all.
 *  - **`audience`** marks internal fields, so nobody fills a research note
 *    expecting a customer to read it.
 *
 * Repeated fields have no cap here either: "Add" appends, and the index is
 * whatever the array length happens to be.
 */

import { useMemo, useState } from "react";
import { ChevronDown, Lock, Plus, Trash2 } from "lucide-react";

import {
  Button,
  CONTROL,
  IconButton,
  Panel,
  StatusBadge,
  useFieldControl,
  Field as KitField,
} from "@/components/admin/kit";
import { fieldApplies, fieldLevel, hasValue } from "@/lib/productImport/quality";
import type { FieldDef, ProductSchema } from "@/lib/productImport/types";
import { cn } from "@/lib/utils";

type Record_ = Record<string, any>;

function coerceInput(raw: string, type: FieldDef["type"]) {
  if (type === "number" || type === "integer") return raw === "" ? "" : Number(raw);
  if (type === "boolean") return raw === "" ? undefined : raw === "true";
  return raw;
}

const INPUT = cn(CONTROL, "h-11 px-3 lg:h-10");

/** The control inside a kit Field: picks up the Field's id and aria wiring. */
function ScalarInput({
  field,
  value,
  onChange,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const wiring = useFieldControl();
  if (field.type === "multiline") {
    return (
      <textarea
        {...wiring}
        rows={3}
        dir="auto"
        value={String(value ?? "")}
        onChange={(event) => onChange(event.target.value)}
        className={cn(CONTROL, "min-h-[88px] resize-y px-3 py-2.5 leading-relaxed")}
      />
    );
  }
  if (field.type === "boolean" || field.type === "enum") {
    return (
      <div className="relative">
        <select
          {...wiring}
          value={
            field.type === "boolean"
              ? value === undefined || value === ""
                ? ""
                : value
                  ? "true"
                  : "false"
              : String(value ?? "")
          }
          onChange={(event) =>
            onChange(
              field.type === "boolean"
                ? coerceInput(event.target.value, field.type)
                : event.target.value,
            )
          }
          className={cn(INPUT, "appearance-none pe-10")}
        >
          {field.type === "boolean" ? (
            <>
              <option value="">غير محدد</option>
              <option value="true">نعم / مدعوم</option>
              <option value="false">لا / غير مدعوم</option>
            </>
          ) : (
            <>
              <option value="">—</option>
              {(field.enumValues || []).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </>
          )}
        </select>
        <ChevronDown
          className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
      </div>
    );
  }
  const numeric = field.type === "number" || field.type === "integer";
  return (
    <input
      {...wiring}
      type={field.type === "date" ? "date" : numeric ? "number" : field.type === "url" ? "url" : "text"}
      inputMode={numeric ? "decimal" : undefined}
      dir={numeric || field.type === "url" || field.type === "date" ? "ltr" : "auto"}
      value={String(value ?? "")}
      onChange={(event) => onChange(coerceInput(event.target.value, field.type))}
      placeholder={field.example}
      className={INPUT}
    />
  );
}

function ScalarControl({
  field,
  value,
  onChange,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const label = field.description || field.key;
  const level = fieldLevel(field);
  return (
    <KitField
      className="min-w-0"
      required={level === "required"}
      label={
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span>{label}</span>
          {level === "recommended" ? <StatusBadge tone="warning">موصى به</StatusBadge> : null}
          {field.audience === "internal" ? (
            <span title="داخلي — لا يُعرض للعميل">
              <StatusBadge tone="neutral">
                <Lock className="h-3 w-3" aria-hidden="true" />
                داخلي
              </StatusBadge>
            </span>
          ) : null}
        </span>
      }
      hint={field.unit ? `الوحدة: ${field.unit}` : undefined}
    >
      <ScalarInput field={field} value={value} onChange={onChange} />
    </KitField>
  );
}

function FieldControl({
  field,
  container,
  onChange,
}: {
  field: FieldDef;
  container: Record_;
  onChange: (next: Record_) => void;
}) {
  const current = container[field.target];
  const setCurrent = (next: unknown) => onChange({ ...container, [field.target]: next });

  if (field.repeatable) {
    const entries = Array.isArray(current) ? current : [];
    return (
      <div className="min-w-0 space-y-3 rounded-lg border border-border p-3 sm:col-span-2 xl:col-span-3">
        <h4 className="text-[14px] font-bold text-foreground">{field.description || field.key}</h4>
        {entries.map((entry, index) => (
          <div key={index} className="min-w-0 rounded-lg bg-muted p-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="adm-num text-[13px] font-bold text-muted-foreground">{index + 1}</span>
              <IconButton
                icon={Trash2}
                label={`حذف العنصر ${index + 1}`}
                onClick={() => setCurrent(entries.filter((_, itemIndex) => itemIndex !== index))}
                className="text-[var(--adm-danger-ink)]"
              />
            </div>
            {field.type === "group" ? (
              <GroupFields
                fields={Object.values(field.itemFields || {})}
                container={entry && typeof entry === "object" ? entry : {}}
                onChange={(next) =>
                  setCurrent(entries.map((item, itemIndex) => (itemIndex === index ? next : item)))
                }
              />
            ) : (
              <ScalarControl
                field={{ ...field, repeatable: false, description: `عنصر ${index + 1}` }}
                value={entry}
                onChange={(next) =>
                  setCurrent(entries.map((item, itemIndex) => (itemIndex === index ? next : item)))
                }
              />
            )}
          </div>
        ))}
        {!entries.length ? (
          <p className="text-[13px] text-muted-foreground">لا عناصر بعد.</p>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          icon={Plus}
          onClick={() => setCurrent([...entries, field.type === "group" ? {} : ""])}
        >
          إضافة
        </Button>
      </div>
    );
  }

  if (field.type === "group") {
    const entry = current && typeof current === "object" ? current : {};
    return (
      <div className="min-w-0 rounded-lg border border-border p-3 sm:col-span-2 xl:col-span-3">
        <h4 className="mb-3 text-[14px] font-bold text-foreground">
          {field.description || field.key}
        </h4>
        <GroupFields
          fields={Object.values(field.itemFields || {})}
          container={entry}
          onChange={setCurrent}
        />
      </div>
    );
  }

  return <ScalarControl field={field} value={current} onChange={setCurrent} />;
}

/** The fields of one schema group, in a grid. Also used by the hardware editor. */
export function GroupFields({
  fields,
  container,
  onChange,
}: {
  fields: FieldDef[];
  container: Record_;
  onChange: (next: Record_) => void;
}) {
  return (
    <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {fields.map((field) => (
        <FieldControl key={field.key} field={field} container={container} onChange={onChange} />
      ))}
    </div>
  );
}

type Completeness = "complete" | "missing" | "optional";

/** What a collapsed section can say about itself without being opened. */
function sectionState(fields: FieldDef[], value: Record_): Completeness {
  let tracked = 0;
  let missing = 0;
  for (const field of fields) {
    const level = fieldLevel(field);
    if (level === "optional") continue;
    tracked++;
    if (!hasValue(value[field.target])) missing++;
  }
  if (tracked === 0) return "optional";
  return missing === 0 ? "complete" : "missing";
}

const STATE_META: Record<
  Completeness,
  { tone: "success" | "warning" | "neutral"; label: string }
> = {
  complete: { tone: "success", label: "مكتمل" },
  missing: { tone: "warning", label: "ينقصه حقول" },
  optional: { tone: "neutral", label: "اختياري" },
};

export function SchemaAdminEditor({
  schema,
  value,
  onChange,
  title,
}: {
  schema: ProductSchema;
  value: Record_;
  onChange: (next: Record_) => void;
  title?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);

  /*
    Grouping is recomputed against the current record because it is
    conditional: changing `accessory_type` from controller to charger has to
    remove the controller block, not merely grey it out.
  */
  const groups = useMemo(() => {
    const map = new Map<string, FieldDef[]>();
    for (const field of schema.fields) {
      if (field.key === "schema_version") continue;
      if (!fieldApplies(field, schema, value)) continue;
      const name = field.group || "أخرى";
      const bucket = map.get(name);
      if (bucket) bucket.push(field);
      else map.set(name, [field]);
    }
    return [...map.entries()];
  }, [schema, value]);

  const activeGroup = open ?? groups[0]?.[0] ?? null;

  return (
    <Panel
      flush
      title={title ?? `كل بيانات ${schema.label}`}
      description="كل حقول قالب الاستيراد. الحقول التي لا تخص هذا المنتج مخفية."
      actions={
        <span className="adm-num text-[12.5px] text-muted-foreground" dir="ltr">
          v{schema.version}
        </span>
      }
    >
      <div className="divide-y divide-border">
        {groups.map(([name, fields]) => {
          const meta = STATE_META[sectionState(fields, value)];
          const isOpen = activeGroup === name;
          return (
            <div key={name} className="min-w-0">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? "" : name)}
                aria-expanded={isOpen}
                className="flex min-h-12 w-full min-w-0 items-center justify-between gap-3 px-4 py-2 text-start transition-colors hover:bg-[var(--adm-hover)]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-[14.5px] font-bold text-foreground">{name}</span>
                  <span className="adm-num shrink-0 text-[12px] text-muted-foreground">
                    {fields.length}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-muted-foreground transition-transform",
                      isOpen && "rotate-180",
                    )}
                    aria-hidden="true"
                  />
                </span>
              </button>
              {isOpen ? (
                <div className="px-4 pb-4 pt-1">
                  <GroupFields fields={fields} container={value} onChange={onChange} />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
