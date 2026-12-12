import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "./cn";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "danger"
  | "subtle";
export type ButtonSize = "xs" | "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  fullWidth?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "border border-transparent bg-accent text-white shadow-[var(--shadow-sm)] hover:bg-accent-hover active:brightness-95",
  secondary:
    "border border-default bg-surface text-primary shadow-[var(--shadow-sm)] hover:bg-hover hover:border-strong active:bg-active",
  subtle:
    "border border-transparent bg-subtle text-primary hover:bg-active active:brightness-95",
  ghost:
    "border border-transparent bg-transparent text-secondary hover:bg-hover hover:text-primary active:bg-active",
  danger:
    "border border-transparent bg-danger text-white shadow-[var(--shadow-sm)] hover:brightness-95 active:brightness-90",
};

const sizeClasses: Record<ButtonSize, string> = {
  xs: "h-6 px-2 text-[11px] gap-1 rounded-[var(--radius-sm)]",
  sm: "h-7 px-2.5 text-[12px] gap-1.5 rounded-[var(--radius-sm)]",
  md: "h-8 px-3 text-[13px] gap-1.5 rounded-[var(--radius-sm)]",
};

export function Button({
  variant = "secondary",
  size = "sm",
  loading = false,
  leadingIcon,
  trailingIcon,
  fullWidth = false,
  disabled,
  type = "button",
  className,
  children,
  ref,
  ...props
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center font-medium leading-none whitespace-nowrap select-none transition-[background-color,border-color,color,box-shadow,opacity,filter] duration-[var(--duration-fast)] ease-[var(--ease-standard)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:pointer-events-none disabled:opacity-45",
        variantClasses[variant],
        sizeClasses[size],
        fullWidth && "w-full",
        className,
      )}
      {...props}
    >
      {loading ? (
        <Loader2
          size={size === "xs" ? 12 : 14}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 animate-spin"
        />
      ) : leadingIcon ? (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center">
          {leadingIcon}
        </span>
      ) : null}
      {children}
      {trailingIcon ? (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center">
          {trailingIcon}
        </span>
      ) : null}
    </button>
  );
}
