import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "./cn";
import { Tooltip, type TooltipSide } from "./Tooltip";

export type IconButtonSize = "xs" | "sm" | "md";
export type IconButtonVariant = "ghost" | "secondary" | "subtle" | "danger";

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  "aria-label": string;
  size?: IconButtonSize;
  variant?: IconButtonVariant;
  active?: boolean;
  tooltip?: ReactNode;
  tooltipShortcut?: string | string[];
  tooltipSide?: TooltipSide;
  ref?: Ref<HTMLButtonElement>;
}

const sizeClasses: Record<IconButtonSize, string> = {
  xs: "h-6 w-6 rounded-[var(--radius-sm)]",
  sm: "h-7 w-7 rounded-[var(--radius-sm)]",
  md: "h-8 w-8 rounded-[var(--radius-sm)]",
};

const variantClasses: Record<IconButtonVariant, string> = {
  ghost:
    "border border-transparent bg-transparent text-secondary hover:bg-hover hover:text-primary active:bg-active",
  secondary:
    "border border-default bg-surface text-secondary shadow-[var(--shadow-sm)] hover:bg-hover hover:border-strong hover:text-primary active:bg-active",
  subtle:
    "border border-transparent bg-subtle text-secondary hover:bg-active hover:text-primary",
  danger:
    "border border-transparent bg-transparent text-secondary hover:bg-danger-soft hover:text-danger",
};

export function IconButton({
  "aria-label": ariaLabel,
  size = "sm",
  variant = "ghost",
  active = false,
  tooltip,
  tooltipShortcut,
  tooltipSide = "bottom",
  type = "button",
  className,
  children,
  ref,
  ...props
}: IconButtonProps) {
  const button = (
    <button
      ref={ref}
      type={type}
      aria-label={ariaLabel}
      aria-pressed={props["aria-pressed"] ?? (active ? true : undefined)}
      data-active={active ? "true" : undefined}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center p-0 select-none transition-[background-color,border-color,color,box-shadow,opacity] duration-[var(--duration-fast)] ease-[var(--ease-standard)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:pointer-events-none disabled:opacity-40",
        sizeClasses[size],
        active
          ? "border border-transparent bg-accent-soft text-accent-text hover:bg-accent-soft"
          : variantClasses[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );

  if (tooltip !== undefined && tooltip !== null && tooltip !== "") {
    return (
      <Tooltip
        content={tooltip}
        shortcut={tooltipShortcut}
        side={tooltipSide}
        disabled={Boolean(props.disabled)}
      >
        {button}
      </Tooltip>
    );
  }

  return button;
}
