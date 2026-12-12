import { useId, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { cn } from "./cn";

export type SwitchSize = "sm" | "md";

export interface SwitchProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "onChange" | "role" | "aria-checked"
  > {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  size?: SwitchSize;
  label?: ReactNode;
  description?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Switch({
  checked,
  onCheckedChange,
  size = "md",
  label,
  description,
  disabled = false,
  id,
  className,
  onClick,
  ref,
  ...props
}: SwitchProps) {
  const generatedId = useId();
  const switchId = id ?? generatedId;
  const labelId = `${switchId}-label`;

  const trackClass = size === "sm" ? "h-[16px] w-[28px]" : "h-[20px] w-[36px]";
  const thumbClass =
    size === "sm"
      ? checked
        ? "h-[12px] w-[12px] translate-x-[13px]"
        : "h-[12px] w-[12px] translate-x-[1px]"
      : checked
        ? "h-[16px] w-[16px] translate-x-[17px]"
        : "h-[16px] w-[16px] translate-x-[1px]";

  const control = (
    <button
      ref={ref}
      id={switchId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={label ? labelId : props["aria-labelledby"]}
      disabled={disabled}
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented && !disabled) {
          onCheckedChange(!checked);
        }
      }}
      className={cn(
        "relative inline-flex shrink-0 cursor-pointer items-center rounded-full border p-0 transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:opacity-45",
        checked
          ? "border-transparent bg-accent"
          : "border-default bg-active hover:border-strong",
        trackClass,
        !label && !description ? className : undefined,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none block rounded-full bg-white shadow-xs transition-transform duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
          thumbClass,
        )}
      />
    </button>
  );

  if (!label && !description) {
    return control;
  }

  return (
    <div
      className={cn(
        "inline-flex items-start gap-2.5",
        disabled && "opacity-55",
        className,
      )}
    >
      <span className="pt-[1px]">{control}</span>
      <label
        id={labelId}
        htmlFor={switchId}
        className={cn(
          "flex flex-col gap-0.5 select-none",
          disabled ? "cursor-not-allowed" : "cursor-pointer",
        )}
      >
        {label ? (
          <span className="text-[13px] font-medium leading-snug text-primary">
            {label}
          </span>
        ) : null}
        {description ? (
          <span className="text-[12px] leading-snug text-muted">
            {description}
          </span>
        ) : null}
      </label>
    </div>
  );
}
