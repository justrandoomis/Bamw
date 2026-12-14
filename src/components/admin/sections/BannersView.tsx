import React, { useState } from "react";
import { Plus, Edit, Trash2, ChevronDown, Upload, Link, Clock, ChevronUp } from "lucide-react";
import { toast } from "sonner";
import { adminApi } from "@/lib/api";
import type { BannerDraft } from "./types";

export function BannersView({
  banners,
  setBanners,
  products,
}: {
  banners: any[];
  setBanners: any;
  products: any[];
}) {
  const [newBanner, setNewBanner] = useState<BannerDraft>({
    imageUrl: "",
    targetUrl: "",
    startDate: "",
    endDate: "",
    posX: 0,
    posY: 0,
    scale: 1,
    bgColor: "transparent",
  });
  const [showDropdown, setShowDropdown] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [previewDevice, setPreviewDevice] = useState<"mobile" | "tablet" | "desktop">("desktop");
  const dropdownRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const options = [
    { label: "الصفحة الرئيسية", value: "/" },
    { label: "صفحة المتجر", value: "/shop" },
    ...products.map((p) => ({ label: p.title, value: `/product/${p.id}` })),
  ];

  const filteredOptions = options.filter(
    (opt) =>
      opt.label.toLowerCase().includes(newBanner.targetUrl.toLowerCase()) ||
      opt.value.toLowerCase().includes(newBanner.targetUrl.toLowerCase()),
  );

  const extractColor = (url: string) => {
    try {
      if (!url) return;
      const img = new Image();
      img.crossOrigin = "Anonymous";
      img.src = url;
      img.onload = () => {
        try {
          if (img.width <= 0 || img.height <= 0) return;
          const canvas = document.createElement("canvas");
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, 1, 1).data;
            const color = `rgba(${data[0] ?? 0}, ${data[1] ?? 0}, ${data[2] ?? 0}, ${(data[3] ?? 255) / 255})`;
            setNewBanner((prev: BannerDraft) => ({ ...prev, bgColor: color }));
          }
        } catch (e) {
          console.warn("Canvas extract color warning:", e);
        }
      };
      img.onerror = (e) => console.warn("Image load warning:", e);
    } catch (e) {
      console.warn("extractColor exception:", e);
    }
  };

  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsResizing(true);
    const startX = e.clientX;
    const startY = e.clientY;

    const startPosX = newBanner.posX ?? 0;
    const startPosY = newBanner.posY ?? 0;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

      setNewBanner((prev: BannerDraft) => ({
        ...prev,
        posX: startPosX + deltaX,
        posY: startPosY + deltaY,
      }));
    };

    const onPointerUp = () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
      setIsResizing(false);
    };

    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", onPointerUp);
  };

  const handleZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const zoomFactor = -e.deltaY * 0.002;
    setNewBanner((prev: BannerDraft) => ({
      ...prev,
      scale: Math.max(0.5, Math.min(3, (prev.scale ?? 1) + zoomFactor)),
    }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const result = reader.result as string;
        try {
          const res = await adminApi.upload(result, "banners");
          if (res?.url) {
            setNewBanner({ ...newBanner, imageUrl: res.url });
            extractColor(res.url); // Use remote URL or local base64 to extract color? extractColor works on URL
          } else {
            toast.error("فشل رفع الصورة: لم يتم إرجاع رابط.");
          }
        } catch (err: any) {
          console.error("Banner upload error:", err);
          toast.error("فشل رفع البانر: " + (err.message || "خطأ غير معروف"));
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleAdd = () => {
    if (newBanner.imageUrl) {
      const finalWidth = newBanner.width || "100%";
      const finalHeight = newBanner.height || "200px";

      if (editingBannerId) {
        setBanners(
          banners.map((b) =>
            b.id === editingBannerId ? { ...newBanner, id: editingBannerId } : b,
          ),
        );
        setEditingBannerId(null);
      } else {
        setBanners([{ ...newBanner, id: Date.now().toString() }, ...banners]);
      }
      setNewBanner({
        imageUrl: "",
        targetUrl: "",
        startDate: "",
        endDate: "",
        posX: 0,
        posY: 0,
        scale: 1,
        bgColor: "transparent",
      });
    }
  };

  const handleEdit = (banner: any) => {
    setNewBanner(banner);
    setEditingBannerId(banner.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEdit = () => {
    setEditingBannerId(null);
    setNewBanner({
      imageUrl: "",
      targetUrl: "",
      startDate: "",
      endDate: "",
      posX: 0,
      posY: 0,
      scale: 1,
      bgColor: "transparent",
    });
  };

  const moveBanner = (index: number, direction: "up" | "down") => {
    const newBanners = [...banners];
    if (direction === "up" && index > 0) {
      [newBanners[index - 1], newBanners[index]] = [newBanners[index], newBanners[index - 1]];
      setBanners(newBanners);
    } else if (direction === "down" && index < banners.length - 1) {
      [newBanners[index + 1], newBanners[index]] = [newBanners[index], newBanners[index + 1]];
      setBanners(newBanners);
    }
  };

  return (
    <div className="animate-in fade-in duration-300 pb-10">
      <h1 className="text-[22px] font-bold text-[var(--admin-ink)] mb-6">البنرات الإعلانية</h1>
      <div className="bg-card border border-border rounded-lg p-6 mb-8 shadow-sm">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-[16px] font-bold">
            {editingBannerId ? "تعديل البنر" : "إضافة بنر جديد"}
          </h2>
          {editingBannerId && (
            <button
              onClick={cancelEdit}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              إلغاء التعديل
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="block text-[13px] text-muted-foreground mb-1">
              صورة البنر (Image/GIF)
            </label>
            <div className="flex items-center gap-2 w-full border border-border focus-within:border-black rounded-lg px-3 py-2 text-sm bg-card overflow-hidden">
              <Upload className="w-4 h-4 text-muted-foreground shrink-0" />
              <input
                type="file"
                accept="image/*"
                className="w-full outline-none text-[13px] file:mr-4 file:py-1 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-muted file:text-foreground hover:file:bg-muted"
                onChange={handleFileChange}
              />
            </div>
          </div>
          <div className="relative" ref={dropdownRef}>
            <label className="block text-[13px] text-muted-foreground mb-1">
              رابط التوجيه (اختياري)
            </label>
            <input
              type="text"
              className="w-full border border-border focus:border-black rounded-lg px-3 py-2 text-sm outline-none"
              value={newBanner.targetUrl}
              onChange={(e) => setNewBanner({ ...newBanner, targetUrl: e.target.value })}
              onFocus={() => setShowDropdown(true)}
              placeholder="رابط مباشر أو ابحث عن صفحة..."
              dir="ltr"
            />
            {showDropdown && (
              <div className="absolute z-10 w-full mt-1 bg-card border border-border rounded-lg shadow-lg max-h-48 overflow-y-auto">
                {filteredOptions.length > 0 ? (
                  filteredOptions.map((opt, i) => (
                    <div
                      key={i}
                      className="px-3 py-2 text-sm hover:bg-muted cursor-pointer flex justify-between"
                      onClick={() => {
                        setNewBanner({ ...newBanner, targetUrl: opt.value });
                        setShowDropdown(false);
                      }}
                    >
                      <span>{opt.label}</span>
                      <span className="text-muted-foreground text-xs" dir="ltr">
                        {opt.value}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="px-3 py-2 text-sm text-muted-foreground text-center">
                    لا توجد نتائج
                  </div>
                )}
              </div>
            )}
          </div>
          <div>
            <label className="block text-[13px] text-muted-foreground mb-1">
              تاريخ البدء (اختياري)
            </label>
            <input
              type="datetime-local"
              className="w-full border border-border focus:border-black rounded-lg px-3 py-2 text-sm outline-none"
              value={newBanner.startDate}
              onChange={(e) => setNewBanner({ ...newBanner, startDate: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[13px] text-muted-foreground mb-1">
              تاريخ الانتهاء (اختياري)
            </label>
            <input
              type="datetime-local"
              className="w-full border border-border focus:border-black rounded-lg px-3 py-2 text-sm outline-none"
              value={newBanner.endDate}
              onChange={(e) => setNewBanner({ ...newBanner, endDate: e.target.value })}
            />
          </div>
        </div>

        {newBanner.imageUrl && (
          <div className="mb-4">
            <label className="block text-[13px] text-muted-foreground mb-2 flex justify-between items-center">
              <span>معاينة البنر (اسحب الصورة لضبط مكانها داخل الإطار)</span>
              <div className="flex items-center gap-2">
                <div className="flex bg-muted p-1 rounded-md">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice("desktop")}
                    className={`px-2 py-1 text-[11px] rounded ${previewDevice === "desktop" ? "bg-card shadow-sm font-bold" : "text-muted-foreground"}`}
                  >
                    سطح المكتب
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice("tablet")}
                    className={`px-2 py-1 text-[11px] rounded ${previewDevice === "tablet" ? "bg-card shadow-sm font-bold" : "text-muted-foreground"}`}
                  >
                    جهاز لوحي
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice("mobile")}
                    className={`px-2 py-1 text-[11px] rounded ${previewDevice === "mobile" ? "bg-card shadow-sm font-bold" : "text-muted-foreground"}`}
                  >
                    جوال
                  </button>
                </div>
                <span className="text-muted-foreground font-mono text-xs" dir="ltr">
                  X: {Math.round(newBanner.posX ?? 0)} | Y: {Math.round(newBanner.posY ?? 0)}
                </span>
              </div>
            </label>
            <div
              className="relative rounded-lg overflow-hidden flex flex-col items-center justify-center p-8 min-h-[300px]"
              dir="ltr"
            >
              {/* Pattern Background */}
              <div
                className="absolute inset-0 z-0 pointer-events-none opacity-50 bg-[#f8f9fa]"
                style={{
                  backgroundImage:
                    "linear-gradient(var(--line-3) 1px, transparent 1px), linear-gradient(90deg, var(--line-3) 1px, transparent 1px)",
                  backgroundSize: "20px 20px",
                }}
              />

              <div
                className={`relative shadow-lg w-full ${previewDevice === "mobile" ? "max-w-sm" : previewDevice === "tablet" ? "max-w-2xl" : "max-w-4xl"} aspect-[16/9] z-10 overflow-hidden touch-none ${isResizing ? "cursor-grabbing" : "cursor-grab"} border-2 ${isResizing ? "border-[var(--admin-ink)]" : "border-transparent hover:border-[var(--admin-ink)]/20"} rounded-lg group transition-all duration-200`}
                style={{ backgroundColor: newBanner.bgColor || "transparent" }}
                onPointerDown={startPan}
                onWheel={handleZoom}
                onDoubleClick={() =>
                  setNewBanner((prev: BannerDraft) => ({ ...prev, posX: 0, posY: 0, scale: 1 }))
                }
                title="اسحب الصورة لضبط مكانها أو استخدم عجلة الماوس للتكبير (انقر مرتين لإعادة الضبط)"
              >
                <img
                  src={newBanner.imageUrl}
                  alt="معاينة"
                  className={`w-full h-full object-contain pointer-events-none select-none transition-transform duration-200`}
                  style={{
                    transform: `translate(${newBanner.posX ?? 0}px, ${newBanner.posY ?? 0}px) scale(${newBanner.scale ?? 1})`,
                  }}
                />

                {/* Grid Overlay while dragging */}
                <div
                  className={`absolute inset-0 pointer-events-none transition-opacity duration-200 ${isResizing ? "opacity-100" : "opacity-0"}`}
                >
                  <div className="w-full h-full grid grid-cols-3 grid-rows-3 mix-blend-overlay border border-white/40">
                    <div className="border-b border-r border-white/40"></div>
                    <div className="border-b border-r border-white/40"></div>
                    <div className="border-b border-white/40"></div>
                    <div className="border-b border-r border-white/40"></div>
                    <div className="border-b border-r border-white/40"></div>
                    <div className="border-b border-white/40"></div>
                    <div className="border-r border-white/40"></div>
                    <div className="border-r border-white/40"></div>
                    <div className=""></div>
                  </div>
                </div>

                {/* Overlay position */}
                <div
                  className={`absolute inset-0 bg-black/5 transition-opacity flex items-center justify-center pointer-events-none z-10 ${isResizing ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
                >
                  <span className="text-white font-mono text-xs font-medium bg-black/70 px-3 py-1.5 rounded-full shadow-sm backdrop-blur-md">
                    X: {Math.round(newBanner.posX ?? 0)} | Y: {Math.round(newBanner.posY ?? 0)} |
                    Zoom: {Math.round((newBanner.scale ?? 1) * 100)}%
                  </span>
                </div>
              </div>

              <div className="w-full max-w-sm mt-6 flex items-center gap-3 z-10 bg-card px-4 py-2 rounded-full shadow-sm border border-border">
                <span className="text-xs font-medium text-muted-foreground">تصغير</span>
                <input
                  type="range"
                  min="0.5"
                  max="3"
                  step="0.05"
                  value={newBanner.scale ?? 1}
                  onChange={(e) =>
                    setNewBanner({ ...newBanner, scale: parseFloat(e.target.value) })
                  }
                  className="flex-1 h-1.5 bg-muted rounded-lg appearance-none cursor-pointer accent-[var(--admin-ink)]"
                />
                <span className="text-xs font-medium text-muted-foreground">تكبير</span>
              </div>
            </div>
          </div>
        )}

        <button
          onClick={handleAdd}
          className="bg-[var(--admin-ink)] text-white px-5 py-2 rounded-lg text-sm font-bold hover:bg-black transition-colors flex items-center gap-2"
        >
          <Plus className="w-4 h-4" /> {editingBannerId ? "حفظ التعديلات" : "إضافة بنر"}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {banners.map((b: any, index: number) => (
          <div
            key={b.id}
            className="border border-border rounded-lg overflow-hidden bg-card shadow-sm relative group flex flex-col"
          >
            <div className="relative overflow-hidden rounded-t-lg">
              {b.imageUrl ? (
                <div
                  className="w-full aspect-[21/9]"
                  style={{ backgroundColor: b.bgColor || "transparent" }}
                >
                  <img
                    src={b.imageUrl}
                    alt="Banner"
                    className="w-full h-full object-contain"
                    style={{
                      transform: `translate(${b.posX ?? 0}px, ${b.posY ?? 0}px) scale(${b.scale ?? 1})`,
                    }}
                  />
                </div>
              ) : (
                <div className="w-full aspect-[21/9] bg-muted flex items-center justify-center text-muted-foreground">
                  بدون صورة
                </div>
              )}
            </div>
            <div className="p-4 border-t border-border flex-1">
              <p className="text-[13px] text-muted-foreground mb-1 flex items-center gap-2">
                <Link className="w-3 h-3" /> {b.targetUrl || "بدون رابط"}
              </p>
              <div className="flex gap-4 text-[12px] text-muted-foreground mb-4">
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" /> البدء:{" "}
                  {b.startDate ? new Date(b.startDate).toLocaleString("ar-EG") : "فوراً"}
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" /> الانتهاء:{" "}
                  {b.endDate ? new Date(b.endDate).toLocaleString("ar-EG") : "مفتوح"}
                </span>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-border">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleEdit(b)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors"
                    title="تعديل"
                  >
                    <Edit className="w-3.5 h-3.5" /> تعديل
                  </button>
                  <button
                    onClick={() => setBanners(banners.filter((x: any) => x.id !== b.id))}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded-md transition-colors"
                    title="حذف"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> حذف
                  </button>
                </div>
                <div className="flex items-center gap-1 bg-muted rounded-md p-0.5 border border-border">
                  <button
                    onClick={() => moveBanner(index, "up")}
                    disabled={index === 0}
                    className={`p-1.5 rounded ${index === 0 ? "text-muted-foreground" : "text-muted-foreground hover:bg-card hover:shadow-sm"} transition-all`}
                    title="تحريك لأعلى"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => moveBanner(index, "down")}
                    disabled={index === banners.length - 1}
                    className={`p-1.5 rounded ${index === banners.length - 1 ? "text-muted-foreground" : "text-muted-foreground hover:bg-card hover:shadow-sm"} transition-all`}
                    title="تحريك لأسفل"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
        {banners.length === 0 && (
          <div className="col-span-full py-10 text-center text-muted-foreground text-sm bg-muted rounded-lg border border-border">
            لا توجد بنرات حالياً
          </div>
        )}
      </div>
    </div>
  );
}
