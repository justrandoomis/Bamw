import { toast } from "sonner";

/**
 * The image-role warnings a save came back with.
 *
 * `sanitizeAndVerifyProductImages` has produced these on every save since it
 * was written and every caller discarded them, so the one place they were
 * meant to be seen — in front of the person who just saved, and can still fix
 * it — never saw one. They are advisory: the save has already succeeded by
 * the time these appear.
 */
export function reportMediaWarnings(warnings: unknown) {
  if (!Array.isArray(warnings)) return;
  for (const warning of warnings.slice(0, 4)) {
    if (typeof warning !== "string" || !warning.trim()) continue;
    toast(warning, { icon: "⚠️", duration: 8000 });
  }
}
