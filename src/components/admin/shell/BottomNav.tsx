import { LayoutGrid } from "lucide-react";

import { cn } from "@/lib/utils";

import { BOTTOM_NAV, navEntryFor, type AdminBadge } from "./adminNav";

/**
 * The phone's bottom bar: الرئيسية، الطلبات، المحادثات، المنتجات، المزيد.
 * Where the thumb rests, with live counts. «المزيد» is lit whenever the open
 * screen is not one of the four, and carries the counts of the queues that
 * live behind it (game requests).
 */
export function BottomNav({
  active,
  badges,
  moreOpen,
  onNavigate,
  onMore,
}: {
  active: string;
  badges: Partial<Record<AdminBadge, number>>;
  moreOpen: boolean;
  onNavigate: (tab: string) => void;
  onMore: () => void;
}) {
  const activeId = navEntryFor(active)?.item.id ?? active;
  const inBar = BOTTOM_NAV.some((item) => item.id === activeId);
  const moreCount = badges.gameRequests ?? 0;

  return (
    <nav
      aria-label="التنقل الرئيسي"
      className="adm-phone-chrome z-30 shrink-0 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="grid h-[60px] grid-cols-5">
        {BOTTOM_NAV.map((item) => {
          const current = !moreOpen && activeId === item.id;
          const count = item.badge ? (badges[item.badge] ?? 0) : 0;
          return (
            <li key={item.id}>
              <Tab
                label={item.label}
                icon={item.icon}
                current={current}
                count={count}
                onClick={() => onNavigate(item.id)}
              />
            </li>
          );
        })}
        <li>
          <Tab
            label="المزيد"
            icon={LayoutGrid}
            current={moreOpen || !inBar}
            count={moreCount}
            onClick={onMore}
            expands
          />
        </li>
      </ul>
    </nav>
  );
}

function Tab({
  label,
  icon: Icon,
  current,
  count,
  onClick,
  expands = false,
}: {
  label: string;
  icon: typeof LayoutGrid;
  current: boolean;
  count: number;
  onClick: () => void;
  expands?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={!expands && current ? "page" : undefined}
      aria-haspopup={expands ? "dialog" : undefined}
      className={cn(
        "flex h-full w-full flex-col items-center justify-center gap-0.5 text-[11.5px] transition-colors",
        current ? "font-bold text-foreground" : "font-medium text-muted-foreground",
      )}
    >
      <span className="relative">
        <Icon className="h-[22px] w-[22px]" strokeWidth={current ? 2.2 : 1.7} aria-hidden="true" />
        {count > 0 ? (
          <span className="adm-num absolute -top-1.5 start-3.5 grid h-[18px] min-w-[18px] place-items-center rounded-full border-2 border-card bg-[var(--adm-accent)] px-1 text-[10px] font-bold leading-none text-[var(--adm-accent-fg)] tabular-nums">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </span>
      <span>
        {label}
        {count > 0 ? <span className="sr-only">، {count} بانتظارك</span> : null}
      </span>
    </button>
  );
}
