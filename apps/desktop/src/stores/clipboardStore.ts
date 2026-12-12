import { create } from "zustand";
import { isDirectory, type Entry, type Locator, type Volume } from "@/types";

export type ClipboardMode = "copy" | "cut";

export type ClipboardRetryState = {
  signature: string;
  destination: Locator;
  entries: Entry[];
  failures: string[];
};

export type ClipboardState = {
  mode: ClipboardMode | null;
  entries: Entry[];
  sourceVolumeId: string | null;
  sourcePath: string | null;
  retry: ClipboardRetryState | null;

  setClipboard: (
    entries: Entry[],
    mode: ClipboardMode,
    sourceVolumeId: string,
    sourcePath: string,
  ) => void;
  clearClipboard: () => void;
  setRetry: (retry: ClipboardRetryState | null) => void;
  clearRetry: () => void;
  clearForVolume: (volumeId: string) => void;
};

export function clipboardSignature(
  mode: ClipboardMode,
  entries: Entry[],
): string {
  return `${mode}:${entries
    .map((entry) => `${entry.locator.volume_id}:${entry.locator.logical_path}`)
    .join("\n")}`;
}

export function isInsideSource(entry: Entry, destination: Locator): boolean {
  if (entry.locator.volume_id !== destination.volume_id) return false;
  const source = entry.locator.logical_path.replace(/^\/+|\/+$/g, "");
  const target = destination.logical_path.replace(/^\/+|\/+$/g, "");
  return Boolean(
    source && (target === source || target.startsWith(`${source}/`)),
  );
}

/**
 * Pre-flight validation for pasting clipboard entries into `destination`.
 * Uses `isDirectory(entry)` so S3 `virtual_prefix` folders are guarded too.
 */
export function getPasteBlockReason(
  entries: Entry[],
  destination: Locator,
  volume?: Volume,
): string | null {
  if (entries.length === 0) return "剪贴板为空";
  if (!volume || volume.read_only) return "当前目录为只读，无法粘贴";
  if (volume.capabilities.write === false) return "当前目录不支持写入，无法粘贴";
  if (entries.some((entry) => entry.kind === "symlink")) {
    return "符号链接不能粘贴";
  }
  if (
    entries.some(
      (entry) => isDirectory(entry) && isInsideSource(entry, destination),
    )
  ) {
    return "不能将文件夹粘贴到自身或其子目录";
  }
  return null;
}

export const useClipboardStore = create<ClipboardState>()((set) => ({
  mode: null,
  entries: [],
  sourceVolumeId: null,
  sourcePath: null,
  retry: null,

  setClipboard: (entries, mode, sourceVolumeId, sourcePath) =>
    set(() => {
      if (entries.length === 0) {
        return {
          mode: null,
          entries: [],
          sourceVolumeId: null,
          sourcePath: null,
          retry: null,
        };
      }
      return {
        mode,
        entries: [...entries],
        sourceVolumeId,
        sourcePath,
        retry: null,
      };
    }),

  clearClipboard: () =>
    set({
      mode: null,
      entries: [],
      sourceVolumeId: null,
      sourcePath: null,
      retry: null,
    }),

  setRetry: (retry) => set({ retry }),
  clearRetry: () => set({ retry: null }),

  clearForVolume: (volumeId) =>
    set((state) => {
      const touchesClipboard =
        state.sourceVolumeId === volumeId ||
        state.entries.some((entry) => entry.locator.volume_id === volumeId);
      const touchesRetry =
        state.retry?.destination.volume_id === volumeId ||
        state.retry?.entries.some(
          (entry) => entry.locator.volume_id === volumeId,
        );
      if (!touchesClipboard && !touchesRetry) return state;
      return {
        ...(touchesClipboard
          ? {
              mode: null,
              entries: [],
              sourceVolumeId: null,
              sourcePath: null,
            }
          : {}),
        retry: touchesRetry ? null : state.retry,
      };
    }),
}));

export const selectClipboardMode = (s: ClipboardState) => s.mode;
export const selectClipboardEntries = (s: ClipboardState) => s.entries;
export const selectHasClipboard = (s: ClipboardState) =>
  s.mode !== null && s.entries.length > 0;
export const selectClipboardRetry = (s: ClipboardState) => s.retry;
