import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type ProgressSize = "xs" | "sm" | "md";
export type ProgressTone = "accent" | "success" | "warning" | "danger";

export interface ProgressProps extends HTMLAttributes<HTMLDivElement> {
  value?: number;
  max?: number;
  indeterminate?: boolean;
  size?: ProgressSize;
  tone?: ProgressTone;
  label?: string;
  showValue?: boolean;
}

const trackHeight: Record<ProgressSize, string> = {
  xs: "h-[2px]",
  sm: "h-1",
  md: "h-1.5",
};

const barTone: Record<ProgressTone, string> = {
  accent: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

export function Progress({
  value = 0,
  max = 100,
  indeterminate = false,
  size = "sm",
  tone = "accent",
  label,
  showValue = false,
  className,
  ...props
}: ProgressProps) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.max(0, Math.min(value, safeMax));
  const percent = Math.round((clamped / safeMax) * 100);

  return (
    <div className={cn("flex w-full flex-col gap-1", className)} {...props}>
      {label || (showValue && !indeterminate) ? (
        <div className="flex items-center justify-between gap-2 text-[11px] leading-none">
          {label ? <span className="truncate text-secondary">{label}</span> : <span />}
          {showValue && !indeterminate ? (
            <span className="shrink-0 font-mono text-muted tabular-nums">
              {percent}%
            </span>
          ) : null}
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={indeterminate ? undefined : clamped}
        className={cn(
          "relative w-full overflow-hidden rounded-full bg-subtle",
          trackHeight[size],
        )}
      >
        {indeterminate ? (
          <div
            className={cn(
              "h-full w-1/2 rounded-full animate-[filo-indeterminate_1.35s_ease-in-out_infinite]",
              barTone[tone],
            )}
          />
        ) : (
          <div
            style={{ width: `${percent}%` }}
            className={cn(
              "h-full rounded-full transition-[width] duration-200 ease-out",
              barTone[tone],
            )}
          />
        )}
      </div>
    </div>
  );
}
