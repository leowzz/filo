import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

export interface KbdProps extends HTMLAttributes<HTMLElement> {
  keys?: string[];
  children?: ReactNode;
}

const keycapClass =
  "inline-flex min-w-[18px] items-center justify-center rounded-[var(--radius-xs)] border border-default bg-subtle px-1.5 py-[2px] font-mono text-[11px] font-medium leading-none text-secondary tabular-nums select-none shadow-[inset_0_-1px_0_var(--border-subtle)]";

export function Kbd({ keys, children, className, ...props }: KbdProps) {
  if (keys && keys.length > 0) {
    return (
      <span
        className={cn("inline-flex items-center gap-0.5", className)}
        {...props}
      >
        {keys.map((key, index) => (
          <kbd key={`${key}-${index}`} className={keycapClass}>
            {key}
          </kbd>
        ))}
      </span>
    );
  }

  return (
    <kbd className={cn(keycapClass, className)} {...props}>
      {children}
    </kbd>
  );
}
