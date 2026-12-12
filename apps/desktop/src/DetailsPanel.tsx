import { Fragment, useCallback, useState } from "react";
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Folder,
  HardDrive,
  Layers,
  Network,
  ShieldCheck,
  X,
} from "lucide-react";
import { EntryIcon, typeName } from "./components";
import { isDirectory, type Entry, type Volume } from "./types";
import { S3StorageOverview } from "./S3StorageOverview";
import { StorageTypeLabel } from "./StorageProvider";
import {
  EntryThumbnail,
  isThumbnailEntry,
} from "@/features/browser/EntryThumbnail";
import { formatBytes, formatCount, formatDateTime } from "@/lib/format";
import { useBrowser } from "./store";
import { Badge, Button, IconButton, cn, toast } from "@/ui";

function resolveCopyPath(
  volume: Volume,
  path: string,
  selected?: Entry,
): string {
  const logical = selected?.locator.logical_path ?? path;
  if (volume.root.type === "local") {
    const root = volume.root.root_path.replace(/[\\/]+$/, "");
    if (!logical) return volume.root.root_path;
    const sep = root.includes("\\") ? "\\" : "/";
    const normalized = logical.replace(/\//g, sep);
    return `${root}${sep}${normalized}`;
  }
  if (volume.root.type === "s3") {
    const key = [volume.root.prefix, logical].filter(Boolean).join("/");
    return `s3://${volume.root.bucket}/${key}`;
  }
  const base = (volume.root.path || "/").replace(/\/+$/, "");
  return logical ? `${base}/${logical}` : base || "/";
}

function VolumeRootIcon({ volume }: { volume: Volume }) {
  if (volume.root.type === "s3") {
    return <Cloud size={20} strokeWidth={1.6} className="text-accent" />;
  }
  if (volume.root.type === "remote") {
    return <Network size={20} strokeWidth={1.6} className="text-accent" />;
  }
  return <HardDrive size={20} strokeWidth={1.6} className="text-accent" />;
}

function renderWrappablePath(path: string) {
  const parts = path.split(/([\\/])/);
  return parts.map((part, index) => (
    <Fragment key={index}>
      {part}
      {part === "/" || part === "\\" ? <wbr /> : null}
    </Fragment>
  ));
}

export function DetailsPanel({
  volume,
  path,
  selectedEntries,
  entryCount,
  onClose,
  onOpen,
  onPreview,
  onDownload,
}: {
  volume: Volume;
  path: string;
  selectedEntries: Entry[];
  entryCount?: number;
  onClose?: () => void;
  onOpen?: (entry: Entry) => void;
  onPreview?: (entry: Entry) => void;
  onDownload?: (entry: Entry) => void;
}) {
  const toggleDetails = useBrowser((s) => s.toggleDetails);
  const [copied, setCopied] = useState(false);

  const selected =
    selectedEntries.length === 1 ? selectedEntries[0] : undefined;
  const multipleSelected = selectedEntries.length > 1;
  const currentDirectory = path.split("/").filter(Boolean).at(-1);
  const remote = volume.root.type !== "local";

  const displayPath = resolveCopyPath(volume, path, selected);
  const showImageCard = Boolean(selected && isThumbnailEntry(selected));

  const copyPath = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(displayPath);
      setCopied(true);
      toast.success("已复制路径", { description: displayPath, durationMs: 2200 });
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("无法访问剪贴板");
    }
  }, [displayPath]);

  const handleClose = onClose ?? toggleDetails;

  const canOpen =
    Boolean(selected && onOpen) &&
    (isDirectory(selected!) ||
      (selected!.kind === "file" && volume.capabilities.native_open));

  // Multi-selection stats
  const folderCount = multipleSelected
    ? selectedEntries.filter((item) => isDirectory(item)).length
    : 0;
  const fileEntries = multipleSelected
    ? selectedEntries.filter((item) => item.kind === "file")
    : [];
  const otherCount = multipleSelected
    ? selectedEntries.length - folderCount - fileEntries.length
    : 0;
  const knownFiles = fileEntries.filter((item) => item.size !== null);
  const unknownSizeCount = fileEntries.length - knownFiles.length;
  const totalSelectedBytes = knownFiles.reduce(
    (sum, item) => sum + (item.size ?? 0),
    0,
  );

  const headingTitle = multipleSelected
    ? "所选项目"
    : selected
      ? "项目详情"
      : currentDirectory
        ? "文件夹详情"
        : "存储详情";

  const securityNote =
    selected?.kind === "symlink"
      ? "符号链接仅展示，不允许通过链接访问或修改文件。"
      : volume.root.type === "s3"
        ? "更改直接应用到 S3 对象。删除为永久删除，重命名会先复制并校验目标。"
        : volume.root.type === "remote"
          ? "文件保留在远程服务器。更改直接应用到远程文件，删除无法通过本机回收站恢复。"
          : "文件保留在原始目录，所有更改直接应用到本地文件系统。";

  return (
    <aside
      aria-label={headingTitle}
      className="flex h-full w-full flex-col overflow-hidden bg-canvas text-primary"
    >
      {/* Compact Inspector Header */}
      <header className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-subtle px-3">
        <span className="truncate text-[11px] font-medium tracking-wider text-muted uppercase">
          {headingTitle}
        </span>
        <IconButton
          aria-label="关闭详情栏"
          tooltip="关闭详情栏"
          tooltipShortcut={["⌘", "I"]}
          size="xs"
          variant="ghost"
          onClick={handleClose}
        >
          <X size={14} strokeWidth={1.75} />
        </IconButton>
      </header>

      {/* Scrollable Inspector Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-3.5 py-3.5">
        {/* Hero Preview / Icon Identity */}
        {showImageCard && selected ? (
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => onPreview?.(selected)}
              disabled={!onPreview}
              aria-label={`预览 ${selected.name}`}
              className={cn(
                "group relative w-full overflow-hidden rounded-[var(--radius-md)] border-0 bg-transparent p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]",
                onPreview ? "cursor-pointer" : "cursor-default",
              )}
            >
              <EntryThumbnail
                entry={selected}
                remote={remote}
                size="lg"
                priority="high"
                className="transition-colors group-hover:border-strong"
              />
              {onPreview && (
                <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-elevated/90 px-1.5 py-0.5 text-[11px] font-medium text-primary opacity-0 shadow-[var(--shadow-sm)] backdrop-blur-xs transition-opacity group-hover:opacity-100">
                  <Eye size={11} strokeWidth={1.75} />
                  预览
                </span>
              )}
            </button>
            <div className="min-w-0">
              <h3
                title={selected.name}
                className="break-words text-[13px] font-semibold leading-snug text-primary line-clamp-2"
              >
                {selected.name}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <Badge size="xs" tone="neutral">
                  {typeName(selected)}
                </Badge>
                {selected.size !== null && (
                  <span className="text-[11px] text-secondary tabular-nums">
                    {formatBytes(selected.size)}
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-subtle bg-surface text-secondary">
              {multipleSelected ? (
                <Layers size={20} strokeWidth={1.6} className="text-accent" />
              ) : selected ? (
                <EntryIcon entry={selected} size={22} />
              ) : currentDirectory ? (
                <Folder size={20} strokeWidth={1.6} className="text-accent" />
              ) : (
                <VolumeRootIcon volume={volume} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3
                title={
                  multipleSelected
                    ? `已选择 ${selectedEntries.length} 项`
                    : (selected?.name ?? currentDirectory ?? volume.name)
                }
                className="break-words text-[13px] font-semibold leading-snug text-primary line-clamp-2"
              >
                {multipleSelected
                  ? `已选择 ${selectedEntries.length} 项`
                  : (selected?.name ?? currentDirectory ?? volume.name)}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <Badge size="xs" tone={multipleSelected ? "accent" : "neutral"}>
                  {multipleSelected ? (
                    "多项选择"
                  ) : selected ? (
                    typeName(selected)
                  ) : currentDirectory ? (
                    "文件夹"
                  ) : (
                    <StorageTypeLabel volume={volume} />
                  )}
                </Badge>
                {volume.read_only && (
                  <Badge size="xs" tone="warning">
                    只读
                  </Badge>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Quick Actions Strip */}
        {!multipleSelected && (
          <div className="flex flex-wrap items-center gap-1.5">
            {selected && canOpen && (
              <Button
                size="xs"
                variant="secondary"
                leadingIcon={<ExternalLink size={12} strokeWidth={1.75} />}
                onClick={() => onOpen?.(selected)}
              >
                打开
              </Button>
            )}
            {selected && onPreview && (
              <Button
                size="xs"
                variant="secondary"
                leadingIcon={<Eye size={12} strokeWidth={1.75} />}
                onClick={() => onPreview(selected)}
              >
                预览
              </Button>
            )}
            <Button
              size="xs"
              variant="secondary"
              leadingIcon={
                copied ? (
                  <Check size={12} strokeWidth={2} className="text-success" />
                ) : (
                  <Copy size={12} strokeWidth={1.75} />
                )
              }
              onClick={() => void copyPath()}
            >
              {copied ? "已复制" : "复制路径"}
            </Button>
            {selected && selected.kind === "file" && onDownload && (
              <Button
                size="xs"
                variant="secondary"
                leadingIcon={<Download size={12} strokeWidth={1.75} />}
                onClick={() => onDownload(selected)}
              >
                下载
              </Button>
            )}
          </div>
        )}

        {/* S3 Storage Overview */}
        {selectedEntries.length === 0 &&
          !currentDirectory &&
          volume.root.type === "s3" && <S3StorageOverview volume={volume} />}

        {/* Structured 2-Column Key-Value Metadata */}
        <div className="flex flex-col gap-2 border-t border-subtle pt-3">
          <div className="text-[11px] font-medium tracking-wider text-muted uppercase">
            属性
          </div>
          <dl className="grid grid-cols-[68px_minmax(0,1fr)] items-baseline gap-x-2.5 gap-y-2 text-[12px]">
            {multipleSelected ? (
              <>
                <dt className="text-[11px] text-secondary">选中数量</dt>
                <dd className="text-primary tabular-nums">
                  {formatCount(selectedEntries.length, "项")}
                </dd>

                <dt className="text-[11px] text-secondary">项目构成</dt>
                <dd className="text-primary tabular-nums">
                  {[
                    folderCount > 0 ? `${folderCount} 文件夹` : null,
                    fileEntries.length > 0
                      ? `${fileEntries.length} 文件`
                      : null,
                    otherCount > 0 ? `${otherCount} 链接` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </dd>

                <dt className="text-[11px] text-secondary">
                  {unknownSizeCount > 0 ? "已知大小" : "总计大小"}
                </dt>
                <dd className="text-primary tabular-nums">
                  {fileEntries.length > 0 && knownFiles.length === 0
                    ? "未知"
                    : formatBytes(totalSelectedBytes)}
                  {unknownSizeCount > 0 && (
                    <span className="ml-1 text-[11px] text-muted">
                      ({unknownSizeCount} 项未知)
                    </span>
                  )}
                </dd>
              </>
            ) : selected ? (
              <>
                <dt className="text-[11px] text-secondary">类型</dt>
                <dd className="truncate text-primary">{typeName(selected)}</dd>

                <dt className="text-[11px] text-secondary">大小</dt>
                <dd className="text-primary tabular-nums">
                  {isDirectory(selected)
                    ? "—"
                    : formatBytes(selected.size)}
                </dd>

                <dt className="text-[11px] text-secondary">修改时间</dt>
                <dd className="text-primary tabular-nums">
                  {formatDateTime(selected.modified_at)}
                </dd>
              </>
            ) : (
              <>
                <dt className="text-[11px] text-secondary">存储类型</dt>
                <dd className="truncate text-primary">
                  <StorageTypeLabel volume={volume} />
                </dd>

                <dt className="text-[11px] text-secondary">项目数</dt>
                <dd className="text-primary tabular-nums">
                  {entryCount !== undefined
                    ? formatCount(entryCount, "项")
                    : "—"}
                </dd>
              </>
            )}

            <dt className="text-[11px] text-secondary">访问权限</dt>
            <dd className="text-primary">
              {volume.read_only ? "只读" : "可读写"}
            </dd>
          </dl>

          {/* Click-to-copy Mono Path */}
          {!multipleSelected && (
            <div className="mt-1 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] text-secondary">
                <span>路径</span>
                <span className="text-[10px] text-muted">点击复制</span>
              </div>
              <button
                type="button"
                onClick={() => void copyPath()}
                title="点击复制完整路径"
                className="group flex w-full cursor-pointer items-start justify-between gap-2 rounded-[var(--radius-sm)] border border-subtle bg-surface px-2 py-1.5 text-left font-mono text-[11px] leading-relaxed text-secondary transition-colors hover:border-default hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
              >
                <span className="min-w-0 flex-1 break-words">
                  {renderWrappablePath(displayPath)}
                </span>
                <span className="mt-0.5 shrink-0 text-muted group-hover:text-primary">
                  {copied ? (
                    <Check size={12} className="text-success" />
                  ) : (
                    <Copy size={12} />
                  )}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Security / Storage Tip */}
        <div className="mt-auto flex items-start gap-2 rounded-[var(--radius-sm)] border border-subtle bg-subtle/50 p-2.5 text-[11px] leading-relaxed text-secondary">
          <ShieldCheck
            size={14}
            strokeWidth={1.75}
            className="mt-0.5 shrink-0 text-muted"
          />
          <p className="m-0">{securityNote}</p>
        </div>
      </div>
    </aside>
  );
}
