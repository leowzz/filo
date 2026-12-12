import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Info, X } from "lucide-react";

function noticeContainer() {
  let container = document.getElementById("floating-notices");
  if (!container) {
    container = document.createElement("div");
    container.id = "floating-notices";
    container.className =
      "pointer-events-none fixed left-1/2 bottom-9 z-[var(--z-toast)] flex -translate-x-1/2 flex-col items-center gap-2";
    document.body.append(container);
  }
  return container;
}

/** Notifications never participate in a file or transfer list's layout. */
export function FloatingNotice({
  children,
  duration = 4500,
  onDismiss,
}: {
  children: ReactNode;
  duration?: number;
  onDismiss?: () => void;
}) {
  const [visible, setVisible] = useState(true);
  const [paused, setPaused] = useState(false);

  const expire = useEffectEvent(() => {
    setVisible(false);
    onDismiss?.();
  });

  useEffect(() => {
    if (!duration || paused) return;
    const timer = window.setTimeout(expire, duration);
    return () => window.clearTimeout(timer);
  }, [duration, paused]);

  if (!visible || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-auto flex max-w-[min(420px,calc(100vw-32px))] items-center gap-2.5 rounded-[var(--radius-md)] bg-elevated px-3 py-2.5 text-[13px] text-primary shadow-[var(--shadow-toast)] animate-[filo-scale-in_150ms_var(--ease-standard)]"
    >
      <Info
        size={15}
        strokeWidth={1.75}
        aria-hidden="true"
        className="shrink-0 text-accent"
      />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 leading-snug text-primary [&_button]:inline-flex [&_button]:h-6 [&_button]:cursor-pointer [&_button]:items-center [&_button]:rounded-[var(--radius-sm)] [&_button]:border [&_button]:border-default [&_button]:bg-surface [&_button]:px-2 [&_button]:text-[11px] [&_button]:font-medium [&_button]:text-primary [&_button]:transition-colors [&_button:hover]:bg-hover">
        {children}
      </div>
      <button
        type="button"
        aria-label="关闭提示"
        onClick={() => {
          setVisible(false);
          onDismiss?.();
        }}
        className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-0 bg-transparent text-muted transition-colors hover:bg-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
      >
        <X size={14} strokeWidth={1.75} />
      </button>
    </div>,
    noticeContainer(),
  );
}
