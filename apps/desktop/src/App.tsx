import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useFileSelection, useGlobalShortcuts, useTransfersFeed } from "@/hooks";
import { isTauri, queryKeys } from "@/lib";
import {
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  getPasteBlockReason,
  selectSidebarCollapsed,
  selectSidebarWidth,
  useBrowserPrefsStore,
  useUiStore,
} from "@/stores";
import { SplitPane, toast } from "@/ui";
import {
  AppCommandPalette,
  StatusBar,
} from "@/features/shell";
import { FloatingNotice } from "./FloatingNotice";
import { PhotoLibraryPage } from "./PhotoLibraryPage";
import {
  CardCopyPrompt,
  CardCopyWatcher,
  PhotoImportPage,
} from "./PhotoImportPage";
import { DirectoryPhotoReview } from "./DirectoryPhotoReview";
import { reviewApi } from "./photoApi";
import { useReviewScan } from "./useReviewScan";
import { ReviewScanStatus } from "./ReviewScanStatus";
import { PreviewDialog } from "./PreviewDialog";
import { ContentSearchDialog } from "./ContentSearchDialog";
import { S3ManagerDialog } from "./S3ManagerDialog";
import { api, desktop, errorMessage } from "./api";
import { runBatch } from "./batch";
import { DeleteEntryDialog } from "./DeleteEntryDialog";
import { EditLocationDialog } from "./EditLocationDialog";
import { EntryMenu } from "./EntryMenu";
import { LocationMenu, type LocationMenuTarget } from "./LocationMenu";
import { RemoveLocationDialog } from "./RemoveLocationDialog";
import { RemoteStorageDialog } from "./RemoteStorageDialog";
import { S3StorageDialog } from "./S3StorageDialog";
import { useBrowser } from "./store";
import { storageLink, storagePath } from "./storageLink";
import { TransferDialog } from "./TransferDialog";
import { TransfersPage } from "./TransfersPage";
import {
  activeTransfer,
  isDirectory,
  type ConflictPolicy,
  type DeleteMode,
  type Entry,
  type Locator,
  type RemovableVolume,
  type TransferJob,
  type TransferKind,
  type Volume,
} from "./types";
import { UploadDialog } from "./UploadDialog";
import { useDirectoryQuery } from "./useDirectoryQuery";
import {
  canCutVolume,
  canWriteVolume,
  clipboardSignature,
  destinationFor,
  type ClipboardMode,
  type FileClipboard,
} from "./fileClipboard";
import { AppHeader } from "./AppHeader";
import {
  FILE_HEADER_HEIGHT,
  FILE_ROW_HEIGHT,
  FileBrowser,
} from "./FileBrowser";
import { browserRows } from "./browserRows";
import { BrowserViewOptions } from "./DirectoryMenu";
import { OverviewPage } from "./OverviewPage";
import { SettingsPage } from "./SettingsPage";
import { useAppUpdater } from "./useAppUpdater";
import { UpdateProgressDialog } from "./AppUpdateCard";
import { Sidebar } from "./Sidebar";
import { StorageActionDialog, type Dialog } from "./StorageActionDialog";

function shortcutLabel(key: string) {
  const platform =
    typeof navigator === "undefined"
      ? ""
      : `${navigator.platform} ${navigator.userAgent}`.toLowerCase();
  return platform.includes("mac") ? `⌘${key}` : `Ctrl+${key}`;
}

function sameLocator(left: Locator, right: Locator) {
  return (
    left.volume_id === right.volume_id &&
    left.logical_path === right.logical_path
  );
}

function hasAnyOpenDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      "dialog[open], [role='dialog'], [role='menu'], details[open]",
    ),
  );
}

type StorageActionInput =
  | { kind: "add"; readOnly: boolean }
  | { kind: "folder"; parent: Locator; name: string }
  | {
      kind: "rename";
      entry: Entry;
      parent: Locator;
      name: string;
      conflictPolicy: ConflictPolicy;
    };

type TrackedPasteJob = {
  entry: Entry;
  mode: ClipboardMode;
};

type PasteRetry = {
  clipboard: FileClipboard;
  signature: string;
  destination: Locator;
  entries: Entry[];
  summary: string;
};

type PasteRun = {
  clipboard: FileClipboard;
  destination: Locator;
  items: Entry[];
  remaining: Entry[];
  failures: { item: Entry; error: unknown }[];
  started: number;
  completed: number;
  collecting: boolean;
};

type PasteRequest = {
  clipboard: FileClipboard;
  destination: Locator;
  items: Entry[];
  conflicts: string[];
};

