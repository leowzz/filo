import { Check, ChevronRight } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";
import { Kbd } from "./Kbd";

interface MenuContextValue {
  closeAll: () => void;
  closeSelf: () => void;
  registerPortalElement: (element: HTMLElement | null) => void;
}

const MenuContext = createContext<MenuContextValue | null>(null);

const VIEWPORT_PADDING = 8;

interface AnchorPoint {
  x: number;
  y: number;
}

interface AnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

function getEnabledMenuItems(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      ':scope > [role="menuitem"]:not([aria-disabled="true"]):not([disabled])',
    ),
  );
}

function clampMenuCoords(
  width: number,
  height: number,
  point?: AnchorPoint | null,
  rect?: AnchorRect | null,
  align: "start" | "end" = "start",
  side: "bottom" | "top" | "right" = "bottom",
): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let top = VIEWPORT_PADDING;
  let left = VIEWPORT_PADDING;

  if (point) {
    left = point.x;
    top = point.y;
    if (left + width > vw - VIEWPORT_PADDING) {
      left = Math.max(VIEWPORT_PADDING, point.x - width);
    }
    if (top + height > vh - VIEWPORT_PADDING) {
      top = Math.max(VIEWPORT_PADDING, point.y - height);
    }
  } else if (rect) {
    if (side === "right") {
      left = rect.right + 4;
      top = rect.top - 4;
      if (left + width > vw - VIEWPORT_PADDING) {
        left = Math.max(VIEWPORT_PADDING, rect.left - width - 4);
      }
    } else {
      const preferBottom = side === "bottom";
      const fitsBottom = rect.bottom + 4 + height <= vh - VIEWPORT_PADDING;
      const fitsTop = rect.top - 4 - height >= VIEWPORT_PADDING;
      top =
        preferBottom && (fitsBottom || !fitsTop)
          ? rect.bottom + 4
          : rect.top - height - 4;
      left = align === "end" ? rect.right - width : rect.left;
    }
  }

  return {
    top: Math.max(
      VIEWPORT_PADDING,
      Math.min(top, vh - height - VIEWPORT_PADDING),
    ),
    left: Math.max(
      VIEWPORT_PADDING,
      Math.min(left, vw - width - VIEWPORT_PADDING),
    ),
  };
}

export interface MenuPanelProps {
  open: boolean;
  onClose: () => void;
  point?: AnchorPoint | null;
  anchorRect?: AnchorRect | null;
  align?: "start" | "end";
  side?: "bottom" | "top" | "right";
  ignoreOutsideRef?: { current: HTMLElement | null };
  minWidth?: number;
  className?: string;
  children: ReactNode;
}

export function MenuPanel({
  open,
  onClose,
  point,
  anchorRect,
  align = "start",
  side = "bottom",
  ignoreOutsideRef,
  minWidth = 196,
  className,
  children,
}: MenuPanelProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const subPortalsRef = useRef<Set<HTMLElement>>(new Set());
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  );
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const registerPortalElement = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    subPortalsRef.current.add(element);
  }, []);

  const updatePosition = useCallback(() => {
    const el = menuRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setCoords(clampMenuCoords(width, height, point, anchorRect, align, side));
  }, [align, anchorRect, point, side]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition, children]);

  useEffect(() => {
    if (!open) return;

    const frame = window.requestAnimationFrame(() => {
      menuRef.current?.focus();
    });

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (ignoreOutsideRef?.current?.contains(target)) return;
      for (const portalEl of subPortalsRef.current) {
        if (portalEl.isConnected && portalEl.contains(target)) {
          return;
        }
      }
      onCloseRef.current();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target) {
        if (menuRef.current?.contains(target)) return;
        for (const portalEl of subPortalsRef.current) {
          if (portalEl.isConnected && portalEl.contains(target)) {
            return;
          }
        }
      }
      onCloseRef.current();
    };

    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [ignoreOutsideRef, open, updatePosition]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const container = menuRef.current;
    if (!container) return;
    const items = getEnabledMenuItems(container);
    if (items.length === 0) return;

    const activeIndex = items.indexOf(document.activeElement as HTMLElement);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length;
      items[next]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev =
        activeIndex <= 0 ? items.length - 1 : activeIndex - 1;
      items[prev]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <MenuContext.Provider
      value={{
        closeAll: onClose,
        closeSelf: onClose,
        registerPortalElement,
      }}
    >
      <div
        ref={menuRef}
        role="menu"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => event.preventDefault()}
        style={
          coords
            ? { top: coords.top, left: coords.left, minWidth }
            : { top: -9999, left: -9999, minWidth }
        }
        className={cn(
          "fixed z-[var(--z-menu)] max-h-[min(72vh,460px)] overflow-y-auto rounded-[var(--radius-md)] bg-elevated p-1 text-primary shadow-[var(--shadow-popover)] outline-none",
          coords
            ? "animate-[filo-scale-in_110ms_var(--ease-standard)]"
            : "opacity-0",
          className,
        )}
      >
        {children}
      </div>
    </MenuContext.Provider>,
    document.body,
  );
}

