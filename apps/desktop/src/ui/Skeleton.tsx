import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type SkeletonRadius = "xs" | "sm" | "md" | "lg" | "full";

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  rounded?: SkeletonRadius;
}

const radiusClasses: Record<SkeletonRadius, string> = {
  xs: "rounded-[var(--radius-xs)]",
  sm: "rounded-[var(--radius-sm)]",
  md: "rounded-[var(--radius-md)]",
  lg: "rounded-[var(--radius-lg)]",
  full: "rounded-full",
};

export function Skeleton({
  rounded = "sm",
  className,
  style,
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      style={{
        backgroundImage:
          "linear-gradient(90deg, var(--bg-subtle) 25%, var(--bg-hover) 50%, var(--bg-subtle) 75%)",
        backgroundSize: "200% 100%",
        ...style,
      }}
      className={cn(
        "animate-[filo-shimmer_1.6s_ease-in-out_infinite] bg-subtle",
        radiusClasses[rounded],
        className,
      )}
      {...props}
    />
  );
}

export interface SkeletonTextProps extends HTMLAttributes<HTMLDivElement> {
  lines?: number;
}

export function SkeletonText({
  lines = 3,
  className,
  ...props
}: SkeletonTextProps) {
  return (
    <div
      aria-hidden="true"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    >
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          className={cn("h-3", index === lines - 1 && lines > 1 ? "w-2/3" : "w-full")}
        />
      ))}
    </div>
  );
}

export interface SkeletonRowsProps extends HTMLAttributes<HTMLDivElement> {
  rows?: number;
  rowHeight?: number;
}

const rowWidths = ["w-44", "w-56", "w-36", "w-64", "w-48", "w-40"];

export function SkeletonRows({
  rows = 8,
  rowHeight = 32,
  className,
  ...props
}: SkeletonRowsProps) {
  return (
    <div
      aria-hidden="true"
      className={cn("flex flex-col divide-y divide-[var(--border-subtle)]", className)}
      {...props}
    >
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          style={{ height: rowHeight }}
          className="flex items-center gap-3 px-3"
        >
          <Skeleton className="h-4 w-4 shrink-0" rounded="xs" />
          <Skeleton
            className={cn("h-3", rowWidths[index % rowWidths.length])}
          />
          <div className="flex-1" />
          <Skeleton className="h-3 w-14 shrink-0" />
          <Skeleton className="h-3 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}
