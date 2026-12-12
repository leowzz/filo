import { X } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";
import { IconButton } from "./IconButton";

export type DialogSize = "sm" | "md" | "lg" | "xl" | "full";

interface DialogContextValue {
  titleId: string;
  descriptionId: string;
  onClose: () => void;
  busy: boolean;
  showCloseButton: boolean;
}

const DialogContext = createContext<DialogContextValue | null>(null);

const openDialogStack: string[] = [];

const sizeClasses: Record<DialogSize, string> = {
  sm: "max-w-[400px]",
  md: "max-w-[500px]",
  lg: "max-w-[640px]",
  xl: "max-w-[820px]",
  full: "max-w-[min(92vw,1180px)]",
};

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

const PREFERRED_INITIAL_FOCUS_SELECTOR = [
  '[data-autofocus]:not([disabled]):not([data-dialog-close])',
  '[autofocus]:not([disabled]):not([data-dialog-close])',
  'input:not([disabled]):not([type="hidden"]):not([data-dialog-close])',
  'textarea:not([disabled]):not([data-dialog-close])',
  'select:not([disabled]):not([data-dialog-close])',
].join(",");

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  size?: DialogSize;
  busy?: boolean;
  closeOnBackdropClick?: boolean;
  showCloseButton?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  size = "md",
  busy = false,
  closeOnBackdropClick = true,
  showCloseButton = true,
  initialFocusRef,
  className,
  children,
}: DialogProps) {
  const dialogId = useId();
  const titleId = `${dialogId}-title`;
  const descriptionId = `${dialogId}-desc`;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  onCloseRef.current = onClose;
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;

    openDialogStack.push(dialogId);
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const frame = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      if (initialFocusRef?.current) {
        initialFocusRef.current.focus();
        return;
      }
      const preferred = panel.querySelector<HTMLElement>(
        PREFERRED_INITIAL_FOCUS_SELECTOR,
      );
      if (preferred) {
        preferred.focus();
        return;
      }
      panel.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (openDialogStack[openDialogStack.length - 1] !== dialogId) return;
      if (busyRef.current) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      const index = openDialogStack.lastIndexOf(dialogId);
      if (index !== -1) {
        openDialogStack.splice(index, 1);
      }
      if (previousActive && previousActive.isConnected) {
        previousActive.focus();
      }
    };
  }, [dialogId, initialFocusRef, open]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;

    const focusables = Array.from(
      panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter((el) => el.offsetParent !== null);

    if (focusables.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;

    if (event.shiftKey) {
      if (!active || active === first || !panel.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !panel.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <DialogContext.Provider
      value={{ titleId, descriptionId, onClose, busy, showCloseButton }}
    >
      <div
        role="presentation"
        onMouseDown={(event) => {
          if (
            event.target === event.currentTarget &&
            closeOnBackdropClick &&
            !busy
          ) {
            onClose();
          }
        }}
        className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-[var(--overlay-backdrop)] p-4 backdrop-blur-[2px] animate-[filo-fade-in_130ms_var(--ease-standard)]"
      >
        <div
          ref={panelRef}
          role="dialog"
          data-open="true"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descriptionId : undefined}
          tabIndex={-1}
          onKeyDown={handlePanelKeyDown}
          className={cn(
            "relative flex max-h-[86vh] w-full flex-col overflow-hidden rounded-[var(--radius-lg)] bg-elevated text-primary shadow-[var(--shadow-dialog)] outline-none animate-[filo-scale-in_150ms_var(--ease-standard)]",
            sizeClasses[size],
            className,
          )}
        >
          {title !== undefined ? (
            <DialogHeader description={description}>{title}</DialogHeader>
          ) : null}
          {children}
        </div>
      </div>
    </DialogContext.Provider>,
    document.body,
  );
}

export interface DialogHeaderProps extends HTMLAttributes<HTMLDivElement> {
  description?: ReactNode;
  hideCloseButton?: boolean;
  actions?: ReactNode;
}

export function DialogHeader({
  description,
  hideCloseButton = false,
  actions,
  className,
  children,
  ...props
}: DialogHeaderProps) {
  const ctx = useContext(DialogContext);
  const canShowClose = Boolean(
    ctx && ctx.showCloseButton && !hideCloseButton,
  );

  return (
    <div
      className={cn(
        "flex shrink-0 items-start justify-between gap-3 border-b border-subtle px-5 py-3.5",
        className,
      )}
      {...props}
    >
      <div className="min-w-0 flex-1">
        <h2
          id={ctx?.titleId}
          className="truncate text-[15px] font-semibold leading-snug text-primary"
        >
          {children}
        </h2>
        {description ? (
          <p
            id={ctx?.descriptionId}
            className="mt-0.5 text-[12px] leading-relaxed text-secondary"
          >
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {actions}
        {canShowClose && ctx ? (
          <IconButton
            aria-label="关闭对话框"
            size="sm"
            variant="ghost"
            disabled={ctx.busy}
            data-dialog-close="true"
            onClick={ctx.onClose}
          >
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        ) : null}
      </div>
    </div>
  );
}

export type DialogBodyProps = HTMLAttributes<HTMLDivElement>;

export function DialogBody({
  className,
  children,
  ...props
}: DialogBodyProps) {
  return (
    <div
      className={cn("min-h-0 flex-1 overflow-y-auto px-5 py-4", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export type DialogFooterProps = HTMLAttributes<HTMLDivElement>;

export function DialogFooter({
  className,
  children,
  ...props
}: DialogFooterProps) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-end gap-2 border-t border-subtle bg-canvas/50 px-5 py-3",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