export interface DropdownMenuProps {
  trigger: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: "start" | "end";
  side?: "bottom" | "top";
  minWidth?: number;
  className?: string;
  triggerClassName?: string;
  children: ReactNode;
}

export function DropdownMenu({
  trigger,
  open: controlledOpen,
  onOpenChange,
  align = "start",
  side = "bottom",
  minWidth = 196,
  className,
  triggerClassName,
  children,
}: DropdownMenuProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [anchorRect, setAnchorRect] = useState<AnchorRect | null>(null);

  const setOpen = useCallback(
    (next: boolean) => {
      if (next && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        setAnchorRect({
          top: rect.top,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        });
      }
      if (!isControlled) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  useEffect(() => {
    if (open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setAnchorRect({
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      });
    }
  }, [open]);

  return (
    <>
      <div
        ref={triggerRef}
        onClick={() => setOpen(!open)}
        className={cn("inline-flex", triggerClassName)}
      >
        {trigger}
      </div>
      <MenuPanel
        open={open}
        onClose={() => setOpen(false)}
        anchorRect={anchorRect}
        align={align}
        side={side}
        ignoreOutsideRef={triggerRef}
        minWidth={minWidth}
        className={className}
      >
        {children}
      </MenuPanel>
    </>
  );
}

export interface ContextMenuProps {
  open?: boolean;
  x?: number;
  y?: number;
  onClose?: () => void;
  minWidth?: number;
  className?: string;
  trigger?: ReactNode;
  children: ReactNode;
}

export function ContextMenu({
  open: controlledOpen,
  x,
  y,
  onClose,
  minWidth = 204,
  className,
  trigger,
  children,
}: ContextMenuProps) {
  const [localPoint, setLocalPoint] = useState<AnchorPoint | null>(null);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : localPoint !== null;
  const point =
    isControlled && x !== undefined && y !== undefined
      ? { x, y }
      : localPoint;

  const handleClose = useCallback(() => {
    if (!isControlled) {
      setLocalPoint(null);
    }
    onClose?.();
  }, [isControlled, onClose]);

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    setLocalPoint({ x: event.clientX, y: event.clientY });
  };

  return (
    <>
      {trigger !== undefined ? (
        <div onContextMenu={handleContextMenu} className="contents">
          {trigger}
        </div>
      ) : null}
      <MenuPanel
        open={open}
        onClose={handleClose}
        point={point}
        minWidth={minWidth}
        className={className}
      >
        {children}
      </MenuPanel>
    </>
  );
}

export interface MenuItemProps {
  icon?: ReactNode;
  shortcut?: string | string[];
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  inset?: boolean;
  keepOpen?: boolean;
  onSelect?: () => void;
  className?: string;
  children: ReactNode;
}

export function MenuItem({
  icon,
  shortcut,
  danger = false,
  disabled = false,
  checked,
  inset = false,
  keepOpen = false,
  onSelect,
  className,
  children,
}: MenuItemProps) {
  const ctx = useContext(MenuContext);
  const shortcutKeys =
    typeof shortcut === "string"
      ? [shortcut]
      : Array.isArray(shortcut)
        ? shortcut
        : undefined;

  const triggerSelect = () => {
    if (disabled) return;
    onSelect?.();
    if (!keepOpen) {
      ctx?.closeAll();
    }
  };

  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      aria-disabled={disabled || undefined}
      tabIndex={-1}
      onMouseMove={(event) => {
        if (!disabled && document.activeElement !== event.currentTarget) {
          event.currentTarget.focus({ preventScroll: true });
        }
      }}
      onClick={triggerSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          triggerSelect();
        }
      }}
      className={cn(
        "flex h-7 w-full cursor-pointer items-center justify-start gap-2 rounded-[var(--radius-sm)] border-0 bg-transparent px-2 text-left text-[12px] font-normal leading-none select-none outline-none transition-colors duration-[var(--duration-fast)]",
        danger
          ? "text-danger hover:bg-danger-soft focus:bg-danger-soft"
          : "text-primary hover:bg-hover focus:bg-hover",
        disabled && "pointer-events-none opacity-40",
        inset && !icon && checked === undefined && "pl-7",
        className,
      )}
    >
      {checked !== undefined ? (
        <span
          aria-hidden="true"
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-accent"
        >
          {checked ? <Check size={14} strokeWidth={2} /> : null}
        </span>
      ) : icon ? (
        <span
          aria-hidden="true"
          className={cn(
            "inline-flex h-4 w-4 shrink-0 items-center justify-center",
            danger ? "text-danger" : "text-secondary",
          )}
        >
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcutKeys && shortcutKeys.length > 0 ? (
        <Kbd keys={shortcutKeys} className="ml-3 shrink-0" />
      ) : null}
    </button>
  );
}

