import { useEffect, useRef } from "react";
import {
  useBrowserPrefsStore,
  useNavigationStore,
  useUiStore,
} from "@/stores";

export type GlobalShortcutHandlers = {
  onCommandPalette?: () => void;
  onEditPath?: () => void;
  onFocusFilter?: () => void;
  onToggleSidebar?: () => void;
  onToggleInspector?: () => void;
  onBack?: () => void;
  onForward?: () => void;
  onNewFolder?: () => void;
  onOpenSettings?: () => void;
  onCopy?: () => void;
  onCut?: () => void;
  onPaste?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
};

export type UseGlobalShortcutsOptions = {
  enabled?: boolean;
  handlers?: GlobalShortcutHandlers;
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      "input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='textbox']",
    ),
  );
}

function hasOpenOverlay(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      "dialog[open], [role='dialog'][data-open='true'], [role='dialog'], [role='menu'], details[open]",
    ),
  );
}

function hasOpenBlockingDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      "dialog[open], [role='dialog'][data-open='true']:not([data-command-palette='true'])",
    ),
  );
}

/**
 * Ref-backed & store-backed global keyboard shortcut listener (zero stale closures).
 *
 * Supported shortcuts (`Mod` = Cmd on macOS, Ctrl on Windows/Linux):
 * - `Mod+K`: Toggle command palette
 * - `Mod+L`: Focus/edit path bar
 * - `Mod+F`: Focus filter input
 * - `Mod+B`: Toggle sidebar
 * - `Mod+I`: Toggle inspector panel
 * - `Mod+[` / `Mod+]`: Navigate back / forward
 * - `Mod+Shift+N`: New folder
 * - `Mod+,`: Open settings
 * - `Mod+C` / `Mod+X` / `Mod+V`: Copy / cut / paste (browser page only)
 * - `F2`: Rename selected entry (browser page only)
 * - `Mod+Backspace`: Delete selected entries (browser page only)
 */
export function useGlobalShortcuts(
  options: UseGlobalShortcutsOptions = {},
): void {
  const { enabled = true, handlers } = options;
  const handlersRef = useRef<GlobalShortcutHandlers | undefined>(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;

      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const currentHandlers = handlersRef.current;
      const ui = useUiStore.getState();
      const nav = useNavigationStore.getState();
      const prefs = useBrowserPrefsStore.getState();

      // Cmd/Ctrl+K works even when focused inside inputs or when command palette is open.
      if (mod && !event.altKey && !event.shiftKey && key === "k") {
        if (!ui.commandPaletteOpen && hasOpenBlockingDialog()) return;
        event.preventDefault();
        if (currentHandlers?.onCommandPalette) {
          currentHandlers.onCommandPalette();
        } else {
          ui.toggleCommandPalette();
        }
        return;
      }

      // Do not hijack shortcuts while command palette, dialogs, menus, or inputs are active.
      if (ui.commandPaletteOpen || hasOpenOverlay()) {
        return;
      }
      if (isEditableElement(event.target)) {
        return;
      }

      // F2 -> Rename (browser only)
      if (!mod && !event.altKey && !event.shiftKey && event.key === "F2") {
        if (nav.page === "browser" && currentHandlers?.onRename) {
          event.preventDefault();
          currentHandlers.onRename();
        }
        return;
      }

      if (!mod || event.altKey) return;

      // Mod+Shift+N -> New folder
      if (event.shiftKey && key === "n") {
        if (nav.page === "browser" && currentHandlers?.onNewFolder) {
          event.preventDefault();
          currentHandlers.onNewFolder();
        }
        return;
      }

      if (event.shiftKey) return;

      switch (key) {
        case "l": {
          event.preventDefault();
          if (currentHandlers?.onEditPath) currentHandlers.onEditPath();
          else ui.triggerPathEdit();
          break;
        }
        case "f": {
          event.preventDefault();
          if (currentHandlers?.onFocusFilter) currentHandlers.onFocusFilter();
          else ui.triggerSearchFocus();
          break;
        }
        case "b": {
          event.preventDefault();
          if (currentHandlers?.onToggleSidebar) {
            currentHandlers.onToggleSidebar();
          } else {
            prefs.toggleSidebarCollapsed();
          }
          break;
        }
        case "i": {
          event.preventDefault();
          if (currentHandlers?.onToggleInspector) {
            currentHandlers.onToggleInspector();
          } else {
            prefs.toggleDetails();
          }
          break;
        }
        case "[": {
          event.preventDefault();
          if (currentHandlers?.onBack) currentHandlers.onBack();
          else nav.goBack();
          break;
        }
        case "]": {
          event.preventDefault();
          if (currentHandlers?.onForward) currentHandlers.onForward();
          else nav.goForward();
          break;
        }
        case ",": {
          event.preventDefault();
          if (currentHandlers?.onOpenSettings) currentHandlers.onOpenSettings();
          else nav.setPage("settings");
          break;
        }
        case "c": {
          if (nav.page !== "browser" || event.repeat) return;
          if (window.getSelection()?.toString()) return;
          if (currentHandlers?.onCopy) {
            event.preventDefault();
            currentHandlers.onCopy();
          }
          break;
        }
        case "x": {
          if (nav.page !== "browser" || event.repeat) return;
          if (currentHandlers?.onCut) {
            event.preventDefault();
            currentHandlers.onCut();
          }
          break;
        }
        case "v": {
          if (nav.page !== "browser" || event.repeat) return;
          if (currentHandlers?.onPaste) {
            event.preventDefault();
            currentHandlers.onPaste();
          }
          break;
        }
        case "backspace": {
          if (nav.page !== "browser" || event.repeat) return;
          if (currentHandlers?.onDelete) {
            event.preventDefault();
            currentHandlers.onDelete();
          }
          break;
        }
        default:
          break;
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
}
