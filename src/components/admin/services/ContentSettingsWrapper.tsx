import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Braces, ExternalLink, PencilLine } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { serviceContentError } from "@/lib/service-editor";
import type { ContentDoc, PolicyData } from "@/lib/content";
import { mergeFaq, shippedFaqCategories, shippedFaqItems } from "@/lib/siteFaq";
import { applyGuideOverrides, shippedGuides } from "@/lib/siteGuides";
import { mergePolicySections, shippedPolicySections } from "@/lib/sitePolicy";

import {
  AdminPage,
  Button,
  EmptyState,
  Panel,
  SaveBar,
  Segmented,
  Skeleton,
  SkeletonText,
  type MenuAction,
} from "../kit";
import { FaqEditor } from "./editors/FaqEditor";
import { GuidesEditor } from "./editors/GuidesEditor";
import { PolicyEditor } from "./editors/PolicyEditor";
import { SupportEditor } from "./editors/SupportEditor";

type ContentType = "services_faq" | "services_policy" | "services_support" | "services_guides";

/** What each screen is called, what it is for, and the shop page it feeds. */
const SCREENS: Record<ContentType, { title: string; subtitle: string; page: string }> = {
  services_faq: {
    title: "الأسئلة الشائعة",
    subtitle: "أسئلة قصيرة وأجوبتها، مرتبة في أقسام.",
    page: "/faq",
  },
  services_policy: {
    title: "السياسات",
    subtitle: "سياسة الشراء والضمان، وسياسة المقايضة.",
    page: "/policy",
  },
  services_support: {
    title: "الدعم وحلول المشاكل",
    subtitle: "حلول المشاكل، قنوات التواصل وأوقات العمل.",
    page: "/support",
  },
  services_guides: {
    title: "إرشادات الحساب",
    subtitle: "الأدلة المصورة خطوة بخطوة.",
    page: "/account_guides",
  },
};

const isContentType = (type: string): type is ContentType => type in SCREENS;

/**
 * The store's help pages: FAQ, policies, support, account guides.
 *
 * One document behind all four (`/api/content`). The screen holds an edited
 * copy; the SaveBar appears as soon as it differs from what was loaded and
 * sends only changes for the current page. «تعديل كنص JSON» in the ⋯ menu edits
 * this screen's part of the document as text, for bulk changes.
 */
