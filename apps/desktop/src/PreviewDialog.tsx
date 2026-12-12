import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  LoaderCircle,
  Maximize2,
  ZoomIn,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { EntryIcon, typeName } from "./components";
import { browsingApi } from "./browsingApi";
import { errorMessage } from "./api";
import type { Entry, ListOptions } from "./types";
import { isDirectory } from "./types";
import { TextPreview } from "./TextPreview";
import { useDirectoryQuery } from "./useDirectoryQuery";
import { EntryThumbnail } from "@/features/browser/EntryThumbnail";
import { formatBytes, formatCount, formatDateTime } from "@/lib/format";
import { queryKeys } from "@/lib/queryKeys";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogHeader,
  EmptyState,
  IconButton,
  Skeleton,
  SkeletonRows,
  cn,
  toast,
} from "@/ui";

const PdfPreview = lazy(() => import("./PdfPreview"));

function siblingInfo(siblings: Entry[], current: Entry[]) {
  if (siblings.length === 0 || current.length === 0) {
    return { index: -1, previous: undefined, next: undefined };
  }
  const selected = new Set(current.map((entry) => entry.locator.logical_path));
  const indices = siblings.flatMap((entry, index) =>
    selected.has(entry.locator.logical_path) ? [index] : [],
  );
  if (indices.length === 0) {
    return { index: -1, previous: undefined, next: undefined };
  }
  const first = indices[0];
  const last = indices[indices.length - 1];
  return {
    index: first,
    previous: first > 0 ? siblings[first - 1] : undefined,
    next: last + 1 < siblings.length ? siblings[last + 1] : undefined,
  };
}