export function MenuSeparator({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="separator"
      className={cn("my-1 h-px bg-[var(--border-subtle)]", className)}
      {...props}
    />
  );
}

export function MenuLabel({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "px-2 py-1 text-[11px] font-medium tracking-wide text-muted select-none",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export interface MenuSubProps {
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  minWidth?: number;
  className?: string;
  children: ReactNode;
}

export function MenuSub({
  label,
  icon,
  disabled = false,
  minWidth = 180,
  className,
  children,
}: MenuSubProps) {
  const parentCtx = useContext(MenuContext);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const subRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  );

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openSub = useCallback(() => {
    if (disabled) return;
    clearCloseTimer();
    setOpen(true);
  }, [clearCloseTimer, disabled]);

  const scheduleCloseSub = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 110);
  }, [clearCloseTimer]);

  useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !subRef.current) {
      setCoords(null);
      return;
    }
    parentCtx?.registerPortalElement(subRef.current);
    const rect = triggerRef.current.getBoundingClientRect();
    const { width, height } = subRef.current.getBoundingClientRect();
    setCoords(
      clampMenuCoords(
        width,
        height,
        null,
        {
          top: rect.top,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        },
        "start",
        "right",
      ),
    );
  }, [open, parentCtx, children]);

  const handleSubKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const container = subRef.current;
    if (!container) return;

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }

    const items = getEnabledMenuItems(container);
    if (items.length === 0) return;
    const activeIndex = items.indexOf(document.activeElement as HTMLElement);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const next = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length;
      items[next]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const prev =
        activeIndex <= 0 ? items.length - 1 : activeIndex - 1;
      items[prev]?.focus();
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        aria-disabled={disabled || undefined}
        tabIndex={-1}
        onMouseEnter={() => {
          if (!disabled) {
            triggerRef.current?.focus({ preventScroll: true });
            openSub();
          }
        }}
        onMouseLeave={scheduleCloseSub}
        onClick={(event) => {
          event.stopPropagation();
          openSub();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            openSub();
            window.requestAnimationFrame(() => {
              const first = subRef.current
                ? getEnabledMenuItems(subRef.current)[0]
                : undefined;
              first?.focus();
            });
          }
        }}
        className={cn(
          "flex h-7 w-full cursor-pointer items-center justify-start gap-2 rounded-[var(--radius-sm)] border-0 bg-transparent px-2 text-left text-[12px] font-normal leading-none text-primary select-none outline-none transition-colors duration-[var(--duration-fast)] hover:bg-hover focus:bg-hover",
          open && "bg-hover",
          disabled && "pointer-events-none opacity-40",
          className,
        )}
      >
        {icon ? (
          <span
            aria-hidden="true"
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-secondary"
          >
            {icon}
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronRight
          size={14}
          strokeWidth={1.75}
          aria-hidden="true"
          className="ml-2 shrink-0 text-muted"
        />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <MenuContext.Provider
              value={{
                closeAll: () => {
                  setOpen(false);
                  parentCtx?.closeAll();
                },
                closeSelf: () => setOpen(false),
                registerPortalElement: (el) =>
                  parentCtx?.registerPortalElement(el),
              }}
            >
              <div
                ref={subRef}
                role="menu"
                tabIndex={-1}
                onMouseEnter={clearCloseTimer}
                onMouseLeave={scheduleCloseSub}
                onKeyDown={handleSubKeyDown}
                style={
                  coords
                    ? { top: coords.top, left: coords.left, minWidth }
                    : { top: -9999, left: -9999, minWidth }
                }
                className={cn(
                  "fixed z-[var(--z-menu)] max-h-[min(72vh,460px)] overflow-y-auto rounded-[var(--radius-md)] bg-elevated p-1 text-primary shadow-[var(--shadow-popover)] outline-none",
                  coords
                    ? "animate-[filo-fade-in_100ms_var(--ease-standard)]"
                    : "opacity-0",
                )}
              >
                {children}
              </div>
            </MenuContext.Provider>,
            document.body,
          )
        : null}
    </>
  );
}
