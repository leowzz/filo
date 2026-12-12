import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createSafeStorage } from "./storage";

export type FavoriteFolder = {
  volumeId: string;
  path: string;
  name: string;
};

export type FavoriteTarget = Pick<FavoriteFolder, "volumeId" | "path">;

export function sameFavoriteFolder(
  left: FavoriteTarget,
  right: FavoriteTarget,
): boolean {
  return left.volumeId === right.volumeId && left.path === right.path;
}

export type FavoritesState = {
  favorites: FavoriteFolder[];
  add: (folder: FavoriteFolder) => void;
  remove: (target: FavoriteTarget) => void;
  toggle: (folder: FavoriteFolder) => void;
  reorder: (fromIndex: number, toIndex: number) => void;
  moveBefore: (target: FavoriteTarget, before: FavoriteTarget | null) => void;
  removeByVolume: (volumeId: string) => void;
};

type PersistedFavorites = Pick<FavoritesState, "favorites">;

export const useFavoritesStore = create<FavoritesState>()(
  persist(
    (set) => ({
      favorites: [],

      add: (folder) =>
        set((state) => {
          if (
            !folder.volumeId ||
            !folder.name.trim() ||
            state.favorites.some((item) => sameFavoriteFolder(item, folder))
          ) {
            return state;
          }
          return { favorites: [...state.favorites, { ...folder }] };
        }),

      remove: (target) =>
        set((state) => {
          const next = state.favorites.filter(
            (item) => !sameFavoriteFolder(item, target),
          );
          return next.length === state.favorites.length
            ? state
            : { favorites: next };
        }),

      toggle: (folder) =>
        set((state) => {
          if (state.favorites.some((item) => sameFavoriteFolder(item, folder))) {
            return {
              favorites: state.favorites.filter(
                (item) => !sameFavoriteFolder(item, folder),
              ),
            };
          }
          if (!folder.volumeId || !folder.name.trim()) return state;
          return { favorites: [...state.favorites, { ...folder }] };
        }),

      reorder: (fromIndex, toIndex) =>
        set((state) => {
          if (
            fromIndex === toIndex ||
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= state.favorites.length ||
            toIndex >= state.favorites.length
          ) {
            return state;
          }
          const next = [...state.favorites];
          const [moved] = next.splice(fromIndex, 1);
          next.splice(toIndex, 0, moved);
          return { favorites: next };
        }),

      moveBefore: (target, before) =>
        set((state) => {
          const source = state.favorites.find((item) =>
            sameFavoriteFolder(item, target),
          );
          if (!source || (before && sameFavoriteFolder(target, before))) {
            return state;
          }
          const remaining = state.favorites.filter(
            (item) => !sameFavoriteFolder(item, target),
          );
          const index = before
            ? remaining.findIndex((item) => sameFavoriteFolder(item, before))
            : remaining.length;
          if (index < 0) return state;
          remaining.splice(index, 0, source);
          return { favorites: remaining };
        }),

      removeByVolume: (volumeId) =>
        set((state) => {
          const next = state.favorites.filter(
            (item) => item.volumeId !== volumeId,
          );
          return next.length === state.favorites.length
            ? state
            : { favorites: next };
        }),
    }),
    {
      name: "filo.favorites.v1",
      storage: createSafeStorage<PersistedFavorites>(),
      partialize: (s) => ({ favorites: s.favorites }),
    },
  ),
);

export const selectFavorites = (s: FavoritesState) => s.favorites;
export const selectIsFavorite =
  (target: FavoriteTarget) =>
  (s: FavoritesState): boolean =>
    s.favorites.some((item) => sameFavoriteFolder(item, target));
