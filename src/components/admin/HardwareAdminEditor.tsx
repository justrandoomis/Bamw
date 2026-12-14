import { useEffect, useMemo, useState } from "react";

import { Field, Panel, SelectInput } from "@/components/admin/kit";
import { Chip } from "@/components/admin/product-editor/ui";
import { GroupFields } from "@/components/admin/SchemaAdminEditor";
import { HARDWARE_SCHEMA } from "@/lib/productImport/hardwareSchema";
import type { FieldDef } from "@/lib/productImport/types";

type Record_ = Record<string, any>;

const TABS = [
  "Basic",
  "Hardware",
  "Display",
  "Performance Capabilities",
  "Connectivity",
  "Power",
  "Dimensions",
  "Compatibility",
  "Box Contents",
  "Media",
  "Support",
  "SEO",
  "Advanced",
] as const;
type Tab = (typeof TABS)[number];

const TAB_LABEL: Record<Tab, string> = {
  Basic: "الأساسيات",
  Hardware: "العتاد",
  Display: "الشاشة",
  "Performance Capabilities": "قدرات الأداء",
  Connectivity: "الاتصال والمنافذ",
  Power: "الطاقة والبطارية",
  Dimensions: "الأبعاد والوزن",
  Compatibility: "التوافق",
  "Box Contents": "محتويات العلبة",
  Media: "الصور",
  Support: "الضمان والدعم",
  SEO: "محركات البحث",
  Advanced: "أخرى",
};

function tabFor(field: FieldDef): Tab {
  const group = field.group || "";
  if (
    field.key === "gaming_capability" ||
    field.key.startsWith("handheld_") ||
    field.key.startsWith("tv_") ||
    field.key.startsWith("supported_output") ||
    field.key.startsWith("supported_frame")
  )
    return "Performance Capabilities";
  if (
    /الشاشة|graphics/i.test(group) ||
    [
      "display_size",
      "display_type",
      "native_resolution",
      "panel_type",
      "refresh_rate",
      "hdr",
      "vrr",
    ].includes(field.key)
  )
    return "Display";
  if (/الاتصال|المنافذ/.test(group)) return "Connectivity";
  if (/الطاقة|البطارية/.test(group)) return "Power";
  if (/الأبعاد|الوزن/.test(group)) return "Dimensions";
  if (/التوافق/.test(group)) return "Compatibility";
  if (/محتويات العلبة/.test(group)) return "Box Contents";
  if (/الصور|الوسائط/.test(group)) return "Media";
  if (/الضمان|الدعم|التحديثات|المتطلبات/.test(group) || field.key === "document") return "Support";
  if (/محركات البحث/.test(group)) return "SEO";
  if (/الأساسيات|الوصف/.test(group)) return "Basic";
  if (/الأداء|مواصفات الجهاز/.test(group)) return "Hardware";
  return "Advanced";
}

export function HardwareAdminEditor({
  value,
  onChange,
}: {
  value: Record_;
  onChange: (next: Record_) => void;
}) {
  const [activeTab, setActiveTab] = useState<Tab>("Basic");
  const grouped = useMemo(() => {
    const map = new Map<Tab, FieldDef[]>(TABS.map((tab) => [tab, []]));
    for (const field of HARDWARE_SCHEMA.fields) map.get(tabFor(field))?.push(field);
    return map;
  }, []);

  /*
    A local copy of the record, kept as before. It used to show a
    «Saved» badge, which read as if the product itself were saved; the
    product is saved only by the editor's save bar, so the badge is gone.
  */
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          `hardware-draft:${String(value.id || "new")}`,
          JSON.stringify(value),
        );
      } catch {
        /* storage full or blocked: nothing depends on this copy */
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [value]);

  return (
    <Panel
      title="مواصفات الجهاز"
      description="كل حقول قالب الاستيراد. الحقول المتكررة بلا حد أقصى."
    >
      <div className="space-y-4">
        <div className="lg:hidden">
          <Field label="القسم">
            <SelectInput value={activeTab} onChange={(e) => setActiveTab(e.target.value as Tab)}>
              {TABS.map((tab) => (
                <option key={tab} value={tab}>
                  {TAB_LABEL[tab]} ({grouped.get(tab)?.length ?? 0})
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>
        <div className="hidden flex-wrap gap-1.5 lg:flex" role="group" aria-label="أقسام المواصفات">
          {TABS.map((tab) => (
            <Chip key={tab} pressed={activeTab === tab} onClick={() => setActiveTab(tab)}>
              {TAB_LABEL[tab]}
            </Chip>
          ))}
        </div>
        <div className="border-t border-border pt-4">
          <GroupFields fields={grouped.get(activeTab) || []} container={value} onChange={onChange} />
        </div>
      </div>
    </Panel>
  );
}
