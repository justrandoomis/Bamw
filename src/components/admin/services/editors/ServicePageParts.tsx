import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import type { SelectOption, ServiceFeature, ServiceStep, StatusContent } from "@/lib/content";

import {
  Button,
  EmptyState,
  Field,
  FormSection,
  IconButton,
  OverflowMenu,
  Panel,
  SaveBar,
  Skeleton,
  Switch,
  tabPanelId,
  Tabs,
  TextArea,
  TextInput,
  useConfirm,
  type TabItem,
} from "../../kit";

/**
 * Shared parts of the two service-page editors (/add_game and /disc_trade).
 *
 * Both edit one key of the store's content document: load `/api/content`,
 * keep a working copy, and POST `{ [key]: copy }` back — the same request the
 * editors have always made. What is new is only how it is put in front of the
 * admin: one section at a time, and a SaveBar while the copy differs from what
 * was loaded.
 */

type ContentKey = "addGame" | "discTrade";

export function usePageContent<T extends object>(key: ContentKey, defaults: T) {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ["admin_content", "editor"],
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const res = await fetch("/api/content?edit=1");
      if (!res.ok) throw new Error("Failed to load content");
      return res.json();
    },
  });

  const [config, setConfig] = useState<T>(defaults);
  const [baseline, setBaseline] = useState<T>(defaults);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stored = (data as Record<string, unknown> | undefined)?.[key];
    if (stored) {
      const merged = { ...defaults, ...(stored as Partial<T>) };
      setConfig(merged);
      setBaseline(merged);
    }
    // `defaults` is a module constant; only a new load should reset the copy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, key]);

  const save = useMutation({
    mutationFn: async (updated: T) => {
      const res = await fetch("/api/content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: updated }),
      });
      if (!res.ok) throw new Error("Failed to save");
      return res.json();
    },
    onSuccess: (_result, updated) => {
      setBaseline(updated);
      setError(null);
      toast.success("تم حفظ الصفحة");
      void queryClient.invalidateQueries({ queryKey: ["admin_content"] });
    },
    onError: () => setError("تعذّر الحفظ. حاول مرة أخرى."),
  });

  const update = <K extends keyof T>(field: K, value: T[K]) =>
    setConfig((prev) => ({ ...prev, [field]: value }));

  return {
    config,
    update,
    setConfig,
    dirty: JSON.stringify(config) !== JSON.stringify(baseline),
    discard: () => {
      setConfig(baseline);
      setError(null);
    },
    save: () => {
      setError(null);
      save.mutate(config);
    },
    saving: save.isPending,
    error,
    isLoading,
    isError,
    retry: () => void refetch(),
    retrying: isRefetching,
  };
}

/** What the frame needs from `usePageContent`. */
interface PageState {
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
  retrying: boolean;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  save: () => void;
  discard: () => void;
}

/**
 * The frame both editors share: the on/off switch and the page's menu at the
 * top, the section tabs, the section itself, and the SaveBar.
 */
export function ServicePageFrame<S extends string>({
  page,
  path,
  enabled,
  onEnabledChange,
  defaults,
  onRestoreDefaults,
  sections,
  section,
  onSectionChange,
  state,
  children,
}: {
  /** «طلب لعبة» — used in the copy. */
  page: string;
  /** The page's address on the shop, opened from the menu. */
  path: string;
  enabled: boolean;
  onEnabledChange: (on: boolean) => void;
  defaults: string;
  onRestoreDefaults: () => void;
  sections: TabItem<S>[];
  section: S;
  onSectionChange: (section: S) => void;
  state: PageState;
  children: ReactNode;
}) {
  const { confirm, dialog } = useConfirm();
  const idPrefix = `svc-${path.replace(/\W/g, "")}`;

  if (state.isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="جارٍ التحميل">
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-11 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (state.isError) {
    return (
      <Panel>
        <EmptyState
          icon={AlertTriangle}
          title="تعذّر تحميل نصوص الصفحة"
          description="لم نعرض النموذج حتى لا تُحفظ النصوص الافتراضية فوق نصوصك."
          action={
            <Button variant="secondary" loading={state.retrying} onClick={state.retry}>
              إعادة المحاولة
            </Button>
          }
          compact
        />
      </Panel>
    );
  }

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex items-start gap-2">
          <Field
            label="الصفحة تعمل"
            inline
            className="min-w-0 flex-1"
            hint={
              enabled
                ? `الزبون يستطيع استخدام صفحة ${page}.`
                : "متوقفة: يرى الزبون «الخدمة متوقفة مؤقتاً»."
            }
          >
            <Switch checked={enabled} onChange={onEnabledChange} />
          </Field>
          <OverflowMenu
            label="خيارات الصفحة"
            actions={[
              {
                label: "فتح الصفحة في المتجر",
                icon: ExternalLink,
                onSelect: () => window.open(path, "_blank", "noopener"),
              },
              {
                label: "استعادة النصوص الافتراضية",
                icon: RotateCcw,
                separated: true,
                onSelect: async () => {
                  if (
                    await confirm({
                      title: "استعادة النصوص الافتراضية؟",
                      description: `${defaults} تبقى التغييرات غير محفوظة حتى تضغط «حفظ».`,
                      confirmLabel: "استعادة",
                    })
                  )
                    onRestoreDefaults();
                },
              },
            ]}
          />
        </div>
      </Panel>

      <Tabs
        label={`أقسام صفحة ${page}`}
        idPrefix={idPrefix}
        tabs={sections}
        value={section}
        onChange={onSectionChange}
      />

      <div
        role="tabpanel"
        id={tabPanelId(idPrefix, section)}
        aria-labelledby={`${idPrefix}-tab-${section}`}
      >
        {children}
      </div>

      <SaveBar
        dirty={state.dirty}
        saving={state.saving}
        error={state.error}
        onSave={state.save}
        onDiscard={state.discard}
      />
      {dialog}
    </div>
  );
}

