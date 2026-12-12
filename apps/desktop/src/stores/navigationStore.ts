import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { EntrySort } from "@/types";
import { createSafeStorage } from "./storage";

export type AppPage =
  | "overview"
  | "browser"
  | "review"
  | "import"
  | "transfers"
  | "settings";

export type SortDirection = "asc" | "desc";

export type VolumeSortPref = {
  sort: EntrySort;
  sortDir: SortDirection;
};

export type NavigationLocation = {
  volumeId: string;
  path: string;
};

export const MAX_HISTORY_ENTRIES = 100;

function normalizeLogicalPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function sameLocation(
  a: NavigationLocation | undefined,
  b: NavigationLocation,
): boolean {
  return Boolean(a && a.volumeId === b.volumeId && a.path === b.path);
}

function defaultDirectionForSort(sort: EntrySort): SortDirection {
  return sort === "size" || sort === "modified" ? "desc" : "asc";
}

export type NavigationState = {
  page: AppPage;
  history: NavigationLocation[];
  historyIndex: number;
  /** Per-volume sort preferences so S3 volumes never clobber local sort order. */
  volumeSorts: Record<string, VolumeSortPref>;
  /** Remember which review surface opened Settings so the user can jump back. */
  returnFromReview: AppPage | null;

  setPage: (page: AppPage) => void;
  navigate: (location: NavigationLocation) => void;
  step: (delta: number) => void;
  goBack: () => void;
  goForward: () => void;
  setVolumeSort: (
    volumeId: string,
    sort: EntrySort,
    sortDir?: SortDirection,
  ) => void;
  toggleVolumeSort: (volumeId: string, column: EntrySort) => void;
  openSettingsFromReview: (origin?: AppPage) => void;
  returnToReview: () => void;
  resetVolumeRoot: (volumeId: string) => void;
  removeVolume: (volumeId: string) => void;
};

type PersistedNavigation = Pick<NavigationState, "volumeSorts">;

export const useNavigationStore = create<NavigationState>()(
  persist(
    (set) => ({
      page: "overview",
      history: [],
      historyIndex: -1,
      volumeSorts: {},
      returnFromReview: null,

      setPage: (page) =>
        set((state) => ({
          page,
          returnFromReview: page === "settings" ? state.returnFromReview : null,
        })),

      navigate: (rawLocation) =>
        set((state) => {
          const location: NavigationLocation = {
            volumeId: rawLocation.volumeId,
            path: normalizeLogicalPath(rawLocation.path),
          };
          const current = state.history[state.historyIndex];
          // Deduplicate consecutive identical locations while still activating browser page.
          if (sameLocation(current, location)) {
            if (state.page === "browser" && state.returnFromReview === null) {
              return state;
            }
            return { page: "browser", returnFromReview: null };
          }

          const truncated = state.history.slice(0, state.historyIndex + 1);
          truncated.push(location);
          const overflow = Math.max(0, truncated.length - MAX_HISTORY_ENTRIES);
          const nextHistory = overflow > 0 ? truncated.slice(overflow) : truncated;

          return {
            page: "browser",
            returnFromReview: null,
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
          };
        }),

      step: (delta) =>
        set((state) => {
          if (state.history.length === 0 || delta === 0) return state;
          const nextIndex = Math.max(
            0,
            Math.min(state.history.length - 1, state.historyIndex + delta),
          );
          if (nextIndex === state.historyIndex && state.page === "browser") {
            return state;
          }
          return {
            page: "browser",
            returnFromReview: null,
            historyIndex: nextIndex,
          };
        }),

      goBack: () =>
        set((state) => {
          if (state.historyIndex <= 0) return state;
          return {
            page: "browser",
            returnFromReview: null,
            historyIndex: state.historyIndex - 1,
          };
        }),

      goForward: () =>
        set((state) => {
          if (
            state.historyIndex < 0 ||
            state.historyIndex >= state.history.length - 1
          ) {
            return state;
          }
          return {
            page: "browser",
            returnFromReview: null,
            historyIndex: state.historyIndex + 1,
          };
        }),

      setVolumeSort: (volumeId, sort, sortDir) =>
        set((state) => {
          if (!volumeId) return state;
          const nextDir = sortDir ?? defaultDirectionForSort(sort);
          const current = state.volumeSorts[volumeId];
          if (current?.sort === sort && current.sortDir === nextDir) {
            return state;
          }
          return {
            volumeSorts: {
              ...state.volumeSorts,
              [volumeId]: { sort, sortDir: nextDir },
            },
          };
        }),

      toggleVolumeSort: (volumeId, column) =>
        set((state) => {
          if (!volumeId) return state;
          const current = state.volumeSorts[volumeId];
          const nextDir: SortDirection =
            current?.sort === column
              ? current.sortDir === "asc"
                ? "desc"
                : "asc"
              : defaultDirectionForSort(column);
          return {
            volumeSorts: {
              ...state.volumeSorts,
              [volumeId]: { sort: column, sortDir: nextDir },
            },
          };
        }),

      openSettingsFromReview: (origin) =>
        set((state) => {
          const from = origin ?? (state.page === "review" ? "review" : null);
          if (!from) return { page: "settings" };
          return { page: "settings", returnFromReview: from };
        }),

      returnToReview: () =>
        set((state) =>
          state.returnFromReview
            ? { page: state.returnFromReview, returnFromReview: null }
            : state,
        ),

      resetVolumeRoot: (volumeId) =>
        set((state) => ({
          history: state.history.map((loc) =>
            loc.volumeId === volumeId ? { ...loc, path: "" } : loc,
          ),
        })),

      removeVolume: (volumeId) =>
        set((state) => {
          const currentRemoved =
            state.history[state.historyIndex]?.volumeId === volumeId;
          const history = state.history.filter(
            (loc) => loc.volumeId !== volumeId,
          );
          const keptBeforeOrAt = state.history
            .slice(0, state.historyIndex + 1)
            .filter((loc) => loc.volumeId !== volumeId).length;
          const nextSorts = { ...state.volumeSorts };
          delete nextSorts[volumeId];
          return {
            history,
            historyIndex: history.length > 0 ? Math.max(0, keptBeforeOrAt - 1) : -1,
            page:
              currentRemoved && state.page === "browser"
                ? "overview"
                : state.page,
            volumeSorts: nextSorts,
          };
        }),
    }),
    {
      name: "filo.navigation.v1",
      storage: createSafeStorage<PersistedNavigation>(),
      partialize: (state) => ({ volumeSorts: state.volumeSorts }),
    },
  ),
);

// Atomic selectors for zero-waste subscriptions.
export const selectActivePage = (s: NavigationState) => s.page;
export const selectCurrentLocation = (
  s: NavigationState,
): NavigationLocation | null => s.history[s.historyIndex] ?? null;
export const selectActiveVolumeId = (s: NavigationState): string | null =>
  s.history[s.historyIndex]?.volumeId ?? null;
export const selectActivePath = (s: NavigationState): string =>
  s.history[s.historyIndex]?.path ?? "";
export const selectCanGoBack = (s: NavigationState): boolean =>
  s.historyIndex > 0;
export const selectCanGoForward = (s: NavigationState): boolean =>
  s.historyIndex >= 0 && s.historyIndex < s.history.length - 1;
export const selectVolumeSort =
  (volumeId: string | null, fallback: VolumeSortPref = { sort: "name", sortDir: "asc" }) =>
  (s: NavigationState): VolumeSortPref =>
    (volumeId ? s.volumeSorts[volumeId] : undefined) ?? fallback;
