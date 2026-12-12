import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { EntrySort } from "@/types";
import type { SortDirection } from "./navigationStore";
import { createSafeStorage } from "./storage";

export const SIDEBAR_WIDTH_MIN = 188;
export const SIDEBAR_WIDTH_MAX = 300;
export const SIDEBAR_WIDTH_DEFAULT = 220;

export const INSPECTOR_WIDTH_MIN = 240;
export const INSPECTOR_WIDTH_MAX = 380;
export const INSPECTOR_WIDTH_DEFAULT = 280;

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_WIDTH_DEFAULT;
  return Math.round(
    Math.max(SIDEBAR_WIDTH_MIN, Math.min(SIDEBAR_WIDTH_MAX, width)),
  );
}

export function clampInspectorWidth(width: number): number {
  if (!Number.isFinite(width)) return INSPECTOR_WIDTH_DEFAULT;
  return Math.round(
    Math.max(INSPECTOR_WIDTH_MIN, Math.min(INSPECTOR_WIDTH_MAX, width)),
  );
}

export type AutoRefreshPrefs = {
  local: boolean;
  remote: boolean;
};

export type BrowserPrefsState = {
  showHidden: boolean;
  showDetails: boolean;
  useGroups: boolean;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  inspectorWidth: number;
  autoRefreshEnabled: AutoRefreshPrefs;
  defaultSort: EntrySort;
  defaultSortDir: SortDirection;

  toggleHidden: () => void;
  setShowHidden: (show: boolean) => void;
  toggleDetails: () => void;
  setShowDetails: (show: boolean) => void;
  toggleGroups: () => void;
  setUseGroups: (useGroups: boolean) => void;
  setSidebarWidth: (width: number) => void;
  toggleSidebarCollapsed: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setInspectorWidth: (width: number) => void;
  setAutoRefresh: (scope: "local" | "remote", enabled: boolean) => void;
  setDefaultSort: (sort: EntrySort, sortDir?: SortDirection) => void;
  resetPrefs: () => void;
};

const defaultBrowserPrefs = {
  showHidden: false,
  showDetails: false,
  useGroups: false,
  sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
  sidebarCollapsed: false,
  inspectorWidth: INSPECTOR_WIDTH_DEFAULT,
  autoRefreshEnabled: { local: true, remote: false },
  defaultSort: "name" as EntrySort,
  defaultSortDir: "asc" as SortDirection,
};

type PersistedBrowserPrefs = typeof defaultBrowserPrefs;

export const useBrowserPrefsStore = create<BrowserPrefsState>()(
  persist(
    (set) => ({
      ...defaultBrowserPrefs,

      toggleHidden: () => set((s) => ({ showHidden: !s.showHidden })),
      setShowHidden: (showHidden) => set({ showHidden }),

      toggleDetails: () => set((s) => ({ showDetails: !s.showDetails })),
      setShowDetails: (showDetails) => set({ showDetails }),

      toggleGroups: () => set((s) => ({ useGroups: !s.useGroups })),
      setUseGroups: (useGroups) => set({ useGroups }),

      setSidebarWidth: (width) =>
        set({ sidebarWidth: clampSidebarWidth(width) }),
      toggleSidebarCollapsed: () =>
        set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),

      setInspectorWidth: (width) =>
        set({ inspectorWidth: clampInspectorWidth(width) }),

      setAutoRefresh: (scope, enabled) =>
        set((s) => ({
          autoRefreshEnabled: {
            ...s.autoRefreshEnabled,
            [scope]: enabled,
          },
        })),

      setDefaultSort: (defaultSort, sortDir) =>
        set((s) => ({
          defaultSort,
          defaultSortDir: sortDir ?? s.defaultSortDir,
        })),

      resetPrefs: () => set({ ...defaultBrowserPrefs }),
    }),
    {
      name: "filo.browser-prefs.v1",
      storage: createSafeStorage<PersistedBrowserPrefs>(),
      partialize: (s) => ({
        showHidden: s.showHidden,
        showDetails: s.showDetails,
        useGroups: s.useGroups,
        sidebarWidth: s.sidebarWidth,
        sidebarCollapsed: s.sidebarCollapsed,
        inspectorWidth: s.inspectorWidth,
        autoRefreshEnabled: s.autoRefreshEnabled,
        defaultSort: s.defaultSort,
        defaultSortDir: s.defaultSortDir,
      }),
      merge: (persisted, current) => {
        const raw = (persisted ?? {}) as Partial<PersistedBrowserPrefs>;
        return {
          ...current,
          ...raw,
          sidebarWidth: clampSidebarWidth(
            raw.sidebarWidth ?? current.sidebarWidth,
          ),
          inspectorWidth: clampInspectorWidth(
            raw.inspectorWidth ?? current.inspectorWidth,
          ),
          autoRefreshEnabled: {
            local:
              raw.autoRefreshEnabled?.local ?? current.autoRefreshEnabled.local,
            remote:
              raw.autoRefreshEnabled?.remote ??
              current.autoRefreshEnabled.remote,
          },
        };
      },
    },
  ),
);

export const selectShowHidden = (s: BrowserPrefsState) => s.showHidden;
export const selectShowDetails = (s: BrowserPrefsState) => s.showDetails;
export const selectUseGroups = (s: BrowserPrefsState) => s.useGroups;
export const selectSidebarWidth = (s: BrowserPrefsState) => s.sidebarWidth;
export const selectSidebarCollapsed = (s: BrowserPrefsState) =>
  s.sidebarCollapsed;
export const selectInspectorWidth = (s: BrowserPrefsState) => s.inspectorWidth;
export const selectAutoRefreshEnabled = (s: BrowserPrefsState) =>
  s.autoRefreshEnabled;
export const selectDefaultSort = (s: BrowserPrefsState) => s.defaultSort;