/** A Panel of FormSections — one section's body. */
export function SectionPanel({ children }: { children: ReactNode }) {
  return <Panel>{children}</Panel>;
}

/** Plain text field bound to one string key. */
export function TextField({
  label,
  hint,
  value,
  onChange,
  multiline = false,
  placeholder,
}: {
  label: string;
  hint?: ReactNode;
  value: string | undefined;
  onChange: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      {multiline ? (
        <TextArea
          rows={2}
          value={value ?? ""}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <TextInput
          value={value ?? ""}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** The short chips under the hero («ضمان»، «توصيل سريع»). */
export function TrustItemsEditor({
  items,
  onChange,
}: {
  items: ServiceFeature[];
  onChange: (items: ServiceFeature[]) => void;
}) {
  return (
    <div className="space-y-2">
      {items.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">لا نقاط بعد.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item, idx) => (
            <li key={item.id || idx} className="flex items-center gap-1">
              <TextInput
                aria-label={`النقطة ${idx + 1}`}
                value={item.label_ar || ""}
                placeholder="نص النقطة"
                onChange={(e) =>
                  onChange(
                    items.map((it, i) => (i === idx ? { ...it, label_ar: e.target.value } : it)),
                  )
                }
              />
              <IconButton
                icon={Trash2}
                label={`حذف النقطة ${idx + 1}`}
                onClick={() => onChange(items.filter((_, i) => i !== idx))}
              />
            </li>
          ))}
        </ul>
      )}
      <Button
        variant="secondary"
        size="sm"
        icon={Plus}
        onClick={() =>
          onChange([
            ...items,
            { id: "t-" + Date.now(), label_ar: "نقطة ثقة جديدة", sort_order: items.length + 1 },
          ])
        }
      >
        إضافة نقطة
      </Button>
    </div>
  );
}

