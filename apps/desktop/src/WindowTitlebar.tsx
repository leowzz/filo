import { useEffect, useState, type ReactNode } from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { LogicalPosition } from "@tauri-apps/api/dpi";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@/lib/ipc";
import { cn } from "@/ui";
import { useWindowMenu, windowsDesktop } from "./windowChrome";

export function WindowTitlebar({ children }: { children?: ReactNode }) {
  const menus = useWindowMenu((state) => state.items);
  const [maximized, setMaximized] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const enabled = windowsDesktop && isTauri();

  useEffect(() => {
    if (!enabled) return;
    const appWindow = getCurrentWindow();
    let disposed = false;
    const sync = async () => {
      const value = await appWindow.isMaximized();
      if (!disposed) setMaximized(value);
    };
    const changed = () => setFullscreen(!!document.fullscreenElement);
    changed();
    void sync();
    const resized = appWindow.onResized(() => void sync());
    document.addEventListener("fullscreenchange", changed);
    return () => {
      disposed = true;
      void resized.then((unlisten) => unlisten());
      document.removeEventListener("fullscreenchange", changed);
    };
  }, [enabled]);

  if (!enabled) return null;

  const restore = fullscreen || maximized;

  return (
    <header
      className={cn(
        "flex h-9 shrink-0 items-center justify-between border-b border-subtle bg-canvas text-[12px] text-secondary select-none",
        !children && "window-titlebar-default",
      )}
      data-tauri-drag-region
    >
      <nav
        className="flex h-full items-center pl-1.5"
        aria-label="应用菜单"
        data-tauri-drag-region
      >
        {menus.map(({ label, menu }) => (
          <button
            key={menu.id}
            type="button"
            aria-haspopup="menu"
            className="inline-flex h-7 cursor-pointer items-center rounded-[var(--radius-xs)] border-0 bg-transparent px-2 text-[12px] text-secondary transition-colors hover:bg-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
            onClick={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              void menu.popup(new LogicalPosition(bounds.left, bounds.bottom));
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                event.currentTarget.click();
              } else if (
                event.key === "ArrowLeft" ||
                event.key === "ArrowRight"
              ) {
                event.preventDefault();
                const buttons = Array.from(
                  event.currentTarget.parentElement!.querySelectorAll("button"),
                );
                const index = buttons.indexOf(event.currentTarget);
                buttons[
                  (index +
                    (event.key === "ArrowRight" ? 1 : -1) +
                    buttons.length) %
                    buttons.length
                ].focus();
              }
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <div
        className="min-w-0 flex-1 truncate px-3 text-center text-[12px] font-medium text-secondary"
        data-tauri-drag-region
      >
        {children ?? "Filo · 菲洛"}
      </div>
      <div
        className="flex h-full items-center"
        role="group"
        aria-label="窗口控制"
      >
        <button
          type="button"
          aria-label="最小化"
          title="最小化"
          className="inline-flex h-full w-11 cursor-pointer items-center justify-center border-0 bg-transparent text-secondary transition-colors hover:bg-hover hover:text-primary"
          onClick={() => void getCurrentWindow().minimize()}
        >
          <Minus size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={restore ? "还原" : "最大化"}
          title={restore ? "还原" : "最大化"}
          className="inline-flex h-full w-11 cursor-pointer items-center justify-center border-0 bg-transparent text-secondary transition-colors hover:bg-hover hover:text-primary"
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            else void getCurrentWindow().toggleMaximize();
          }}
        >
          {restore ? (
            <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Square size={12} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          aria-label="关闭窗口"
          title="关闭窗口"
          className="inline-flex h-full w-11 cursor-pointer items-center justify-center border-0 bg-transparent text-secondary transition-colors hover:bg-danger hover:text-white"
          onClick={() => void getCurrentWindow().close()}
        >
          <X size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
