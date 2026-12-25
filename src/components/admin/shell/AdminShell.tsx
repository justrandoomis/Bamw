import { Link } from "@tanstack/react-router";
import { ExternalLink, PanelRightClose, PanelRightOpen, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import mascot from "@/assets/bananto_logo.webp.asset.json";
import { useAuth } from "@/hooks/useAuth";
import { useAdminActivity } from "@/hooks/useAdminActivity";
import { cn } from "@/lib/utils";

import "../kit/admin.css";
import { Button, IconButton } from "../kit/Button";
import { OverflowMenu } from "../kit/OverflowMenu";
import { CREATE_EVENT } from "../kit/useCreateIntent";
import { requestChatSearch } from "../inbox/chatSearchModel";

import {
  ADMIN_NAV,
  CHAT_SEARCH_ENTRY,
  navEntryFor,
  paletteEntries,
  QUICK_CREATE,
  type AdminBadge,
  type AdminNavItem,
  type PaletteEntry,
} from "./adminNav";
import { BottomNav } from "./BottomNav";
import { CommandPalette } from "./CommandPalette";
import { MoreMenu } from "./MoreMenu";

const COLLAPSE_KEY = "bananto:admin-nav-collapsed";

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeCollapsed(value: boolean) {
  try {
    window.localStorage.setItem(COLLAPSE_KEY, value ? "1" : "0");
  } catch {
    /* a private window keeps the default */
  }
}

const isMac = () =>
  typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || "");

/**
 * The admin's frame, phone first.
 *
 *  - Phone: a top bar with the screen's name, search and «إضافة»; a bottom
 *    bar with the four screens used all day and «المزيد», which opens every
 *    other screen grouped and searchable.
 *  - Desk (lg): the same groups as a calm sidebar on the right that folds to
 *    icons, and the search as a field in the top bar.
 *
 * It owns no data. The dashboard tells it which section is open, the counts
 * that need a badge, and the categories the search can jump to; it tells the
 * dashboard which section was picked.
 *
 * It also switches the admin's flat material on (`admin-flat`, kit/admin.css)
 * for its own tree and for <html> while mounted, so menus and dialogs that
 * portal into <body> are flat too — and off again when the admin is left.
 */
