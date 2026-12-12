import { create } from "zustand";
import {
  MAX_HISTORY_ENTRIES,
  useBrowserPrefsStore,
  useClipboardStore,
  useNavigationStore,
  type AppPage,
  type VolumeSortPref,
} from "@/stores";
import { useFolderFavorites } from "./folderFavorites";
import type { ClipboardMode, FileClipboard } from "./fileClipboard";
import type { Entry, EntrySort, SortDirection } from "./types";

type Location = { volumeId: string; path: string };
type BrowserPage =
  | "overview"
  | "browser"
  | "transfers"
  | "settings"
  | "photo-library"
  | "photo-import"
  | "photo-review";

type BrowserPreferences = {
  showHidden: boolean;
  showDetails: boolean;
  useGroups: boolean;
  sort: EntrySort;
  sortDir?: SortDirection;
};

const preferencesKey = "filo.browser-preferences";
const defaultPreferences: BrowserPreferences = {
  showHidden: false,
  showDetails: false,
  useGroups: false,
  sort: "name",
  sortDir: "asc",
};

function defaultDirectionForSort(sort: EntrySort): SortDirection {
  return sort === "size" || sort === "modified" ? "desc" : "asc";
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function toNavPage(page: BrowserPage): AppPage {
  if (page === "photo-library" || page === "photo-review") return "review";
  if (page === "photo-import") return "import";
  return page;
}

function readLegacyPreferences(): BrowserPreferences {
  if (typeof localStorage === "undefined") return defaultPreferences;
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(preferencesKey) ?? "null",
    );
    if (!value || typeof value !== "object") return defaultPreferences;
    const input = value as Partial<BrowserPreferences>;
    const sort: EntrySort =
      input.sort === "provider" ||
      input.sort === "name" ||
      input.sort === "size" ||
      input.sort === "modified"
        ? input.sort
        : defaultPreferences.sort;
    const sortDir: SortDirection =
      input.sortDir === "asc" || input.sortDir === "desc"
        ? input.sortDir
        : defaultDirectionForSort(sort);
    return {
      showHidden:
        typeof input.showHidden === "boolean"
          ? input.showHidden
          : defaultPreferences.showHidden,
      showDetails:
        typeof input.showDetails === "boolean"
          ? input.showDetails
          : defaultPreferences.showDetails,
      useGroups: input.useGroups === true,
      sort,
      sortDir,
    };
  } catch {
    return defaultPreferences;
  }
}

function writeLegacyPreferences(value: BrowserPreferences) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(preferencesKey, JSON.stringify(value));
  } catch {
    // Preferences are a convenience; restricted storage should not break browsing.
  }
}

function bootstrapPrefs(): BrowserPreferences {
  const legacy = readLegacyPreferences();
  const hasNewStore =
    typeof localStorage !== "undefined" &&
    localStorage.getItem("filo.browser-prefs.v1") !== null;
  if (hasNewStore) {
    const prefs = useBrowserPrefsStore.getState();
    return {
      showHidden: prefs.showHidden,
      showDetails: prefs.showDetails,
      useGroups: prefs.useGroups,
      sort: prefs.defaultSort,
      sortDir: prefs.defaultSortDir,
    };
  }
  useBrowserPrefsStore.setState({
    showHidden: legacy.showHidden,
    showDetails: legacy.showDetails,
    useGroups: legacy.useGroups,
    defaultSort: legacy.sort,
    defaultSortDir: legacy.sortDir ?? defaultDirectionForSort(legacy.sort),
  });
  return legacy;
}

const initialPrefs = bootstrapPrefs();
const initialVolumeSorts = useNavigationStore.getState().volumeSorts;

function resolveSortForVolume(
  volumeId: string | undefined,
  volumeSorts: Record<string, VolumeSortPref>,
  fallbackSort?: EntrySort,
): VolumeSortPref {
  if (volumeId && volumeSorts[volumeId]) {
    return volumeSorts[volumeId];
  }
  const prefs = useBrowserPrefsStore.getState();
  if (fallbackSort) {
    return {
      sort: fallbackSort,
      sortDir: defaultDirectionForSort(fallbackSort),
    };
  }
  return {
    sort: prefs.defaultSort,
    sortDir: prefs.defaultSortDir,
  };
}

