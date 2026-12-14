import { FileUp, Music, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";

import { getDefaultRadioTracks } from "@/config/publicAssets";
import { fileToDataUrl } from "@/lib/api";

import {
  AdminPage,
  Button,
  EmptyState,
  Field,
  formatCount,
  IconButton,
  Panel,
  Sheet,
  Switch,
  TextInput,
  useConfirm,
} from "../kit";

interface Track {
  id: string;
  title: string;
  fileUrl: string;
  active?: boolean;
}

const EMPTY = { title: "", fileUrl: "" };

/** Every link starts with the same folder; the file's own name is what tells them apart. */
function fileName(url: string): string {
  const last =
    String(url ?? "")
      .split(/[?#]/)[0]!
      .split("/")
      .filter(Boolean)
      .pop() ?? "";
  try {
    return decodeURIComponent(last) || url;
  } catch {
    return last || url;
  }
}

/**
 * The shop radio's tracks. Each change here goes into `musicList`, which the
 * dashboard saves as it changes — there is no separate save. Adding a track
 * (a link, or a file uploaded to R2 first) is in a sheet; switching one off
 * keeps it in the list; deleting and replacing the list with the default
 * radio ask first.
 */
export function MusicView({ musicList, setMusicList }: { musicList: any[]; setMusicList: any }) {
  const tracks = (Array.isArray(musicList) ? musicList : []) as Track[];
  const defaultCount = useMemo(() => getDefaultRadioTracks().length, []);
  const { confirm, dialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [newMusic, setNewMusic] = useState(EMPTY);
  const [isUploading, setIsUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const active = tracks.filter((t) => t.active).length;

  const handleAdd = () => {
    if (newMusic.title && newMusic.fileUrl) {
      setMusicList([{ ...newMusic, id: Date.now().toString(), active: true }, ...tracks]);
      setNewMusic(EMPTY);
      setAdding(false);
      toast.success("أُضيف المقطع.");
    }
  };

  const handleImportDefaultRadio = async () => {
    if (
      await confirm({
        title: "استبدال القائمة بالراديو الافتراضي؟",
        description: `تُستبدل كل المقاطع الحالية (${formatCount(tracks.length)}) بمقاطع الراديو الافتراضية (${formatCount(defaultCount)}).`,
        confirmLabel: "استبدال القائمة",
      })
    ) {
      setMusicList(getDefaultRadioTracks());
      toast.success("صارت القائمة هي الراديو الافتراضي.");
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIsUploading(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      const res = await fetch("/api/admin/assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dataUrl,
          folder: "Audio/Music/",
          filename: file.name,
        }),
      });
      const data = await res.json();
      if (data.url) {
        setNewMusic({
          title: file.name.replace(/\.[^/.]+$/, "").replace(/_/g, " "),
          fileUrl: data.url,
        });
      } else {
        toast.error("تعذّر رفع الملف.");
      }
    } catch (err) {
      console.error("Failed to upload audio file:", err);
      toast.error("تعذّر رفع الملف.");
    } finally {
      setIsUploading(false);
    }
  };

  const remove = async (track: Track) => {
    if (
      await confirm({
        title: `حذف «${track.title}»؟`,
        description: "يُزال من قائمة الراديو.",
        confirmLabel: "حذف",
      })
    )
      setMusicList(tracks.filter((x) => x.id !== track.id));
  };

  return (
    <AdminPage
      title="الموسيقى"
      subtitle={
        tracks.length
          ? `${formatCount(active)} مفعّل من ${formatCount(tracks.length)}`
          : "راديو المتجر"
      }
      primaryAction={{ label: "إضافة مقطع", icon: Plus, onClick: () => setAdding(true) }}
      secondaryActions={[
        {
          label: `الراديو الافتراضي (${formatCount(defaultCount)} مقطع)`,
          icon: RefreshCw,
          onSelect: () => void handleImportDefaultRadio(),
        },
      ]}
    >
      <Panel flush>
        {tracks.length === 0 ? (
          <EmptyState
            icon={Music}
            title="لا مقاطع مخصصة."
            description={`يعمل الراديو الافتراضي (${formatCount(defaultCount)} مقطع).`}
            compact
          />
        ) : (
          <ul aria-label="مقاطع الراديو" className="divide-y divide-border">
            {tracks.map((track) => (
              <li key={track.id} className="flex min-h-[60px] items-center gap-3 py-2 pe-2 ps-4">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-foreground">
                    {track.title}
                  </span>
                  <span
                    dir="ltr"
                    className="block truncate text-end text-[12.5px] text-muted-foreground"
                  >
                    {fileName(track.fileUrl)}
                  </span>
                </span>
                <Switch
                  checked={Boolean(track.active)}
                  label={`تشغيل «${track.title}»`}
                  onChange={(on) =>
                    setMusicList(tracks.map((x) => (x.id === track.id ? { ...x, active: on } : x)))
                  }
                />
                <IconButton
                  icon={Trash2}
                  label={`حذف «${track.title}»`}
                  onClick={() => void remove(track)}
                />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Sheet
        open={adding}
        onOpenChange={(open) => {
          setAdding(open);
          if (!open) setNewMusic(EMPTY);
        }}
        title="إضافة مقطع"
        description="ملف WebM أو MP3: ارفعه، أو الصق رابطه."
        dismissible={!isUploading}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)} disabled={isUploading}>
              إلغاء
            </Button>
            <Button
              variant="primary"
              block
              disabled={!newMusic.title || !newMusic.fileUrl || isUploading}
              onClick={handleAdd}
            >
              إضافة
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Button
            variant="secondary"
            block
            icon={FileUp}
            loading={isUploading}
            onClick={() => fileInput.current?.click()}
          >
            {isUploading ? "جارٍ الرفع…" : "رفع ملف صوتي"}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="audio/webm,audio/mpeg,audio/mp3,video/webm"
            onChange={(e) => void handleFileUpload(e)}
            className="hidden"
            disabled={isUploading}
          />
          <Field label="اسم المقطع" required>
            <TextInput
              value={newMusic.title}
              onChange={(e) => setNewMusic({ ...newMusic, title: e.target.value })}
              placeholder="موسيقى هادئة"
            />
          </Field>
          <Field label="رابط الملف" required hint="يُملأ وحده بعد الرفع.">
            <TextInput
              dir="ltr"
              value={newMusic.fileUrl}
              onChange={(e) => setNewMusic({ ...newMusic, fileUrl: e.target.value })}
              placeholder="https://assets.banan.to/Audio/Music/…"
            />
          </Field>
        </div>
      </Sheet>
      {dialog}
    </AdminPage>
  );
}
