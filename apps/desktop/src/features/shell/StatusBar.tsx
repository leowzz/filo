import { Command, LockKeyhole, Scissors, Copy, X } from "lucide-react";
import { useMemo } from "react";
import { formatBytes, formatCount } from "@/lib/format";
import type { ClipboardMode } from "@/fileClipboard";
import { StorageTypeLabel } from "@/StorageProvider";
import type { Entry, EntrySort, Volume } from "@/types";
import { Badge } from "@/ui";

export interface StatusBarProps {
  volume: Volume;
  totalCount: number;
  loadedCount: number;
  totalIsExact: boolean;
  hasNextPage?: boolean;
  isFetching: boolean;
  sort?: EntrySort;
  pastePending?: boolean;
  selectedEntries: Entry[];
  clipboardMode: ClipboardMode | null;
  clipboardCount: number;
  onClearClipboard: () => void;
  onOpenCommandPalette: () => void;
}

function modKeyLabel(): string {
  if (typeof navigator === "undefined") return "⌘K";
  const platform = `${navigator.platform} ${navigator.userAgent}`.toLowerCase();
  return platform.includes("mac") ? "⌘K" : "Ctrl+K";
}

export function StatusBar({
  volume,
  totalCount,
  loadedCount,
  totalIsExact,
  hasNextPage = false,
  isFetching,
  sort,
  pastePending = false,
  selectedEntries,
  clipboardMode,
  clipboardCount,
  onClearClipboard,
  onOpenCommandPalette,
}: StatusBarProps) {
  const selectedBytes = useMemo(() => {
    let total = 0;
    let hasFileSize = false;
    for (const entry of selectedEntries) {
      if (entry.kind === "file" && entry.size !== null) {
        total += entry.size;
        hasFileSize = true;
      }
    }
    return hasFileSize ? total : null;
  }, [selectedEntries]);

  const itemSummary = hasNextPage
    ? totalIsExact
      ? `已加载 ${formatCount(loadedCount)} / ${formatCount(totalCount)} 项`
      : `已加载 ${formatCount(loadedCount)}+ 项`
    : totalIsExact
      ? `${formatCount(totalCount)} 项`
      : `已加载 ${formatCount(loadedCount)}+ 项`;

  return (
    <footer
      aria-label="状态栏"
      className="flex h-[26px] shrink-0 items-center justify-between gap-3 border-t border-subtle bg-canvas px-3 text-[11px] text-muted select-none"
    >
      <div className="flex min-w-0 items-center gap-2 overflow-hidden">
        <span className="shrink-0 tabular-nums">{itemSummary}</span>

        {sort === "provider" ? (
          <Badge size="xs" tone="neutral">
            快速浏览
          </Badge>
        ) : null}

        {isFetching ? (
          <span className="shrink-0 text-accent-text">同步中…</span>
        ) : null}

        {selectedEntries.length > 0 ? (
          <>
            <span aria-hidden="true" className="text-border-strong">
              ·
            </span>
            <span className="truncate font-medium text-secondary tabular-nums">
              已选 {formatCount(selectedEntries.length)} 项
              {selectedBytes !== null ? `（${formatBytes(selectedBytes)}）` : ""}
            </span>
          </>
        ) : null}

        {clipboardCount > 0 && clipboardMode ? (
          <span className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[var(--radius-xs)] border border-default bg-surface pr-1 pl-1.5 text-[11px] text-secondary">
            {clipboardMode === "cut" ? (
              <Scissors size={10} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Copy size={10} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span className="tabular-nums">
              {clipboardMode === "cut" ? "已剪切" : "已复制"} {clipboardCount}{" "}
              项
            </span>
            <button
              type="button"
              aria-label="清空剪贴板"
              title="清空剪贴板"
              onClick={onClearClipboard}
              className="inline-flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] border-0 bg-transparent text-muted transition-colors hover:bg-hover hover:text-primary"
            >
              <X size={10} strokeWidth={2} />
            </button>
          </span>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        {pastePending ? (
          <Badge size="xs" tone="accent" dot>
            正在粘贴…
          </Badge>
        ) : null}

        <span className="inline-flex items-center gap-1.5 text-secondary">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-success"
          />
          <span className="max-w-[160px] truncate">
            <StorageTypeLabel volume={volume} />
          </span>
        </span>

        {volume.read_only ? (
          <span className="inline-flex items-center gap-1 text-warning">
            <LockKeyhole size={11} strokeWidth={1.75} aria-hidden="true" />
            只读
          </span>
        ) : null}

        <span aria-hidden="true" className="text-border-strong">
          ·
        </span>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="inline-flex h-5 cursor-pointer items-center gap-1 rounded-[var(--radius-xs)] border-0 bg-transparent px-1 text-[11px] text-muted transition-colors hover:bg-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
        >
          <Command size={11} strokeWidth={1.75} aria-hidden="true" />
          <span className="tabular-nums">{modKeyLabel()} 命令面板</span>
        </button>
      </div>
    </footer>
  );
}
