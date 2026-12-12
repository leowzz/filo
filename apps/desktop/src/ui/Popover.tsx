import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";

export type PopoverSide = "bottom" | "top" | "left" | "right";
export type PopoverAlign = "start" | "center" | "end";

export interface PopoverRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PopoverProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
  anchorRect?: PopoverRect | null;
  side?: PopoverSide;
  align?: PopoverAlign;
  sideOffset?: number;
  closeOnEscape?: boolean;
  closeOnOutsideClick?: boolean;
  className?: string;
  triggerClassName?: string;
  children: ReactNode;
}

const VIEWPORT_PADDING = 8;

function clampPopoverPosition(
  anchor: PopoverRect,
  contentWidth: number,
  contentHeight: number,
  preferredSide: PopoverSide,
  align: PopoverAlign,
  offset: number,
): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let side = preferredSide;
  if (
    side === "bottom" &&
    anchor.bottom + offset + contentHeight > vh - VIEWPORT_PADDING &&
    anchor.top - offset - contentHeight >= VIEWPORT_PADDING
  ) {
    side = "top";
  } else if (
    side === "top" &&
    anchor.top - offset - contentHeight < VIEWPORT_PADDING &&
    anchor.bottom + offset + contentHeight <= vh - VIEWPORT_PADDING
  ) {
    side = "bottom";
  } else if (
    side === "right" &&
    anchor.right + offset + contentWidth > vw - VIEWPORT_PADDING &&
    anchor.left - offset - contentWidth >= VIEWPORT_PADDING
  ) {
    side = "left";
  } else if (
    side === "left" &&
    anchor.left - offset - contentWidth < VIEWPORT_PADDING &&
    anchor.right + offset + contentWidth <= vw - VIEWPORT_PADDING
  ) {
    side = "right";
  }

  let top = 0;
  let left = 0;

  if (side === "bottom" || side === "top") {
    top =
      side === "bottom"
        ? anchor.bottom + offset
        : anchor.top - contentHeight - offset;

    if (align === "start") {
      left = anchor.left;
    } else if (align === "end") {
      left = anchor.right - contentWidth;
    } else {
      left = anchor.left + anchor.width / 2 - contentWidth / 2;
    }
  } else {
    left =
      side === "right"
        ? anchor.right + offset
        : anchor.left - contentWidth - offset;

    if (align === "start") {
      top = anchor.top;
    } else if (align === "end") {
      top = anchor.bottom - contentHeight;
    } else {
      top = anchor.top + anchor.height / 2 - contentHeight / 2;
    }
  }

  return {
    top: Math.max(
      VIEWPORT_PADDING,
      Math.min(top, vh - contentHeight - VIEWPORT_PADDING),
    ),
    left: Math.max(
      VIEWPORT_PADDING,
      Math.min(left, vw - contentWidth - VIEWPORT_PADDING),
    ),
  };
}

export function Popover({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  trigger,
  anchorRect,
  side = "bottom",
  align = "start",
  sideOffset = 6,
  closeOnEscape = true,
  closeOnOutsideClick = true,
  className,
  triggerClassName,
  children,
}: PopoverProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const triggerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  );

  const updatePosition = useCallback(() => {
    const content = contentRef.current;
    if (!content) return;
    const rect =
      anchorRect ??
      (triggerRef.current
        ? triggerRef.current.getBoundingClientRect()
        : null);
    if (!rect) return;
    const { width, height } = content.getBoundingClientRect();
    setCoords(
      clampPopoverPosition(rect, width, height, side, align, sideOffset),
    );
  }, [align, anchorRect, side, sideOffset]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition, children]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!closeOnOutsideClick) return;
      const target = event.target as Node | null;
      if (!target) return;
      if (contentRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (closeOnEscape && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [closeOnEscape, closeOnOutsideClick, open, setOpen, updatePosition]);

  return (
    <>
      {trigger !== undefined ? (
        <div
          ref={triggerRef}
          onClick={() => setOpen(!open)}
          className={cn("inline-flex", triggerClassName)}
        >
          {trigger}
        </div>
      ) : null}
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={contentRef}
              style={
                coords
                  ? { top: coords.top, left: coords.left }
                  : { top: -9999, left: -9999 }
              }
              className={cn(
                "fixed z-[var(--z-popover)] rounded-[var(--radius-md)] bg-elevated p-2 text-primary shadow-[var(--shadow-popover)] outline-none",
                coords
                  ? "animate-[filo-scale-in_120ms_var(--ease-standard)]"
                  : "opacity-0",
                className,
              )}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
