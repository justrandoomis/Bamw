import React, { useState } from "react";
import { Trash2, Upload, FileUp, RefreshCw } from "lucide-react";
import { fileToDataUrl } from "@/lib/api";
import { getDefaultRadioTracks } from "@/config/publicAssets";

export function MusicView({ musicList, setMusicList }: { musicList: any[]; setMusicList: any }) {
  const [newMusic, setNewMusic] = useState({ title: "", fileUrl: "" });
  const [isUploading, setIsUploading] = useState(false);

  const handleAdd = () => {
    if (newMusic.title && newMusic.fileUrl) {
      setMusicList([{ ...newMusic, id: Date.now().toString(), active: true }, ...musicList]);
      setNewMusic({ title: "", fileUrl: "" });
    }
  };

  const handleImportDefaultRadio = () => {
    const defaults = getDefaultRadioTracks();
    setMusicList(defaults);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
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
      }
    } catch (err) {
      console.error("Failed to upload audio file:", err);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="animate-in fade-in duration-300 pb-10">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <h1 className="text-[22px] font-bold text-[var(--admin-ink)]">موسيقى راديو بانانتو (R2)</h1>
        <button
          onClick={handleImportDefaultRadio}
          className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg text-xs font-bold transition-colors flex items-center gap-2 shadow-sm"
        >
          <RefreshCw className="w-3.5 h-3.5" /> استيراد قائمة راديو بانانتو (49 مقطع من R2)
        </button>
      </div>

      <div className="bg-card border border-border rounded-lg p-6 mb-8 shadow-sm">
        <h2 className="text-[16px] font-bold mb-4">إضافة مقطع صوتي (WebM / MP3)</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="block text-[13px] text-muted-foreground mb-1">اسم المقطع</label>
            <input
              type="text"
              className="w-full border border-border focus:border-black rounded-lg px-3 py-2 text-sm outline-none"
              value={newMusic.title}
              onChange={(e) => setNewMusic({ ...newMusic, title: e.target.value })}
              placeholder="موسيقى هادئة..."
            />
          </div>
          <div>
            <label className="block text-[13px] text-muted-foreground mb-1">
              رابط الملف (assets.banan.to)
            </label>
            <input
              type="text"
              className="w-full border border-border focus:border-black rounded-lg px-3 py-2 text-sm outline-none"
              value={newMusic.fileUrl}
              onChange={(e) => setNewMusic({ ...newMusic, fileUrl: e.target.value })}
              placeholder="https://assets.banan.to/Audio/Music/..."
              dir="ltr"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleAdd}
            disabled={!newMusic.title || !newMusic.fileUrl}
            className="bg-[var(--admin-ink)] disabled:opacity-50 text-white px-5 py-2 rounded-lg text-sm font-bold hover:bg-black transition-colors flex items-center gap-2"
          >
            <Upload className="w-4 h-4" /> إضافة مقطع
          </button>

          <label className="cursor-pointer bg-muted hover:bg-muted/80 text-foreground px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 border border-border">
            <FileUp className="w-4 h-4 text-purple-600" />
            {isUploading ? "جاري الرفع إلى R2..." : "رفع ملف صوتي إلى R2"}
            <input
              type="file"
              accept="audio/webm,audio/mpeg,audio/mp3,video/webm"
              onChange={handleFileUpload}
              className="hidden"
              disabled={isUploading}
            />
          </label>
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-muted text-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-4 py-3">الاسم</th>
                <th className="px-4 py-3">الرابط</th>
                <th className="px-4 py-3">الحالة</th>
                <th className="px-4 py-3">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {musicList.map((m: any) => (
                <tr key={m.id} className="hover:bg-muted">
                  <td className="px-4 py-3 font-medium">{m.title}</td>
                  <td className="px-4 py-3 text-muted-foreground text-xs font-mono" dir="ltr">
                    {m.fileUrl}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() =>
                        setMusicList(
                          musicList.map((x: any) =>
                            x.id === m.id ? { ...x, active: !x.active } : x,
                          ),
                        )
                      }
                      className={`px-3 py-1 rounded-full text-xs font-medium ${m.active ? "bg-[var(--ok-bg)] text-[var(--ok-ink)]" : "bg-muted text-muted-foreground"}`}
                    >
                      {m.active ? "مُفعّل" : "مُعطل"}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => setMusicList(musicList.filter((x: any) => x.id !== m.id))}
                      className="text-muted-foreground hover:text-red-600 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {musicList.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                    لا توجد مقاطع مخصصة — يعمل راديو بانانتو الافتراضي (49 مقطع)
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
