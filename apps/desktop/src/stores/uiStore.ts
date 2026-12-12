import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createSafeStorage } from "./storage";

export type ThemePreference = "system" | "light" | "dark";

export type UiState = {
  theme: ThemePreference;
  commandPaletteOpen: boolean;
  searchFocusTrigger: number;
  pathEditTrigger: number;

  setTheme: (theme: ThemePreference) => void;
  cycleTheme: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  toggleCommandPalette: () => void;
  triggerSearchFocus: () => void;
  triggerPathEdit: () => void;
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
      searchFocusTrigger: 0,
      pathEditTrigger: 0,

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

      triggerSearchFocus: () =>
        set((state) => ({ searchFocusTrigger: state.searchFocusTrigger + 1 })),
      triggerPathEdit: () =>
        set((state) => ({ pathEditTrigger: state.pathEditTrigger + 1 })),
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
export const selectSearchFocusTrigger = (s: UiState) => s.searchFocusTrigger;
export const selectPathEditTrigger = (s: UiState) => s.pathEditTrigger;
