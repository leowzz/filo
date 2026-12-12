import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";
export type BadgeSize = "xs" | "sm";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: BadgeSize;
  dot?: boolean;
  children?: ReactNode;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: "bg-subtle text-secondary border-subtle",
  accent: "bg-accent-soft text-accent-text border-transparent",
  success: "bg-success-soft text-success border-transparent",
  warning: "bg-warning-soft text-warning border-transparent",
  danger: "bg-danger-soft text-danger border-transparent",
};

const dotClasses: Record<BadgeTone, string> = {
  neutral: "bg-[var(--text-muted)]",
  accent: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

const sizeClasses: Record<BadgeSize, string> = {
  xs: "h-[18px] px-1.5 text-[11px] gap-1",
  sm: "h-5 px-2 text-[11px] gap-1.5",
};

export function Badge({
  tone = "neutral",
  size = "sm",
  dot = false,
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-[var(--radius-xs)] border font-medium leading-none whitespace-nowrap tabular-nums",
        toneClasses[tone],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotClasses[tone])}
        />
      ) : null}
      {children}
    </span>
  );
}
