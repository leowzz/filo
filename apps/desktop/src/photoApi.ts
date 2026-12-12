import { listen } from "@tauri-apps/api/event";
import {
  createIpcChannel,
  ipcInvoke,
  isDesktopAvailable,
  isMockMode,
  isTauri,
} from "@/lib/ipc";
import type {
  CopyDirectoryResult as BaseCopyDirectoryResult,
  Locator,
  RemovableVolume as BaseRemovableVolume,
} from "./types";

export type PhotoFlag = "none" | "pick" | "reject";
export type PhotoFocus = {
  x: number;
  y: number;
  width: number;
  height: number;
};
export type PhotoSort =
  | "name_asc"
  | "name_desc"
  | "capture_asc"
  | "capture_desc";
export type PhotoFile = {
  id: string;
  kind: "raw" | "jpg" | "xmp" | "acr";
  original_name: string;
  path: string;
  sha256: string;
  size: number;
  verified: boolean;
  error: string | null;
};
export type Photo = {
  id: string;
  archive_id: string;
  original_path: string;
  capture_date: string | null;
  capture_time?: string | null;
  capture_time_loaded?: boolean;
  issues: string[];
  files: PhotoFile[];
  rating: number;
  flag: PhotoFlag;
  excluded: boolean;
  revision: number;
  xmp_hash: string | null;
  xmp_synced_revision: number | null;
};
export type PhotoPosition = {
  current: string | null;
  sort?: PhotoSort;
  filter: string;
  minimum_rating: number;
  auto_advance: boolean;
  raw_only?: boolean;
};
export type PhotoSession = {
  id: string;
  archive_id: string;
  name: string;
  card_name: string;
  created_at: string;
  source: Locator | null;
  directory?: Locator | null;
  photo_ids: string[];
  revision: number;
  synced_revision: number;
  nas_hash: string | null;
  sync_error: string | null;
  handed_off: boolean;
  last_export?: PhotoExport | null;
  position: PhotoPosition;
  undo: unknown[];
  layout: PhotoPlan["layout"];
  keep_hierarchy: boolean;
};
export type PhotoArchive = { id: string; jpg: Locator; raw: Locator };
export type PhotoPlan = {
  name: string;
  card_name: string;
  source: Locator;
  jpg: Locator;
  raw: Locator;
  layout: "date" | "batch" | "original";
  keep_hierarchy: boolean;
  date_override: string | null;
};
export type PhotoCatalog = {
  photos: Photo[];
  sessions: PhotoSession[];
  archives: PhotoArchive[];
  preset: PhotoPlan | null;
};
export type PhotoDirectory = { locator: Locator; path: string };
export type PhotoProgress = {
  session_id: string;
  completed: number;
  total: number;
  path: string;
};
export type PhotoReviewInput = {
  name: string;
  jpg: Locator;
  raw: Locator | null;
  directory: boolean;
  raw_only?: boolean;
};
export type PhotoReviewProgress = {
  stage: "connecting" | "listing" | "pairing" | "saving";
  found: number;
  completed: number;
  total: number | null;
  path: string;
};
export type PhotoPreview = {
  mime: string;
  content: string;
  width: number;
  height: number;
  embedded: boolean;
};
export type PhotoExportFilter = {
  rating_mode: "any" | "at_least" | "exactly" | "at_most";
  rating: number;
  flag: PhotoFlag | null;
};
export type PhotoExport = {
  filter?: PhotoExportFilter;
  directory: string;
  exported_at: string;
  total: number;
  copied: number;
  skipped: number;
  failures: string[];
};
export type PhotoHandoff = {
  directories: string[];
  failures: string[];
  jpg_only: number;
};

// Cross-platform safe card-copy types matching apps/desktop/src-tauri/src/card_copy.rs
export type CardCopyConflictPolicy = "skip_identical" | "rename" | "overwrite";

export type RemovableVolume = BaseRemovableVolume & {
  free_bytes?: number;
  has_dcim?: boolean;
  removable?: boolean;
  /** Optional camelCase aliases normalized at runtime if returned by any adapter. */
  freeBytes?: number;
  hasDcim?: boolean;
};

