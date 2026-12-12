import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "./cn";

export type SegmentedSize = "xs" | "sm" | "md";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: SegmentedOption<T>[];
  size?: SegmentedSize;
  fullWidth?: boolean;
  "aria-label"?: string;
  className?: string;
}

const itemSizeClasses: Record<SegmentedSize, string> = {
  xs: "h-5 px-2 text-[11px] gap-1",
  sm: "h-6 px-2.5 text-[12px] gap-1.5",
  md: "h-7 px-3 text-[12px] gap-1.5",
};

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  size = "sm",
  fullWidth = false,
  "aria-label": ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const enabled = options.filter((option) => !option.disabled);
    if (enabled.length === 0) return;

    const currentIndex = enabled.findIndex((option) => option.value === value);
    let nextIndex = currentIndex >= 0 ? currentIndex : 0;

    if (event.key === "ArrowRight") {
      nextIndex = (nextIndex + 1) % enabled.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (nextIndex - 1 + enabled.length) % enabled.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = enabled.length - 1;
    }

    event.preventDefault();
    const nextOption = enabled[nextIndex];
    if (nextOption && nextOption.value !== value) {
      onChange(nextOption.value);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-[var(--radius-md)] border border-subtle bg-subtle p-0.5",
        fullWidth ? "flex w-full" : "w-fit",
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            disabled={option.disabled}
            title={option.title}
            onClick={() => {
              if (!option.disabled && option.value !== value) {
                onChange(option.value);
              }
            }}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border font-medium leading-none whitespace-nowrap select-none transition-[background-color,color,box-shadow,border-color] duration-[var(--duration-fast)] ease-[var(--ease-standard)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:pointer-events-none disabled:opacity-40",
              fullWidth && "flex-1",
              itemSizeClasses[size],
              selected
                ? "border-subtle bg-surface text-primary shadow-[var(--shadow-sm)]"
                : "border-transparent bg-transparent text-secondary hover:text-primary",
            )}
          >
            {option.icon ? (
              <span
                aria-hidden="true"
                className="inline-flex shrink-0 items-center"
              >
                {option.icon}
              </span>
            ) : null}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