export default function App() {
  const updater = useAppUpdater();
  const client = useQueryClient();

  // Atomic Zustand selectors — never subscribe to the whole browser store.
  const page = useBrowser((s) => s.page);
  const location = useBrowser((s) => s.history[s.index]);
  const showHidden = useBrowser((s) => s.showHidden);
  const showDetails = useBrowser((s) => s.showDetails);
  const useGroups = useBrowser((s) => s.useGroups);
  const sort = useBrowser((s) => s.sort);
  const sortDir = useBrowser((s) => s.sortDir);
  const clipboard = useBrowser((s) => s.clipboard);
  const reviewSettingsFrom = useBrowser((s) => s.reviewSettingsFrom);
  const setPage = useBrowser((s) => s.setPage);
  const step = useBrowser((s) => s.step);
  const navigateStore = useBrowser((s) => s.navigate);
  const setSort = useBrowser((s) => s.setSort);
  const toggleDetails = useBrowser((s) => s.toggleDetails);
  const setClipboard = useBrowser((s) => s.setClipboard);
  const clearClipboard = useBrowser((s) => s.clearClipboard);

  const sidebarWidth = useBrowserPrefsStore(selectSidebarWidth);
  const sidebarCollapsed = useBrowserPrefsStore(selectSidebarCollapsed);
  const setSidebarWidth = useBrowserPrefsStore((s) => s.setSidebarWidth);
  const toggleSidebarCollapsed = useBrowserPrefsStore(
    (s) => s.toggleSidebarCollapsed,
  );
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const triggerPathEdit = useUiStore((s) => s.triggerPathEdit);
  const triggerSearchFocus = useUiStore((s) => s.triggerSearchFocus);

  const [directoryReview, setDirectoryReview] = useState<string | null>(null);
  const [cardCopyPrompt, setCardCopyPrompt] = useState<RemovableVolume | null>(
    null,
  );
  const [reviewPending, setReviewPending] = useState(false);
  const reviewScan = useReviewScan();
  const reviewRequest = useRef(0);

  const volumesQuery = useQuery({
    queryKey: queryKeys.volumes(),
    queryFn: api.volumes,
  });
  const volumes = useMemo(() => volumesQuery.data ?? [], [volumesQuery.data]);

  // Throttled transfer feed with automatic deduplicated parent invalidation.
  const transfersFeed = useTransfersFeed();
  const [uploadIds, setUploadIds] = useState<Set<string>>(() => new Set());
  const transferSequence = useRef(0);
  const [recentTransfer, setRecentTransfer] = useState<{
    id: number;
    jobIds: string[];
  } | null>(null);

  const pasteJobs = useRef(new Map<string, TrackedPasteJob>());
  const pasteTerminalJobs = useRef(
    new Map<string, { job: TransferJob; entry: Entry; mode: ClipboardMode }>(),
  );
  const pasteRun = useRef<PasteRun | null>(null);
  const pastePreparing = useRef(false);
  const [pastePending, setPastePending] = useState(false);
  const [pasteRetry, setPasteRetry] = useState<PasteRetry | null>(null);
  const [pasteRequest, setPasteRequest] = useState<PasteRequest | null>(null);

  const volume = useMemo(
    () => volumes.find((item) => item.id === location?.volumeId),
    [location?.volumeId, volumes],
  );
  const path = location?.path ?? "";
  const parent: Locator = useMemo(
    () => ({
      volume_id: volume?.id ?? "",
      logical_path: path,
      version_id: null,
    }),
    [path, volume?.id],
  );

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [viewOptions, setViewOptions] = useState(false);
  const [preview, setPreview] = useState<{
    entries: Entry[];
    siblings: Entry[];
  } | null>(null);
  const [contentSearch, setContentSearch] = useState(false);
  const [s3Manager, setS3Manager] = useState<{
    locator: Locator;
    object: boolean;
  } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [renamePolicy, setRenamePolicy] = useState<ConflictPolicy>("reject");
  const [readOnly, setReadOnly] = useState(false);

  const handleNewCard = useCallback((removable: RemovableVolume) => {
    setCardCopyPrompt((current) => current ?? removable);
  }, []);

  const [menu, setMenu] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    x: number;
    y: number;
    trigger: HTMLElement;
  } | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    entries: Entry[];
    mode: DeleteMode;
  } | null>(null);
  const closeEntryMenu = useCallback(() => setMenu(null), []);
  const [locationMenu, setLocationMenu] = useState<LocationMenuTarget | null>(
    null,
  );
  const [editingLocation, setEditingLocation] = useState<Volume | null>(null);
  const [removingLocation, setRemovingLocation] = useState<Volume | null>(null);
  const [transferDialog, setTransferDialog] = useState<{
    entries: Entry[];
    kind: TransferKind;
  } | null>(null);
  const closeLocationMenu = useCallback(() => setLocationMenu(null), []);

  const finalizePasteRun = useCallback(() => {
    const run = pasteRun.current;
    if (!run || run.collecting || pasteJobs.current.size > 0) return;
    const remaining = run.remaining.filter(
      (entry, idx, all) =>
        all.findIndex(
          (item) =>
            item.locator.volume_id === entry.locator.volume_id &&
            item.locator.logical_path === entry.locator.logical_path,
        ) === idx,
    );
    pasteTerminalJobs.current.clear();
    const currentClipboard = useBrowser.getState().clipboard;
    let retryClipboard = run.clipboard;
    if (run.clipboard.mode === "cut" && currentClipboard === run.clipboard) {
      useBrowser.getState().setClipboard(remaining, "cut");
      retryClipboard = useBrowser.getState().clipboard ?? run.clipboard;
    }
    if (remaining.length) {
      const failures = run.failures
        .filter(
          ({ item }, idx, all) =>
            all.findIndex(
              ({ item: candidate }) =>
                candidate.locator.volume_id === item.locator.volume_id &&
                candidate.locator.logical_path === item.locator.logical_path,
            ) === idx,
        )
        .slice(0, 3)
        .map(({ item, error }) => `${item.name}：${errorMessage(error)}`)
        .join("；");
      setPasteRetry({
        clipboard: retryClipboard,
        signature: clipboardSignature(retryClipboard),
        destination: run.destination,
        entries: remaining,
        summary: `${run.completed} 项已完成，${remaining.length} 项未完成${failures ? `：${failures}` : ""}`,
      });
    } else {
      setPasteRetry(null);
      toast.success(
        `已完成${run.clipboard.mode === "cut" ? "移动" : "复制"} ${run.completed} 项`,
      );
    }
    setPastePending(false);
    pasteRun.current = null;
  }, []);

  const settlePasteJob = useCallback(
    (job: TransferJob) => {
      const tracked = pasteJobs.current.get(job.id);
      if (!tracked || activeTransfer(job)) return;
      pasteJobs.current.delete(job.id);
      pasteTerminalJobs.current.delete(job.id);
      const run = pasteRun.current;
      if (!run) return;
      const key = (entry: Entry) =>
        `${entry.locator.volume_id}:${entry.locator.logical_path}`;
      if (job.state === "completed") {
        run.completed += 1;
        run.remaining = run.remaining.filter(
          (entry) => key(entry) !== key(tracked.entry),
        );
      } else {
        run.failures.push({
          item: tracked.entry,
          error: job.error_message ?? `任务状态：${job.state}`,
        });
      }
      finalizePasteRun();
    },
    [finalizePasteRun],
  );

  // Settle any tracked paste jobs whenever the throttled transfer feed updates.
  useEffect(() => {
    if (pasteJobs.current.size === 0) return;
    for (const job of transfersFeed.jobs) {
      settlePasteJob(job);
    }
  }, [settlePasteJob, transfersFeed.jobs]);

  const trackPasteProgress = useCallback(
    (job: TransferJob, entry: Entry, mode: ClipboardMode) => {
      transfersFeed.pushProgress(job);
      if (activeTransfer(job)) return;
      if (!pasteRun.current) return;
      if (!pasteJobs.current.has(job.id)) {
        pasteTerminalJobs.current.set(job.id, { job, entry, mode });
        return;
      }
      if (pasteJobs.current.get(job.id)?.mode === mode) settlePasteJob(job);
    },
    [settlePasteJob, transfersFeed],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const entriesQuery = useDirectoryQuery(
    parent,
    {
      search: debouncedSearch,
      show_hidden: showHidden,
      folders_only: false,
      sort,
      sortDir,
    },
    Boolean(volume) && page === "browser",
  );
  const entries = entriesQuery.entries;

  const entryPaths = useMemo(
    () => entries.map((entry) => entry.locator.logical_path),
    [entries],
  );
  const rowPaths = useMemo(
    () =>
      browserRows(entries, useGroups).map(
        (row) => row.entry?.locator.logical_path ?? null,
      ),
    [entries, useGroups],
  );
  const selection = useFileSelection({
    scope: JSON.stringify([
      page,
      parent.volume_id,
      path,
      debouncedSearch,
      showHidden,
      sort,
      sortDir,
    ]),
    paths: entryPaths,
    rowPaths,
    rowHeight: FILE_ROW_HEIGHT,
    headerHeight: FILE_HEADER_HEIGHT,
  });
  const { setSelection, selectedPaths } = selection;

  const selectedEntries = useMemo(
    () =>
      entries.filter((entry) => selectedPaths.has(entry.locator.logical_path)),
    [entries, selectedPaths],
  );
  const selected =
    selectedEntries.length === 1 ? selectedEntries[0] : undefined;

  const navigate = useCallback(
    (volumeId: string, logicalPath: string) => {
      void reviewScan.cancel();
      reviewRequest.current += 1;
      setDirectoryReview(null);
      const targetVolume = volumes.find((item) => item.id === volumeId);
      // Use per-volume sort prefs: S3 defaults to "provider" without clobbering
      // the user's local/remote sort order!
      navigateStore(
        { volumeId, path: logicalPath },
        {
          defaultSort:
            targetVolume?.root.type === "s3" ? "provider" : undefined,
        },
      );
      setSelection(null);
      setSearch("");
      setDebouncedSearch("");
      setMenu(null);
    },
    [navigateStore, reviewScan, setSelection, volumes],
  );

  const mutation = useMutation({
    mutationFn: async (action: StorageActionInput) => {
      if (action.kind === "add") return api.addLocal(action.readOnly);
      if (action.kind === "folder")
        return api.createDirectory(action.parent, action.name);
      return api.rename(
        action.entry.locator,
        action.name,
        action.conflictPolicy,
      );
    },
    onSuccess: async (result, action) => {
      if (action.kind === "add") {
        await client.invalidateQueries({ queryKey: queryKeys.volumes() });
        if (result && typeof result === "object") {
          navigate(result.id, "");
        }
      } else {
        await client.invalidateQueries({
          queryKey: queryKeys.entriesParent(
            action.parent.volume_id,
            action.parent.logical_path,
          ),
        });
        toast.success(
          action.kind === "rename"
            ? result === "skipped"
              ? "已跳过：同名项目已存在"
              : "重命名完成"
            : "文件夹已创建",
        );
      }
      setDialog(null);
      setSelection(null);
    },
  });

  function openDialog(next: Dialog) {
    mutation.reset();
    setName(next.type === "rename" ? next.entry.name : "");
    setRenamePolicy("reject");
    setDialog(next);
    setMenu(null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (mutation.isPending || !dialog) return;
    if (dialog.type === "add") {
      mutation.mutate({ kind: "add", readOnly });
    } else if (dialog.type === "folder") {
      mutation.mutate({ kind: "folder", parent, name });
    } else {
      mutation.mutate({
        kind: "rename",
        entry: dialog.entry,
        parent,
        name,
        conflictPolicy: renamePolicy,
      });
    }
  }

  const opening = useMutation({
    mutationFn: api.open,
    onSuccess: () => toast.info("已交给系统默认应用打开"),
    onError: (error) => toast.error(errorMessage(error)),
  });

  function showDetailsPanel(entry: Entry) {
    setSelection(entry.locator.logical_path);
    if (!showDetails) toggleDetails();
  }

  const [uploadRequest, setUploadRequest] = useState<{
    remote: Locator;
    paths: string[];
    conflicts: string[];
  } | null>(null);

  const fileTransfer = useMutation({
    mutationFn: async ({
      remote,
      upload,
      paths,
      downloads,
      conflictPolicy = "reject",
      conflictPaths,
    }: {
      remote: Locator;
      upload: boolean;
      paths?: string[];
      downloads?: Locator[];
      conflictPolicy?: ConflictPolicy;
      conflictPaths?: string[];
    }) => {
      const id = ++transferSequence.current;
      const jobIds = new Set<string>();
      const revealTransfer = (job: TransferJob) => {
        if (!jobIds.has(job.id)) {
          jobIds.add(job.id);
          setRecentTransfer((current) =>
            current && current.id > id ? current : { id, jobIds: [...jobIds] },
          );
          if (upload)
            setUploadIds((current) =>
              current.has(job.id) ? current : new Set([...current, job.id]),
            );
        }
      };
      const notifiedFailures = new Set<string>();
      const onProgress = (job: TransferJob) => {
        if (upload && job.state === "failed" && !notifiedFailures.has(job.id)) {
          notifiedFailures.add(job.id);
          const conflict =
            job.error_code === "already_exists" ||
            job.error_code === "conflict";
          toast.error(
            conflict
              ? `“${job.destination.logical_path}”上传发生冲突`
              : `“${job.destination.logical_path}”上传失败`,
            {
              description: conflict
                ? `${job.error_message ?? "目标已有同名项目"}。请检查后重新上传并选择处理方式。`
                : (job.error_message ?? "请检查后重试"),
            },
          );
        }
        revealTransfer(job);
        transfersFeed.pushProgress(job);
      };
      const batch = downloads
        ? await api.downloadFiles(downloads, onProgress)
        : paths
          ? await api.uploadDroppedFiles(
              remote,
              paths,
              onProgress,
              conflictPolicy,
              conflictPaths,
            )
          : await api.transferLocalFile(
              remote,
              upload,
              onProgress,
              conflictPolicy,
            );
      for (const job of batch?.jobs ?? []) {
        onProgress(job);
      }
      return batch;
    },
    onSuccess: (batch, { upload }) => {
      if (batch) {
        if (upload)
          setUploadIds(
            (current) =>
              new Set([...current, ...batch.jobs.map((job) => job.id)]),
          );
        void client.invalidateQueries({ queryKey: queryKeys.transfers() });
        if (batch.failures.length) {
          toast.warning(
            `已提交 ${batch.jobs.length} 项，${batch.failures.length} 项未开始`,
            { description: batch.failures.join("；") },
          );
        }
      }
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const uploadPreparing = useRef(false);
  const prepareUpload = useMutation({
    mutationFn: ({ remote, paths }: { remote: Locator; paths?: string[] }) =>
      api.preflightUpload(remote, paths),
    onSuccess: (result, { remote }) => {
      if (!result) return;
      if (result.conflicts.length) {
        setUploadRequest({ remote, ...result });
      } else {
        fileTransfer.mutate({
          remote,
          paths: result.paths,
          upload: true,
          conflictPolicy: "reject",
          conflictPaths: [],
        });
      }
    },
    onError: (error) =>
      toast.error(`上传预检测失败：${errorMessage(error)}`),
    onSettled: () => {
      uploadPreparing.current = false;
    },
  });

  function requestUpload(remote: Locator, paths?: string[]) {
    if (uploadPreparing.current || uploadRequest || fileTransfer.isPending)
      return;
    uploadPreparing.current = true;
    prepareUpload.mutate({ remote, paths });
  }

  function downloadSelection() {
    if (
      fileTransfer.isPending ||
      selectedEntries.length === 0 ||
      selectedEntries.some((entry) => entry.kind !== "file")
    )
      return;
    fileTransfer.mutate({
      remote: selectedEntries[0].locator,
      upload: false,
      downloads: selectedEntries.map((entry) => entry.locator),
    });
  }

  const pasteMutation = useMutation({
    mutationFn: async ({
      clipboard: activeClipboard,
      destination,
      items,
      conflictPolicy,
    }: {
      clipboard: FileClipboard;
      destination: Locator;
      items: Entry[];
      conflictPolicy: ConflictPolicy;
    }) => {
      const run: PasteRun = {
        clipboard: activeClipboard,
        destination,
        items,
        remaining: [...items],
        failures: [],
        started: 0,
        completed: 0,
        collecting: true,
      };
      pasteRun.current = run;
      pasteTerminalJobs.current.clear();
      setPastePending(true);
      const result = await runBatch(
        items,
        async (item) => {
          const job = await api.startTransfer(
            activeClipboard.mode === "cut" ? "move" : "copy",
            item.locator,
            destinationFor(item, destination),
            (progress) =>
              trackPasteProgress(progress, item, activeClipboard.mode),
            conflictPolicy,
          );
          pasteJobs.current.set(job.id, {
            entry: item,
            mode: activeClipboard.mode,
          });
          run.started += 1;
          const terminal = pasteTerminalJobs.current.get(job.id);
          if (terminal && terminal.mode === activeClipboard.mode) {
            pasteTerminalJobs.current.delete(job.id);
            settlePasteJob(terminal.job);
          } else if (!activeTransfer(job)) {
            settlePasteJob(job);
          }
          return job;
        },
        3,
      );
      run.failures.push(...result.failed);
      run.collecting = false;
      finalizePasteRun();
      return result;
    },
    onError: (error) => {
      pasteJobs.current.clear();
      pasteTerminalJobs.current.clear();
      pasteRun.current = null;
      setPastePending(false);
      toast.error(errorMessage(error));
    },
  });

  function startPaste(
    request: Omit<PasteRequest, "conflicts">,
    conflictPolicy: ConflictPolicy,
  ) {
    const actionableItems =
      conflictPolicy === "overwrite"
        ? request.items.filter(
            (item) =>
              !sameLocator(
                item.locator,
                destinationFor(item, request.destination),
              ),
          )
        : request.items;
    if (actionableItems.length === 0) {
      setPasteRetry(null);
      if (
        request.clipboard.mode === "cut" &&
        useBrowser.getState().clipboard === request.clipboard
      )
        useBrowser.getState().clearClipboard();
      toast.info(
        request.clipboard.mode === "cut"
          ? "项目已在当前位置，无需移动"
          : "已保留原项目，未创建副本",
      );
      return;
    }
    toast.info(
      `正在${request.clipboard.mode === "cut" ? "移动" : "复制"} ${actionableItems.length} 项…`,
    );
    pasteMutation.mutate({
      ...request,
      items: actionableItems,
      conflictPolicy,
    });
  }

  const preparePaste = useMutation({
    mutationFn: (request: Omit<PasteRequest, "conflicts">) =>
      api.preflightTransferConflicts(
        request.destination,
        request.items.map((item) => item.locator),
      ),
    onSuccess: (conflicts, request) => {
      if (conflicts.length) {
        setPasteRequest({ ...request, conflicts });
      } else {
        startPaste(request, "reject");
      }
    },
    onError: (error) =>
      toast.error(`无法检查同名项目：${errorMessage(error)}`),
    onSettled: () => {
      pastePreparing.current = false;
    },
  });

  const pasteBusy =
    pastePending || pasteMutation.isPending || preparePaste.isPending;

  function copySelection() {
    if (!volume || selectedEntries.length === 0) return;
    if (selectedEntries.some((entry) => entry.kind === "symlink")) {
      toast.warning("符号链接不能复制");
      return;
    }
    setClipboard(selectedEntries, "copy");
    setPasteRetry(null);
    toast.info(
      `已复制 ${selectedEntries.length} 项，按 ${shortcutLabel("V")} 粘贴`,
    );
  }

  async function copySelectionAddresses(kind: "link" | "path") {
    if (!volume || selectedEntries.length === 0) return;
    const label = kind === "link" ? "链接" : "路径";
    try {
      await navigator.clipboard.writeText(
        selectedEntries
          .map((entry) =>
            kind === "link"
              ? storageLink(entry.locator)
              : storagePath(volume, entry.locator),
          )
          .join("\n"),
      );
      toast.success(
        selectedEntries.length === 1
          ? `${label}已复制`
          : `已复制 ${selectedEntries.length} 条${label}`,
      );
    } catch (error) {
      toast.error(`复制${label}失败：${errorMessage(error)}`);
    }
  }

  function cutSelection() {
    if (!volume || selectedEntries.length === 0) return;
    if (selectedEntries.some((entry) => entry.kind === "symlink")) {
      toast.warning("符号链接不能剪切");
      return;
    }
    if (!canCutVolume(volume)) {
      toast.warning(
        volume.read_only
          ? "只读位置不能剪切，请使用复制"
          : !volume.capabilities.delete
            ? "当前位置不支持删除，不能剪切"
            : "当前位置不能剪切",
      );
      return;
    }
    setClipboard(selectedEntries, "cut");
    setPasteRetry(null);
    toast.info(
      `已剪切 ${selectedEntries.length} 项，切换目录后按 ${shortcutLabel("V")} 粘贴`,
    );
  }

  function pasteSelection() {
    const activeClipboard = useBrowser.getState().clipboard;
    if (!activeClipboard || activeClipboard.entries.length === 0) {
      toast.info("没有可粘贴的项目");
      return;
    }
    if (!volume || pastePreparing.current || pasteRequest || pasteBusy) return;
    const retryMatches =
      Boolean(pasteRetry) &&
      pasteRetry?.clipboard === activeClipboard &&
      pasteRetry?.signature === clipboardSignature(activeClipboard) &&
      sameLocator(pasteRetry.destination, parent);
    const items =
      retryMatches && pasteRetry ? pasteRetry.entries : activeClipboard.entries;
    const blockReason = getPasteBlockReason(items, parent, volume);
    if (blockReason) {
      toast.warning(blockReason);
      return;
    }
    pastePreparing.current = true;
    preparePaste.mutate({
      clipboard: activeClipboard,
      destination: parent,
      items,
    });
  }

  const handleStep = useCallback(
    (direction: -1 | 1) => {
      step(direction);
      setSelection(null);
      setSearch("");
      setDebouncedSearch("");
      setMenu(null);
    },
    [setSelection, step],
  );

  // Ref-backed global shortcuts — eliminates the P0 stale-closure paste bug!
  const anyLocalOverlayOpen = Boolean(
    viewOptions ||
      preview ||
      contentSearch ||
      s3Manager ||
      deleteDialog ||
      uploadRequest ||
      pasteRequest ||
      transferDialog ||
      cardCopyPrompt ||
      editingLocation ||
      removingLocation ||
      dialog ||
      locationMenu ||
      menu,
  );

  useGlobalShortcuts({
    enabled: true,
    handlers: {
      onCommandPalette: () => {
        const ui = useUiStore.getState();
        if (ui.commandPaletteOpen) {
          ui.setCommandPaletteOpen(false);
          return;
        }
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        ui.setCommandPaletteOpen(true);
      },
      onEditPath: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        if (page === "browser" && volume) triggerPathEdit();
      },
      onFocusFilter: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        if (page === "browser" && volume) triggerSearchFocus();
      },
      onToggleSidebar: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        toggleSidebarCollapsed();
      },
      onToggleInspector: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        if (page === "browser" && volume) toggleDetails();
      },
      onBack: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        if (page === "browser") handleStep(-1);
      },
      onForward: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        if (page === "browser") handleStep(1);
      },
      onNewFolder: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        if (
          page === "browser" &&
          volume &&
          volume.capabilities.create_directory
        ) {
          openDialog({ type: "folder" });
        }
      },
      onOpenSettings: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        if (page === "photo-review" || page === "photo-library") {
          useBrowser.getState().openReviewSettings();
        } else {
          setPage("settings");
        }
      },
      onCopy: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        copySelection();
      },
      onCut: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        cutSelection();
      },
      onPaste: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        pasteSelection();
      },
      onRename: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        if (
          selected &&
          selected.kind !== "symlink" &&
          volume?.capabilities.rename !== "unsupported"
        ) {
          openDialog({ type: "rename", entry: selected });
        }
      },
      onDelete: () => {
        if (anyLocalOverlayOpen || hasAnyOpenDialog()) return;
        if (
          selectedEntries.length > 0 &&
          selectedEntries.every((entry) => entry.kind !== "symlink") &&
          volume?.capabilities.delete
        ) {
          setDeleteDialog({ entries: selectedEntries, mode: "default" });
        }
      },
    },
  });

  function openEntry(entry: Entry) {
    if (isDirectory(entry) && volume)
      navigate(volume.id, entry.locator.logical_path);
    else if (
      entry.kind === "file" &&
      volume?.capabilities.native_open &&
      !opening.isPending
    )
      opening.mutate(entry.locator);
    else if (entry.kind === "symlink" || entry.kind === "file")
      showDetailsPanel(entry);
  }

  function showEntryMenu(
    entry: Entry,
    x: number,
    y: number,
    trigger: HTMLElement,
  ) {
    if (!selectedPaths.has(entry.locator.logical_path))
      setSelection(entry.locator.logical_path);
    setMenuPosition({ x, y, trigger });
    setMenu(entry.locator.logical_path);
  }

  const menuEntry = entries.find(
    (entry) => entry.locator.logical_path === menu,
  );
  const retryAvailable =
    Boolean(pasteRetry) &&
    pasteRetry?.clipboard === clipboard &&
    Boolean(clipboard) &&
    pasteRetry?.signature === clipboardSignature(clipboard) &&
    sameLocator(pasteRetry.destination, parent);

  const openVolume = useCallback(
    (item: Volume) => navigate(item.id, ""),
    [navigate],
  );

  async function openTransferDirectory(job: TransferJob) {
    const target = volumes.find(
      (item) => item.id === job.destination.volume_id,
    );
    if (target && target.root.type !== "local") {
      navigate(
        target.id,
        job.destination.logical_path.split("/").slice(0, -1).join("/"),
      );
    } else {
      return api.openTransferFile(job.id, true);
    }
  }

  async function openDirectoryReview(root: Locator) {
    if (reviewPending) return;
    const request = ++reviewRequest.current;
    const origin = useBrowser.getState().history[useBrowser.getState().index];
    setReviewPending(true);
    setMenu(null);
    try {
      const session = await reviewScan.open({
        name: "",
        jpg: root,
        raw: null,
        directory: true,
      });
      if (!session) return;
      await client.fetchQuery({
        queryKey: queryKeys.reviewCatalog(),
        queryFn: reviewApi.catalog,
        staleTime: 0,
      });
      const current = useBrowser.getState();
      if (
        request !== reviewRequest.current ||
        current.page !== "browser" ||
        current.history[current.index] !== origin
      )
        return;
      if (
        origin?.volumeId !== root.volume_id ||
        origin.path !== root.logical_path
      )
        navigate(root.volume_id, root.logical_path);
      setDirectoryReview(session.id);
      setPage("photo-review");
    } catch (error) {
      if (request === reviewRequest.current) toast.error(errorMessage(error));
    } finally {
      setReviewPending(false);
    }
  }

  const clipboardPaths = useMemo(
    () =>
      new Set(
        clipboard?.entries.map((entry) => entry.locator.logical_path) ?? [],
      ),
    [clipboard],
  );

  const canPasteHere = Boolean(
    clipboard &&
      !pasteBusy &&
      volume &&
      !getPasteBlockReason(clipboard.entries, parent, volume),
  );

  const handleRefresh = useCallback(() => {
    void entriesQuery.refetch();
    void client.invalidateQueries({ queryKey: queryKeys.previewRoot() });
  }, [client, entriesQuery]);

  return (
    <div className="app-shell flex min-h-0 w-screen flex-1 overflow-hidden bg-surface text-primary">
      {updater.busy && <UpdateProgressDialog updater={updater} />}

      <SplitPane
        side="left"
        size={sidebarWidth}
        minSize={SIDEBAR_WIDTH_MIN}
        maxSize={SIDEBAR_WIDTH_MAX}
        defaultResetSize={SIDEBAR_WIDTH_DEFAULT}
        collapsed={sidebarCollapsed}
        onSizeChange={setSidebarWidth}
        handleLabel="调整侧边栏宽度"
        className="h-full min-h-0 flex-1"
        paneClassName="h-full"
        contentClassName="flex h-full min-h-0 flex-col overflow-hidden"
        pane={
          <Sidebar
            version={updater.version}
            volumes={volumes}
            volume={volume}
            activeTransferCount={transfersFeed.activeCount}
            onToggleCollapse={toggleSidebarCollapsed}
            onAdd={() => openDialog({ type: "add" })}
            openVolume={openVolume}
            navigate={navigate}
            onLocationMenu={setLocationMenu}
          />
        }
      >
        <main className="main-content flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface">
          <AppHeader
            volumes={volumes}
            volume={volume}
            path={path}
            selected={selected}
            selectedEntries={selectedEntries}
            parent={parent}
            search={search}
            setSearch={setSearch}
            onStep={handleStep}
            navigate={navigate}
            openingPending={opening.isPending}
            transferPending={fileTransfer.isPending || prepareUpload.isPending}
            pastePending={pasteBusy}
            openEntry={openEntry}
            openDialog={openDialog}
            setTransferDialog={setTransferDialog}
            setDeleteDialog={setDeleteDialog}
            onFileTransfer={(request) =>
              request.upload
                ? requestUpload(request.remote)
                : fileTransfer.mutate({
                    ...request,
                    conflictPolicy: "overwrite",
                  })
            }
            onPreview={() =>
              setPreview({ entries: selectedEntries, siblings: entries })
            }
            onCopy={copySelection}
            onCut={cutSelection}
            onPaste={pasteSelection}
            onContentSearch={() => setContentSearch(true)}
            onManage={(object) =>
              setS3Manager({
                locator: object && selected ? selected.locator : parent,
                object,
              })
            }
            onViewOptions={() => setViewOptions(true)}
            onRefresh={handleRefresh}
            isFetching={entriesQuery.isFetching}
            onOpenTransferDirectory={openTransferDirectory}
            transfers={transfersFeed.jobs}
            uploadIds={uploadIds}
            recentTransfer={recentTransfer}
            transfersLoading={transfersFeed.isLoading}
            transfersError={Boolean(transfersFeed.error)}
            onRetryTransfers={() => void transfersFeed.refetch()}
            onReview={(root) => void openDirectoryReview(root)}
            reviewPending={reviewPending}
          />

          {reviewScan.pending && (
            <div
              className="fixed bottom-14 left-1/2 z-[var(--z-dialog)] w-[360px] max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-[var(--radius-md)] border border-default bg-elevated px-4 py-3 shadow-[var(--shadow-popover)]"
              aria-label="正在打开审图"
            >
              <ReviewScanStatus scan={reviewScan} />
            </div>
          )}

          {volumesQuery.isError && (
            <FloatingNotice key={errorMessage(volumesQuery.error)}>
              {errorMessage(volumesQuery.error)}
              <button
                type="button"
                onClick={() => void volumesQuery.refetch()}
              >
                重试
              </button>
            </FloatingNotice>
          )}
          {updater.availableVersion && page !== "settings" && (
            <FloatingNotice key={updater.availableVersion}>
              Filo {updater.availableVersion} 已可用
              <button type="button" onClick={() => setPage("settings")}>
                查看更新
              </button>
            </FloatingNotice>
          )}
          {!desktop && (
            <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-warning-soft px-3 py-1.5 text-[12px] text-warning">
              <Info size={14} strokeWidth={1.75} className="shrink-0" />
              <span>
                当前为静态界面预览。请运行{" "}
                <code className="rounded bg-surface/70 px-1 font-mono text-[11px]">
                  make dev
                </code>{" "}
                或使用{" "}
                <code className="rounded bg-surface/70 px-1 font-mono text-[11px]">
                  ?mock=1
                </code>{" "}
                体验完整交互。
              </span>
            </div>
          )}

          {page === "overview" && (
            <OverviewPage
              volumes={volumes}
              loading={volumesQuery.isPending}
              openVolume={openVolume}
              onAdd={() => openDialog({ type: "add" })}
            />
          )}

          {page === "browser" && volume && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {retryAvailable && pasteRetry && !pasteRequest && (
                <FloatingNotice duration={0}>
                  <div
                    className="flex items-center gap-2"
                    role="group"
                    aria-label="粘贴重试选项"
                  >
                    <span>{pasteRetry.summary}</span>
                    <button
                      type="button"
                      disabled={pasteBusy}
                      onClick={pasteSelection}
                    >
                      重试未完成项
                    </button>
                  </div>
                </FloatingNotice>
              )}
              <FileBrowser
                volume={volume}
                path={path}
                entries={entries}
                entriesQuery={entriesQuery}
                search={search}
                sort={sort}
                sortDir={sortDir}
                setSort={setSort}
                onSortChange={(nextSort, nextDir) => setSort(nextSort, nextDir)}
                onClearSearch={() => {
                  setSearch("");
                  setDebouncedSearch("");
                }}
                selection={selection}
                selectedEntries={selectedEntries}
                clipboardMode={clipboard?.mode ?? null}
                clipboardPaths={clipboardPaths}
                onPreview={() =>
                  setPreview({ entries: selectedEntries, siblings: entries })
                }
                onPreviewEntry={(entry) =>
                  setPreview({ entries: [entry], siblings: entries })
                }
                onDownloadEntry={
                  volume.root.type !== "local"
                    ? (entry) => {
                        if (
                          !fileTransfer.isPending &&
                          entry.kind === "file"
                        ) {
                          fileTransfer.mutate({
                            remote: entry.locator,
                            upload: false,
                            downloads: [entry.locator],
                          });
                        }
                      }
                    : undefined
                }
                onPaste={pasteSelection}
                canPaste={canPasteHere}
                onCreateFolder={() => openDialog({ type: "folder" })}
                onViewOptions={() => setViewOptions(true)}
                uploadPending={
                  fileTransfer.isPending || prepareUpload.isPending
                }
                onFileDrop={(paths) => {
                  setMenu(null);
                  requestUpload(parent, paths);
                }}
                onDropError={(message) => {
                  if (isTauri()) toast.warning(message);
                }}
                menu={menu}
                setMenu={setMenu}
                openEntry={openEntry}
                showEntryMenu={showEntryMenu}
                navigate={navigate}
              />
              <StatusBar
                volume={volume}
                totalCount={entriesQuery.total}
                loadedCount={entries.length}
                totalIsExact={entriesQuery.totalIsExact}
                hasNextPage={entriesQuery.hasNextPage}
                isFetching={entriesQuery.isFetching}
                sort={sort}
                pastePending={pasteBusy}
                selectedEntries={selectedEntries}
                clipboardMode={clipboard?.mode ?? null}
                clipboardCount={clipboard?.entries.length ?? 0}
                onClearClipboard={clearClipboard}
                onOpenCommandPalette={() => setCommandPaletteOpen(true)}
              />
            </div>
          )}

          {(page === "photo-review" ||
            reviewSettingsFrom === "photo-review") &&
            directoryReview && (
              <div
                className={
                  page === "settings"
                    ? "hidden"
                    : "photography-page review-page flex min-h-0 flex-1 flex-col overflow-hidden"
                }
                hidden={page === "settings"}
              >
                <DirectoryPhotoReview
                  sessionId={directoryReview}
                  onBack={() => setPage("browser")}
                />
              </div>
            )}

          {(page === "photo-library" ||
            reviewSettingsFrom === "photo-library") && (
            <div
              className={
                page === "settings"
                  ? "hidden"
                  : "photography-page review-page flex min-h-0 flex-1 flex-col overflow-hidden"
              }
              hidden={page === "settings"}
            >
              <PhotoLibraryPage />
            </div>
          )}
          {page === "photo-import" && (
            <div className="photography-page flex min-h-0 flex-1 flex-col overflow-hidden">
              <PhotoImportPage />
            </div>
          )}
          {page === "transfers" && (
            <TransfersPage
              volumes={volumes}
              uploadIds={uploadIds}
              onOpenDirectory={openTransferDirectory}
            />
          )}
          {page === "settings" && <SettingsPage updater={updater} />}
        </main>
      </SplitPane>

      <AppCommandPalette
        volumes={volumes}
        activeVolume={volume}
        path={path}
        onNavigate={navigate}
        onOpenVolume={openVolume}
        onAddStorage={() => openDialog({ type: "add" })}
        onCreateFolder={() => openDialog({ type: "folder" })}
        onContentSearch={() => setContentSearch(true)}
        onOpenReview={() => void openDirectoryReview(parent)}
        onRefresh={handleRefresh}
        onManageS3={() => setS3Manager({ locator: parent, object: false })}
        onPaste={pasteSelection}
        canPaste={canPasteHere}
      />

      {viewOptions && (
        <BrowserViewOptions onClose={() => setViewOptions(false)} />
      )}
      {preview && (
        <PreviewDialog
          entries={preview.entries}
          siblings={preview.siblings}
          listOptions={{
            search: "",
            show_hidden: showHidden,
            folders_only: false,
            sort,
            sortDir,
          }}
          onClose={() => setPreview(null)}
          onSelect={(entry) => {
            selection.reveal(entry.locator.logical_path);
            setPreview((current) =>
              current ? { ...current, entries: [entry] } : null,
            );
          }}
        />
      )}
      {contentSearch && volume && (
        <ContentSearchDialog
          parent={parent}
          showHidden={showHidden}
          onClose={() => setContentSearch(false)}
          onPreview={(entry, siblings) =>
            setPreview({ entries: [entry], siblings })
          }
        />
      )}
      {s3Manager && volume && (
        <S3ManagerDialog
          {...s3Manager}
          volume={volume}
          onClose={() => setS3Manager(null)}
        />
      )}
      {menuEntry && volume && menuPosition && (
        <EntryMenu
          entry={menuEntry}
          entries={selectedEntries}
          volume={volume}
          position={menuPosition}
          onClose={closeEntryMenu}
          onOpen={() => openEntry(menuEntry)}
          onDetails={() => showDetailsPanel(menuEntry)}
          onPreview={() =>
            setPreview({ entries: selectedEntries, siblings: entries })
          }
          onCopy={copySelection}
          onCopyLinks={() => void copySelectionAddresses("link")}
          onCopyPaths={() => void copySelectionAddresses("path")}
          onCut={cutSelection}
          onPaste={pasteSelection}
          hasClipboard={(clipboard?.entries.length ?? 0) > 0}
          canPaste={canWriteVolume(volume) && !pasteBusy}
          onUpload={() => requestUpload(parent)}
          onDownload={downloadSelection}
          downloadPending={fileTransfer.isPending}
          onManage={() =>
            setS3Manager({ locator: menuEntry.locator, object: true })
          }
          onRename={() => openDialog({ type: "rename", entry: menuEntry })}
          onReview={() => void openDirectoryReview(menuEntry.locator)}
          onTransfer={(kind) =>
            setTransferDialog({ entries: selectedEntries, kind })
          }
          onDelete={(mode) =>
            setDeleteDialog({ entries: selectedEntries, mode })
          }
        />
      )}
      {deleteDialog && volume && (
        <DeleteEntryDialog
          {...deleteDialog}
          volume={volume}
          onClose={() => setDeleteDialog(null)}
          onDeleted={(message) => {
            toast.success(message);
            setSelection(null);
            setDeleteDialog(null);
          }}
        />
      )}
      {uploadRequest && (
        <UploadDialog
          paths={uploadRequest.conflicts}
          sources={uploadRequest.paths}
          total={uploadRequest.paths.length}
          destination={`${volumes.find((item) => item.id === uploadRequest.remote.volume_id)?.name ?? ""}/${uploadRequest.remote.logical_path}`}
          onClose={() => setUploadRequest(null)}
          onStart={(conflictPolicy) => {
            fileTransfer.mutate({
              remote: uploadRequest.remote,
              paths: uploadRequest.paths,
              conflictPaths: uploadRequest.conflicts,
              upload: true,
              conflictPolicy,
            });
            setUploadRequest(null);
          }}
        />
      )}
      {pasteRequest && (
        <UploadDialog
          paths={pasteRequest.conflicts}
          sources={[]}
          total={pasteRequest.items.length}
          destination={`${volumes.find((item) => item.id === pasteRequest.destination.volume_id)?.name ?? ""}${pasteRequest.destination.logical_path ? `/${pasteRequest.destination.logical_path}` : ""}`}
          operation={pasteRequest.clipboard.mode === "cut" ? "move" : "copy"}
          onClose={() => setPasteRequest(null)}
          onStart={(conflictPolicy) => {
            const request = pasteRequest;
            setPasteRequest(null);
            startPaste(request, conflictPolicy);
          }}
        />
      )}
      {transferDialog && (
        <TransferDialog
          {...transferDialog}
          volumes={volumes}
          onClose={() => setTransferDialog(null)}
          onStarted={() => {
            setTransferDialog(null);
            setMenu(null);
            setPage("transfers");
          }}
        />
      )}
      <CardCopyWatcher onNewVolume={handleNewCard} />
      {cardCopyPrompt && (
        <CardCopyPrompt
          volume={cardCopyPrompt}
          onClose={() => setCardCopyPrompt(null)}
        />
      )}
      {locationMenu && (
        <LocationMenu
          target={locationMenu}
          onClose={closeLocationMenu}
          onEdit={(item) => {
            setLocationMenu(null);
            setEditingLocation(item);
          }}
          onRemove={(item) => {
            setLocationMenu(null);
            setRemovingLocation(item);
          }}
        />
      )}
      {editingLocation?.root.type === "s3" && (
        <S3StorageDialog
          key={editingLocation.id}
          volume={editingLocation}
          onClose={() => setEditingLocation(null)}
          onSaved={(saved) => {
            setEditingLocation(null);
            navigate(saved.id, "");
          }}
        />
      )}
      {editingLocation?.root.type === "remote" && (
        <RemoteStorageDialog
          key={editingLocation.id}
          volume={editingLocation}
          onClose={() => setEditingLocation(null)}
          onSaved={(saved) => {
            setEditingLocation(null);
            navigate(saved.id, "");
          }}
        />
      )}
      {editingLocation?.root.type === "local" && (
        <EditLocationDialog
          key={editingLocation.id}
          volume={editingLocation}
          onClose={() => setEditingLocation(null)}
          onSaved={(rootChanged) => {
            if (volume?.id === editingLocation.id) {
              toast.success("连接信息已保存");
              if (rootChanged) {
                setSelection(null);
                setSearch("");
                setDebouncedSearch("");
                setMenu(null);
              }
            }
            setEditingLocation(null);
          }}
        />
      )}
      {removingLocation && (
        <RemoveLocationDialog
          volume={removingLocation}
          onClose={() => setRemovingLocation(null)}
          onRemoved={() => {
            if (volume?.id === removingLocation.id) {
              setSelection(null);
              setSearch("");
              setDebouncedSearch("");
              setMenu(null);
            }
            setRemovingLocation(null);
          }}
        />
      )}
      {dialog && (
        <StorageActionDialog
          dialog={dialog}
          conflictPolicy={renamePolicy}
          setConflictPolicy={setRenamePolicy}
          mutation={mutation}
          submit={submit}
          name={name}
          setName={setName}
          readOnly={readOnly}
          setReadOnly={setReadOnly}
          onClose={() => setDialog(null)}
          onSavedS3={(saved) => {
            setDialog(null);
            navigate(saved.id, "");
          }}
        />
      )}
    </div>
  );
}