export type CopyDirectoryResult = BaseCopyDirectoryResult & {
  skipped: number;
  renamed: number;
  overwritten: number;
  total_files: number;
  total_bytes: number;
  cancelled: boolean;
};

export type CardCopyProgress = {
  request_id: string;
  current_file: string;
  completed_files: number;
  total_files: number;
  copied_bytes: number;
  total_bytes: number;
  skipped_files: number;
  done: boolean;
  cancelled: boolean;
};

const emptyCatalog = (): PhotoCatalog => ({
  photos: [],
  sessions: [],
  archives: [],
  preset: null,
});

function normalizeRemovableVolume(raw: RemovableVolume): RemovableVolume {
  const free_bytes =
    typeof raw.free_bytes === "number"
      ? raw.free_bytes
      : typeof raw.freeBytes === "number"
        ? raw.freeBytes
        : undefined;
  const has_dcim =
    typeof raw.has_dcim === "boolean"
      ? raw.has_dcim
      : typeof raw.hasDcim === "boolean"
        ? raw.hasDcim
        : undefined;
  return {
    ...raw,
    free_bytes,
    has_dcim,
    removable: raw.removable ?? true,
  };
}

function normalizeCopyResult(
  raw: Partial<CopyDirectoryResult> & BaseCopyDirectoryResult,
): CopyDirectoryResult {
  const files = raw.files ?? 0;
  const bytes = raw.bytes ?? 0;
  const skipped = raw.skipped ?? 0;
  const renamed = raw.renamed ?? 0;
  const overwritten = raw.overwritten ?? 0;
  return {
    files,
    bytes,
    skipped,
    renamed,
    overwritten,
    total_files: raw.total_files ?? files + skipped,
    total_bytes: raw.total_bytes ?? bytes,
    cancelled: raw.cancelled ?? false,
  };
}

// Browser mock support for streaming card-copy progress & cancellation
const mockCardCopyListeners = new Set<(progress: CardCopyProgress) => void>();
const mockCardCopyCancelled = new Set<string>();

function emitMockCardCopyProgress(progress: CardCopyProgress) {
  for (const listener of mockCardCopyListeners) {
    listener(progress);
  }
}

async function runMockCardCopy(
  source: string,
  destination: string,
  conflictPolicy: CardCopyConflictPolicy,
  requestId: string,
): Promise<CopyDirectoryResult> {
  const baseResult = await ipcInvoke<BaseCopyDirectoryResult>(
    "copy_local_directory",
    {
      source,
      destination,
      conflictPolicy,
      requestId,
    },
  );

  const totalFiles = Math.max(12, baseResult.files || 42);
  const totalBytes = Math.max(256 * 1024 * 1024, baseResult.bytes || 1_845_493_760);
  const steps = 6;
  const skipped = conflictPolicy === "skip_identical" ? Math.min(4, Math.floor(totalFiles / 6)) : 0;
  const renamed = conflictPolicy === "rename" ? Math.min(2, Math.floor(totalFiles / 10)) : 0;
  const overwritten = conflictPolicy === "overwrite" ? Math.min(2, Math.floor(totalFiles / 10)) : 0;

  mockCardCopyCancelled.delete(requestId);
  for (let step = 0; step <= steps; step += 1) {
    if (mockCardCopyCancelled.has(requestId)) {
      mockCardCopyCancelled.delete(requestId);
      const completed = Math.floor((totalFiles * step) / steps);
      const copiedBytes = Math.floor((totalBytes * step) / steps);
      emitMockCardCopyProgress({
        request_id: requestId,
        current_file: `DCIM/100NCZ_8/DSC_${8001 + completed}.NEF`,
        completed_files: completed,
        total_files: totalFiles,
        copied_bytes: copiedBytes,
        total_bytes: totalBytes,
        skipped_files: 0,
        done: true,
        cancelled: true,
      });
      return {
        files: completed,
        bytes: copiedBytes,
        skipped: 0,
        renamed: 0,
        overwritten: 0,
        total_files: totalFiles,
        total_bytes: totalBytes,
        cancelled: true,
      };
    }
    const completed = Math.round((totalFiles * step) / steps);
    const copiedBytes = Math.round((totalBytes * step) / steps);
    emitMockCardCopyProgress({
      request_id: requestId,
      current_file:
        step === 0
          ? ""
          : `DCIM/100NCZ_8/DSC_${8000 + Math.max(1, completed)}.NEF`,
      completed_files: completed,
      total_files: totalFiles,
      copied_bytes: copiedBytes,
      total_bytes: totalBytes,
      skipped_files: step === steps ? skipped : Math.min(skipped, step),
      done: step === steps,
      cancelled: false,
    });
    if (step < steps) {
      await new Promise((resolve) => setTimeout(resolve, 90));
    }
  }

  return {
    files: Math.max(0, totalFiles - skipped),
    bytes: totalBytes,
    skipped,
    renamed,
    overwritten,
    total_files: totalFiles,
    total_bytes: totalBytes,
    cancelled: false,
  };
}

