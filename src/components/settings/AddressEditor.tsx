import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import type { Address } from "@/lib/types";
import { useI18n } from "@/i18n";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const fields = [
  ["label", "اسم العنوان", "off"],
  ["fullName", "الاسم الكامل", "name"],
  ["phone", "رقم الهاتف للتواصل", "tel"],
  ["city", "المدينة / المحافظة", "address-level2"],
  ["area", "المنطقة / الحي", "address-level3"],
  ["street", "الشارع وأقرب نقطة دالة", "street-address"],
  ["notes", "ملاحظات إضافية للتوصيل (اختياري)", "off"],
] as const;

export function AddressEditor({ mode, onClose }: { mode: "add" | "default"; onClose: () => void }) {
  const { user, updateProfile } = useAuth();
  const { t } = useI18n();
  const [error, setError] = useState("");
  if (!user) return null;
  const saved = user.addresses?.find((entry) => entry.isDefault) ?? user.addresses?.[0];
  const editing = mode === "default" ? saved : undefined;
  const initial: Partial<Address> = editing ?? { fullName: user.name, phone: user.phone ?? "" };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (updateProfile.isPending) return;
    const form = new FormData(event.currentTarget);
    const read = (key: string) => String(form.get(key) ?? "").trim();
    if (!read("fullName") || !read("phone") || !read("city")) {
      setError(t("أدخل الاسم ورقم الهاتف والمدينة"));
      return;
    }
    setError("");
    try {
      await updateProfile.mutateAsync({
        address: {
          ...(editing && { id: editing.id }),
          label: read("label") || t("عنواني"),
          fullName: read("fullName"),
          phone: read("phone"),
          city: read("city"),
          area: read("area"),
          street: read("street"),
          notes: read("notes"),
          isDefault: !saved || Boolean(editing) || form.has("isDefault"),
        },
      });
      toast.success(t("تم حفظ العنوان"));
      onClose();
    } catch {
      setError(t("تعذر حفظ العنوان، حاول مرة أخرى"));
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !updateProfile.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1.5rem)] overflow-y-auto overscroll-contain rounded-3xl p-5">
        <DialogTitle className="px-7 text-center">
          {t(editing ? "العنوان الافتراضي" : "اضافة عنوان")}
        </DialogTitle>
        <DialogDescription>{t("عنوان التوصيل (للأجهزة والملحقات)")}</DialogDescription>
        <form onSubmit={save} className="grid gap-3">
          {fields.map(([key, label, autoComplete]) => (
            <label key={key} className="grid gap-1 text-xs font-bold">
              {t(label)}
              <input
                name={key}
                type={key === "phone" ? "tel" : "text"}
                required={key === "phone" || key === "city" || key === "fullName"}
                defaultValue={initial[key] ?? ""}
                autoComplete={autoComplete}
                maxLength={key === "phone" ? 30 : 200}
                className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-base"
              />
            </label>
          ))}
          {saved && !editing && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="isDefault" defaultChecked />
              {t("العنوان الافتراضي")}
            </label>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="rounded-xl bg-primary p-3 font-bold text-primary-foreground disabled:opacity-50"
            disabled={updateProfile.isPending}
          >
            {t(updateProfile.isPending ? "جارٍ الحفظ..." : "حفظ العنوان")}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
