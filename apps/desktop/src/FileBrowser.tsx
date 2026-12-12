import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Eye,
  FolderOpen,
  FolderPlus,
  LoaderCircle,
  MoreHorizontal,
  SearchX,
  Upload,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { errorMessage } from "./api";
import { typeName } from "./components";
import { useBrowser } from "./store";
import { type Entry, type EntrySort, type Volume } from "./types";
import { useExternalFileDrop } from "./useExternalFileDrop";
import { canWriteVolume, type ClipboardMode } from "./fileClipboard";
import {
  defaultSortDirection,
  type useDirectoryQuery,
} from "./useDirectoryQuery";
import { DetailsPanel } from "./DetailsPanel";
import { StorageTypeLabel } from "./StorageProvider";
import { browserRows } from "./browserRows";
import { DirectoryMenu, type MenuPosition } from "./DirectoryMenu";
import { BucketPrefixNavigation } from "./BucketPrefixNavigation";
import { EntryThumbnail } from "@/features/browser/EntryThumbnail";
import { useFileSelection as useModernFileSelection } from "@/hooks/useFileSelection";
import { useVirtualList } from "@/hooks/useVirtualList";
import { formatBytes, formatCount, formatDateTime } from "@/lib/format";
import {
  INSPECTOR_WIDTH_DEFAULT,
  INSPECTOR_WIDTH_MAX,
  INSPECTOR_WIDTH_MIN,
  selectInspectorWidth,
  useBrowserPrefsStore,
  useNavigationStore,
  type SortDirection,
} from "@/stores";
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  SkeletonRows,
  SplitPane,
  cn,
} from "@/ui";

export type { EntrySort } from "./types";

export const FILE_ROW_HEIGHT = 34;
export const FILE_HEADER_HEIGHT = 32;

const EMPTY_STRING_ARRAY: string[] = [];

export type FileSelectionController = {
  areaRef: RefObject<HTMLDivElement | null>;
  selectedPaths: Set<string>;
  rectangle: { x: number; y: number; width: number; height: number } | null;
  focusPendingRow: () => void;
  setSelection: (path: string | null) => void;
  reveal: (path: string) => void;
  select: (
    path: string,
    modifiers: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean },
  ) => void;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onClickCapture: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
};

type SortableColumn = "name" | "size" | "modified";

