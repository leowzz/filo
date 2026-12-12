import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { cn } from "./cn";

export type SplitDirection = "horizontal" | "vertical";
export type SplitSide = "left" | "right";

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function readStoredSize(
  storageKey: string | undefined,
  minSize: number,
  maxSize: number,
): number | null {
  if (!storageKey || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return null;
    return clamp(parsed, minSize, maxSize);
  } catch {
    return null;
  }
}

export interface SplitHandleProps {
  direction?: SplitDirection;
  side?: SplitSide;
  size: number;
  minSize: number;
  maxSize: number;
  resetSize?: number;
  onSizeChange: (nextSize: number) => void;
  ariaLabel?: string;
  className?: string;
}

export function SplitHandle({
  direction = "horizontal",
  side = "left",
  size,
  minSize,
  maxSize,
  resetSize,
  onSizeChange,
  ariaLabel = "调整面板宽度",
  className,
}: SplitHandleProps) {
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  const startAxisRef = useRef(0);
  const startSizeRef = useRef(size);

  const isHorizontal = direction === "horizontal";

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    startAxisRef.current = isHorizontal ? event.clientX : event.clientY;
    startSizeRef.current = size;
    draggingRef.current = true;
    setDragging(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const currentAxis = isHorizontal ? event.clientX : event.clientY;
    const delta = currentAxis - startAxisRef.current;
    const signedDelta = side === "right" ? -delta : delta;
    const next = clamp(
      Math.round(startSizeRef.current + signedDelta),
      minSize,
      maxSize,
    );
    onSizeChange(next);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    draggingRef.current = false;
    setDragging(false);
  };

  const handleDoubleClick = () => {
    if (resetSize !== undefined) {
      onSizeChange(clamp(resetSize, minSize, maxSize));
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 24 : 8;
    const growKey = isHorizontal
      ? side === "right"
        ? "ArrowLeft"
        : "ArrowRight"
      : side === "right"
        ? "ArrowUp"
        : "ArrowDown";
    const shrinkKey = isHorizontal
      ? side === "right"
        ? "ArrowRight"
        : "ArrowLeft"
      : side === "right"
        ? "ArrowDown"
        : "ArrowUp";

    if (event.key === growKey) {
      event.preventDefault();
      onSizeChange(clamp(size + step, minSize, maxSize));
    } else if (event.key === shrinkKey) {
      event.preventDefault();
      onSizeChange(clamp(size - step, minSize, maxSize));
    } else if (event.key === "Home") {
      event.preventDefault();
      onSizeChange(minSize);
    } else if (event.key === "End") {
      event.preventDefault();
      onSizeChange(maxSize);
    } else if (event.key === "Enter" && resetSize !== undefined) {
      event.preventDefault();
      onSizeChange(clamp(resetSize, minSize, maxSize));
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-orientation={isHorizontal ? "vertical" : "horizontal"}
      aria-valuemin={minSize}
      aria-valuemax={maxSize}
      aria-valuenow={Math.round(size)}
      data-dragging={dragging ? "true" : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
      className={cn(
        "group relative z-[var(--z-sticky)] shrink-0 touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]",
        isHorizontal
          ? "w-px cursor-col-resize bg-[var(--border-default)]"
          : "h-px cursor-row-resize bg-[var(--border-default)]",
        className,
      )}
    >
      {/* 6px invisible hit area centered over the 1px hairline */}
      <span
        aria-hidden="true"
        className={cn(
          "absolute block",
          isHorizontal
            ? "inset-y-0 -left-[3px] w-[7px]"
            : "inset-x-0 -top-[3px] h-[7px]",
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute transition-colors duration-[var(--duration-fast)]",
          isHorizontal
            ? "inset-y-0 left-0 w-[2px] -translate-x-[0.5px]"
            : "inset-x-0 top-0 h-[2px] -translate-y-[0.5px]",
          dragging
            ? "bg-accent"
            : "bg-transparent group-hover:bg-[var(--accent)]/60",
        )}
      />
    </div>
  );
}

export interface SplitPaneProps {
  direction?: SplitDirection;
  side?: SplitSide;
  size?: number;
  defaultSize?: number;
  minSize: number;
  maxSize: number;
  defaultResetSize?: number;
  storageKey?: string;
  onSizeChange?: (size: number) => void;
  collapsed?: boolean;
  handleLabel?: string;
  pane: ReactNode;
  children: ReactNode;
  paneClassName?: string;
  contentClassName?: string;
  className?: string;
}

export function SplitPane({
  direction = "horizontal",
  side = "left",
  size: controlledSize,
  defaultSize,
  minSize,
  maxSize,
  defaultResetSize,
  storageKey,
  onSizeChange,
  collapsed = false,
  handleLabel,
  pane,
  children,
  paneClassName,
  contentClassName,
  className,
}: SplitPaneProps) {
  const fallbackSize = clamp(
    defaultSize ?? Math.round((minSize + maxSize) / 2),
    minSize,
    maxSize,
  );
  const resetTarget = clamp(defaultResetSize ?? fallbackSize, minSize, maxSize);

  const [uncontrolledSize, setUncontrolledSize] = useState<number>(() => {
    return readStoredSize(storageKey, minSize, maxSize) ?? fallbackSize;
  });

  const isControlled = controlledSize !== undefined;
  const activeSize = clamp(
    isControlled ? controlledSize : uncontrolledSize,
    minSize,
    maxSize,
  );

  const updateSize = useCallback(
    (next: number) => {
      const clamped = clamp(next, minSize, maxSize);
      if (!isControlled) {
        setUncontrolledSize(clamped);
      }
      onSizeChange?.(clamped);
    },
    [isControlled, maxSize, minSize, onSizeChange],
  );

  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(storageKey, String(activeSize));
    } catch {
      // Ignore unavailable storage.
    }
  }, [activeSize, storageKey]);

  const isHorizontal = direction === "horizontal";

  const paneElement = collapsed ? null : (
    <div
      style={isHorizontal ? { width: activeSize } : { height: activeSize }}
      className={cn("min-h-0 min-w-0 shrink-0", paneClassName)}
    >
      {pane}
    </div>
  );

  const handleElement = collapsed ? null : (
    <SplitHandle
      direction={direction}
      side={side}
      size={activeSize}
      minSize={minSize}
      maxSize={maxSize}
      resetSize={resetTarget}
      onSizeChange={updateSize}
      ariaLabel={handleLabel}
    />
  );

  const contentElement = (
    <div className={cn("min-h-0 min-w-0 flex-1", contentClassName)}>
      {children}
    </div>
  );

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0",
        isHorizontal ? "flex-row" : "flex-col",
        className,
      )}
    >
      {side === "left" ? (
        <>
          {paneElement}
          {handleElement}
          {contentElement}
        </>
      ) : (
        <>
          {contentElement}
          {handleElement}
          {paneElement}
        </>
      )}
    </div>
  );
}
