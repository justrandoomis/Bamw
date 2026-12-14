import { toast } from "sonner";

/** Put text on the clipboard and say so; false when the browser refused. */
export async function copyText(text: string, done = "نُسخ") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
    return true;
  } catch {
    toast.error("تعذّر النسخ");
    return false;
  }
}
