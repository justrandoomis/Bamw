import * as Menu from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { IconButton } from "./Button";

export interface MenuAction {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
  /** Red, for an action that deletes or cannot be undone. */
  danger?: boolean;
  /** A line above this item. */
  separated?: boolean;
}

/** The surface every admin menu floats on. */
export const MENU_SURFACE =
  "z-[80] min-w-[200px] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-[var(--adm-float)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95";

export const MENU_ITEM =
  "flex min-h-11 cursor-pointer select-none items-center gap-2.5 rounded-lg px-3 text-[15px] font-semibold outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-[var(--adm-hover)] data-[disabled]:opacity-50 lg:min-h-9 lg:text-[14px]";

/**
 * «More» — the secondary actions of a screen or a row, behind one button.
 * Pass `trigger` to open it from something other than the ⋯ button.
 */
export function OverflowMenu({
  actions,
  label = "خيارات أخرى",
  trigger,
  align = "end",
  header,
}: {
  actions: MenuAction[];
  label?: string;
  trigger?: ReactNode;
  align?: "start" | "end";
  header?: ReactNode;
}) {
  if (!actions.length) return null;
  return (
    <Menu.Root dir="rtl" modal={false}>
      <Menu.Trigger asChild>
        {trigger ?? <IconButton icon={MoreHorizontal} label={label} />}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align={align} sideOffset={6} collisionPadding={8} className={MENU_SURFACE}>
          {header ? (
            <div className="px-3 pb-1 pt-2 text-[12px] font-bold text-muted-foreground">
              {header}
            </div>
          ) : null}
          {actions.map((action) => (
            <div key={action.label}>
              {action.separated ? <Menu.Separator className="my-1 h-px bg-border" /> : null}
              <Menu.Item
                disabled={action.disabled}
                onSelect={action.onSelect}
                className={cn(MENU_ITEM, action.danger && "text-[var(--adm-danger-ink)]")}
              >
                {action.icon ? (
                  <action.icon className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
                ) : null}
                <span className="min-w-0 flex-1 truncate">{action.label}</span>
              </Menu.Item>
            </div>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
