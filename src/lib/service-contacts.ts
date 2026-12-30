import { buildContactLink } from "./contact-links";
import { DEFAULT_CONTENT, type SupportData } from "./content";

export const supportFields = [
  "instagram",
  "telegram",
  "telegram_group",
  "phone",
  "whatsapp",
  "email",
] as const;
export type SupportField = (typeof supportFields)[number];

export function contactFor(key: SupportField, raw: string) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  if (key === "email") {
    return /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(value)
      ? { href: "mailto:" + value, text: value }
      : null;
  }
  try {
    const link = buildContactLink(key === "telegram_group" ? "telegram" : key, value);
    if (!link) return null;
    const phone = key === "phone" || key === "whatsapp";
    return {
      href: link.href,
      text: phone ? link.handle.replace(/^\+964(?=7\d{9}$)/, "0") : "@" + link.handle,
    };
  } catch {
    return null;
  }
}

export function supportContacts(support: SupportData) {
  return supportFields.flatMap((key) => {
    const link =
      contactFor(key, support[key] ?? "") ?? contactFor(key, DEFAULT_CONTENT.support[key] ?? "");
    return link ? [{ key, ...link }] : [];
  });
}
