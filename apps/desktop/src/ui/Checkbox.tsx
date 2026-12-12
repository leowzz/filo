import { Check, Minus } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { cn } from "./cn";

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "size"> {
  indeterminate?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === "function") {
    ref(value);
  } else {
    (ref as { current: T | null }).current = value;
  }
}

export function Checkbox({
  checked,
  indeterminate = false,
  onCheckedChange,
  onChange,
  label,
  description,
  disabled = false,
  id,
  className,
  ref,
  ...props
}: CheckboxProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const innerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (innerRef.current) {
      innerRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  const isActive = Boolean(checked || indeterminate);

  return (
    <label
      htmlFor={inputId}
      className={cn(
        "group inline-flex items-start gap-2 select-none",
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
        className,
      )}
    >
      <span className="relative mt-[1px] inline-flex h-4 w-4 shrink-0 items-center justify-center">
        <input
          ref={(node) => {
            innerRef.current = node;
            assignRef(ref, node);
          }}
          id={inputId}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => {
            onChange?.(event);
            onCheckedChange?.(event.target.checked);
          }}
          className="peer sr-only"
          {...props}
        />
        <span
          aria-hidden="true"
          className={cn(
            "flex h-4 w-4 items-center justify-center rounded-[var(--radius-xs)] border transition-[background-color,border-color,box-shadow] duration-[var(--duration-fast)] ease-[var(--ease-standard)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--accent-ring)]",
            isActive
              ? "border-transparent bg-accent text-white"
              : "border-default bg-surface text-transparent group-hover:border-strong",
          )}
        >
          {indeterminate ? (
            <Minus size={11} strokeWidth={2.75} />
          ) : (
            <Check size={11} strokeWidth={2.75} />
          )}
        </span>
      </span>
      {label || description ? (
        <span className="flex flex-col gap-0.5">
          {label ? (
            <span className="text-[13px] leading-snug text-primary">
              {label}
            </span>
          ) : null}
          {description ? (
            <span className="text-[12px] leading-snug text-muted">
              {description}
            </span>
          ) : null}
        </span>
      ) : null}
    </label>
  );
}
