import { ArrowRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Button, IconButton } from "./Button";
import { OverflowMenu, type MenuAction } from "./OverflowMenu";
import { StickyFooter, StickyFooterSpacer } from "./StickyFooter";

export interface PageAction {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
}

/**
 * Every admin screen starts here.
 *
 *  - The shell's top bar already names the screen, so on a phone the big
 *    title is for screen readers only — unless the page is a level down
 *    (`back`), where the title is the record's own name and shows.
 *  - `count` sits beside the title: how many rows the screen holds.
 *  - `primaryAction` is the one brand-red button. On a desk it is in the
 *    header; on a phone it becomes a full-width bar at the bottom, above the
 *    navigation, where the thumb already is.
 *  - `secondaryActions` live in the ⋯ menu. Export, import, settings of the
 *    screen — never the main thing.
 */
export function AdminPage({
  title,
  subtitle,
  count,
  back,
  primaryAction,
  secondaryActions,
  actions,
  toolbar,
  width = "default",
  children,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  count?: ReactNode;
  back?: { label?: string; onClick: () => void };
  primaryAction?: PageAction;
  secondaryActions?: MenuAction[];
  /** Extra header controls (a Segmented period…). Use sparingly. */
  actions?: ReactNode;
  /** A Toolbar, under the header. */
  toolbar?: ReactNode;
  /** `narrow` for forms and single records, `wide` for big tables. */
  width?: "narrow" | "default" | "wide";
  children: ReactNode;
  className?: string;
}) {
  const showTitleOnPhone = Boolean(back);
  const hasMeta = Boolean(subtitle || count !== undefined);

  return (
    <div
      className={cn(
        "mx-auto w-full",
        width === "narrow" ? "max-w-[760px]" : width === "wide" ? "max-w-none" : "max-w-[1200px]",
        className,
      )}
    >
      <header
        className={cn(
          "flex items-start gap-2",
          /* With the title hidden on a phone, the one meta line sits level with ⋯. */
          !showTitleOnPhone && "max-lg:items-center",
          hasMeta || showTitleOnPhone ? "mb-4" : "mb-2",
          "lg:mb-6",
        )}
      >
        {back ? (
          <IconButton
            icon={ArrowRight}
            label={back.label ?? "رجوع"}
            onClick={back.onClick}
            className="-ms-2 mt-0.5"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <h1
            className={cn(
              "flex flex-wrap items-baseline gap-x-2 text-[20px] font-extrabold leading-tight tracking-[-0.01em] text-foreground lg:text-[24px]",
              !showTitleOnPhone && "max-lg:sr-only",
              back && "pt-2 lg:pt-1.5",
            )}
          >
            <span className="min-w-0 break-words">{title}</span>
            {count !== undefined ? (
              <span className="adm-num text-[15px] font-bold text-muted-foreground tabular-nums lg:text-[16px]">
                {count}
              </span>
            ) : null}
          </h1>
          {/* On a phone without the title, the count leads the subtitle line. */}
          {hasMeta ? (
            <p className="mt-0.5 text-[13.5px] leading-relaxed text-muted-foreground">
              {!showTitleOnPhone && count !== undefined ? (
                <span className="adm-num me-1.5 font-bold text-foreground tabular-nums lg:hidden">
                  {count}
                </span>
              ) : null}
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {primaryAction ? (
            <Button
              variant="primary"
              icon={primaryAction.icon}
              onClick={primaryAction.onClick}
              disabled={primaryAction.disabled}
              loading={primaryAction.loading}
              className="max-lg:hidden"
            >
              {primaryAction.label}
            </Button>
          ) : null}
          {secondaryActions?.length ? <OverflowMenu actions={secondaryActions} /> : null}
        </div>
      </header>

      {toolbar}
      {children}

      {primaryAction ? (
        <>
          <StickyFooterSpacer phoneOnly />
          <StickyFooter phoneOnly>
            <Button
              variant="primary"
              block
              icon={primaryAction.icon}
              onClick={primaryAction.onClick}
              disabled={primaryAction.disabled}
              loading={primaryAction.loading}
            >
              {primaryAction.label}
            </Button>
          </StickyFooter>
        </>
      ) : null}
    </div>
  );
}