/** Numbered «how it works» steps: a title and one line each. */
export function StepsEditor({
  steps,
  onChange,
}: {
  steps: ServiceStep[];
  onChange: (steps: ServiceStep[]) => void;
}) {
  const patch = (idx: number, change: Partial<ServiceStep>) =>
    onChange(steps.map((s, i) => (i === idx ? { ...s, ...change } : s)));
  return (
    <div className="space-y-3">
      {steps.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">لا خطوات بعد.</p>
      ) : (
        <ol className="space-y-3">
          {steps.map((step, idx) => (
            <li key={step.id || idx} className="rounded-lg border border-border p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-muted-foreground">
                  الخطوة <span className="adm-num">{idx + 1}</span>
                </span>
                <IconButton
                  icon={Trash2}
                  label={`حذف الخطوة ${idx + 1}`}
                  onClick={() => onChange(steps.filter((_, i) => i !== idx))}
                />
              </div>
              <div className="space-y-3">
                <TextField
                  label="العنوان"
                  value={step.title_ar}
                  onChange={(v) => patch(idx, { title_ar: v })}
                />
                <TextField
                  label="الشرح"
                  multiline
                  value={step.description_ar}
                  onChange={(v) => patch(idx, { description_ar: v })}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
      <Button
        variant="secondary"
        size="sm"
        icon={Plus}
        onClick={() =>
          onChange([
            ...steps,
            {
              id: "step-" + Date.now(),
              step_number: steps.length + 1,
              title_ar: "خطوة جديدة",
              description_ar: "تفاصيل الخطوة...",
              sort_order: steps.length + 1,
            } as ServiceStep,
          ])
        }
      >
        إضافة خطوة
      </Button>
    </div>
  );
}

/** One choice list of the request form (platforms, versions…). */
export function OptionsEditor({
  options,
  onChange,
}: {
  options: SelectOption[];
  onChange: (options: SelectOption[]) => void;
}) {
  const patch = (idx: number, change: Partial<SelectOption>) =>
    onChange(options.map((o, i) => (i === idx ? { ...o, ...change } : o)));
  return (
    <div className="space-y-2">
      {options.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">لا خيارات بعد.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {options.map((opt, idx) => {
            const name = opt.label_ar || `الخيار ${idx + 1}`;
            return (
              <li key={idx} className="space-y-2 p-3">
                <div className="flex items-center gap-2">
                  <Switch
                    label={`${name} ظاهر`}
                    checked={opt.active !== false}
                    onChange={(on) => patch(idx, { active: on })}
                  />
                  <TextInput
                    aria-label="الاسم بالعربية"
                    placeholder="الاسم بالعربية"
                    value={opt.label_ar || ""}
                    onChange={(e) => patch(idx, { label_ar: e.target.value })}
                  />
                  <IconButton
                    icon={Trash2}
                    label={`حذف ${name}`}
                    onClick={() => onChange(options.filter((_, i) => i !== idx))}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 ps-14">
                  <TextInput
                    aria-label="المفتاح"
                    placeholder="value_key"
                    dir="ltr"
                    className="font-mono text-[13px]"
                    value={opt.value || ""}
                    onChange={(e) => patch(idx, { value: e.target.value })}
                  />
                  <TextInput
                    aria-label="الاسم بالإنجليزية"
                    placeholder="English label"
                    dir="ltr"
                    value={opt.label_en || ""}
                    onChange={(e) => patch(idx, { label_en: e.target.value })}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Button
        variant="secondary"
        size="sm"
        icon={Plus}
        onClick={() =>
          onChange([
            ...options,
            {
              value: "opt_" + Date.now(),
              label_ar: "خيار جديد",
              label_en: "New Option",
              active: true,
              sort_order: options.length + 1,
            },
          ])
        }
      >
        إضافة خيار
      </Button>
    </div>
  );
}

/**
 * The title and line the customer reads for each status, in their request's
 * timeline. A status the admin never touches is not written: the page falls
 * back to its own wording.
 */
export function StatusCopyEditor({
  statuses,
  list,
  onChange,
}: {
  statuses: { status: string; label: string }[];
  list: StatusContent[];
  onChange: (list: StatusContent[]) => void;
}) {
  return (
    <>
      {statuses.map(({ status, label }) => {
        const item = list.find((s) => s.status === status);
        const title = item?.title_ar ?? label;
        const description = item?.description_ar ?? "";
        const write = (change: { title_ar?: string; description_ar?: string }) => {
          const next = [...list];
          const idx = next.findIndex((s) => s.status === status);
          if (idx >= 0) next[idx] = { ...next[idx]!, ...change };
          else next.push({ status, title_ar: title, description_ar: description, ...change });
          onChange(next);
        };
        return (
          <FormSection key={status} title={label}>
            <TextField label="العنوان" value={title} onChange={(v) => write({ title_ar: v })} />
            <TextField
              label="الشرح"
              multiline
              value={description}
              onChange={(v) => write({ description_ar: v })}
            />
          </FormSection>
        );
      })}
    </>
  );
}

/** Which blocks of the page are drawn. Missing = shown. */
export function VisibilityEditor({
  sections,
  value,
  onChange,
}: {
  sections: { key: string; label: string }[];
  value: Record<string, boolean> | undefined;
  onChange: (value: Record<string, boolean>) => void;
}) {
  return (
    <FormSection title="أقسام الصفحة" description="أوقف قسماً ليختفي من الصفحة.">
      {sections.map(({ key, label }) => (
        <Field key={key} label={label} inline>
          <Switch
            checked={value?.[key] !== false}
            onChange={(on) => onChange({ ...value, [key]: on })}
          />
        </Field>
      ))}
    </FormSection>
  );
}
