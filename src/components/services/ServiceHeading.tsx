import { serviceText } from "@/lib/service-text";
import { useId, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  CircleHelp,
  Disc3,
  Gamepad2,
  Headphones,
  LayoutGrid,
  ShieldCheck,
  Wrench,
} from "lucide-react";

const pages = {
  add_game: [Gamepad2, "طلب لعبة", "Request a game", "Oyun iste", "داواکردنی یاری"],
  disc_trade: [Disc3, "تبديل قرص", "Trade a disc", "Disk takası", "گۆڕینەوەی دیسک"],
  problem: [Wrench, "حلول المشاكل", "Troubleshooting", "Sorun giderme", "چارەسەری کێشەکان"],
  account_guides: [BookOpen, "دليل الحساب", "Account guides", "Hesap rehberi", "ڕێنمایی هەژمار"],
  faq: [CircleHelp, "الأسئلة الشائعة", "FAQs", "Sık sorulanlar", "پرسیارە باوەکان"],
  policy: [ShieldCheck, "سياسة المتجر", "Store policy", "Mağaza politikası", "سیاسەتی فرۆشگا"],
  support: [Headphones, "الدعم والتواصل", "Contact support", "Destek", "پشتگیری"],
} as const;

export function ServiceHeading({
  page,
  title,
  description,
  lang,
}: {
  page: keyof typeof pages;
  title: string;
  description?: string;
  lang: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const menuId = useId();
  const Icon = pages[page][0];
  const label = serviceText(lang, "الخدمات", "Services", "Hizmetler", "خزمەتگوزارییەکان");
  return (
    <header className="mb-6 min-w-0">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-banana text-neutral-950 shadow-sm sm:size-12">
            <Icon className="size-6" strokeWidth={2.15} aria-hidden />
          </span>
          <h1 className="min-w-0 text-xl font-black leading-snug text-foreground [overflow-wrap:anywhere] sm:text-3xl">
            {title}
          </h1>
        </div>
        <button
          type="button"
          aria-label={label}
          aria-expanded={expanded}
          aria-controls={menuId}
          onClick={() => setExpanded(!expanded)}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:text-primary"
        >
          <LayoutGrid className="size-4" aria-hidden />
          <span className="hidden sm:inline">{label}</span>
          <ChevronDown className={expanded ? "size-4 rotate-180" : "size-4"} aria-hidden />
        </button>
      </div>
      <nav aria-label={label} id={menuId} hidden={!expanded}>
        <div className="mt-4 grid gap-1 rounded-2xl border border-border bg-card p-2 min-[340px]:grid-cols-2 sm:grid-cols-3">
          {Object.entries(pages)
            .filter(([key]) => key !== page)
            .map(([key, [Glyph, ar, en, tr, ku]]) => (
              <a
                key={key}
                href={"/" + key}
                className="flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-bold hover:bg-muted"
              >
                <Glyph className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                {serviceText(lang, ar, en, tr, ku)}
              </a>
            ))}
        </div>
      </nav>
      {description && (
        <p className="mt-3 max-w-prose text-sm leading-7 text-muted-foreground [overflow-wrap:anywhere]">
          {description}
        </p>
      )}
    </header>
  );
}

export function SupportLink({ lang }: { lang: string }) {
  return (
    <a
      href="/support"
      className="mt-7 flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-bold text-foreground hover:text-primary"
    >
      <Headphones className="size-4" aria-hidden />
      {serviceText(
        lang,
        "تواصل مع الدعم",
        "Contact support",
        "Destekle iletişim",
        "پەیوەندی بە پشتگیرییەوە",
      )}
    </a>
  );
}
