import * as Dialog from "@radix-ui/react-dialog";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ExternalLink, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import { IconButton } from "../kit/Button";
import { useBackToClose } from "../kit/useBackToClose";

import {
  ADMIN_NAV,
  BOTTOM_NAV,
  navEntryFor,
  searchPalette,
  type AdminBadge,
  type PaletteEntry,
} from "./adminNav";

const IN_BAR = new Set(BOTTOM_NAV.map((item) => item.id));

/**
 * «المزيد» on a phone: every screen that is not in the bottom bar, in its
 * group, as big rows — and a search over all of them (and each product
 * category). Full screen, because on a phone a list this long wants the
 * whole height. Back closes it.
 */
export function MoreMenu({
  open,
  onOpenChange,
  active,
  badges,
  entries,
  onNavigate,
  onPick,
  user,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  active: string;
  badges: Partial<Record<AdminBadge, number>>;
  entries: PaletteEntry[];
  onNavigate: (tab: string) => void;
  onPick: (entry: PaletteEntry) => void;
  user: { name?: string | null; avatar?: string | null } | null;
}) {
  const [query, setQuery] = useState("");
  useBackToClose(open, () => onOpenChange(false));
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const activeId = navEntryFor(active)?.item.id ?? active;
  const results = useMemo(
    () => (query.trim() ? searchPalette(entries, query).slice(0, 30) : []),
    [entries, query],
  );

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Content
          dir="rtl"
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="admin-flat fixed inset-0 z-[60] flex flex-col bg-background text-foreground outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-4 lg:hidden"
        >
          <header className="shrink-0 border-b border-border bg-card pt-[env(safe-area-inset-top)]">
            <div className="flex h-14 items-center gap-2 pe-2 ps-4">
              <Dialog.Title className="flex-1 text-[17px] font-extrabold">المزيد</Dialog.Title>
              <Dialog.Close asChild>
                <IconButton icon={X} label="إغلاق" />
              </Dialog.Close>
            </div>
            <div className="px-4 pb-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="ابحث عن شاشة أو قسم…"
                  aria-label="ابحث عن شاشة"
                  enterKeyHint="search"
                  className="h-11 w-full rounded-lg border border-input bg-background pe-3 ps-9 text-[15px] placeholder:text-muted-foreground/70 focus:border-[var(--ring)] focus:outline-none"
                />
              </div>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4">
            {query.trim() ? (
              results.length ? (
                <ul className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card">
                  {results.map((entry) => (
                    <li key={entry.key}>
                      <Row
                        icon={entry.icon}
                        label={entry.label}
                        hint={entry.group}
                        current={entry.tab === active}
                        onClick={() => onPick(entry)}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-10 text-center text-[14px] text-muted-foreground">
                  لا شاشة بهذا الاسم. جرّب كلمة أخرى.
                </p>
              )
            ) : (
              <div className="space-y-5">
                {ADMIN_NAV.map((group) => {
                  const items = group.items.filter((item) => !IN_BAR.has(item.id));
                  if (!items.length) return null;
                  return (
                    <section key={group.id} aria-label={group.label}>
                      <h2 className="mb-1.5 px-1 text-[13px] font-bold text-muted-foreground">
                        {group.label}
                      </h2>
                      <ul className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card">
                        {items.map((item) => (
                          <li key={item.id}>
                            <Row
                              icon={item.icon}
                              label={item.label}
                              count={item.badge ? (badges[item.badge] ?? 0) : 0}
                              current={activeId === item.id}
                              href={item.href}
                              onClick={() => onNavigate(item.id)}
                            />
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}

                <ul className="divide-y divide-border overflow-clip rounded-xl border border-border bg-card">
                  <li>
                    <Link
                      to="/profile"
                      className="flex min-h-[52px] items-center gap-3 px-4 text-[15px] font-semibold"
                    >
                      <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-muted text-[12px] font-bold">
                        {user?.avatar ? (
                          <img src={user.avatar} alt="" className="h-full w-full object-cover" />
                        ) : (
                          (user?.name?.trim()?.charAt(0) ?? "") || "؟"
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{user?.name || "حسابي"}</span>
                      <ChevronLeft className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/"
                      className="flex min-h-[52px] items-center gap-3 px-4 text-[15px] font-semibold"
                    >
                      <ExternalLink
                        className="h-5 w-5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="flex-1">عرض المتجر</span>
                    </Link>
                  </li>
                </ul>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Row({
  icon: Icon,
  label,
  hint,
  count = 0,
  current,
  href,
  onClick,
}: {
  icon: PaletteEntry["icon"];
  label: string;
  hint?: string;
  count?: number;
  current: boolean;
  href?: string;
  onClick: () => void;
}) {
  const body = (
    <>
      <Icon
        className={cn("h-5 w-5 shrink-0", current ? "text-foreground" : "text-muted-foreground")}
        strokeWidth={current ? 2.2 : 1.8}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 truncate text-start">{label}</span>
      {hint ? <span className="shrink-0 text-[12.5px] text-muted-foreground">{hint}</span> : null}
      {count > 0 ? (
        <span className="adm-num grid h-5 min-w-5 place-items-center rounded-full bg-[var(--adm-accent)] px-1.5 text-[11px] font-bold leading-none text-[var(--adm-accent-fg)] tabular-nums">
          {count > 99 ? "99+" : count}
          <span className="sr-only"> بانتظارك</span>
        </span>
      ) : null}
      <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
    </>
  );
  const classes = cn(
    "flex min-h-[52px] w-full items-center gap-3 px-4 text-[15px] transition-colors active:bg-[var(--adm-hover)]",
    current ? "bg-[var(--adm-selected)] font-bold" : "font-semibold",
  );
  if (href) {
    return (
      <a href={href} className={classes}>
        {body}
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={current ? "page" : undefined}
      className={classes}
    >
      {body}
    </button>
  );
}
