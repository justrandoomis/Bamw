import React, { type CSSProperties, type ReactNode } from "react";

interface StaggerItemProps {
  children: ReactNode;
  className?: string;
  delay?: number;
  style?: CSSProperties;
  /** False renders the item in place with no entrance (for items past the first few). */
  animate?: boolean;
}

export default function StaggerItem({
  children,
  className = "",
  delay = 0,
  style,
  animate = true,
}: StaggerItemProps) {
  if (!animate) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }
  return (
    /*
      Fill `backwards`, not `both`: the item is hidden during its delay, and
      once the entrance ends the animation stops applying at all. With `both`
      every card kept a finished animation holding `transform: none` forever —
      dozens of live animations (and composited layers) left on the home page.
    */
    <div
      className={`animate-fade-up ${className}`}
      style={{
        ...style,
        animationDelay: `${delay}ms`,
        animationFillMode: "backwards",
      }}
    >
      {children}
    </div>
  );
}