export function PreviewDialog({
  entries,
  siblings = entries,
  listOptions,
  onClose,
  onSelect,
  onOpen,
  onDownload,
}: {
  entries: Entry[];
  siblings?: Entry[];
  listOptions: ListOptions;
  onClose: () => void;
  onSelect: (entry: Entry) => void;
  onOpen?: (entry: Entry) => void;
  onDownload?: (entry: Entry) => void;
}) {
  const entry = entries.length === 1 ? entries[0] : undefined;
  const directory = entry ? isDirectory(entry) : false;
  const { index, previous, next } = useMemo(
    () => siblingInfo(siblings, entries),
    [siblings, entries],
  );
  const [copiedPath, setCopiedPath] = useState(false);

  const handleCopyPath = useCallback(async () => {
    if (!entry) return;
    try {
      await navigator.clipboard.writeText(entry.locator.logical_path || "/");
      setCopiedPath(true);
      toast.success("已复制路径", { durationMs: 2000 });
      window.setTimeout(() => setCopiedPath(false), 1500);
    } catch {
      toast.error("无法访问剪贴板");
    }
  }, [entry]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey
      ) {
        return;
      }
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea, select, [contenteditable]")
      ) {
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) onClose();
        return;
      }
      if (event.key === "ArrowUp" && previous) {
        event.preventDefault();
        onSelect(previous);
      } else if (event.key === "ArrowDown" && next) {
        event.preventDefault();
        onSelect(next);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [next, onClose, onSelect, previous]);

  const isFileStage = Boolean(entry && !directory);

  return (
    <Dialog
      open
      onClose={onClose}
      size={isFileStage ? "full" : "md"}
      className={cn(isFileStage && "h-[min(86vh,820px)]")}
    >
      <DialogHeader
        className="items-center py-2.5"
        actions={
          <div className="flex items-center gap-1.5">
            {siblings.length > 1 && (
              <div
                role="group"
                aria-label="切换预览文件"
                className="mr-1 flex items-center gap-0.5 rounded-[var(--radius-sm)] border border-subtle bg-subtle/70 px-1 py-0.5"
              >
                <IconButton
                  aria-label="上一个项目"
                  tooltip="上一个项目"
                  tooltipShortcut="↑"
                  size="xs"
                  variant="ghost"
                  disabled={!previous}
                  onClick={() => previous && onSelect(previous)}
                >
                  <ChevronUp size={14} strokeWidth={1.75} />
                </IconButton>
                {index >= 0 && (
                  <span className="px-1.5 text-[11px] font-medium text-secondary tabular-nums">
                    {index + 1} / {siblings.length}
                  </span>
                )}
                <IconButton
                  aria-label="下一个项目"
                  tooltip="下一个项目"
                  tooltipShortcut="↓"
                  size="xs"
                  variant="ghost"
                  disabled={!next}
                  onClick={() => next && onSelect(next)}
                >
                  <ChevronDown size={14} strokeWidth={1.75} />
                </IconButton>
              </div>
            )}

            {entry && (
              <IconButton
                aria-label="复制路径"
                tooltip={copiedPath ? "已复制" : "复制路径"}
                size="sm"
                variant="ghost"
                onClick={() => void handleCopyPath()}
              >
                {copiedPath ? (
                  <Check size={14} strokeWidth={2} className="text-success" />
                ) : (
                  <Copy size={14} strokeWidth={1.75} />
                )}
              </IconButton>
            )}

            {entry && !directory && onDownload && (
              <IconButton
                aria-label="下载文件"
                tooltip="下载到本地"
                size="sm"
                variant="ghost"
                onClick={() => onDownload(entry)}
              >
                <Download size={14} strokeWidth={1.75} />
              </IconButton>
            )}

            {entry && onOpen && (
              <Button
                size="xs"
                variant="secondary"
                leadingIcon={<ExternalLink size={12} strokeWidth={1.75} />}
                onClick={() => onOpen(entry)}
              >
                打开
              </Button>
            )}
          </div>
        }
      >
        {entry ? (
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-subtle bg-surface">
              <EntryIcon entry={entry} size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-semibold leading-tight text-primary">
                {entry.name}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-normal text-muted tabular-nums">
                <Badge size="xs" tone="neutral">
                  {typeName(entry)}
                </Badge>
                {!directory && entry.size !== null && (
                  <span>{formatBytes(entry.size)}</span>
                )}
                {entry.modified_at && (
                  <span>· {formatDateTime(entry.modified_at)}</span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <span>已选择 {formatCount(entries.length, "个项目")}</span>
        )}
      </DialogHeader>

      {entry ? (
        directory ? (
          <DirectoryPreview entry={entry} listOptions={listOptions} />
        ) : (
          <FilePreview entry={entry} />
        )
      ) : (
        <SelectionPreview entries={entries} />
      )}
    </Dialog>
  );
}

function SelectionPreview({ entries }: { entries: Entry[] }) {
  const files = entries.filter((entry) => entry.kind === "file");
  const folders = entries.filter((entry) => isDirectory(entry));
  const knownFiles = files.filter((entry) => entry.size !== null);
  const unknownCount = files.length - knownFiles.length;
  const totalSize = knownFiles.reduce(
    (total, entry) => total + (entry.size ?? 0),
    0,
  );

  return (
    <DialogBody className="flex flex-col gap-3.5">
      <dl className="grid grid-cols-3 gap-2.5">
        <div className="rounded-[var(--radius-md)] border border-subtle bg-canvas p-3">
          <dt className="text-[11px] text-secondary">文件数量</dt>
          <dd className="mt-1 text-[16px] font-semibold text-primary tabular-nums">
            {formatCount(files.length)}
          </dd>
        </div>
        <div className="rounded-[var(--radius-md)] border border-subtle bg-canvas p-3">
          <dt className="text-[11px] text-secondary">文件夹</dt>
          <dd className="mt-1 text-[16px] font-semibold text-primary tabular-nums">
            {formatCount(folders.length)}
          </dd>
        </div>
        <div className="rounded-[var(--radius-md)] border border-subtle bg-canvas p-3">
          <dt className="text-[11px] text-secondary">
            {unknownCount ? "已知大小" : "总占用空间"}
          </dt>
          <dd className="mt-1 text-[16px] font-semibold text-primary tabular-nums">
            {files.length > 0 && knownFiles.length === 0
              ? "未知"
              : formatBytes(totalSize)}
          </dd>
        </div>
      </dl>
      {unknownCount > 0 && (
        <p className="text-[12px] text-muted">
          {unknownCount} 个文件大小未知，未计入合计。
        </p>
      )}
      {files.length < entries.length && (
        <p className="text-[12px] text-muted">
          另选中 {entries.length - files.length}{" "}
          个文件夹或符号链接，未计入文件容量合计。
        </p>
      )}
    </DialogBody>
  );
}

function DirectoryPreview({
  entry,
  listOptions,
}: {
  entry: Entry;
  listOptions: ListOptions;
}) {
  const query = useDirectoryQuery(entry.locator, {
    ...listOptions,
    search: "",
    folders_only: false,
  });
  const visible = query.entries.slice(0, 14);

  return (
    <DialogBody className="flex flex-col gap-3.5">
      <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-subtle bg-canvas p-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-subtle bg-surface">
          <EntryIcon entry={entry} size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-primary">
            {entry.name}
          </div>
          <p className="mt-0.5 text-[12px] text-secondary tabular-nums">
            {query.isPending
              ? "正在读取文件夹…"
              : query.isError
                ? "无法读取文件夹"
                : !query.totalIsExact
                  ? `已加载 ${formatCount(query.total)} 项，打开文件夹查看全部`
                  : query.total
                    ? formatCount(query.total, "个项目")
                    : "空文件夹"}
          </p>
        </div>
      </div>

      {query.isPending ? (
        <div className="overflow-hidden rounded-[var(--radius-md)] border border-subtle bg-surface">
          <SkeletonRows rows={6} rowHeight={30} />
        </div>
      ) : query.isError ? (
        <EmptyState
          compact
          role="alert"
          icon={<AlertCircle size={18} className="text-danger" />}
          title="无法读取文件夹"
          description={errorMessage(query.error)}
          action={
            <Button
              size="xs"
              variant="secondary"
              onClick={() => void query.refetch()}
            >
              重试
            </Button>
          }
        />
      ) : visible.length > 0 ? (
        <ul className="m-0 flex max-h-[300px] list-none flex-col divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[var(--radius-md)] border border-subtle bg-surface p-0">
          {visible.map((child) => (
            <li
              key={child.locator.logical_path}
              className="flex h-8 items-center justify-between gap-2 px-3 text-[12px]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <EntryIcon entry={child} size={15} />
                <span className="truncate text-primary">{child.name}</span>
              </span>
              <span className="shrink-0 text-[11px] text-muted tabular-nums">
                {isDirectory(child) ? "文件夹" : formatBytes(child.size)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          compact
          icon={<FolderOpen size={18} />}
          title="空文件夹"
          description="此文件夹下暂无可见项目。"
        />
      )}

      {query.total > visible.length && (
        <p className="text-[11px] text-muted">
          仅展示前 {visible.length} 项，打开文件夹查看全部内容。
        </p>
      )}
    </DialogBody>
  );
}

function ImagePreviewStage({
  entry,
  mime,
  content,
}: {
  entry: Entry;
  mime: string;
  content: string;
}) {
  const [actualSize, setActualSize] = useState(false);
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);

  const src = `data:${mime};base64,${content}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Subtle Checkerboard Stage */}
      <div
        className={cn(
          "relative flex min-h-0 flex-1 overflow-auto p-6",
          actualSize
            ? "items-start justify-start"
            : "items-center justify-center",
        )}
        style={{
          backgroundColor: "var(--bg-subtle)",
          backgroundImage:
            "linear-gradient(45deg, var(--border-subtle) 25%, transparent 25%), linear-gradient(-45deg, var(--border-subtle) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, var(--border-subtle) 75%), linear-gradient(-45deg, transparent 75%, var(--border-subtle) 75%)",
          backgroundSize: "16px 16px",
          backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
        }}
      >
        <img
          src={src}
          alt={entry.name}
          onLoad={(event) => {
            const img = event.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setDimensions({
                width: img.naturalWidth,
                height: img.naturalHeight,
              });
            }
          }}
          onClick={() => setActualSize((prev) => !prev)}
          title={actualSize ? "点击适合窗口" : "点击查看 100% 原始尺寸"}
          className={cn(
            "block rounded-[var(--radius-xs)] shadow-[var(--shadow-popover)] transition-transform duration-[var(--duration-fast)]",
            actualSize
              ? "max-h-none max-w-none cursor-zoom-out"
              : "max-h-full max-w-full cursor-zoom-in object-contain",
          )}
        />
      </div>

      {/* Image Metadata Footer */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-3 border-t border-subtle bg-canvas px-4 text-[11px] text-secondary tabular-nums">
        <div className="flex items-center gap-3 truncate">
          {dimensions && (
            <span className="font-medium text-primary">
              {dimensions.width} × {dimensions.height} px
            </span>
          )}
          {entry.size !== null && <span>{formatBytes(entry.size)}</span>}
          <span className="font-mono text-muted">{mime}</span>
        </div>
        <Button
          size="xs"
          variant={actualSize ? "subtle" : "secondary"}
          leadingIcon={
            actualSize ? (
              <Maximize2 size={11} strokeWidth={1.75} />
            ) : (
              <ZoomIn size={11} strokeWidth={1.75} />
            )
          }
          onClick={() => setActualSize((prev) => !prev)}
        >
          {actualSize ? "适合窗口" : "100% 原始尺寸"}
        </Button>
      </div>
    </div>
  );
}

function FilePreview({ entry }: { entry: Entry }) {
  const stamp = `${entry.modified_at ?? ""}|${entry.etag ?? ""}|${entry.size ?? ""}`;
  const query = useQuery({
    queryKey: queryKeys.preview(
      entry.locator.volume_id,
      entry.locator.logical_path,
      entry.locator.version_id,
      stamp,
    ),
    queryFn: () => browsingApi.preview(entry.locator),
    retry: false,
    staleTime: 30_000,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
  });

  if (query.isPending) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 bg-canvas/50 p-8">
        <Skeleton className="h-[260px] w-[min(460px,80%)]" rounded="md" />
        <span className="text-[12px] text-muted">正在读取预览…</span>
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-8">
        <EmptyState
          role="alert"
          icon={<AlertCircle size={20} className="text-danger" />}
          title="无法加载预览"
          description={errorMessage(query.error)}
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void query.refetch()}
            >
              重试
            </Button>
          }
        />
      </div>
    );
  }

  if (query.data?.kind === "image") {
    return (
      <ImagePreviewStage
        key={entry.locator.logical_path}
        entry={entry}
        mime={query.data.mime}
        content={query.data.content}
      />
    );
  }

  if (query.data?.kind === "text") {
    return (
      <TextPreview
        name={entry.name}
        content={query.data.content}
        truncated={query.data.truncated}
      />
    );
  }

  if (query.data?.kind === "pdf") {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 p-8 text-[12px] text-muted">
            <LoaderCircle size={20} className="animate-spin text-accent" />
            <span>正在加载 PDF 预览…</span>
          </div>
        }
      >
        <PdfPreview content={query.data.content} />
      </Suspense>
    );
  }

  return null;
}

export function Thumbnail({
  entry,
  remote = false,
}: {
  entry: Entry;
  remote?: boolean;
}) {
  return <EntryThumbnail entry={entry} remote={remote} size="sm" />;
}
