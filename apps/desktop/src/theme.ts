import { isTauri } from "@tauri-apps/api/core";

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "filo.theme";
const SETTINGS_FALLBACK_KEY = "filo.settings";

export const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#F8F9FA",
  dark: "#111215",
};

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || !window.matchMedia) {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  return mode === "system" ? getSystemTheme() : mode;
}

export function readPersistedTheme(): ThemeMode {
  if (typeof window === "undefined") {
    return "system";
  }
  try {
    const direct = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeMode(direct)) {
      return direct;
    }
    const rawSettings = window.localStorage.getItem(SETTINGS_FALLBACK_KEY);
    if (rawSettings) {
      const parsed: unknown = JSON.parse(rawSettings);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "theme" in parsed &&
        isThemeMode((parsed as { theme?: unknown }).theme)
      ) {
        return (parsed as { theme: ThemeMode }).theme;
      }
    }
  } catch {
    // Ignore unavailable storage or malformed legacy payload.
  }
  return "system";
}

export function persistTheme(mode: ThemeMode): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Keep theme usable even when storage is restricted.
  }
}

export function cycleThemeMode(current: ThemeMode): ThemeMode {
  if (current === "system") return "light";
  if (current === "light") return "dark";
  return "system";
}

export function applyTheme(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode);

  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;

    let meta = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    meta.content = THEME_COLORS[resolved];
  }

  if (isTauri()) {
    void import("@tauri-apps/api/window")
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow();
        await win.setTheme(mode === "system" ? null : mode).catch(() => {});
        await win.setBackgroundColor(THEME_COLORS[resolved]).catch(() => {});
      })
      .catch(() => {});
  }

  return resolved;
}

export function subscribeSystemTheme(
  onChange: (resolved: ResolvedTheme) => void,
): () => void {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {};
  }
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = (event: MediaQueryListEvent) => {
    onChange(event.matches ? "dark" : "light");
  };
  media.addEventListener("change", handler);
  return () => {
    media.removeEventListener("change", handler);
  };
}
