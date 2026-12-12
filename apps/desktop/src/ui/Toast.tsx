import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { cn } from "./cn";

export type ToastTone = "info" | "success" | "warning" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  id?: string;
  tone?: ToastTone;
  title: string;
  description?: string;
  durationMs?: number;
  action?: ToastAction;
  dismissible?: boolean;
}

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
  durationMs: number;
  action?: ToastAction;
  dismissible: boolean;
  updatedAt: number;
}

const DEFAULT_DURATIONS: Record<ToastTone, number> = {
  info: 3600,
  success: 3200,
  warning: 4800,
  error: 6400,
};

const MAX_VISIBLE_TOASTS = 5;

let autoIdSeq = 0;

function makeDedupeKey(tone: ToastTone, title: string, description?: string) {
  return `${tone}::${title}::${description ?? ""}`;
}

interface ToastStoreState {
  items: ToastItem[];
  push: (input: ToastInput) => string;
  dismiss: (id?: string) => void;
  clear: () => void;
}

export const useToastStore = create<ToastStoreState>((set, get) => ({
  items: [],
  push: (input) => {
    const tone: ToastTone = input.tone ?? "info";
    const durationMs = input.durationMs ?? DEFAULT_DURATIONS[tone];
    const dismissible = input.dismissible ?? true;
    const now = Date.now();
    const existing = get().items;

    const matchIndex = existing.findIndex((item) => {
      if (input.id) {
        return item.id === input.id;
      }
      return (
        makeDedupeKey(item.tone, item.title, item.description) ===
        makeDedupeKey(tone, input.title, input.description)
      );
    });

    if (matchIndex !== -1) {
      const target = existing[matchIndex];
      const updated: ToastItem = {
        ...target,
        tone,
        title: input.title,
        description: input.description,
        durationMs,
        action: input.action,
        dismissible,
        updatedAt: now,
      };
      const next = [...existing];
      next[matchIndex] = updated;
      set({ items: next });
      return updated.id;
    }

    const id = input.id ?? `toast-${++autoIdSeq}`;
    const item: ToastItem = {
      id,
      tone,
      title: input.title,
      description: input.description,
      durationMs,
      action: input.action,
      dismissible,
      updatedAt: now,
    };

    const next = [...existing, item];
    while (next.length > MAX_VISIBLE_TOASTS) {
      const evictIndex = next.findIndex((entry) => entry.tone !== "error");
      next.splice(evictIndex === -1 ? 0 : evictIndex, 1);
    }

    set({ items: next });
    return id;
  },
  dismiss: (id) => {
    if (!id) {
      set({ items: [] });
      return;
    }
    set((state) => ({
      items: state.items.filter((item) => item.id !== id),
    }));
  },
  clear: () => set({ items: [] }),
}));

type ToastOptions = Omit<ToastInput, "tone" | "title">;

export const toast = {
  show: (input: ToastInput) => useToastStore.getState().push(input),
  info: (title: string, options?: ToastOptions) =>
    useToastStore.getState().push({ ...options, tone: "info", title }),
  success: (title: string, options?: ToastOptions) =>
    useToastStore.getState().push({ ...options, tone: "success", title }),
  warning: (title: string, options?: ToastOptions) =>
    useToastStore.getState().push({ ...options, tone: "warning", title }),
  error: (title: string, options?: ToastOptions) =>
    useToastStore.getState().push({ ...options, tone: "error", title }),
  dismiss: (id?: string) => useToastStore.getState().dismiss(id),
  clear: () => useToastStore.getState().clear(),
};

function ToastIcon({ tone }: { tone: ToastTone }) {
  if (tone === "success") {
    return (
      <CheckCircle2
        size={16}
        strokeWidth={1.75}
        className="mt-0.5 shrink-0 text-success"
      />
    );
  }
  if (tone === "warning") {
    return (
      <AlertTriangle
        size={16}
        strokeWidth={1.75}
        className="mt-0.5 shrink-0 text-warning"
      />
    );
  }
  if (tone === "error") {
    return (
      <AlertCircle
        size={16}
        strokeWidth={1.75}
        className="mt-0.5 shrink-0 text-danger"
      />
    );
  }
  return (
    <Info
      size={16}
      strokeWidth={1.75}
      className="mt-0.5 shrink-0 text-accent"
    />
  );
}

function ToastCard({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: string) => void;
}) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || item.durationMs <= 0) return;
    const timer = window.setTimeout(() => {
      onDismiss(item.id);
    }, item.durationMs);
    return () => window.clearTimeout(timer);
  }, [item.durationMs, item.id, item.updatedAt, onDismiss, paused]);

  return (
    <div
      role={item.tone === "error" ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-auto flex w-[340px] max-w-[calc(100vw-24px)] items-start gap-2.5 rounded-[var(--radius-md)] bg-elevated px-3 py-2.5 text-primary shadow-[var(--shadow-toast)] animate-[filo-scale-in_150ms_var(--ease-standard)]"
    >
      <ToastIcon tone={item.tone} />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium leading-snug text-primary">
          {item.title}
        </div>
        {item.description ? (
          <div className="mt-0.5 text-[12px] leading-snug text-secondary">
            {item.description}
          </div>
        ) : null}
        {item.action ? (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => {
                item.action?.onClick();
                onDismiss(item.id);
              }}
              className="inline-flex h-6 cursor-pointer items-center rounded-[var(--radius-sm)] border border-default bg-surface px-2 text-[11px] font-medium text-primary transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
            >
              {item.action.label}
            </button>
          </div>
        ) : null}
      </div>
      {item.dismissible ? (
        <button
          type="button"
          aria-label="关闭提示"
          onClick={() => onDismiss(item.id)}
          className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-0 bg-transparent text-muted transition-colors hover:bg-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
        >
          <X size={14} strokeWidth={1.75} />
        </button>
      ) : null}
    </div>
  );
}

export interface ToasterProps {
  className?: string;
}

export function Toaster({ className }: ToasterProps) {
  const items = useToastStore((state) => state.items);
  const dismiss = useToastStore((state) => state.dismiss);

  if (items.length === 0 || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      aria-live="polite"
      aria-atomic="false"
      className={cn(
        "pointer-events-none fixed right-4 bottom-4 z-[var(--z-toast)] flex flex-col items-end gap-2",
        className,
      )}
    >
      {items.map((item) => (
        <ToastCard key={item.id} item={item} onDismiss={dismiss} />
      ))}
    </div>,
    document.body,
  );
}
