import {
  createIpcChannel,
  getIpcErrorMessage,
  isDesktopAvailable,
} from "@/lib/ipc";
import { credentialInvoke as invoke } from "./credentialAccess";
import type {
  CardCopyConflictPolicy,
  ConflictPolicy,
  Connection,
  CopyDirectoryResult,
  DeleteMode,
  DeleteOutcome,
  Entry,
  EntryPage,
  ListOptions,
  Locator,
  PreviewCacheInfo,
  PreviewCacheSettings,
  RemovableVolume,
  RemoteInput,
  S3Input,
  SftpHostKeyInspection,
  SftpPrivateKey,
  TransferJob,
  TransferKind,
  TransferSettings,
  Volume,
} from "./types";

export const desktop = isDesktopAvailable();

function serializeListOptions(options: ListOptions) {
  const { sortDir, sort_dir, ...rest } = options;
  const resolvedDir = sort_dir ?? sortDir;
  return resolvedDir ? { ...rest, sort_dir: resolvedDir } : rest;
}

export const api = {
  previewCache: () =>
    desktop
      ? invoke<PreviewCacheInfo>("get_preview_cache")
      : Promise.resolve({
          settings: { max_bytes: 1024 ** 3, max_age_days: 30 },
          used_bytes: 0,
          directory: "桌面应用的缓存目录",
        }),
  savePreviewCacheSettings: (settings: PreviewCacheSettings) =>
    invoke<PreviewCacheInfo>("save_preview_cache_settings", { settings }),
  clearPreviewCache: () => invoke<PreviewCacheInfo>("clear_preview_cache"),
  openPreviewCacheDirectory: () => invoke<void>("open_preview_cache_directory"),
  transferSettings: () =>
    desktop
      ? invoke<TransferSettings>("get_transfer_settings")
      : Promise.resolve({
          upload_kib_per_second: 0,
          download_kib_per_second: 0,
        }),
  saveTransferSettings: (settings: TransferSettings) =>
    invoke<TransferSettings>("save_transfer_settings", { settings }),
  removableVolumes: () =>
    desktop
      ? invoke<RemovableVolume[]>("list_removable_volumes")
      : Promise.resolve([]),
  copyLocalDirectory: (
    source: string,
    destination: string,
    conflictPolicy?: CardCopyConflictPolicy,
    requestId?: string,
  ) =>
    invoke<CopyDirectoryResult>("copy_local_directory", {
      source,
      destination,
      ...(conflictPolicy ? { conflictPolicy } : {}),
      ...(requestId ? { requestId } : {}),
    }),
  cancelCardCopy: (requestId: string) =>
    invoke<void>("cancel_card_copy", { requestId }),
  connections: () =>
    desktop ? invoke<Connection[]>("list_connections") : Promise.resolve([]),
  saveS3: (volumeId: string | null, input: S3Input) =>
    invoke<Omit<Volume, "capabilities">>("save_s3_storage", {
      volumeId,
      input,
    }),
  testS3: (volumeId: string | null, input: S3Input) =>
    invoke<void>(
      "test_s3_connection",
      { volumeId, input },
      {
        ms: 2000,
        message: "连接测试超时（2 秒），请检查网络和服务地址后重试",
      },
    ),
  saveRemote: (volumeId: string | null, input: RemoteInput) =>
    invoke<Omit<Volume, "capabilities">>("save_remote_storage", {
      volumeId,
      input,
    }),
  testRemote: (volumeId: string | null, input: RemoteInput) =>
    invoke<void>(
      "test_remote_connection",
      { volumeId, input },
      {
        ms: 5000,
        message: "连接测试超时，请检查网络、服务地址和认证信息后重试",
      },
    ),
  inspectSftpHostKey: (host: string, port: number, knownHosts: string) =>
    desktop
      ? invoke<SftpHostKeyInspection>("inspect_sftp_host_key", {
          host,
          port,
          knownHosts,
        })
      : Promise.reject(
          new Error(
            "SFTP 主机密钥检查仅可在桌面应用中使用，请在桌面应用中重试。",
          ),
        ),
  loadDefaultSftpPrivateKey: () =>
    desktop
      ? invoke<SftpPrivateKey | null>("load_default_sftp_private_key")
      : Promise.resolve(null),
  pickSftpPrivateKey: () =>
    desktop
      ? invoke<SftpPrivateKey | null>("pick_sftp_private_key")
      : Promise.reject(
          new Error("选择私钥文件仅可在桌面应用中使用，请直接粘贴私钥。"),
        ),
  transferLocalFile: (
    remote: Locator,
    upload: boolean,
    onProgress: (job: TransferJob) => void,
    conflictPolicy: ConflictPolicy = "reject",
  ) => {
    const channel = createIpcChannel<TransferJob>(onProgress);
    return invoke<{ jobs: TransferJob[]; failures: string[] } | null>(
      "transfer_local_file",
      {
        remote,
        upload,
        conflictPolicy,
        onProgress: channel,
      },
    );
  },
  downloadFiles: (
    sources: Locator[],
    onProgress: (job: TransferJob) => void,
  ) => {
    const channel = createIpcChannel<TransferJob>(onProgress);
    return invoke<{ jobs: TransferJob[]; failures: string[] }>(
      "download_files",
      {
        sources,
        onProgress: channel,
      },
    );
  },
  preflightUpload: (remote: Locator, paths?: string[]) =>
    invoke<{ paths: string[]; conflicts: string[] } | null>(
      "preflight_upload",
      {
        remote,
        paths: paths ?? null,
      },
    ),
  preflightTransferConflicts: (destination: Locator, sources: Locator[]) =>
    invoke<string[]>("preflight_transfer_conflicts", {
      destination,
      sources,
    }),
  uploadDroppedFiles: (
    remote: Locator,
    paths: string[],
    onProgress: (job: TransferJob) => void,
    conflictPolicy: ConflictPolicy,
    conflictPaths?: string[],
  ) => {
    const channel = createIpcChannel<TransferJob>(onProgress);
    return invoke<{ jobs: TransferJob[]; failures: string[] }>(
      "upload_dropped_files",
      {
        conflictPaths,
        remote,
        paths,
        conflictPolicy,
        onProgress: channel,
      },
    );
  },
  volumes: () =>
    desktop ? invoke<Volume[]>("list_volumes") : Promise.resolve([]),
  addLocal: (readOnly: boolean) =>
    invoke<Volume | null>("create_local_storage", { readOnly }),
  updateLocal: (
    volumeId: string,
    name: string,
    readOnly: boolean,
    changeDirectory: boolean,
  ) =>
    invoke<Omit<Volume, "capabilities"> | null>("update_local_storage", {
      volumeId,
      name,
      readOnly,
      changeDirectory,
    }),
  entriesPage: (
    parent: Locator,
    options: ListOptions,
    cursor: string | null,
    signal?: AbortSignal,
  ) =>
    invoke<EntryPage>(
      "list_entries_page",
      {
        parent,
        options: serializeListOptions(options),
        cursor,
        limit: 200,
      },
      undefined,
      signal,
    ),
  entries: (parent: Locator, signal?: AbortSignal) =>
    invoke<Entry[]>("list_entries", { parent }, undefined, signal),
  removeLocal: (volumeId: string) =>
    invoke<void>("remove_local_storage", { volumeId, confirmed: true }),
  transfers: () =>
    desktop ? invoke<TransferJob[]>("list_transfers") : Promise.resolve([]),
  cancelTransfer: (jobId: string) => invoke<void>("cancel_transfer", { jobId }),
  retryTransfer: (
    jobId: string,
    conflictPolicy: ConflictPolicy,
    onProgress: (job: TransferJob) => void,
  ) => {
    const channel = createIpcChannel<TransferJob>(onProgress);
    return invoke<TransferJob>("retry_transfer", {
      jobId,
      conflictPolicy,
      onProgress: channel,
    });
  },
  startTransfer: (
    kind: TransferKind,
    source: Locator,
    destination: Locator,
    onProgress: (job: TransferJob) => void,
    conflictPolicy: ConflictPolicy = "reject",
  ) => {
    const channel = createIpcChannel<TransferJob>(onProgress);
    return invoke<TransferJob>("start_transfer", {
      kind,
      conflictPolicy,
      source,
      destination,
      onProgress: channel,
    });
  },
  createDirectory: (parent: Locator, name: string) =>
    invoke<void>("create_directory", { parent, name }),
  rename: (
    source: Locator,
    name: string,
    conflictPolicy: ConflictPolicy = "reject",
  ) =>
    invoke<TransferJob["state"]>("rename_entry", {
      source,
      name,
      conflictPolicy,
    }),
  openTransferFile: (jobId: string, directory: boolean) =>
    invoke<string | null>("open_transfer_file", { jobId, directory }),
  open: (locator: Locator) => invoke<void>("open_entry", { locator }),
  delete: (locator: Locator, mode: DeleteMode, recursive = false) =>
    invoke<DeleteOutcome>("delete_entry", {
      locator,
      mode,
      confirmed: true,
      recursive,
    }),
};

export function errorMessage(error: unknown): string {
  return getIpcErrorMessage(error);
}