export function FileBrowser({
  volume,
  path,
  entries,
  entriesQuery,
  search,
  sort,
  setSort,
  selection: externalSelection,
  selectedEntries: externalSelectedEntries,
  clipboardMode,
  clipboardCount,
  clipboardPaths,
  pastePending,
  onPreview,
  onPaste,
  canPaste,
  onCreateFolder,
  onViewOptions,
  uploadPending,
  onFileDrop,
  onDropError,
  menu,
  setMenu,
  openEntry,
  showEntryMenu,
  navigate,
  sortDir: propSortDir,
  onSortChange,
  onClearSearch,
  onPreviewEntry,
  onDownloadEntry,
}: {
  volume: Volume;
  path: string;
  entries: Entry[];
  entriesQuery: ReturnType<typeof useDirectoryQuery>;
  search: string;
  sort: EntrySort;
  setSort: (sort: EntrySort) => void;
  selection: FileSelectionController;
  selectedEntries: Entry[];
  clipboardMode: ClipboardMode | null;
  clipboardCount: number;
  clipboardPaths: Set<string>;
  pastePending: boolean;
  onPreview: () => void;
  onPaste: () => void;
  canPaste: boolean;
  onCreateFolder: () => void;
  onViewOptions: () => void;
  uploadPending: boolean;
  onFileDrop: (paths: string[]) => void;
  onDropError: (message: string) => void;
  menu: string | null;
  setMenu: (path: string | null) => void;
  openEntry: (entry: Entry) => void;
  showEntryMenu: (
    entry: Entry,
    x: number,
    y: number,
    trigger: HTMLElement,
  ) => void;
  navigate: (volumeId: string, path: string) => void;
  sortDir?: SortDirection;
  onSortChange?: (sort: EntrySort, dir: SortDirection) => void;
  onClearSearch?: () => void;
  onPreviewEntry?: (entry: Entry) => void;
  onDownloadEntry?: (entry: Entry) => void;
}) {
  const useGroups = useBrowser((s) => s.useGroups);
  const showDetails = useBrowser((s) => s.showDetails);
  const toggleDetails = useBrowser((s) => s.toggleDetails);

  const inspectorWidth = useBrowserPrefsStore(selectInspectorWidth);
  const setInspectorWidth = useBrowserPrefsStore((s) => s.setInspectorWidth);

  const volumeSort = useNavigationStore((s) => s.volumeSorts[volume.id]);
  const setVolumeSort = useNavigationStore((s) => s.setVolumeSort);

  const displayRows = useMemo(
    () => browserRows(entries, useGroups),
    [entries, useGroups],
  );

  // Fallback hook keeps standalone FileBrowser instances on bug-free selection with ROW_HEIGHT = 34.
  const entryPaths = useMemo(
    () =>
      externalSelection
        ? EMPTY_STRING_ARRAY
        : entries.map((entry) => entry.locator.logical_path),
    [entries, externalSelection],
  );
  const visualRowPaths = useMemo(
    () =>
      externalSelection
        ? EMPTY_STRING_ARRAY
        : displayRows.map((row) => row.entry?.locator.logical_path ?? null),
    [displayRows, externalSelection],
  );
  const fallbackSelection = useModernFileSelection({
    scope: `${volume.id}\0${path}\0${sort}`,
    paths: entryPaths,
    rowPaths: visualRowPaths,
    rowHeight: FILE_ROW_HEIGHT,
    headerHeight: FILE_HEADER_HEIGHT,
  });

  const selection = externalSelection ?? fallbackSelection;
  const { selectedPaths } = selection;
  const selectedEntries = externalSelectedEntries;

  const effectiveSortDir: SortDirection =
    propSortDir ??
    (volumeSort?.sort === sort
      ? volumeSort.sortDir
      : defaultSortDirection(sort));

  const handleSortClick = useCallback(
    (column: SortableColumn) => {
      const nextDir: SortDirection =
        sort === column
          ? effectiveSortDir === "asc"
            ? "desc"
            : "asc"
          : defaultSortDirection(column);
      setVolumeSort(volume.id, column, nextDir);
      if (sort !== column) {
        setSort(column);
      }
      onSortChange?.(column, nextDir);
    },
    [effectiveSortDir, onSortChange, setSort, setVolumeSort, sort, volume.id],
  );

  // Supports clicking inline row Preview button even when row wasn't selected yet.
  const pendingPreviewPathRef = useRef<string | null>(null);
  const triggerPreviewEntry = useCallback(
    (entry: Entry) => {
      if (onPreviewEntry) {
        onPreviewEntry(entry);
        return;
      }
      const targetPath = entry.locator.logical_path;
      if (
        selectedEntries.length === 1 &&
        selectedEntries[0].locator.logical_path === targetPath
      ) {
        onPreview();
        return;
      }
      pendingPreviewPathRef.current = targetPath;
      selection.setSelection(targetPath);
    },
    [onPreview, onPreviewEntry, selectedEntries, selection],
  );

  useEffect(() => {
    const pendingPath = pendingPreviewPathRef.current;
    if (!pendingPath) return;
    if (
      selectedEntries.length === 1 &&
      selectedEntries[0].locator.logical_path === pendingPath
    ) {
      pendingPreviewPathRef.current = null;
      onPreview();
    }
  }, [onPreview, selectedEntries]);

  const writable = canWriteVolume(volume);
  const remote = volume.root.type !== "local";

  const dropMessage = useExternalFileDrop({
    areaRef: selection.areaRef,
    readOnly: !writable,
    blockedMessage: volume.read_only
      ? "当前目录为只读，无法上传"
      : "当前目录不支持写入，无法上传",
    busy: uploadPending,
    onDrop: onFileDrop,
    onError: onDropError,
  });

  const [directoryMenu, setDirectoryMenu] = useState<MenuPosition | null>(null);
  const closeDirectoryMenu = useCallback(() => setDirectoryMenu(null), []);

  const virtual = useVirtualList({
    containerRef: selection.areaRef,
    count: displayRows.length,
    rowHeight: FILE_ROW_HEIGHT,
    headerHeight: FILE_HEADER_HEIGHT,
    overscan: 10,
  });

  const showDirectoryMenu = useCallback(
    (x: number, y: number, trigger: HTMLElement) => {
      setMenu(null);
      selection.setSelection(null);
      setDirectoryMenu({ x, y, trigger });
    },
    [selection, setMenu],
  );

  useLayoutEffect(() => {
    selection.focusPendingRow();
  });

  useEffect(() => {
    if (
      virtual.end >= displayRows.length - 12 &&
      entriesQuery.hasNextPage &&
      !entriesQuery.isFetching &&
      !entriesQuery.isError
    ) {
      void entriesQuery.fetchNextPage();
    }
  }, [
    virtual.end,
    displayRows.length,
    entriesQuery.hasNextPage,
    entriesQuery.isFetching,
    entriesQuery.isError,
    entriesQuery.fetchNextPage,
  ]);

  const selectedTotalBytes = useMemo(() => {
    let total = 0;
    let hasKnown = false;
    for (const item of selectedEntries) {
      if (item.kind === "file" && item.size !== null) {
        total += item.size;
        hasKnown = true;
      }
    }
    return hasKnown ? total : null;
  }, [selectedEntries]);

  const renderSortIcon = (column: SortableColumn) => {
    if (sort !== column) {
      return (
        <ArrowUpDown
          size={11}
          strokeWidth={1.75}
          className="text-muted/50 opacity-0 transition-opacity group-hover/col:opacity-100"
        />
      );
    }
    return effectiveSortDir === "asc" ? (
      <ArrowUp size={12} strokeWidth={2} className="text-accent" />
    ) : (
      <ArrowDown size={12} strokeWidth={2} className="text-accent" />
    );
  };

  const getAriaSort = (
    column: SortableColumn,
  ): "ascending" | "descending" | "none" => {
    if (sort !== column) return "none";
    return effectiveSortDir === "asc" ? "ascending" : "descending";
  };

  const isEmpty =
    !entriesQuery.isPending &&
    !entriesQuery.isError &&
    !entriesQuery.hasNextPage &&
    entries.length === 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface">
      {/* Compact S3 Prefix Switcher Strip */}
      {volume.root.type === "s3" && (
        <div className="flex shrink-0 items-center gap-2 border-b border-subtle bg-canvas/70 px-3 py-1.5">
          <Badge size="xs" tone="neutral">
            S3 前缀
          </Badge>
          <BucketPrefixNavigation
            key={`${volume.id}:${volume.root.prefix}:${path}`}
            volumeId={volume.id}
            rootPrefix={volume.root.prefix}
            path={path}
            navigate={navigate}
          />
        </div>
      )}

      {/* Main Table + Resizable Inspector */}
      <SplitPane
        side="right"
        collapsed={!showDetails}
        size={inspectorWidth}
        minSize={INSPECTOR_WIDTH_MIN}
        maxSize={INSPECTOR_WIDTH_MAX}
        defaultResetSize={INSPECTOR_WIDTH_DEFAULT}
        onSizeChange={setInspectorWidth}
        handleLabel="调整详情栏宽度"
        className="min-h-0 flex-1"
        contentClassName="relative flex min-h-0 min-w-0 flex-col bg-surface"
        paneClassName="flex min-h-0 flex-col bg-canvas"
        pane={
          <DetailsPanel
            volume={volume}
            path={path}
            selectedEntries={selectedEntries}
            entryCount={
              entriesQuery.totalIsExact ? entriesQuery.total : undefined
            }
            onClose={toggleDetails}
            onOpen={openEntry}
            onPreview={triggerPreviewEntry}
            onDownload={onDownloadEntry}
          />
        }
      >
        <div
          ref={selection.areaRef}
          tabIndex={0}
          aria-label="文件列表"
          className={cn(
            "relative min-h-0 flex-1 overflow-auto bg-surface outline-none select-none",
            dropMessage && "ring-2 ring-inset ring-[var(--accent)]",
          )}
          onContextMenu={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest("[data-entry-path], thead, button, input, a")
            ) {
              return;
            }
            event.preventDefault();
            showDirectoryMenu(
              event.clientX,
              event.clientY,
              event.currentTarget,
            );
          }}
          onPointerDown={(event) => {
            selection.onPointerDown(event);
            if (event.defaultPrevented) setMenu(null);
          }}
          onClickCapture={selection.onClickCapture}
          onKeyDown={(event) => {
            if (
              event.target === event.currentTarget &&
              ((event.shiftKey && event.key === "F10") ||
                event.key === "ContextMenu")
            ) {
              event.preventDefault();
              const rect = event.currentTarget.getBoundingClientRect();
              showDirectoryMenu(
                rect.left + 30,
                rect.top + 40,
                event.currentTarget,
              );
              return;
            }
            if (
              event.key === " " &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              !event.defaultPrevented &&
              event.target instanceof HTMLElement &&
              (event.target === event.currentTarget ||
                event.target.matches("[data-entry-path]")) &&
              selectedEntries.length > 0
            ) {
              event.preventDefault();
              if (!event.repeat) onPreview();
              return;
            }
            selection.onKeyDown(event);
          }}
        >
          {entriesQuery.isPending ? (
            <div className="flex flex-col">
              <div
                data-virtual-header
                className="sticky top-0 z-[var(--z-sticky)] flex h-8 items-center border-b border-subtle bg-subtle/85 px-3 text-[11px] font-medium tracking-wider text-muted uppercase backdrop-blur-sm"
              >
                <span className="flex-1">名称</span>
                <span className="w-[104px] text-right">大小</span>
                <span className="w-[116px] pl-4">种类</span>
                <span className="w-[156px]">修改时间</span>
                <span className="w-[68px]" />
              </div>
              <SkeletonRows rows={14} rowHeight={FILE_ROW_HEIGHT} />
            </div>
          ) : entriesQuery.isError && entries.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                role="alert"
                icon={<AlertCircle size={20} className="text-danger" />}
                title="暂时无法打开目录"
                description={errorMessage(entriesQuery.error)}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void entriesQuery.refetch()}
                  >
                    重新加载
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <table className="w-full table-fixed border-collapse text-[13px]">
                <thead
                  data-virtual-header
                  className="sticky top-0 z-[var(--z-sticky)] h-8 border-b border-subtle bg-subtle/85 backdrop-blur-sm"
                >
                  <tr className="h-8 border-b border-subtle">
                    <th
                      aria-sort={getAriaSort("name")}
                      className="h-8 p-0 text-left font-medium"
                    >
                      <button
                        type="button"
                        onClick={() => handleSortClick("name")}
                        className="group/col flex h-full w-full cursor-pointer items-center gap-1.5 border-0 bg-transparent px-3 text-[11px] font-medium tracking-wider text-muted uppercase transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
                      >
                        <span className={cn(sort === "name" && "text-primary")}>
                          名称
                        </span>
                        {renderSortIcon("name")}
                      </button>
                    </th>
                    <th
                      aria-sort={getAriaSort("size")}
                      className="h-8 w-[104px] p-0 text-right font-medium"
                    >
                      <button
                        type="button"
                        onClick={() => handleSortClick("size")}
                        className="group/col flex h-full w-full cursor-pointer items-center justify-end gap-1.5 border-0 bg-transparent px-3 text-[11px] font-medium tracking-wider text-muted uppercase transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
                      >
                        {renderSortIcon("size")}
                        <span className={cn(sort === "size" && "text-primary")}>
                          大小
                        </span>
                      </button>
                    </th>
                    <th className="h-8 w-[116px] px-3 text-left text-[11px] font-medium tracking-wider text-muted uppercase">
                      种类
                    </th>
                    <th
                      aria-sort={getAriaSort("modified")}
                      className="h-8 w-[156px] p-0 text-left font-medium"
                    >
                      <button
                        type="button"
                        onClick={() => handleSortClick("modified")}
                        className="group/col flex h-full w-full cursor-pointer items-center gap-1.5 border-0 bg-transparent px-3 text-[11px] font-medium tracking-wider text-muted uppercase transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
                      >
                        <span
                          className={cn(sort === "modified" && "text-primary")}
                        >
                          修改时间
                        </span>
                        {renderSortIcon("modified")}
                      </button>
                    </th>
                    <th
                      aria-label="操作"
                      className="h-8 w-[68px] px-2 text-right"
                    />
                  </tr>
                </thead>
                <tbody>
                  {virtual.offsetTop > 0 && (
                    <tr aria-hidden="true">
                      <td
                        colSpan={5}
                        className="border-0 p-0"
                        style={{ height: virtual.offsetTop }}
                      />
                    </tr>
                  )}
                  {displayRows
                    .slice(virtual.start, virtual.end)
                    .map((row) => {
                      if (!row.entry) {
                        return (
                          <tr
                            key={`group-${row.group ?? row.label}`}
                            className="h-[34px] border-b border-subtle bg-canvas/70"
                          >
                            <td colSpan={5} className="h-[34px] px-3 py-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-medium tracking-wider text-muted uppercase tabular-nums">
                                  {row.label}
                                  {row.count !== undefined
                                    ? ` · ${row.count}`
                                    : ""}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="h-px flex-1 bg-[var(--border-subtle)]"
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      }

                      const entry = row.entry;
                      const entryPath = entry.locator.logical_path;
                      const isSelected = selectedPaths.has(entryPath);
                      const isCut =
                        clipboardMode === "cut" &&
                        clipboardPaths.has(entryPath);
                      const isMenuOpen = menu === entryPath;

                      return (
                        <tr
                          key={entryPath}
                          data-entry-path={entryPath}
                          tabIndex={0}
                          aria-selected={isSelected}
                          className={cn(
                            "group/row h-[34px] border-b border-subtle/60 transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent)]",
                            isSelected
                              ? "bg-accent-soft text-primary"
                              : "bg-transparent hover:bg-hover",
                            isCut && "opacity-50",
                          )}
                          onClick={(event) => {
                            selection.select(entryPath, event);
                            setMenu(null);
                          }}
                          onDoubleClick={() => openEntry(entry)}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            showEntryMenu(
                              entry,
                              event.clientX,
                              event.clientY,
                              event.currentTarget,
                            );
                          }}
                          onKeyDown={(event) => {
                            if (
                              (event.shiftKey && event.key === "F10") ||
                              event.key === "ContextMenu"
                            ) {
                              event.preventDefault();
                              const rect =
                                event.currentTarget.getBoundingClientRect();
                              showEntryMenu(
                                entry,
                                rect.left + 30,
                                rect.bottom,
                                event.currentTarget,
                              );
                            }
                            if (
                              event.key === "Enter" &&
                              event.target === event.currentTarget
                            ) {
                              openEntry(entry);
                            }
                          }}
                        >
                          <td className="relative h-[34px] px-3 py-0">
                            {isSelected && (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-accent"
                              />
                            )}
                            <div className="flex min-w-0 items-center gap-2">
                              <EntryThumbnail
                                entry={entry}
                                remote={remote}
                                size="sm"
                              />
                              <span
                                title={entry.name}
                                className={cn(
                                  "min-w-0 flex-1 truncate text-[13px] leading-none",
                                  isSelected
                                    ? "font-medium text-primary"
                                    : "font-normal text-primary",
                                )}
                              >
                                {entry.name}
                              </span>
                            </div>
                          </td>
                          <td className="h-[34px] px-3 py-0 text-right text-[12px] text-secondary tabular-nums">
                            {formatBytes(entry.size)}
                          </td>
                          <td className="h-[34px] truncate px-3 py-0 text-[12px] text-muted">
                            {typeName(entry)}
                          </td>
                          <td className="h-[34px] px-3 py-0 text-[12px] text-secondary tabular-nums">
                            {formatDateTime(entry.modified_at)}
                          </td>
                          <td className="h-[34px] px-2 py-0 text-right">
                            <div
                              className={cn(
                                "inline-flex items-center justify-end gap-0.5 transition-opacity duration-[var(--duration-fast)]",
                                isMenuOpen
                                  ? "opacity-100"
                                  : "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100",
                              )}
                            >
                              <IconButton
                                aria-label={`预览 ${entry.name}`}
                                tooltip="预览"
                                tooltipShortcut="Space"
                                size="xs"
                                variant="ghost"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setMenu(null);
                                  triggerPreviewEntry(entry);
                                }}
                              >
                                <Eye size={13} strokeWidth={1.75} />
                              </IconButton>
                              <IconButton
                                aria-label={`${entry.name} 操作菜单`}
                                tooltip="更多操作"
                                size="xs"
                                variant="ghost"
                                active={isMenuOpen}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  if (menu === entryPath) {
                                    setMenu(null);
                                  } else {
                                    const rect =
                                      event.currentTarget.getBoundingClientRect();
                                    showEntryMenu(
                                      entry,
                                      rect.right - 220,
                                      rect.bottom + 4,
                                      event.currentTarget,
                                    );
                                  }
                                }}
                              >
                                <MoreHorizontal size={14} strokeWidth={1.75} />
                              </IconButton>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  {virtual.offsetBottom > 0 && (
                    <tr aria-hidden="true">
                      <td
                        colSpan={5}
                        className="border-0 p-0"
                        style={{ height: virtual.offsetBottom }}
                      />
                    </tr>
                  )}
                </tbody>
              </table>

              {entriesQuery.isFetchingNextPage && (
                <div
                  role="status"
                  className="flex items-center justify-center gap-2 py-3 text-[12px] text-muted"
                >
                  <LoaderCircle size={14} className="animate-spin" />
                  <span>正在加载更多…</span>
                </div>
              )}

              {entriesQuery.isError && entries.length > 0 && (
                <div
                  role="alert"
                  className="flex items-center justify-center gap-2 border-t border-subtle bg-danger-soft/40 px-4 py-2.5 text-[12px] text-danger"
                >
                  <AlertCircle size={14} />
                  <span>{errorMessage(entriesQuery.error)}</span>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => void entriesQuery.fetchNextPage()}
                  >
                    重试加载
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => void entriesQuery.refetch()}
                  >
                    刷新目录
                  </Button>
                </div>
              )}

              {isEmpty && (
                <div className="flex min-h-[260px] items-center justify-center">
                  {search ? (
                    <EmptyState
                      icon={<SearchX size={20} strokeWidth={1.6} />}
                      title="没有匹配的文件"
                      description="尝试调整关键字，筛选仅作用于当前目录。"
                      action={
                        onClearSearch ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={onClearSearch}
                          >
                            清除筛选
                          </Button>
                        ) : undefined
                      }
                    />
                  ) : (
                    <EmptyState
                      icon={<FolderOpen size={20} strokeWidth={1.6} />}
                      title="此文件夹为空"
                      description="可以新建文件夹、拖入本地文件，或开启显示隐藏文件。"
                      action={
                        writable && volume.capabilities.create_directory ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            leadingIcon={<FolderPlus size={14} />}
                            onClick={onCreateFolder}
                          >
                            新建文件夹
                          </Button>
                        ) : undefined
                      }
                    />
                  )}
                </div>
              )}
            </>
          )}

          {/* Marquee Selection Rectangle */}
          {selection.rectangle && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute z-[var(--z-overlay)] rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)]"
              style={{
                left: selection.rectangle.x,
                top: selection.rectangle.y,
                width: selection.rectangle.width,
                height: selection.rectangle.height,
              }}
            />
          )}
        </div>

        {/* External File Drop Overlay */}
        {dropMessage && (
          <div
            role="status"
            className="pointer-events-none absolute inset-0 z-[var(--z-overlay)] flex items-center justify-center bg-surface/80 p-6 backdrop-blur-xs"
          >
            <div className="flex flex-col items-center gap-2 rounded-[var(--radius-lg)] border-2 border-dashed border-[var(--accent)] bg-elevated/95 px-8 py-6 text-center shadow-[var(--shadow-popover)]">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-soft text-accent">
                <Upload size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <strong className="text-[13px] font-semibold text-primary">
                {dropMessage}
              </strong>
              <span className="text-[11px] text-muted">
                松开鼠标即可开始上传至当前目录
              </span>
            </div>
          </div>
        )}
      </SplitPane>

      {/* Portaled Directory Context Menu */}
      {directoryMenu && (
        <DirectoryMenu
          folder={{
            volumeId: volume.id,
            path,
            name: path.split("/").filter(Boolean).at(-1) ?? volume.name,
          }}
          position={directoryMenu}
          onClose={closeDirectoryMenu}
          canCreate={writable && volume.capabilities.create_directory}
          canPaste={canPaste}
          refreshing={entriesQuery.isFetching}
          onCreate={onCreateFolder}
          onPaste={onPaste}
          onRefresh={() => void entriesQuery.refetch()}
          onDetails={() => {
            selection.setSelection(null);
            if (!showDetails) toggleDetails();
          }}
          onOptions={onViewOptions}
        />
      )}

      {/* Crisp 26px Hairline Status Bar */}
      <footer className="flex h-[26px] shrink-0 items-center justify-between gap-3 border-t border-subtle bg-canvas px-3 text-[11px] text-muted tabular-nums select-none">
        <div className="flex min-w-0 items-center gap-2 truncate">
          <span>
            {entriesQuery.hasNextPage
              ? entriesQuery.totalIsExact
                ? `已加载 ${formatCount(entries.length)} / ${formatCount(entriesQuery.total)} 项`
                : `已加载 ${formatCount(entries.length)} 项`
              : formatCount(entriesQuery.total, "项")}
          </span>
          {sort === "provider" && (
            <Badge size="xs" tone="neutral">
              快速浏览
            </Badge>
          )}
          {selectedEntries.length > 0 && (
            <span className="text-secondary">
              · 已选 {formatCount(selectedEntries.length)} 项
              {selectedTotalBytes !== null
                ? ` (${formatBytes(selectedTotalBytes)})`
                : ""}
            </span>
          )}
          {clipboardMode === "cut" && clipboardCount > 0 && (
            <Badge size="xs" tone="warning">
              剪切 {clipboardCount} 项
            </Badge>
          )}
          {clipboardMode === "copy" && clipboardCount > 0 && (
            <Badge size="xs" tone="accent">
              已复制 {clipboardCount} 项
            </Badge>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {pastePending && (
            <Badge size="xs" tone="accent" dot>
              正在粘贴…
            </Badge>
          )}
          {volume.read_only && (
            <Badge size="xs" tone="warning">
              只读
            </Badge>
          )}
          <span className="inline-flex items-center gap-1.5 text-secondary">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-success"
            />
            <StorageTypeLabel volume={volume} />
          </span>
        </div>
      </footer>
    </div>
  );
}
