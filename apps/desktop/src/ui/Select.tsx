import { ChevronDown } from "lucide-react";
import type { ReactNode, Ref, SelectHTMLAttributes } from "react";
import { cn } from "./cn";

export type SelectSize = "sm" | "md";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  size?: SelectSize;
  error?: boolean;
  leadingIcon?: ReactNode;
  options?: SelectOption[];
  containerClassName?: string;
  ref?: Ref<HTMLSelectElement>;
}

const sizeClasses: Record<SelectSize, string> = {
  sm: "h-7 text-[12px] pl-2.5 pr-7",
  md: "h-8 text-[13px] pl-2.5 pr-8",
};

export function Select({
  size = "md",
  error = false,
  leadingIcon,
  options,
  disabled,
  className,
  containerClassName,
  children,
  ref,
  ...props
}: SelectProps) {
  return (
    <div
      className={cn(
        "relative inline-flex w-full min-w-0 items-center",
        containerClassName,
      )}
    >
      {leadingIcon ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 inline-flex items-center text-muted"
        >
          {leadingIcon}
        </span>
      ) : null}
      <select
        ref={ref}
        disabled={disabled}
        aria-invalid={error || undefined}
        className={cn(
          "w-full min-w-0 cursor-pointer appearance-none rounded-[var(--radius-sm)] border bg-surface font-normal text-primary transition-[border-color,box-shadow,background-color] duration-[var(--duration-fast)] ease-[var(--ease-standard)] focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:bg-subtle disabled:opacity-55",
          error
            ? "border-[var(--danger)] focus-visible:border-[var(--danger)] focus-visible:ring-[var(--danger-soft)]"
            : "border-default hover:border-strong focus-visible:border-[var(--accent)] focus-visible:ring-[var(--accent-ring)]",
          sizeClasses[size],
          leadingIcon ? "pl-8" : undefined,
          className,
        )}
        {...props}
      >
        {options
          ? options.map((option) => (
              <option
                key={option.value}
                value={option.value}
                disabled={option.disabled}
              >
                {option.label}
              </option>
            ))
          : children}
      </select>
      <ChevronDown
        size={14}
        strokeWidth={1.75}
        aria-hidden="true"
        className="pointer-events-none absolute right-2 text-muted"
      />
    </div>
  );
}
