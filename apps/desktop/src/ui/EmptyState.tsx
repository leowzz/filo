import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

export interface EmptyStateProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
  ...props
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className,
      )}
      {...props}
    >
      {icon ? (
        <div
          aria-hidden="true"
          className={cn(
            "flex items-center justify-center rounded-[var(--radius-md)] border border-subtle bg-subtle text-muted",
            compact ? "h-9 w-9" : "h-11 w-11",
          )}
        >
          {icon}
        </div>
      ) : null}
      <div className="flex max-w-[340px] flex-col gap-1">
        <div
          className={cn(
            "font-medium text-primary",
            compact ? "text-[13px]" : "text-[14px]",
          )}
        >
          {title}
        </div>
        {description ? (
          <p className="text-[12px] leading-relaxed text-muted">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="mt-1 flex items-center gap-2">{action}</div> : null}
    </div>
  );
}
