import { createJSONStorage, type StateStorage } from "zustand/middleware";

const noopStorage: StateStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    if (typeof localStorage === "undefined") return null;
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(name, value);
    } catch {
      // Restricted storage contexts should keep the app usable in memory.
    }
  },
  removeItem: (name) => {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.removeItem(name);
    } catch {
      // Ignore storage removal errors.
    }
  },
};

export function createSafeStorage<T>() {
  return createJSONStorage<T>(() =>
    typeof localStorage === "undefined" ? noopStorage : safeLocalStorage,
  );
}
