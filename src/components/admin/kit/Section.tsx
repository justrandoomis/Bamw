import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * A titled part of a page with no box of its own — the heading carries it.
 * Use it to group panels, stat rows or lists under one name.
 */
export function Section({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  /** Small, ghost-style buttons or a link: «الكل ←». */
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("space-y-3", className)}>
      <div className="flex min-h-9 items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className="text-[16px] font-extrabold leading-tight text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * The one surface: a plain card with a hairline edge. Header and footer are
 * optional; `flush` drops the body padding for lists and tables that draw
 * their own rows edge to edge.
 */
export function Panel({
  title,
  description,
  actions,
  footer,
  flush = false,
  children,
  className,
  as: Tag = "div",
}: {
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  flush?: boolean;
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article";
}) {
  const id = useId();
  return (
    <Tag
      aria-labelledby={title ? id : undefined}
      className={cn("overflow-clip rounded-xl border border-border bg-card", className)}
    >
      {title ? (
        <div className="flex min-h-12 items-center justify-between gap-3 border-b border-border px-4 py-2.5">
          <div className="min-w-0">
            <h3 id={id} className="truncate text-[15px] font-bold text-foreground">
              {title}
            </h3>
            {description ? (
              <p className="text-[12.5px] leading-snug text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
        </div>
      ) : null}
      <div className={flush ? undefined : "p-4"}>{children}</div>
      {footer ? <div className="border-t border-border px-4 py-3">{footer}</div> : null}
    </Tag>
  );
}
