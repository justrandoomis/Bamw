/**
 * Admin editor for every hub field, generated from `HUB_GROUPS`.
 *
 * The product page reads the same schema, so adding a field there makes it
 * editable here and visible on the page without touching either renderer.
 *
 * Thirty groups do not fit a phone as chips, so a phone picks the group from
 * the system list (a native select, with how many fields of each are filled);
 * a desk keeps the chips.
 */

import { ImageOff, Plus, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";

import {
  Button,
  Field as KitField,
  IconButton,
  Panel,
  SelectInput,
  Switch,
  TextArea,
  TextInput,
} from "@/components/admin/kit";
import { Chip } from "@/components/admin/product-editor/ui";
import { HUB_GROUPS, type FieldDef } from "@/lib/hub-schema";
import { prepareCatalogueImage } from "@/lib/imageForUpload";

type Form = Record<string, any>;

async function uploadImage(file: File): Promise<string> {
  const body = new FormData();
  // AVIF/HEIC → WebP in the browser: the edge resizer cannot read AVIF.
  body.append("file", await prepareCatalogueImage(file));
  const res = await fetch("/api/upload", { method: "POST", body });
  const json = (await res.json().catch(() => ({}))) as { url?: string };
  return json.url ?? "";
}

export default function HubFields({
  formData,
  onChange,
  omitKeys = [],
  omitGroups = [],
}: {
  formData: Form;
  onChange: (field: string, value: unknown) => void;
  /** Keys the surrounding editor already shows; one field, one input. */
  omitKeys?: string[];
  /** Whole groups the shop does not use. Their stored values are kept. */
  omitGroups?: string[];
}) {
  const groups = HUB_GROUPS.filter((g) => !omitGroups.includes(g.id))
    .map((g) => ({
      ...g,
      fields: g.fields.filter((f) => !omitKeys.includes(f.key)),
    }))
    .filter((g) => g.fields.length > 0);
  const [active, setActive] = useState(groups[0]?.id ?? "");
  const group = groups.find((g) => g.id === active) ?? groups[0];

  /* How many of a group's fields hold something — shown beside its name, so
     the groups still empty are visible without opening each one. */
  const filled = (fields: FieldDef[]) =>
    fields.filter((f) => {
      const v = formData[f.key];
      if (Array.isArray(v)) return v.length > 0;
      if (typeof v === "boolean") return v;
      return v !== undefined && v !== null && String(v).trim() !== "";
    }).length;

  return (
    <Panel
      title="تفاصيل صفحة اللعبة"
      description="ما يظهر في أقسام صفحة اللعبة. الرقم = الحقول المعبأة في القسم."
    >
      <div className="space-y-4">
        {/* Phone: the system picker. */}
        <div className="lg:hidden">
          <KitField label="القسم">
            <SelectInput value={group?.id ?? ""} onChange={(e) => setActive(e.target.value)}>
              {groups.map((g) => {
                const count = filled(g.fields);
                return (
                  <option key={g.id} value={g.id}>
                    {g.label}
                    {count > 0 ? ` (${count}/${g.fields.length})` : ""}
                  </option>
                );
              })}
            </SelectInput>
          </KitField>
        </div>

        {/* Desk: every group as a chip. */}
        <div className="hidden flex-wrap gap-1.5 lg:flex" role="group" aria-label="أقسام صفحة اللعبة">
          {groups.map((g) => {
            const count = filled(g.fields);
            return (
              <Chip key={g.id} pressed={g.id === group?.id} onClick={() => setActive(g.id)}>
                {g.label}
                {count > 0 ? (
                  <span className="adm-num text-[11.5px] font-bold opacity-70">{count}</span>
                ) : null}
              </Chip>
            );
          })}
        </div>

        {group ? (
          <div className="grid grid-cols-1 gap-4 border-t border-border pt-4 md:grid-cols-2">
            {group.fields.map((field) => (
              <div
                key={field.key}
                className={field.wide || field.type === "list" ? "min-w-0 md:col-span-2" : "min-w-0"}
              >
                <Field
                  field={field}
                  value={formData[field.key]}
                  onChange={(v) => onChange(field.key, v)}
                />
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function ListHeader({ field }: { field: FieldDef }) {
  return (
    <div>
      <p className="text-[14px] font-bold text-foreground">{field.label}</p>
      {field.hint ? <p className="text-[12.5px] text-muted-foreground">{field.hint}</p> : null}
    </div>
  );
}

function ImageField({
  field,
  url,
  onChange,
}: {
  field: FieldDef;
  url: string;
  onChange: (value: unknown) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  return (
    <KitField label={field.label} hint={field.hint}>
      <div className="flex items-start gap-3">
        <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted">
          {url ? (
            <img src={url} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImageOff className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <TextInput
            dir="ltr"
            inputMode="url"
            placeholder="https://…"
            value={url}
            onChange={(e) => onChange(e.target.value)}
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setUploading(true);
              try {
                const uploaded = await uploadImage(file);
                if (uploaded) onChange(uploaded);
              } finally {
                setUploading(false);
                e.target.value = "";
              }
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            icon={Upload}
            loading={uploading}
            onClick={() => fileRef.current?.click()}
          >
            {url ? "استبدال" : "رفع صورة"}
          </Button>
        </div>
      </div>
    </KitField>
  );
}

function Field({
  field,
  value,
  onChange,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  if (field.type === "bool") {
    return (
      <KitField label={field.label} hint={field.hint} inline>
        <Switch checked={value === true} onChange={(next) => onChange(next)} />
      </KitField>
    );
  }

  if (field.type === "list") {
    if (!field.itemFields || field.itemFields.length === 0) {
      // Records imported before the parser flattened value-only groups still hold
      // `{ value: "..." }` rows; render their text instead of "[object Object]".
      const items: string[] = Array.isArray(value)
        ? (value as unknown[]).map((row) =>
            row && typeof row === "object"
              ? String((row as Record<string, unknown>)["value"] ?? "")
              : String(row ?? ""),
          )
        : [];

      return (
        <div className="space-y-2">
          <ListHeader field={field} />
          {items.map((row, index) => (
            <div key={index} className="flex items-center gap-1.5">
              <TextInput
                value={row || ""}
                aria-label={`${field.label} ${index + 1}`}
                onChange={(e) => onChange(items.map((v, i) => (i === index ? e.target.value : v)))}
                placeholder={field.label}
              />
              <IconButton
                icon={Trash2}
                label={`حذف ${index + 1}`}
                onClick={() => onChange(items.filter((_, i) => i !== index))}
                className="text-[var(--adm-danger-ink)]"
              />
            </div>
          ))}
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => onChange([...items, ""])}>
            إضافة عنصر
          </Button>
        </div>
      );
    }

    const items: Form[] = Array.isArray(value) ? (value as Form[]) : [];
    const itemFields = field.itemFields;
    const patch = (index: number, key: string, v: unknown) =>
      onChange(items.map((row, i) => (i === index ? { ...row, [key]: v } : row)));
    return (
      <div className="space-y-3">
        <ListHeader field={field} />
        {items.map((row, index) => (
          <div key={index} className="space-y-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="adm-num text-[13px] font-bold text-muted-foreground">
                {index + 1}
              </span>
              <IconButton
                icon={Trash2}
                label={`حذف العنصر ${index + 1}`}
                onClick={() => onChange(items.filter((_, i) => i !== index))}
                className="text-[var(--adm-danger-ink)]"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {itemFields.map((sub) => (
                <div
                  key={sub.key}
                  className={
                    sub.type === "textarea" || sub.type === "image" ? "min-w-0 md:col-span-2" : "min-w-0"
                  }
                >
                  <Field
                    field={sub}
                    value={row[sub.key]}
                    onChange={(v) => patch(index, sub.key, v)}
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
        <Button size="sm" variant="secondary" icon={Plus} onClick={() => onChange([...items, {}])}>
          إضافة عنصر
        </Button>
      </div>
    );
  }

  if (field.type === "image") {
    return (
      <ImageField field={field} url={typeof value === "string" ? value : ""} onChange={onChange} />
    );
  }

  if (field.type === "select") {
    return (
      <KitField label={field.label} hint={field.hint}>
        <SelectInput
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">—</option>
          {(field.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SelectInput>
      </KitField>
    );
  }

  if (field.type === "textarea") {
    return (
      <KitField label={field.label} hint={field.hint}>
        <TextArea
          rows={4}
          dir="auto"
          placeholder={field.placeholder ?? ""}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      </KitField>
    );
  }

  return (
    <KitField label={field.label} hint={field.hint}>
      <TextInput
        type={field.type === "number" ? "number" : "text"}
        inputMode={field.type === "number" ? "decimal" : undefined}
        dir={field.type === "url" || field.type === "number" ? "ltr" : "auto"}
        placeholder={field.placeholder ?? ""}
        value={value === undefined || value === null ? "" : String(value)}
        onChange={(e) =>
          onChange(
            field.type === "number"
              ? e.target.value === ""
                ? ""
                : Number(e.target.value)
              : e.target.value,
          )
        }
      />
    </KitField>
  );
}