export default function ContentSettingsWrapper({ type }: { type: string }) {
  const queryClient = useQueryClient();
  const [contentState, setContentState] = useState<Partial<ContentDoc> | null>(null);
  const [baseline, setBaseline] = useState("");
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonBaseline, setJsonBaseline] = useState("");
  const [error, setError] = useState("");

  const {
    data: originalContent,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["admin_content", "editor"],
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const res = await fetch("/api/content?edit=1");
      if (!res.ok) throw new Error("load_failed");
      return res.json() as Promise<ContentDoc>;
    },
  });

  /*
    The editor is seeded with what the *page* shows, not with what the store
    happens to hold.

    Guides, policy clauses and questions all ship in this repository and are
    overlaid by the store. Handing the editor only the store's copy meant the
    shop owner opened "إرشادات الحساب" to an empty screen while the live site
    showed eight guides — nothing to edit, and no way to reach the fifty-six
    image slots waiting for their screenshots.

    Seeding with the merged list also makes the first save meaningful: it
    writes the whole list back as the overlay, and merging it again is a no-op.
  */
  function loadEditor(clone: ContentDoc) {
    const seeded: Partial<ContentDoc> = {
      ...clone,
      guides: applyGuideOverrides(shippedGuides(), clone.guides, true).map((g) => ({
        ...g,
        steps: [...(g.steps ?? [])].sort((a, b) => a.sort_order - b.sort_order),
      })),
      policy: {
        ...clone.policy,
        sections: mergePolicySections(shippedPolicySections(), clone.policy?.sections),
      },
      faqCategories: mergeFaq(shippedFaqCategories(), clone.faqCategories, true),
      faq: mergeFaq(shippedFaqItems(), clone.faq, true),
    };
    setContentState(seeded);
    setBaseline(JSON.stringify(seeded));
  }

  const loaded = useRef<ContentDoc | null>(null);
  const current = useMemo(() => (contentState ? JSON.stringify(contentState) : ""), [contentState]);
  const visualDirty = Boolean(contentState) && current !== baseline;
  const dirty = jsonMode ? jsonText !== jsonBaseline : visualDirty;

  useEffect(() => {
    if (!originalContent || jsonMode || visualDirty || loaded.current === originalContent) return;
    loaded.current = originalContent;
    loadEditor(originalContent);
  }, [originalContent, jsonMode, visualDirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const saveMutation = useMutation({
    mutationFn: async (parsed: Partial<ContentDoc>) => {
      const res = await fetch("/api/content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const body = await res.json();
      if (!res.ok || !body.success) throw new Error(body.error || "تعذّر الحفظ. حاول مرة أخرى.");
      return body.data as ContentDoc;
    },
    onSuccess: (saved) => {
      loaded.current =
        queryClient.setQueryData<ContentDoc>(["admin_content", "editor"], saved) ?? null;
      loadEditor(saved);
      setError("");
      setJsonMode(false);
      queryClient.invalidateQueries({ queryKey: ["admin_content"] });
      toast.success("تم الحفظ");
    },
    onError: (error) => setError(error.message),
  });

  const sectionJson = (state: Partial<ContentDoc>) => {
    switch (type) {
      case "services_faq":
        return { faqCategories: state.faqCategories, faq: state.faq };
      case "services_policy":
        return { policy: state.policy, tradePolicy: state.tradePolicy };
      case "services_support":
        return { support: state.support, problems: state.problems };
      case "services_guides":
        return { guides: state.guides };
      default:
        return {};
    }
  };

  const handleSave = () => {
    try {
      setError("");
      if (!contentState || saveMutation.isPending) return;
      const draft = jsonMode ? JSON.parse(jsonText) : sectionJson(contentState);
      const before = JSON.parse(baseline);
      const allowed = Object.keys(sectionJson(contentState));
      if (
        !draft ||
        typeof draft !== "object" ||
        Array.isArray(draft) ||
        Object.keys(draft).some((key) => !allowed.includes(key))
      ) {
        setError("عدّل حقول هذه الصفحة فقط.");
        return;
      }
      const patch = Object.fromEntries(
        Object.entries(draft).filter(
          ([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key]),
        ),
      );
      const message = serviceContentError(patch);
      if (message) {
        setError(message);
        return;
      }
      if (!Object.keys(patch).length) {
        setJsonMode(false);
        return;
      }
      saveMutation.mutate(patch);
    } catch (e: any) {
      setError(`صيغة JSON غير صحيحة: ${e.message}`);
    }
  };

  const handleDiscard = () => {
    setError("");
    if (jsonMode) {
      setJsonText(jsonBaseline);
      return;
    }
    setContentState(JSON.parse(baseline) as Partial<ContentDoc>);
  };

  const openJson = () => {
    if (!contentState) return;
    const text = JSON.stringify(sectionJson(contentState), null, 2);
    setJsonText(text);
    setJsonBaseline(text);
    setError("");
    setJsonMode(true);
  };

  const screen = isContentType(type) ? SCREENS[type] : null;
  if (!screen) {
    return (
      <AdminPage title="المحتوى">
        <EmptyState
          title="اختر صفحة من القائمة"
          description="الأسئلة الشائعة، السياسات، الدعم أو الإرشادات."
        />
      </AdminPage>
    );
  }

  const secondaryActions: MenuAction[] = [
    {
      label: "فتح الصفحة في المتجر",
      icon: ExternalLink,
      onSelect: () => window.open(screen.page, "_blank", "noopener"),
    },
    ...(type === "services_support"
      ? [
          {
            label: "فتح صفحة حلول المشاكل",
            icon: ExternalLink,
            onSelect: () => {
              window.open("/problem", "_blank", "noopener");
            },
          },
        ]
      : []),
    jsonMode
      ? {
          label: "العودة للمحرر",
          icon: PencilLine,
          disabled: dirty,
          onSelect: () => setJsonMode(false),
        }
      : {
          label: "تعديل كنص JSON",
          icon: Braces,
          disabled: visualDirty || !contentState,
          onSelect: openJson,
        },
  ];

  const set = (patch: Partial<ContentDoc>) => {
    setError("");
    setContentState((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  return (
    <AdminPage title={screen.title} subtitle={screen.subtitle} secondaryActions={secondaryActions}>
      {isError ? (
        <EmptyState
          title="تعذّر تحميل المحتوى"
          description="تحقق من الاتصال ثم أعد المحاولة."
          action={
            <Button variant="secondary" onClick={() => void refetch()}>
              إعادة المحاولة
            </Button>
          }
        />
      ) : isLoading || !contentState ? (
        <div className="space-y-3" aria-busy="true" aria-label="جارٍ التحميل">
          <Skeleton className="h-11 w-full max-w-md" />
          <Panel>
            <SkeletonText lines={4} />
          </Panel>
          <Panel>
            <SkeletonText lines={3} />
          </Panel>
        </div>
      ) : jsonMode ? (
        <Panel
          title="تعديل كنص JSON"
          description="للتعديلات الكبيرة. يُحفظ هذا الجزء فقط، فتأكد من صحة الصيغة."
          flush
        >
          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            spellCheck={false}
            dir="ltr"
            aria-label="محتوى الصفحة بصيغة JSON"
            className="block h-[60dvh] w-full resize-none border-0 bg-muted p-4 font-mono text-[13px] leading-relaxed text-foreground outline-none"
            style={{ tabSize: 2 }}
          />
        </Panel>
      ) : (
        <div inert={saveMutation.isPending}>
          {type === "services_policy" && (
            <PolicyPair
              policy={contentState.policy!}
              tradePolicy={contentState.tradePolicy!}
              onChangePolicy={(p) => set({ policy: p })}
              onChangeTradePolicy={(p) => set({ tradePolicy: p })}
            />
          )}

          {type === "services_faq" && (
            <FaqEditor
              categories={contentState.faqCategories ?? []}
              faq={contentState.faq ?? []}
              onChangeCategories={(cats) => set({ faqCategories: cats })}
              onChangeFaq={(faqs) => set({ faq: faqs })}
            />
          )}

          {type === "services_guides" && (
            <GuidesEditor
              guides={contentState.guides ?? []}
              onChange={(guides) => set({ guides })}
            />
          )}

          {type === "services_support" && (
            <SupportEditor
              support={contentState.support!}
              onChange={(support) => set({ support })}
              kbArticles={contentState.problems ?? []}
              onChangeKbArticles={(problems) => set({ problems })}
            />
          )}
        </div>
      )}

      <SaveBar
        dirty={dirty || Boolean(error)}
        saving={saveMutation.isPending}
        error={error || null}
        onSave={handleSave}
        onDiscard={handleDiscard}
      />
    </AdminPage>
  );
}

type PolicyKey = "purchase" | "trade";

/** The two policies the store publishes, one at a time. */
function PolicyPair({
  policy,
  tradePolicy,
  onChangePolicy,
  onChangeTradePolicy,
}: {
  policy: PolicyData;
  tradePolicy: PolicyData;
  onChangePolicy: (p: PolicyData) => void;
  onChangeTradePolicy: (p: PolicyData) => void;
}) {
  const [which, setWhich] = useState<PolicyKey>("purchase");
  return (
    <div className="space-y-4">
      <Segmented<PolicyKey>
        label="السياسة"
        value={which}
        onChange={setWhich}
        block
        className="md:max-w-md"
        options={[
          { value: "purchase", label: "الشراء والضمان" },
          { value: "trade", label: "المقايضة" },
        ]}
      />
      {which === "purchase" ? (
        <PolicyEditor
          key="purchase"
          policy={policy ?? {}}
          label="سياسة الشراء والضمان"
          onChange={onChangePolicy}
        />
      ) : (
        <PolicyEditor
          key="trade"
          policy={tradePolicy ?? {}}
          label="سياسة المقايضة والاستبدال"
          onChange={onChangeTradePolicy}
        />
      )}
    </div>
  );
}
