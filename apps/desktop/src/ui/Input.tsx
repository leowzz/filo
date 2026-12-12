import { Search, X } from "lucide-react";
import type { InputHTMLAttributes, KeyboardEvent, ReactNode, Ref } from "react";
import { cn } from "./cn";
import { Kbd } from "./Kbd";

export type InputSize = "sm" | "md";

export interface InputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "prefix"> {
  size?: InputSize;
  mono?: boolean;
  error?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
  clearable?: boolean;
  onClear?: () => void;
  containerClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

const containerSizeClasses: Record<InputSize, string> = {
  sm: "h-7 px-2 text-[12px] gap-1.5",
  md: "h-8 px-2.5 text-[13px] gap-2",
};

export function Input({
  size = "md",
  mono = false,
  error = false,
  prefix,
  suffix,
  clearable = false,
  onClear,
  value,
  disabled,
  readOnly,
  className,
  containerClassName,
  ref,
  ...props
}: InputProps) {
  const hasValue =
    value !== undefined && value !== null && String(value).length > 0;
  const showClear = clearable && hasValue && !disabled && !readOnly && onClear;

  return (
    <div
      data-disabled={disabled ? "true" : undefined}
      data-error={error ? "true" : undefined}
      className={cn(
        "group relative flex w-full min-w-0 items-center rounded-[var(--radius-sm)] border bg-surface text-primary transition-[border-color,box-shadow,background-color] duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
        error
          ? "border-[var(--danger)] focus-within:border-[var(--danger)] focus-within:ring-2 focus-within:ring-[var(--danger-soft)]"
          : "border-default hover:border-strong focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-ring)]",
        disabled && "cursor-not-allowed bg-subtle opacity-55",
        containerSizeClasses[size],
        containerClassName,
      )}
    >
      {prefix ? (
        <span className="inline-flex shrink-0 items-center text-muted">
          {prefix}
        </span>
      ) : null}
      <input
        ref={ref}
        value={value}
        disabled={disabled}
        readOnly={readOnly}
        aria-invalid={error || undefined}
        className={cn(
          "h-full w-full min-w-0 flex-1 border-0 bg-transparent text-inherit outline-none focus-visible:outline-none placeholder:text-muted disabled:cursor-not-allowed",
          mono && "font-mono text-[12px] tabular-nums",
          className,
        )}
        {...props}
      />
      {showClear ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label="清除"
          onClick={onClear}
          className="inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] text-muted transition-colors hover:bg-hover hover:text-primary"
        >
          <X size={12} strokeWidth={2} />
        </button>
      ) : null}
      {suffix ? (
        <span className="inline-flex shrink-0 items-center text-muted">
          {suffix}
        </span>
      ) : null}
    </div>
  );
}

export interface SearchInputProps extends Omit<InputProps, "prefix"> {
  shortcut?: string | string[];
  clearOnEscape?: boolean;
}

export function SearchInput({
  value,
  onClear,
  onKeyDown,
  shortcut,
  clearOnEscape = true,
  placeholder = "筛选...",
  suffix,
  ...props
}: SearchInputProps) {
  const hasValue =
    value !== undefined && value !== null && String(value).length > 0;
  const shortcutKeys =
    typeof shortcut === "string"
      ? [shortcut]
      : Array.isArray(shortcut)
        ? shortcut
        : undefined;

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (clearOnEscape && event.key === "Escape" && hasValue && onClear) {
      event.preventDefault();
      event.stopPropagation();
      onClear();
      return;
    }
    onKeyDown?.(event);
  };

  return (
    <Input
      type="search"
      value={value}
      placeholder={placeholder}
      clearable={Boolean(onClear)}
      onClear={onClear}
      onKeyDown={handleKeyDown}
      prefix={<Search size={14} strokeWidth={1.75} aria-hidden="true" />}
      suffix={
        suffix ??
        (!hasValue && shortcutKeys && shortcutKeys.length > 0 ? (
          <Kbd keys={shortcutKeys} />
        ) : undefined)
      }
      {...props}
    />
  );
}