type State = {
  page: BrowserPage;
  history: Location[];
  index: number;
  showHidden: boolean;
  showDetails: boolean;
  useGroups: boolean;
  sort: EntrySort;
  sortDir: SortDirection;
  volumeSorts: Record<string, VolumeSortPref>;
  clipboard: FileClipboard | null;
  reviewSettingsFrom: "photo-library" | "photo-review" | null;
  openReviewSettings: () => void;
  returnToReview: () => void;
  navigate: (
    location: Location,
    options?: { defaultSort?: EntrySort },
  ) => void;
  step: (delta: number) => void;
  setPage: (page: BrowserPage) => void;
  toggleHidden: () => void;
  toggleDetails: () => void;
  toggleGroups: () => void;
  setSort: (sort: EntrySort, sortDir?: SortDirection) => void;
  toggleSort: (column: EntrySort) => void;
  setSortDir: (sortDir: SortDirection) => void;
  setClipboard: (entries: Entry[], mode: ClipboardMode) => void;
  clearClipboard: () => void;
  resetVolumeRoot: (volumeId: string) => void;
  removeVolume: (volumeId: string) => void;
};

export const useBrowser = create<State>((set, get) => ({
  page: "overview",
  history: [],
  index: -1,
  showHidden: initialPrefs.showHidden,
  showDetails: initialPrefs.showDetails,
  useGroups: initialPrefs.useGroups,
  sort: initialPrefs.sort,
  sortDir: initialPrefs.sortDir ?? defaultDirectionForSort(initialPrefs.sort),
  volumeSorts: { ...initialVolumeSorts },
  clipboard: null,
  reviewSettingsFrom: null,

  openReviewSettings: () =>
    set((state) => {
      if (state.page !== "photo-library" && state.page !== "photo-review") {
        return state;
      }
      useNavigationStore.getState().openSettingsFromReview("review");
      return { page: "settings", reviewSettingsFrom: state.page };
    }),

  returnToReview: () =>
    set((state) => {
      if (!state.reviewSettingsFrom) return state;
      useNavigationStore.getState().setPage("review");
      return { page: state.reviewSettingsFrom, reviewSettingsFrom: null };
    }),

  navigate: (rawLocation, options) =>
    set((state) => {
      const location: Location = {
        volumeId: rawLocation.volumeId,
        path: normalizePath(rawLocation.path),
      };
      const current = state.history[state.index];
      const nextSortPref = resolveSortForVolume(
        location.volumeId,
        state.volumeSorts,
        options?.defaultSort,
      );

      // Sync navigationStore so global shortcuts and shared hooks stay aligned.
      useNavigationStore.getState().navigate(location);

      // Deduplicate consecutive identical locations while activating browser page.
      if (
        current &&
        current.volumeId === location.volumeId &&
        current.path === location.path
      ) {
        return {
          page: "browser",
          reviewSettingsFrom: null,
          sort: nextSortPref.sort,
          sortDir: nextSortPref.sortDir,
        };
      }

      const truncated = state.history.slice(0, state.index + 1);
      truncated.push(location);
      const overflow = Math.max(0, truncated.length - MAX_HISTORY_ENTRIES);
      const nextHistory = overflow > 0 ? truncated.slice(overflow) : truncated;

      return {
        page: "browser",
        reviewSettingsFrom: null,
        history: nextHistory,
        index: nextHistory.length - 1,
        sort: nextSortPref.sort,
        sortDir: nextSortPref.sortDir,
      };
    }),

  step: (delta) =>
    set((state) => {
      if (state.history.length === 0 || delta === 0) return state;
      const nextIndex = Math.max(
        0,
        Math.min(state.history.length - 1, state.index + delta),
      );
      const target = state.history[nextIndex];
      const nextSortPref = resolveSortForVolume(
        target?.volumeId,
        state.volumeSorts,
      );
      useNavigationStore.getState().step(delta);
      return {
        page: "browser",
        reviewSettingsFrom: null,
        index: nextIndex,
        sort: nextSortPref.sort,
        sortDir: nextSortPref.sortDir,
      };
    }),

  setPage: (page) =>
    set((state) => {
      useNavigationStore.getState().setPage(toNavPage(page));
      return {
        page,
        reviewSettingsFrom:
          page === "settings" ? state.reviewSettingsFrom : null,
      };
    }),

  toggleHidden: () =>
    set((state) => {
      const showHidden = !state.showHidden;
      useBrowserPrefsStore.getState().setShowHidden(showHidden);
      writeLegacyPreferences({
        showHidden,
        showDetails: state.showDetails,
        useGroups: state.useGroups,
        sort: useBrowserPrefsStore.getState().defaultSort,
        sortDir: useBrowserPrefsStore.getState().defaultSortDir,
      });
      return { showHidden };
    }),

  toggleDetails: () =>
    set((state) => {
      const showDetails = !state.showDetails;
      useBrowserPrefsStore.getState().setShowDetails(showDetails);
      writeLegacyPreferences({
        showHidden: state.showHidden,
        showDetails,
        useGroups: state.useGroups,
        sort: useBrowserPrefsStore.getState().defaultSort,
        sortDir: useBrowserPrefsStore.getState().defaultSortDir,
      });
      return { showDetails };
    }),

  toggleGroups: () =>
    set((state) => {
      const useGroups = !state.useGroups;
      useBrowserPrefsStore.getState().setUseGroups(useGroups);
      writeLegacyPreferences({
        showHidden: state.showHidden,
        showDetails: state.showDetails,
        useGroups,
        sort: useBrowserPrefsStore.getState().defaultSort,
        sortDir: useBrowserPrefsStore.getState().defaultSortDir,
      });
      return { useGroups };
    }),

  setSort: (sort, sortDir) =>
    set((state) => {
      const nextDir = sortDir ?? defaultDirectionForSort(sort);
      const activeVolumeId = state.history[state.index]?.volumeId;
      if (activeVolumeId) {
        useNavigationStore.getState().setVolumeSort(activeVolumeId, sort, nextDir);
        const nextVolumeSorts = {
          ...state.volumeSorts,
          [activeVolumeId]: { sort, sortDir: nextDir },
        };
        // Persist non-provider sort as the user's global fallback preference.
        if (sort !== "provider") {
          useBrowserPrefsStore.getState().setDefaultSort(sort, nextDir);
          writeLegacyPreferences({
            showHidden: state.showHidden,
            showDetails: state.showDetails,
            useGroups: state.useGroups,
            sort,
            sortDir: nextDir,
          });
        }
        return {
          sort,
          sortDir: nextDir,
          volumeSorts: nextVolumeSorts,
        };
      }
      useBrowserPrefsStore.getState().setDefaultSort(sort, nextDir);
      writeLegacyPreferences({
        showHidden: state.showHidden,
        showDetails: state.showDetails,
        useGroups: state.useGroups,
        sort,
        sortDir: nextDir,
      });
      return { sort, sortDir: nextDir };
    }),

  toggleSort: (column) => {
    const state = get();
    const nextDir: SortDirection =
      state.sort === column
        ? state.sortDir === "asc"
          ? "desc"
          : "asc"
        : defaultDirectionForSort(column);
    state.setSort(column, nextDir);
  },

  setSortDir: (sortDir) => {
    const state = get();
    state.setSort(state.sort, sortDir);
  },

  setClipboard: (entries, mode) => {
    const clipboard =
      entries.length > 0 ? { mode, entries: [...entries] } : null;
    if (clipboard) {
      const currentLoc = get().history[get().index];
      useClipboardStore
        .getState()
        .setClipboard(
          entries,
          mode,
          currentLoc?.volumeId ?? entries[0].locator.volume_id,
          currentLoc?.path ?? "",
        );
    } else {
      useClipboardStore.getState().clearClipboard();
    }
    set({ clipboard });
  },

  clearClipboard: () => {
    useClipboardStore.getState().clearClipboard();
    set({ clipboard: null });
  },

  resetVolumeRoot: (volumeId) => {
    useFolderFavorites.getState().removeVolume(volumeId);
    useNavigationStore.getState().resetVolumeRoot(volumeId);
    useClipboardStore.getState().clearForVolume(volumeId);
    set((state) => ({
      history: state.history.map((location) =>
        location.volumeId === volumeId ? { ...location, path: "" } : location,
      ),
      clipboard: state.clipboard?.entries.some(
        (entry) => entry.locator.volume_id === volumeId,
      )
        ? null
        : state.clipboard,
    }));
  },

  removeVolume: (volumeId) => {
    useFolderFavorites.getState().removeVolume(volumeId);
    useNavigationStore.getState().removeVolume(volumeId);
    useClipboardStore.getState().clearForVolume(volumeId);
    set((state) => {
      const currentRemoved = state.history[state.index]?.volumeId === volumeId;
      const history = state.history.filter(
        (location) => location.volumeId !== volumeId,
      );
      const before = state.history
        .slice(0, state.index + 1)
        .filter((location) => location.volumeId !== volumeId).length;
      const nextVolumeSorts = { ...state.volumeSorts };
      delete nextVolumeSorts[volumeId];
      return {
        history,
        index: history.length ? Math.max(0, before - 1) : -1,
        page:
          currentRemoved && state.page === "browser" ? "overview" : state.page,
        volumeSorts: nextVolumeSorts,
        clipboard: state.clipboard?.entries.some(
          (entry) => entry.locator.volume_id === volumeId,
        )
          ? null
          : state.clipboard,
      };
    });
  },
}));

// Keep useBrowser synced when global shortcuts or Wave 2 modules mutate
// `useBrowserPrefsStore` directly (e.g., Cmd+I toggling inspector).
useBrowserPrefsStore.subscribe((prefs) => {
  const current = useBrowser.getState();
  if (
    current.showHidden !== prefs.showHidden ||
    current.showDetails !== prefs.showDetails ||
    current.useGroups !== prefs.useGroups
  ) {
    useBrowser.setState({
      showHidden: prefs.showHidden,
      showDetails: prefs.showDetails,
      useGroups: prefs.useGroups,
    });
  }
});
