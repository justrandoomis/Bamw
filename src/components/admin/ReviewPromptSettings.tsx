import { useEffect, useState } from "react";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { safeHttpUrl, type ContentDoc } from "@/lib/content";

import { Button, Field, Panel, SkeletonText, TextInput } from "./kit";

interface Saved {
  url: string;
  stepOne: string;
  stepTwo: string;
}
const EMPTY: Saved = { url: "", stepOne: "", stepTwo: "" };

/**
 * Where the shop's pinned Instagram post is set.
 *
 * Step two of the review sends the customer to this link, and the screenshot
 * they bring back is the proof an admin approves. Without it the sheet says so
 * and refuses to guess — a wrong link makes every proof unverifiable.
 *
 * It is saved through `/api/content`, which patches key by key. It is
 * deliberately not in `store.settings`: a `/api/data` POST replaces the whole
 * settings object, so a field there is erased by the next unrelated save from
 * any admin screen that round-trips settings.
 *
 * It sits inside the reviews screen, so it saves with its own button rather
 * than a page-wide SaveBar.
 */
export default function ReviewPromptSettings() {
  const [saved, setSaved] = useState<Saved>(EMPTY);
  const [draft, setDraft] = useState<Saved>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const content = await api.content();
        if (cancelled) return;
        const next = {
          url: content.reviewPrompt?.instagram_post_url ?? "",
          stepOne: content.reviewPrompt?.step_one_note_ar ?? "",
          stepTwo: content.reviewPrompt?.step_two_note_ar ?? "",
        };
        setSaved(next);
        setDraft(next);
      } catch {
        // The section still renders; saving is what matters and it reports.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const trimmed = draft.url.trim();
  // Mirror the server: only http(s) is ever stored or rendered.
  const urlOk = trimmed === "" || Boolean(safeHttpUrl(trimmed));
  const dirty =
    draft.url !== saved.url || draft.stepOne !== saved.stepOne || draft.stepTwo !== saved.stepTwo;

  const save = async () => {
    if (!urlOk) {
      toast.error("الرابط يجب أن يبدأ بـ http أو https");
      return;
    }
    setSaving(true);
    try {
      await api.saveContent({
        reviewPrompt: {
          instagram_post_url: trimmed,
          step_one_note_ar: draft.stepOne.trim(),
          step_two_note_ar: draft.stepTwo.trim(),
        },
      } as Partial<ContentDoc>);
      setSaved(draft);
      toast.success("حُفظت إعدادات التقييم");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذّر الحفظ. حاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel
      title="منشور التقييم على إنستغرام"
      description="الخطوة الثانية في نافذة التقييم تفتح هذا الرابط، والزبون يرفق صورة تعليقه عليه."
      footer={
        loading ? undefined : (
          <div className="flex items-center justify-end gap-2">
            {dirty ? (
              <Button variant="ghost" size="sm" onClick={() => setDraft(saved)} disabled={saving}>
                تراجع
              </Button>
            ) : null}
            <Button
              size="sm"
              loading={saving}
              disabled={!dirty || !urlOk}
              onClick={() => void save()}
            >
              حفظ
            </Button>
          </div>
        )
      }
    >
      {loading ? (
        <SkeletonText lines={3} />
      ) : (
        <div className="space-y-4">
          <Field
            label="رابط المنشور المثبّت"
            error={urlOk ? undefined : "الرابط يجب أن يبدأ بـ http أو https"}
          >
            <TextInput
              dir="ltr"
              inputMode="url"
              value={draft.url}
              onChange={(event) => setDraft({ ...draft, url: event.target.value })}
              placeholder="https://www.instagram.com/p/..."
            />
          </Field>
          <Field label="نص الخطوة الأولى">
            <TextInput
              value={draft.stepOne}
              maxLength={200}
              onChange={(event) =>
                setDraft({ ...draft, stepOne: event.target.value.slice(0, 200) })
              }
              placeholder="اكتب رأيك بتسليم المنتجات وأرفق صورة أو مقطعاً."
            />
          </Field>
          <Field label="نص الخطوة الثانية">
            <TextInput
              value={draft.stepTwo}
              maxLength={200}
              onChange={(event) =>
                setDraft({ ...draft, stepTwo: event.target.value.slice(0, 200) })
              }
              placeholder="علّق على منشور الإنستغرام المثبّت، ثم أرفق صورة تعليقك."
            />
          </Field>
        </div>
      )}
    </Panel>
  );
}
