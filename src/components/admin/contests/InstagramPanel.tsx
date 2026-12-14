import { useMutation } from "@tanstack/react-query";
import { CloudDownload, Dices, Eye, RotateCcw, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { adminApi } from "@/lib/api";
import type { AdminContestDetail, InstagramPreview } from "@/lib/contests.admin";
import { IG_REJECTION_LABELS, type IgFilters, type IgRejection } from "@/lib/instagramComments";

import {
  Button,
  Count,
  Field,
  formatCount,
  Panel,
  StatRow,
  StatTile,
  Switch,
  TextArea,
  useConfirm,
} from "../kit";
import { Note } from "../marketing/parts";
import { formatWhen } from "../marketing/time";
import IgFiltersFields from "./IgFiltersFields";

/**
 * «يسحب الفائز بشكل تلقائي من التعليقات في الانستغرام إذا طبق شروط»
 *
 * Three steps on one screen: bring the post's comments in (fetched from the
 * shop's connected account, or pasted from an export), see what the rules do
 * to them, then draw. The rules used are saved with the contest, and the draw
 * is the server's, published with its seed like every other draw.
 */
export default function InstagramPanel({
  detail,
  onChanged,
}: {
  detail: AdminContestDetail;
  onChanged: () => void;
}) {
  const contest = detail.contest;
  const { confirm, dialog } = useConfirm();
  const [filters, setFilters] = useState<IgFilters>(contest.settings.igFilters);
  const [raw, setRaw] = useState("");
  const [replace, setReplace] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(!detail.instagram.configured);
  const [preview, setPreview] = useState<InstagramPreview | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const drawn = contest.status === "drawn";

  const fetchAll = useMutation({
    mutationFn: async (restart: boolean) => {
      let first = true;
      for (let round = 0; round < 40; round += 1) {
        const page = await adminApi.contestAction<{
          added: number;
          total: number;
          complete: boolean;
        }>({
          action: "instagram_fetch",
          contestId: contest.id,
          restart: restart && first,
        });
        first = false;
        setProgress(`جُلب ${formatCount(page.total)} تعليق…`);
        if (page.complete) return page;
      }
      return null;
    },
    onSuccess: (page) => {
      setProgress(null);
      toast.success(
        page ? `اكتمل الجلب: ${page.total} تعليق` : "جُلب جزء — اضغط مرة أخرى للمتابعة",
      );
      onChanged();
    },
    onError: (error: Error) => {
      setProgress(null);
      toast.error(error.message);
    },
  });

  const paste = useMutation({
    mutationFn: () =>
      adminApi.contestAction<{ added: number; total: number }>({
        action: "instagram_import",
        contestId: contest.id,
        raw,
        replace,
      }),
    onSuccess: (data) => {
      toast.success(`أُضيف ${data.added} تعليق — المجموع ${data.total}`);
      setRaw("");
      onChanged();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const look = useMutation({
    mutationFn: () =>
      adminApi.contestAction<InstagramPreview>({
        action: "instagram_preview",
        contestId: contest.id,
        filters,
      }),
    onSuccess: setPreview,
    onError: (error: Error) => toast.error(error.message),
  });

  const draw = useMutation({
    mutationFn: () =>
      adminApi.contestAction<{ winners: number; alternates: number }>({
        action: "draw",
        contestId: contest.id,
        filters,
      }),
    onSuccess: (data) => {
      toast.success(
        `تم السحب: ${data.winners} فائز و${data.alternates} احتياط — انظر «السحب والفائزون»`,
      );
      onChanged();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="space-y-6">
      <Panel
        title="١. التعليقات"
        description={
          <>
            المحفوظ الآن: <Count value={detail.instagram.comments} /> تعليق
            {detail.instagram.fetchedAt
              ? ` · آخر جلب ${formatWhen(detail.instagram.fetchedAt)}${
                  detail.instagram.complete ? " (مكتمل)" : " (غير مكتمل)"
                }`
              : ""}
          </>
        }
      >
        <div className="space-y-4">
          {detail.instagram.configured ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                icon={CloudDownload}
                loading={fetchAll.isPending}
                disabled={drawn || !contest.settings.instagramUrl}
                onClick={() => fetchAll.mutate(false)}
              >
                جلب التعليقات من المنشور
              </Button>
              <Button
                variant="ghost"
                icon={RotateCcw}
                disabled={fetchAll.isPending || drawn}
                onClick={async () => {
                  const ok = await confirm({
                    title: "حذف التعليقات المحفوظة والجلب من جديد؟",
                    description: "تُحذف التعليقات المحفوظة ثم تُجلب كلها مرة أخرى.",
                    confirmLabel: "من جديد",
                  });
                  if (ok) fetchAll.mutate(true);
                }}
              >
                من جديد
              </Button>
              {progress ? (
                <span className="text-[13px] text-muted-foreground" aria-live="polite">
                  {progress}
                </span>
              ) : null}
              {!contest.settings.instagramUrl ? (
                <p className="w-full text-[13px] text-muted-foreground">
                  أضف رابط المنشور في الإعدادات أولاً.
                </p>
              ) : null}
            </div>
          ) : (
            <Note>
              حساب إنستغرام غير مربوط بالمتجر، فالصق التعليقات أدناه. للجلب التلقائي: أضف في
              إعدادات Cloudflare السرّ <code dir="ltr">INSTAGRAM_ACCESS_TOKEN</code> لحساب المتجر
              الاحترافي بصلاحيتي <code dir="ltr">instagram_business_basic</code> و
              <code dir="ltr">instagram_business_manage_comments</code>.
            </Note>
          )}

          {pasteOpen ? (
            <div className="space-y-3 rounded-lg border border-border p-3">
              <Field
                label="لصق التعليقات يدوياً"
                hint="سطر لكل تعليق بصيغة «الحساب: النص»، أو CSV فيه username و text، أو JSON من أداة تصدير."
              >
                <TextArea
                  value={raw}
                  onChange={(event) => setRaw(event.target.value)}
                  rows={6}
                  dir="auto"
                  className="font-mono text-[13px]"
                  placeholder={"ali_gamer: @friend1 @friend2 أتمنى الفوز\nsara.k: @x @y"}
                />
              </Field>
              <Field label="استبدل المحفوظ" inline hint="عند الإيقاف تُضاف إلى ما سبق.">
                <Switch checked={replace} onChange={setReplace} />
              </Field>
              <Button
                icon={Upload}
                loading={paste.isPending}
                disabled={!raw.trim() || drawn}
                onClick={() => paste.mutate()}
              >
                إضافة التعليقات
              </Button>
            </div>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setPasteOpen(true)}>
              لصق التعليقات يدوياً
            </Button>
          )}
        </div>
      </Panel>

      <Panel title="٢. الشروط" description="تُحفظ مع المسابقة عند السحب.">
        <div className="space-y-4">
          <IgFiltersFields key={contest.id} value={filters} onChange={setFilters} />
          <Button icon={Eye} loading={look.isPending} onClick={() => look.mutate()}>
            معاينة النتيجة
          </Button>
          {preview ? <PreviewView preview={preview} /> : null}
        </div>
      </Panel>

      <Panel title="٣. السحب">
        <div className="space-y-4">
          <p className="text-[14px] text-muted-foreground">
            {formatCount(contest.settings.winnersCount)} فائز و
            {formatCount(contest.settings.alternatesCount)} احتياط، بحساب واحد لكل فائز. السحب
            نهائي.
          </p>
          <Button
            variant="primary"
            icon={Dices}
            loading={draw.isPending}
            disabled={drawn || !detail.instagram.comments}
            onClick={async () => {
              const ok = await confirm({
                title: "اسحب الفائزين من التعليقات؟",
                description: "السحب نهائي ولا يُعاد. تُستعمل الشروط المعروضة أعلاه.",
                confirmLabel: "اسحب الآن",
                tone: "default",
              });
              if (ok) draw.mutate();
            }}
          >
            {drawn ? "تم السحب" : "اسحب الفائزين"}
          </Button>
        </div>
      </Panel>
      {dialog}
    </div>
  );
}

function PreviewView({ preview }: { preview: InstagramPreview }) {
  const { stats } = preview;
  return (
    <div className="space-y-3">
      <StatRow columns={4}>
        <StatTile label="تعليقات" value={<Count value={stats.comments} />} />
        <StatTile label="حسابات" value={<Count value={stats.accounts} />} />
        <StatTile
          label="حسابات مطابقة"
          value={<Count value={stats.qualifiedAccounts} />}
          tone="success"
        />
        <StatTile label="مكرر حُذف" value={<Count value={stats.duplicatesDropped} />} />
      </StatRow>
      {Object.keys(stats.rejected).length ? (
        <p className="text-[13px] text-muted-foreground">
          استُبعد:{" "}
          {Object.entries(stats.rejected)
            .map(([reason, n]) => `${IG_REJECTION_LABELS[reason as IgRejection] ?? reason} ${n}`)
            .join(" · ")}
        </p>
      ) : null}
      {preview.sample.length ? (
        <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border text-[13.5px]">
          {preview.sample.map((entrant) => (
            <li key={entrant.username} className="flex min-h-11 items-center gap-2 px-3">
              <span className="shrink-0 font-semibold" dir="ltr">
                @{entrant.username}
              </span>
              <span className="min-w-0 truncate text-muted-foreground" dir="auto">
                {entrant.comment}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