export const listRemovableVolumes = async (): Promise<RemovableVolume[]> => {
  if (!isDesktopAvailable()) return [];
  const volumes = await ipcInvoke<RemovableVolume[]>("list_removable_volumes");
  return volumes.map((volume) => {
    const normalized = normalizeRemovableVolume(volume);
    if (isMockMode() && normalized.free_bytes === undefined) {
      return {
        ...normalized,
        free_bytes: Math.round(normalized.size * 0.62),
        has_dcim: true,
        removable: true,
      };
    }
    return normalized;
  });
};

export const copyLocalDirectory = async (
  source: string,
  destination: string,
  conflictPolicy: CardCopyConflictPolicy = "skip_identical",
  requestId?: string,
): Promise<CopyDirectoryResult> => {
  const effectiveRequestId =
    requestId && requestId.trim() ? requestId : crypto.randomUUID();
  if (isMockMode()) {
    return runMockCardCopy(
      source,
      destination,
      conflictPolicy,
      effectiveRequestId,
    );
  }
  const raw = await ipcInvoke<
    Partial<CopyDirectoryResult> & BaseCopyDirectoryResult
  >("copy_local_directory", {
    source,
    destination,
    conflictPolicy,
    requestId: effectiveRequestId,
  });
  return normalizeCopyResult(raw);
};

export const cancelCardCopy = async (requestId: string): Promise<void> => {
  if (!requestId) return;
  if (isMockMode()) {
    mockCardCopyCancelled.add(requestId);
    return;
  }
  await ipcInvoke<void>("cancel_card_copy", { requestId });
};

export const listenCardCopyProgress = async (
  handler: (progress: CardCopyProgress) => void,
): Promise<() => void> => {
  if (isMockMode() || !isTauri()) {
    mockCardCopyListeners.add(handler);
    return () => {
      mockCardCopyListeners.delete(handler);
    };
  }
  const unlisten = await listen<CardCopyProgress>(
    "card-copy-progress",
    (event) => {
      if (event.payload) handler(event.payload);
    },
  );
  return unlisten;
};

export const cardCopyApi = {
  listRemovableVolumes,
  copyLocalDirectory,
  cancelCardCopy,
  listenCardCopyProgress,
};

export const pickPhotoDirectory = (readOnly = false, title?: string) =>
  ipcInvoke<PhotoDirectory | null>("photo_pick_directory", {
    readOnly,
    title: title ?? null,
  });