export function AdminShell({
  active,
  onNavigate,
  badges,
  categories,
  fullBleed = false,
  banner,
  children,
}: {
  active: string;
  onNavigate: (tab: string) => void;
  badges: Partial<Record<AdminBadge, number>>;
  categories: { id: string; title: string }[];
  /** The inbox fills the whole area and scrolls itself. */
  fullBleed?: boolean;
  /** A notice above the content — the database banner. */
  banner?: ReactNode;
  children: ReactNode;
}) {
  const { user } = useAuth();
  useAdminActivity(Boolean(user?.isAdmin));
  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => setCollapsed(readCollapsed()), []);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("admin-flat");
    return () => html.classList.remove("admin-flat");
  }, []);

  /* Ctrl/⌘ K from anywhere in the admin. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = useCallback(
    (tab: string) => {
      setMoreOpen(false);
      onNavigate(tab);
    },
    [onNavigate],
  );

  /* Opens the screen, and leaves `new=1` for a screen that has a «new» form. */
  const create = useCallback(
    (item: (typeof QUICK_CREATE)[number]) => {
      if (item.href) {
        window.location.assign(item.href);
        return;
      }
      go(item.tab);
      const url = new URL(window.location.href);
      url.searchParams.set("new", "1");
      window.history.replaceState(window.history.state, "", url);
      window.dispatchEvent(new CustomEvent(CREATE_EVENT, { detail: { tab: item.tab } }));
    },
    [go],
  );

  const entry = navEntryFor(active);
  const categoryTitle = active.startsWith("listings_")
    ? categories.find((category) => `listings_${category.id}` === active)?.title
    : undefined;
  const title = entry?.item.label ?? "لوحة الإدارة";
  const entries = useMemo(() => paletteEntries(categories), [categories]);

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      writeCollapsed(!value);
      return !value;
    });
  };

  const pickFromPalette = (picked: PaletteEntry) => {
    if (picked.href) {
      window.location.assign(picked.href);
      return;
    }
    go(picked.tab);
    if (picked.key === CHAT_SEARCH_ENTRY) requestChatSearch();
  };

  const quickCreate = (trigger: ReactNode) => (
    <OverflowMenu
      label="إضافة"
      header="إضافة…"
      trigger={trigger}
      actions={QUICK_CREATE.map((item) => ({
        label: item.label,
        icon: item.icon,
        onSelect: () => create(item),
      }))}
    />
  );

  return (
    <div
      dir="rtl"
      className={cn(
        "adm-shell admin-flat flex h-[100dvh] w-full overflow-hidden bg-background font-sans text-foreground",
        /* Sizes the sticky bars read: the phone's bottom bar, the desk's sidebar. */
        "[--adm-dock-h:calc(60px+env(safe-area-inset-bottom))] lg:[--adm-dock-h:0px]",
        collapsed ? "lg:[--adm-side-w:72px]" : "lg:[--adm-side-w:256px]",
      )}
    >
      {/* ─────────────────────────── Sidebar (desk) ─────────────────────────── */}
      <aside
        aria-label="أقسام الإدارة"
        className="hidden w-[var(--adm-side-w)] shrink-0 flex-col border-e border-border bg-card transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex"
      >
        <div
          className={cn(
            "flex h-14 items-center gap-2.5 ps-4 pe-2",
            collapsed && "justify-center px-0",
          )}
        >
          <img src={mascot.url} alt="" className="h-7 w-7 shrink-0 object-contain" />
          {!collapsed ? (
            <>
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-[14.5px] font-extrabold">بنانتو</p>
                <p className="text-[11.5px] font-semibold text-muted-foreground">لوحة الإدارة</p>
              </div>
              <IconButton icon={PanelRightClose} label="طيّ القائمة" onClick={toggleCollapsed} />
            </>
          ) : null}
        </div>
        {collapsed ? (
          <div className="flex justify-center pb-1">
            <IconButton icon={PanelRightOpen} label="فتح القائمة" onClick={toggleCollapsed} />
          </div>
        ) : null}

        <SideNav
          active={active}
          badges={badges}
          collapsed={collapsed}
          onNavigate={go}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-4 no-scrollbar"
        />

        <div className={cn("border-t border-border p-2.5", collapsed && "px-2")}>
          <Link
            to="/"
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] font-semibold text-muted-foreground transition-colors hover:bg-[var(--adm-hover)] hover:text-foreground",
              collapsed && "justify-center px-0",
            )}
            title="عرض المتجر"
          >
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed ? "عرض المتجر" : <span className="sr-only">عرض المتجر</span>}
          </Link>
        </div>
      </aside>

      {/* ─────────────────────────── Main column ─────────────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="adm-phone-chrome z-30 shrink-0 border-b border-border bg-card pt-[env(safe-area-inset-top)] lg:bg-background">
          <div className="flex h-14 items-center gap-1 pe-2 ps-4 lg:gap-2 lg:px-6">
            <nav aria-label="موقعك" className="min-w-0 flex-1">
              <ol className="flex min-w-0 items-center gap-1.5">
                {entry && entry.item.id !== "dashboard" ? (
                  <li className="hidden shrink-0 text-[13.5px] font-semibold text-muted-foreground lg:block">
                    {entry.group.label}
                    <span className="ms-1.5 opacity-60" aria-hidden="true">
                      ‹
                    </span>
                  </li>
                ) : null}
                <li
                  className="truncate text-[17px] font-extrabold tracking-[-0.01em] lg:text-[15px]"
                  aria-current="page"
                >
                  {title}
                  {categoryTitle ? (
                    <span className="font-semibold text-muted-foreground"> · {categoryTitle}</span>
                  ) : null}
                </li>
              </ol>
            </nav>

            {/* Phone: two icons. */}
            <IconButton
              icon={Search}
              label="بحث في الإدارة"
              onClick={() => setPaletteOpen(true)}
              className="lg:hidden"
            />
            <div className="lg:hidden">{quickCreate(<IconButton icon={Plus} label="إضافة" />)}</div>

            {/* Desk: a search field, «إضافة», the shop, the account. */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="بحث في الإدارة"
              className="hidden h-9 w-[300px] items-center gap-2 rounded-lg border border-border bg-card px-3 text-[13.5px] text-muted-foreground transition-colors hover:border-foreground/25 lg:flex"
            >
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1 text-start">ابحث عن شاشة…</span>
              <kbd
                dir="ltr"
                className="rounded border border-border px-1.5 py-0.5 font-sans text-[11px] font-semibold"
              >
                {isMac() ? "⌘K" : "Ctrl K"}
              </kbd>
            </button>
            <div className="hidden lg:block">
              {quickCreate(
                <Button variant="secondary" size="sm" icon={Plus}>
                  إضافة
                </Button>,
              )}
            </div>
            <Link
              to="/"
              className="hidden h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-[var(--adm-hover)] hover:text-foreground xl:inline-flex"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              عرض المتجر
            </Link>
            <Link
              to="/profile"
              aria-label="حسابي"
              title={user?.name || "حسابي"}
              className="hidden h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-muted text-[13px] font-bold text-foreground lg:grid"
            >
              {user?.avatar ? (
                <img src={user.avatar} alt="" className="h-full w-full object-cover" />
              ) : (
                (user?.name?.trim()?.charAt(0) ?? "") || "؟"
              )}
            </Link>
          </div>
        </header>

        <main
          id="admin-main"
          className={cn(
            "relative min-h-0 flex-1",
            fullBleed ? "flex flex-col overflow-hidden" : "overflow-y-auto overscroll-contain",
          )}
        >
          {fullBleed ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {banner ? <div className="p-2">{banner}</div> : null}
              {children}
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[1400px] px-4 pb-8 pt-4 lg:px-8 lg:pb-16 lg:pt-6">
              {banner ? <div className="mb-4">{banner}</div> : null}
              {children}
            </div>
          )}
        </main>

        <BottomNav
          active={active}
          badges={badges}
          moreOpen={moreOpen}
          onNavigate={go}
          onMore={() => setMoreOpen(true)}
        />
      </div>

      <MoreMenu
        open={moreOpen}
        onOpenChange={setMoreOpen}
        active={active}
        badges={badges}
        entries={entries}
        onNavigate={go}
        onPick={(picked) => {
          setMoreOpen(false);
          pickFromPalette(picked);
        }}
        user={user ? { name: user.name, avatar: user.avatar } : null}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        entries={entries}
        onPick={pickFromPalette}
      />
    </div>
  );
}

