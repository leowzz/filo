import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Entry, Locator } from "@/types";
import { createSafeStorage } from "./storage";

export type ThemePreference = "system" | "light" | "dark";

export type ActiveDialog =
  | null
  | { kind: "add-storage" }
  | { kind: "edit-location"; volumeId: string }
  | { kind: "remove-location"; volumeId: string }
  | { kind: "s3-storage"; volumeId: string | null }
  | { kind: "remote-storage"; volumeId: string | null }
  | {
      kind: "s3-manager";
      volumeId: string;
      locator: Locator;
      isObject: boolean;
    }
  | { kind: "new-folder"; parent: Locator }
  | { kind: "rename"; entry: Entry }
  | { kind: "delete"; entries: Entry[] }
  | { kind: "preview"; entries: Entry[]; siblings: Entry[] }
  | { kind: "content-search"; parent: Locator }
  | { kind: "transfer"; mode: "copy" | "move"; entries: Entry[] }
  | { kind: "upload"; parent: Locator; paths?: string[] }
  | { kind: "photo-import" }
  | { kind: "credentials"; mode: "unlock" | "connection"; reference?: string };

export type ToastTone = "info" | "success" | "warning" | "error";

export type ToastItem = {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
  durationMs?: number;
};

let toastCounter = 0;

export type UiState = {
  theme: ThemePreference;
  commandPaletteOpen: boolean;
  activeDialog: ActiveDialog;
  searchFocusTrigger: number;
  pathEditTrigger: number;
  toasts: ToastItem[];

  setTheme: (theme: ThemePreference) => void;
  cycleTheme: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  toggleCommandPalette: () => void;
  openDialog: (dialog: Exclude<ActiveDialog, null>) => void;
  closeDialog: () => void;
  triggerSearchFocus: () => void;
  triggerPathEdit: () => void;
  pushToast: (toast: Omit<ToastItem, "id">) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
};

type PersistedUi = Pick<UiState, "theme">;

const THEME_CYCLE: ThemePreference[] = ["system", "light", "dark"];
const THEME_PREPAINT_KEY = "filo.theme";

function mirrorPrepaintTheme(theme: ThemePreference): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(THEME_PREPAINT_KEY, theme);
  } catch {
    // Ignore restricted storage contexts.
  }
}

function readInitialTheme(): ThemePreference {
  if (typeof localStorage === "undefined") return "system";
  try {
    const saved = localStorage.getItem(THEME_PREPAINT_KEY);
    if (saved === "system" || saved === "light" || saved === "dark") {
      return saved;
    }
  } catch {
    // Ignore restricted storage contexts.
  }
  return "system";
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: readInitialTheme(),
      commandPaletteOpen: false,
      activeDialog: null,
      searchFocusTrigger: 0,
      pathEditTrigger: 0,
      toasts: [],

      setTheme: (theme) => {
        mirrorPrepaintTheme(theme);
        set({ theme });
      },
      cycleTheme: () =>
        set((state) => {
          const idx = THEME_CYCLE.indexOf(state.theme);
          const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
          mirrorPrepaintTheme(next);
          return { theme: next };
        }),

      setCommandPaletteOpen: (commandPaletteOpen) =>
        set({ commandPaletteOpen }),
      toggleCommandPalette: () =>
        set((state) => ({ commandPaletteOpen: !state.commandPaletteOpen })),

      openDialog: (activeDialog) =>
        set({ activeDialog, commandPaletteOpen: false }),
      closeDialog: () => set({ activeDialog: null }),

      triggerSearchFocus: () =>
        set((state) => ({ searchFocusTrigger: state.searchFocusTrigger + 1 })),
      triggerPathEdit: () =>
        set((state) => ({ pathEditTrigger: state.pathEditTrigger + 1 })),

      pushToast: (toast) => {
        toastCounter += 1;
        const id = `toast-${toastCounter}`;
        set((state) => ({
          toasts: [...state.toasts.slice(-4), { ...toast, id }],
        }));
        return id;
      },
      dismissToast: (id) =>
        set((state) => ({
          toasts: state.toasts.filter((item) => item.id !== id),
        })),
      clearToasts: () => set({ toasts: [] }),
    }),
    {
      name: "filo.ui.v1",
      storage: createSafeStorage<PersistedUi>(),
      partialize: (s) => ({ theme: s.theme }),
    },
  ),
);

export const selectTheme = (s: UiState) => s.theme;
export const selectCommandPaletteOpen = (s: UiState) => s.commandPaletteOpen;
export const selectActiveDialog = (s: UiState) => s.activeDialog;
export const selectSearchFocusTrigger = (s: UiState) => s.searchFocusTrigger;
export const selectPathEditTrigger = (s: UiState) => s.pathEditTrigger;
export const selectToasts = (s: UiState) => s.toasts;