export const photoApi = {
  active: () =>
    isDesktopAvailable()
      ? ipcInvoke<boolean>("photo_has_active_imports")
      : Promise.resolve(false),
  paths: (sessionId: string) =>
    ipcInvoke<{ source_root: string | null; targets: Record<string, string> }>(
      "photo_paths",
      { sessionId },
    ),
  catalog: () =>
    isDesktopAvailable()
      ? ipcInvoke<PhotoCatalog>("photo_catalog")
      : Promise.resolve(emptyCatalog()),
  plan: (input: PhotoPlan) => ipcInvoke<PhotoSession>("photo_plan", { input }),
  import: (
    sessionId: string,
    onProgress: (progress: PhotoProgress) => void,
  ) => {
    const channel = createIpcChannel<PhotoProgress>(onProgress);
    return ipcInvoke<PhotoSession>("photo_import", {
      sessionId,
      onProgress: channel,
    });
  },
  cancel: (sessionId: string) =>
    ipcInvoke<void>("photo_cancel_import", { sessionId }),
  rebind: (sessionId: string, source: Locator) =>
    ipcInvoke<void>("photo_rebind_source", { sessionId, source }),
  exclude: (sessionId: string, photoId: string, excluded: boolean) =>
    ipcInvoke<void>("photo_exclude", { sessionId, photoId, excluded }),
  resolveDate: (sessionId: string, date: string) =>
    ipcInvoke<void>("photo_resolve_date", { sessionId, date }),
  sync: (sessionId: string) => ipcInvoke<void>("photo_sync", { sessionId }),
  restore: (jpg: Locator, raw: Locator) =>
    ipcInvoke<number>("photo_restore", { jpg, raw }),
};

export const reviewApi = {
  export: (
    sessionId: string,
    destination: Locator,
    filter: PhotoExportFilter,
    onProgress: (progress: PhotoProgress) => void,
  ) => {
    const channel = createIpcChannel<PhotoProgress>(onProgress);
    return ipcInvoke<PhotoExport>("review_export", {
      sessionId,
      destination,
      filter,
      onProgress: channel,
    });
  },
  scan: (
    requestId: string,
    input: PhotoReviewInput,
    onProgress: (progress: PhotoReviewProgress) => void,
  ) => {
    const channel = createIpcChannel<PhotoReviewProgress>(onProgress);
    return ipcInvoke<PhotoSession>("review_scan", {
      requestId,
      input,
      onProgress: channel,
    });
  },
  cancelScan: (requestId: string) =>
    ipcInvoke<void>("review_cancel_scan", { requestId }),
  captureTimes: (
    requestId: string,
    sessionId: string,
    onProgress: (progress: PhotoReviewProgress) => void,
  ) => {
    const channel = createIpcChannel<PhotoReviewProgress>(onProgress);
    return ipcInvoke<{ id: string; capture_time: string | null }[]>(
      "review_load_capture_times",
      { requestId, sessionId, onProgress: channel },
    );
  },
  openDirectory: (root: Locator) =>
    ipcInvoke<PhotoSession>("review_open_directory", { root }),
  catalog: () =>
    isDesktopAvailable()
      ? ipcInvoke<PhotoCatalog>("review_catalog")
      : Promise.resolve(emptyCatalog()),
  openLibrary: (name: string, jpg: Locator, raw: Locator | null) =>
    ipcInvoke<PhotoSession>("review_open", { name, jpg, raw }),
  sync: (sessionId: string) => ipcInvoke<void>("review_sync", { sessionId }),
  restore: (jpg: Locator, raw: Locator) =>
    ipcInvoke<number>("review_restore", { jpg, raw }),
  mark: (sessionId: string, photoId: string, rating: number, flag: PhotoFlag) =>
    ipcInvoke<Photo>("review_mark", { sessionId, photoId, rating, flag }),
  undo: (sessionId: string) =>
    ipcInvoke<Photo | null>("review_undo", { sessionId }),
  position: (sessionId: string, position: PhotoPosition) =>
    ipcInvoke<void>("review_save_position", { sessionId, position }),
  focus: (photoId: string) =>
    ipcInvoke<PhotoFocus | null>("review_focus", { photoId }),
  preview: (
    photoId: string,
    original = false,
    thumbnail = false,
    rawOnly = false,
  ) =>
    ipcInvoke<PhotoPreview>("review_preview", {
      photoId,
      original,
      thumbnail,
      rawOnly,
    }),
  prepare: (sessionId: string) =>
    ipcInvoke<PhotoHandoff>("review_prepare_lrc", { sessionId }),
  open: (sessionId: string, directory: string) =>
    ipcInvoke<void>("review_open_raw_directory", { sessionId, directory }),
  launch: () => ipcInvoke<void>("review_launch_lrc"),
};