function SideNav({
  active,
  badges,
  collapsed,
  onNavigate,
  className,
}: {
  active: string;
  badges: Partial<Record<AdminBadge, number>>;
  collapsed: boolean;
  onNavigate: (tab: string) => void;
  className?: string;
}) {
  const activeId = navEntryFor(active)?.item.id ?? active;
  return (
    <nav aria-label="الأقسام" className={className}>
      {ADMIN_NAV.map((group) => (
        <div key={group.id} className="mt-4 first:mt-1">
          {collapsed ? (
            <div className="mx-auto mb-2 h-px w-8 bg-border" aria-hidden="true" />
          ) : (
            <p className="mb-1 px-2.5 text-[12px] font-bold text-muted-foreground">{group.label}</p>
          )}
          <ul className="space-y-px">
            {group.items.map((item) => (
              <li key={item.id}>
                <SideNavItem
                  item={item}
                  active={activeId === item.id}
                  count={item.badge ? (badges[item.badge] ?? 0) : 0}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SideNavItem({
  item,
  active,
  count,
  collapsed,
  onNavigate,
}: {
  item: AdminNavItem;
  active: boolean;
  count: number;
  collapsed: boolean;
  onNavigate: (tab: string) => void;
}) {
  const content = (
    <>
      <item.icon
        className={cn(
          "h-[18px] w-[18px] shrink-0",
          active ? "text-foreground" : "text-muted-foreground",
        )}
        strokeWidth={active ? 2.2 : 1.8}
        aria-hidden="true"
      />
      {!collapsed ? <span className="min-w-0 flex-1 truncate text-start">{item.label}</span> : null}
      {count > 0 ? (
        <span
          className={cn(
            "adm-num grid h-5 min-w-5 place-items-center rounded-full bg-[var(--adm-accent)] px-1.5 text-[11px] font-bold leading-none text-[var(--adm-accent-fg)] tabular-nums",
            collapsed && "absolute -top-0.5 end-1 h-4 min-w-4 px-1 text-[10px]",
          )}
        >
          {count > 99 ? "99+" : count}
          <span className="sr-only"> بانتظارك</span>
        </span>
      ) : null}
    </>
  );
  const classes = cn(
    "relative flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-[14px] transition-colors",
    active
      ? "bg-[var(--adm-selected)] font-bold text-foreground"
      : "font-medium text-foreground/85 hover:bg-[var(--adm-hover)] hover:text-foreground",
    collapsed && "h-10 justify-center px-0",
  );
  if (item.href) {
    return (
      <a href={item.href} className={classes} title={collapsed ? item.label : undefined}>
        {content}
        {collapsed ? <span className="sr-only">{item.label}</span> : null}
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onNavigate(item.id)}
      aria-current={active ? "page" : undefined}
      className={classes}
      title={collapsed ? item.label : undefined}
    >
      {content}
      {collapsed ? <span className="sr-only">{item.label}</span> : null}
    </button>
  );
}
