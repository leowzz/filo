import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";
import { Kbd } from "./Kbd";

export type TooltipSide = "top" | "bottom" | "left" | "right";

export interface TooltipProps {
  content: ReactNode;
  shortcut?: string | string[];
  side?: TooltipSide;
  delayMs?: number;
  disabled?: boolean;
  className?: string;
  children: ReactElement<Record<string, unknown>>;
}

interface AnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

const VIEWPORT_PADDING = 8;
const OFFSET = 6;

function computePosition(
  anchor: AnchorRect,
  tipWidth: number,
  tipHeight: number,
  preferredSide: TooltipSide,
): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let side = preferredSide;
  if (
    side === "top" &&
    anchor.top - tipHeight - OFFSET < VIEWPORT_PADDING &&
    anchor.bottom + tipHeight + OFFSET <= vh - VIEWPORT_PADDING
  ) {
    side = "bottom";
  } else if (
    side === "bottom" &&
    anchor.bottom + tipHeight + OFFSET > vh - VIEWPORT_PADDING &&
    anchor.top - tipHeight - OFFSET >= VIEWPORT_PADDING
  ) {
    side = "top";
  } else if (
    side === "left" &&
    anchor.left - tipWidth - OFFSET < VIEWPORT_PADDING &&
    anchor.right + tipWidth + OFFSET <= vw - VIEWPORT_PADDING
  ) {
    side = "right";
  } else if (
    side === "right" &&
    anchor.right + tipWidth + OFFSET > vw - VIEWPORT_PADDING &&
    anchor.left - tipWidth - OFFSET >= VIEWPORT_PADDING
  ) {
    side = "left";
  }

  let top = 0;
  let left = 0;

  if (side === "top") {
    top = anchor.top - tipHeight - OFFSET;
    left = anchor.left + anchor.width / 2 - tipWidth / 2;
  } else if (side === "bottom") {
    top = anchor.bottom + OFFSET;
    left = anchor.left + anchor.width / 2 - tipWidth / 2;
  } else if (side === "left") {
    top = anchor.top + anchor.height / 2 - tipHeight / 2;
    left = anchor.left - tipWidth - OFFSET;
  } else {
    top = anchor.top + anchor.height / 2 - tipHeight / 2;
    left = anchor.right + OFFSET;
  }

  return {
    top: Math.max(
      VIEWPORT_PADDING,
      Math.min(top, vh - tipHeight - VIEWPORT_PADDING),
    ),
    left: Math.max(
      VIEWPORT_PADDING,
      Math.min(left, vw - tipWidth - VIEWPORT_PADDING),
    ),
  };
}

export function Tooltip({
  content,
  shortcut,
  side = "top",
  delayMs = 380,
  disabled = false,
  className,
  children,
}: TooltipProps) {
  const tooltipId = useId();
  const [open, setOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<AnchorRect | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  );
  const timerRef = useRef<number | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const close = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);

  const scheduleOpen = useCallback(
    (target: EventTarget & Element) => {
      if (disabled || content === null || content === undefined || content === "") {
        return;
      }
      const rect = target.getBoundingClientRect();
      setAnchorRect({
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      });
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        setOpen(true);
      }, delayMs);
    },
    [clearTimer, content, delayMs, disabled],
  );

  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", close, true);
    };
  }, [close, open]);

  useLayoutEffect(() => {
    if (!open || !anchorRect || !tipRef.current) {
      return;
    }
    const { width, height } = tipRef.current.getBoundingClientRect();
    setCoords(computePosition(anchorRect, width, height, side));
  }, [anchorRect, content, open, shortcut, side]);

  if (
    disabled ||
    content === null ||
    content === undefined ||
    content === "" ||
    !isValidElement(children)
  ) {
    return children;
  }

  const childProps = children.props;
  const origMouseEnter = childProps.onMouseEnter as
    | ((e: MouseEvent<HTMLElement>) => void)
    | undefined;
  const origMouseLeave = childProps.onMouseLeave as
    | ((e: MouseEvent<HTMLElement>) => void)
    | undefined;
  const origFocus = childProps.onFocus as
    | ((e: FocusEvent<HTMLElement>) => void)
    | undefined;
  const origBlur = childProps.onBlur as
    | ((e: FocusEvent<HTMLElement>) => void)
    | undefined;
  const origPointerDown = childProps.onPointerDown as
    | ((e: PointerEvent<HTMLElement>) => void)
    | undefined;

  const shortcutKeys =
    typeof shortcut === "string"
      ? [shortcut]
      : Array.isArray(shortcut)
        ? shortcut
        : undefined;

  const trigger = cloneElement(children, {
    "aria-describedby": open ? tooltipId : childProps["aria-describedby"],
    onMouseEnter: (event: MouseEvent<HTMLElement>) => {
      origMouseEnter?.(event);
      scheduleOpen(event.currentTarget);
    },
    onMouseLeave: (event: MouseEvent<HTMLElement>) => {
      origMouseLeave?.(event);
      close();
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      origFocus?.(event);
      scheduleOpen(event.currentTarget);
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      origBlur?.(event);
      close();
    },
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      origPointerDown?.(event);
      close();
    },
  });

  return (
    <>
      {trigger}
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={tipRef}
              id={tooltipId}
              role="tooltip"
              style={
                coords
                  ? { top: coords.top, left: coords.left }
                  : { top: -9999, left: -9999 }
              }
              className={cn(
                "pointer-events-none fixed z-[var(--z-toast)] flex max-w-[280px] items-center gap-2 rounded-[var(--radius-sm)] bg-elevated px-2.5 py-1.5 text-[12px] leading-tight text-primary shadow-[var(--shadow-popover)]",
                coords ? "animate-[filo-fade-in_110ms_var(--ease-standard)]" : "opacity-0",
                className,
              )}
            >
              <span className="truncate">{content}</span>
              {shortcutKeys && shortcutKeys.length > 0 ? (
                <Kbd keys={shortcutKeys} className="shrink-0" />
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
