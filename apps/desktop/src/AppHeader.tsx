import { useEffect, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Command,
  Download,
  Eye,
  FileSearch,
  FolderPlus,
  Images,
  LoaderCircle,
  PanelLeftOpen,
  PanelRight,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { isTauri } from "@/lib/ipc";
import {
  selectSearchFocusTrigger,
  selectSidebarCollapsed,
  useBrowserPrefsStore,
  useUiStore,
} from "@/stores";
import { Button, IconButton, Kbd, SearchInput, Tooltip, cn } from "@/ui";
import { PathBar } from "@/features/shell/PathBar";
import { FloatingNotice } from "./FloatingNotice";
import {
  BrowserActionsMenu,
  useNativeBrowserMenu,
  type BrowserAction,
} from "./BrowserActionsMenu";
import { useDirectoryRefresh } from "@/hooks/useDirectoryRefresh";
import { useBrowser } from "./store";
import { TransferTasksMenu } from "./TransferTasksMenu";
import { canCutVolume, canWriteVolume } from "./fileClipboard";
import {
  isDirectory,
  type DeleteMode,
  type Entry,
  type Locator,
  type TransferJob,
  type TransferKind,
  type Volume,
} from "./types";
import type { Dialog } from "./StorageActionDialog";

const PAGE_META: Record<
  Exclude<ReturnType<typeof useBrowser.getState>["page"], "browser">,
  { title: string; subtitle: string }
> = {
  overview: { title: "概览", subtitle: "本地与云端存储空间总览" },
  transfers: { title: "传输任务", subtitle: "实时队列与历史记录" },
  settings: { title: "设置", subtitle: "偏好、凭据安全与预览缓存" },
  "photo-library": { title: "审图", subtitle: "相册筛选与评分" },
  "photo-import": { title: "拷卡", subtitle: "存储卡安全导入" },
  "photo-review": { title: "审图", subtitle: "照片快速审阅" },
};

export function AppHeader({
  volumes,
  volume,
  path,
  selected,
  selectedEntries,
  parent,
  search,
  setSearch,
  onStep,
  navigate,
  openingPending,
  transferPending,
  pastePending,
  openEntry,
  openDialog,
  setTransferDialog,
  setDeleteDialog,
  onFileTransfer,
  onPreview,
  onCopy,
  onCut,
  onPaste,
  onContentSearch,
  onManage,
  onViewOptions,
  onRefresh,
  isFetching,
  transfers,
  uploadIds,
  recentTransfer,
  transfersLoading,
  transfersError,
  onRetryTransfers,
  onOpenTransferDirectory,
  onReview,
  reviewPending,
}: {
  volumes: Volume[];
  volume?: Volume;
  path: string;
  selected?: Entry;
  selectedEntries: Entry[];
  parent: Locator;
  search: string;
  setSearch: (search: string) => void;
  onStep: (direction: -1 | 1) => void;
  navigate: (volumeId: string, path: string) => void;
  openingPending: boolean;
  transferPending: boolean;
  pastePending: boolean;
  openEntry: (entry: Entry) => void;
  openDialog: (dialog: Dialog) => void;
  setTransferDialog: (dialog: { entries: Entry[]; kind: TransferKind }) => void;
  setDeleteDialog: (dialog: { entries: Entry[]; mode: DeleteMode }) => void;
  onFileTransfer: (request: { remote: Locator; upload: boolean }) => void;
  onPreview: () => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onContentSearch: () => void;
  onManage: (object: boolean) => void;
  onViewOptions: () => void;
  onRefresh: () => void;
  isFetching: boolean;
  onOpenTransferDirectory: (job: TransferJob) => Promise<string | null | void>;
  transfers: TransferJob[];
  uploadIds: Set<string>;
  recentTransfer: { id: number; jobIds: string[] } | null;
  transfersLoading: boolean;
  transfersError: boolean;
  onRetryTransfers: () => void;
  onReview: (root: Locator) => void;
  reviewPending: boolean;
}) {
  const page = useBrowser((s) => s.page);
  const index = useBrowser((s) => s.index);
  const historyLength = useBrowser((s) => s.history.length);
  const showHidden = useBrowser((s) => s.showHidden);
  const showDetails = useBrowser((s) => s.showDetails);
  const hasClipboard = useBrowser((s) => (s.clipboard?.entries.length ?? 0) > 0);
  const toggleHidden = useBrowser((s) => s.toggleHidden);
  const toggleDetails = useBrowser((s) => s.toggleDetails);
  const setPage = useBrowser((s) => s.setPage);

  const sidebarCollapsed = useBrowserPrefsStore(selectSidebarCollapsed);
  const toggleSidebarCollapsed = useBrowserPrefsStore(
    (s) => s.toggleSidebarCollapsed,
  );

  const searchFocusTrigger = useUiStore(selectSearchFocusTrigger);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastSearchTriggerRef = useRef(searchFocusTrigger);

  useEffect(() => {
    if (searchFocusTrigger === lastSearchTriggerRef.current) return;
    lastSearchTriggerRef.current = searchFocusTrigger;
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, [searchFocusTrigger]);

  const macTauri =
    isTauri() &&
    typeof navigator !== "undefined" &&
    navigator.platform.toLowerCase().includes("mac");

  const canOperate =
    selectedEntries.length > 0 &&
    selectedEntries.every((entry) => entry.kind !== "symlink");
  const browsing = page === "browser" && Boolean(volume);
  const remote = Boolean(volume && volume.root.type !== "local");
  const canWrite = canWriteVolume(volume);
  const canCut = canCutVolume(volume);
  const refresh = useDirectoryRefresh({ parent, remote, active: browsing });

  const actions: BrowserAction[] = [
    {
      id: "open",
      group: "文件",
      label: "打开",
      disabled:
        !browsing ||
        !selected ||
        selected.kind === "symlink" ||
        (!isDirectory(selected) && !volume?.capabilities.native_open) ||
        openingPending,
      run: () => selected && openEntry(selected),
    },
    {
      id: "photo-review",
      group: "文件",
      label: reviewPending ? "正在打开审图…" : "进入审图",
      disabled: !browsing || reviewPending,
      run: () =>
        onReview(selected && isDirectory(selected) ? selected.locator : parent),
    },
    {
      id: "rename",
      group: "文件",
      label: "重命名…",
      disabled:
        !browsing ||
        !selected ||
        selected.kind === "symlink" ||
        volume?.capabilities.rename === "unsupported",
      run: () => selected && openDialog({ type: "rename", entry: selected }),
    },
    {
      id: "copy-selection",
      group: "剪贴板",
      label: "复制",
      disabled: !browsing || !canOperate,
      run: onCopy,
    },
    {
      id: "cut-selection",
      group: "剪贴板",
      label: "剪切",
      disabled: !browsing || !canOperate || !canCut,
      run: onCut,
    },
    {
      id: "paste",
      group: "剪贴板",
      label: pastePending ? "正在粘贴…" : "粘贴",
      disabled: !browsing || !hasClipboard || !canWrite || pastePending,
      run: onPaste,
    },
    {
      id: "copy",
      group: "文件",
      label: "复制到…",
      disabled: !browsing || !canOperate,
      run: () => setTransferDialog({ entries: selectedEntries, kind: "copy" }),
    },
    {
      id: "move",
      group: "文件",
      label: "移动到…",
      disabled: !browsing || !canOperate || !canCut,
      run: () => setTransferDialog({ entries: selectedEntries, kind: "move" }),
    },
    {
      id: "parent",
      group: "显示",
      label: "上级目录",
      disabled: !browsing || !path,
      run: () =>
        volume && navigate(volume.id, path.split("/").slice(0, -1).join("/")),
    },
    {
      id: "hidden",
      group: "显示",
      label: "显示隐藏文件",
      disabled: !browsing,
      checked: showHidden,
      run: toggleHidden,
    },
    {
      id: "auto-refresh",
      group: "显示",
      label: `自动刷新（${remote ? "15 秒，大目录较慢" : "5 秒"}）`,
      disabled: !browsing,
      checked: refresh.enabled,
      run: () => refresh.setEnabled(!refresh.enabled),
    },
    {
      id: "view-options",
      group: "显示",
      label: "查看显示选项…",
      disabled: !browsing,
      run: onViewOptions,
    },
    {
      id: "object",
      group: "存储管理",
      label: "对象管理…",
      disabled:
        !browsing || volume?.root.type !== "s3" || selected?.kind !== "file",
      run: () => onManage(true),
    },
    {
      id: "bucket",
      group: "存储管理",
      label:
        path || (volume?.root.type === "s3" && volume.root.prefix)
          ? "目录版本…"
          : "Bucket 管理…",
      disabled: !browsing || volume?.root.type !== "s3",
      run: () => onManage(false),
    },
  ];
  const nativeFailed = useNativeBrowserMenu(actions);

  const pageMeta = page === "browser" ? null : PAGE_META[page];

  return (
    <>
      <header
        data-tauri-drag-region
        className={cn(
          "flex h-11 shrink-0 items-center gap-2 border-b border-subtle bg-surface pr-2.5 text-primary select-none",
          sidebarCollapsed && macTauri ? "pl-[76px]" : "pl-2.5",
        )}
      >
        {/* Expand sidebar button when collapsed */}
        {sidebarCollapsed ? (
          <Tooltip content="展开侧栏" shortcut={["⌘", "B"]} side="bottom">
            <IconButton
              size="sm"
              variant="ghost"
              aria-label="展开侧栏"
              onClick={toggleSidebarCollapsed}
            >
              <PanelLeftOpen size={16} strokeWidth={1.75} />
            </IconButton>
          </Tooltip>
        ) : null}

        {browsing && volume ? (
          <>
            {/* Navigation Back / Forward */}
            <div className="flex shrink-0 items-center gap-0.5">
              <Tooltip content="后退" shortcut={["⌘", "["]} side="bottom">
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-label="后退"
                  disabled={index <= 0}
                  onClick={() => onStep(-1)}
                >
                  <ChevronLeft size={16} strokeWidth={1.75} />
                </IconButton>
              </Tooltip>
              <Tooltip content="前进" shortcut={["⌘", "]"]} side="bottom">
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-label="前进"
                  disabled={index >= historyLength - 1}
                  onClick={() => onStep(1)}
                >
                  <ChevronRight size={16} strokeWidth={1.75} />
                </IconButton>
              </Tooltip>
            </div>

            {/* Integrated Editable Breadcrumb / Path Bar */}
            <PathBar volume={volume} path={path} navigate={navigate} />

            {/* Contextual compact action buttons */}
            <div className="flex shrink-0 items-center gap-1">
              <Tooltip
                content={
                  volume.read_only
                    ? "只读存储无法保存审图进度"
                    : "审阅当前目录的照片"
                }
                side="bottom"
              >
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={reviewPending}
                  leadingIcon={
                    reviewPending ? (
                      <LoaderCircle
                        size={14}
                        strokeWidth={1.75}
                        className="animate-spin"
                      />
                    ) : (
                      <Images size={14} strokeWidth={1.75} />
                    )
                  }
                  onClick={() => onReview(parent)}
                >
                  {reviewPending ? "打开中…" : "审图"}
                </Button>
              </Tooltip>

              <Tooltip content="预览" shortcut="Space" side="bottom">
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-label="预览"
                  disabled={selectedEntries.length === 0}
                  onClick={onPreview}
                >
                  <Eye size={16} strokeWidth={1.75} />
                </IconButton>
              </Tooltip>

              <Tooltip content="搜索文件内容" side="bottom">
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-label="搜索文件内容"
                  onClick={onContentSearch}
                >
                  <FileSearch size={16} strokeWidth={1.75} />
                </IconButton>
              </Tooltip>

              <span
                aria-hidden="true"
                className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]"
              />

              {volume.root.type !== "local" ? (
                <>
                  <Tooltip content="上传文件" side="bottom">
                    <IconButton
                      size="sm"
                      variant="ghost"
                      aria-label="上传文件"
                      disabled={!canWrite || transferPending}
                      onClick={() =>
                        onFileTransfer({ remote: parent, upload: true })
                      }
                    >
                      <Upload size={16} strokeWidth={1.75} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip content="下载选中文件" side="bottom">
                    <IconButton
                      size="sm"
                      variant="ghost"
                      aria-label="下载文件"
                      disabled={selected?.kind !== "file" || transferPending}
                      onClick={() =>
                        selected &&
                        onFileTransfer({
                          remote: selected.locator,
                          upload: false,
                        })
                      }
                    >
                      <Download size={16} strokeWidth={1.75} />
                    </IconButton>
                  </Tooltip>
                </>
              ) : null}

              <Tooltip
                content="新建文件夹"
                shortcut={["⌘", "⇧", "N"]}
                side="bottom"
              >
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-label="新建文件夹"
                  disabled={!volume.capabilities.create_directory}
                  onClick={() => openDialog({ type: "folder" })}
                >
                  <FolderPlus size={16} strokeWidth={1.75} />
                </IconButton>
              </Tooltip>

              <Tooltip
                content={volume.capabilities.trash ? "移入回收站" : "删除"}
                shortcut={["⌘", "⌫"]}
                side="bottom"
              >
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-label={volume.capabilities.trash ? "移入回收站" : "删除"}
                  disabled={!canOperate || !volume.capabilities.delete}
                  onClick={() =>
                    canOperate &&
                    setDeleteDialog({
                      entries: selectedEntries,
                      mode: "default",
                    })
                  }
                >
                  <Trash2 size={16} strokeWidth={1.75} />
                </IconButton>
              </Tooltip>

              <Tooltip content="刷新目录" side="bottom">
                <IconButton
                  size="sm"
                  variant="ghost"
                  aria-label="刷新"
                  onClick={() => void onRefresh()}
                >
                  <RefreshCw
                    size={16}
                    strokeWidth={1.75}
                    className={isFetching ? "animate-spin" : undefined}
                  />
                </IconButton>
              </Tooltip>

              <BrowserActionsMenu
                actions={actions}
                nativeFailed={nativeFailed}
              />

              <span
                aria-hidden="true"
                className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]"
              />

              <SearchInput
                ref={searchInputRef}
                size="sm"
                aria-label="筛选当前目录"
                placeholder="筛选…"
                shortcut={["⌘", "F"]}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onClear={() => setSearch("")}
                containerClassName="w-[144px] transition-[width] duration-[var(--duration-normal)] focus-within:w-[192px]"
              />

              <Tooltip
                content="切换详情面板"
                shortcut={["⌘", "I"]}
                side="bottom"
              >
                <IconButton
                  size="sm"
                  variant="ghost"
                  active={showDetails}
                  aria-label="切换详情面板"
                  aria-pressed={showDetails}
                  onClick={toggleDetails}
                >
                  <PanelRight size={16} strokeWidth={1.75} />
                </IconButton>
              </Tooltip>
            </div>
          </>
        ) : (
          <div
            data-tauri-drag-region
            className="flex min-w-0 flex-1 items-center gap-2.5"
          >
            <h1
              data-tauri-drag-region
              className="m-0 shrink-0 text-[14px] font-semibold tracking-tight text-primary"
            >
              {pageMeta?.title ?? "存储浏览器"}
            </h1>
            {pageMeta?.subtitle ? (
              <span
                data-tauri-drag-region
                className="hidden truncate text-[12px] text-muted sm:inline"
              >
                {pageMeta.subtitle}
              </span>
            ) : null}
            <div data-tauri-drag-region className="flex-1" />
            {page === "overview" ? (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Plus size={14} strokeWidth={1.75} />}
                onClick={() => openDialog({ type: "add" })}
              >
                添加存储空间
              </Button>
            ) : null}
          </div>
        )}

        {/* Right utility cluster: Transfers + Command Palette */}
        <div className="flex shrink-0 items-center gap-1">
          <TransferTasksMenu
            volumes={volumes}
            jobs={transfers}
            uploadIds={uploadIds}
            recentTransfer={recentTransfer}
            loading={transfersLoading}
            error={transfersError}
            onRetry={onRetryTransfers}
            onViewAll={() => setPage("transfers")}
            onOpenDirectory={onOpenTransferDirectory}
          />

          <Tooltip content="打开命令面板" shortcut={["⌘", "K"]} side="bottom">
            <button
              type="button"
              aria-label="命令面板"
              onClick={() => setCommandPaletteOpen(true)}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border border-default bg-canvas px-1.5 text-[11px] font-medium text-secondary transition-colors hover:border-strong hover:bg-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
            >
              <Command size={13} strokeWidth={1.75} aria-hidden="true" />
              <Kbd className="border-0 bg-transparent px-0 text-[10px]">K</Kbd>
            </button>
          </Tooltip>
        </div>
      </header>

      {browsing && refresh.error ? (
        <FloatingNotice key={refresh.error}>
          检查变化失败：{refresh.error}
          <button type="button" onClick={refresh.retry}>
            重试
          </button>
        </FloatingNotice>
      ) : null}
    </>
  );
}
