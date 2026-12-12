import { useQuery } from "@tanstack/react-query";
import { ArrowUp, ChevronRight, Folder, Loader2 } from "lucide-react";
import { useState } from "react";
import { queryKeys } from "@/lib/queryKeys";
import { Button, IconButton, Select } from "@/ui";
import { api, errorMessage } from "./api";
import { canWriteVolume } from "./fileClipboard";
import type { PhotoDirectory } from "./photoApi";
import type { Volume } from "./types";
import { useDirectoryQuery } from "./useDirectoryQuery";

export function DirectoryBrowserPanel({
  volume,
  path,
  onPathChange,
  upAriaLabel = "上级目录",
}: {
  volume: Volume | undefined;
  path: string;
  onPathChange: (nextPath: string) => void;
  upAriaLabel?: string;
}) {
  const [page, setPage] = useState(0);
  const directory = useDirectoryQuery(
    { volume_id: volume?.id ?? "", logical_path: path, version_id: null },
    {
      search: "",
      show_hidden: true,
      folders_only: true,
      sort: volume?.root.type === "s3" ? "provider" : "name",
    },
  );
  const folders = directory.data?.pages[page]?.entries ?? [];
  const totalPages = directory.data?.pages.length ?? 1;
  const showPagination = page > 0 || directory.hasNextPage || totalPages > 1;

  const navigateTo = (next: string) => {
    setPage(0);
    onPathChange(next);
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface">
      <div className="flex items-center gap-2 border-b border-subtle bg-subtle/45 px-2.5 py-1.5">
        <IconButton
          size="xs"
          variant="ghost"
          aria-label={upAriaLabel}
          tooltip="上一级目录"
          disabled={!path}
          onClick={() => navigateTo(path.split("/").slice(0, -1).join("/"))}
        >
          <ArrowUp size={14} strokeWidth={1.75} />
        </IconButton>
        <span
          title={path ? `/${path}` : "/"}
          className="min-w-0 flex-1 truncate font-mono text-[12px] text-secondary"
        >
          {path ? `/${path}` : "/"}
        </span>
        {directory.isFetching ? (
          <Loader2
            size={13}
            strokeWidth={2}
            className="shrink-0 animate-spin text-muted"
            aria-label="正在加载目录"
          />
        ) : null}
      </div>

      <div className="flex h-[180px] flex-col overflow-y-auto p-1">
        {directory.isPending && volume ? (
          <div
            role="status"
            className="flex flex-1 items-center justify-center gap-2 text-[12px] text-muted"
          >
            <Loader2 size={14} className="animate-spin" />
            <span>正在读取目录…</span>
          </div>
        ) : directory.isError ? (
          <div
            role="alert"
            className="flex flex-1 flex-col items-center justify-center gap-2 px-3 text-center text-[12px] text-danger"
          >
            <span>{errorMessage(directory.error)}</span>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => void directory.refetch()}
            >
              重试
            </Button>
          </div>
        ) : folders.length > 0 ? (
          folders.map((folder) => (
            <button
              key={folder.locator.logical_path}
              type="button"
              onClick={() => navigateTo(folder.locator.logical_path)}
              className="flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border-0 bg-transparent px-2 text-left text-[12px] text-primary transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
            >
              <Folder
                size={15}
                strokeWidth={1.75}
                className="shrink-0 text-accent"
              />
              <span className="min-w-0 flex-1 truncate">{folder.name}</span>
              <ChevronRight
                size={14}
                strokeWidth={1.75}
                className="shrink-0 text-muted"
              />
            </button>
          ))
        ) : directory.isSuccess ? (
          <div className="flex flex-1 items-center justify-center px-3 text-center text-[12px] text-muted">
            {directory.hasNextPage
              ? "此页没有子文件夹，可继续下一页查找。"
              : "此目录没有子文件夹"}
          </div>
        ) : null}
      </div>

      {showPagination || directory.isSuccess ? (
        <div className="flex items-center justify-between gap-2 border-t border-subtle bg-canvas/50 px-2.5 py-1.5 text-[11px] text-muted">
          <Button
            size="xs"
            variant="ghost"
            disabled={page === 0 || directory.isFetching}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            上一页
          </Button>
          <span className="tabular-nums">
            {directory.isSuccess
              ? directory.totalIsExact
                ? `${directory.total} 个文件夹`
                : `已加载 ${directory.total} 个文件夹`
              : "—"}
          </span>
          <Button
            size="xs"
            variant="ghost"
            disabled={
              directory.isFetching ||
              (!directory.hasNextPage && page >= totalPages - 1)
            }
            onClick={async () => {
              if (page >= totalPages - 1) {
                const next = await directory.fetchNextPage();
                if (next.isError) return;
              }
              setPage((p) => p + 1);
            }}
          >
            下一页
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function StorageDirectoryPicker({
  initialVolumeId,
  onSelect,
  onCancel,
}: {
  initialVolumeId?: string;
  onSelect: (directory: PhotoDirectory) => void;
  onCancel: () => void;
}) {
  const volumes = useQuery({
    queryKey: queryKeys.volumes(),
    queryFn: api.volumes,
  });
  const writable = (volumes.data ?? []).filter(canWriteVolume);
  const [chosenVolume, setChosenVolume] = useState(initialVolumeId ?? "");
  const volume = writable.find((v) => v.id === chosenVolume) ?? writable[0];
  const [path, setPath] = useState("");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="photo-export-volume"
          className="text-[12px] font-medium text-primary"
        >
          目标存储位置
        </label>
        <Select
          id="photo-export-volume"
          aria-label="导出存储"
          size="sm"
          value={volume?.id ?? ""}
          onChange={(event) => {
            setChosenVolume(event.target.value);
            setPath("");
          }}
          options={
            writable.length === 0
              ? [{ value: "", label: "没有可写的存储" }]
              : writable.map((v) => ({ value: v.id, label: v.name }))
          }
        />
      </div>

      {volumes.isPending ? (
        <p role="status" className="text-[12px] text-muted">
          正在读取存储…
        </p>
      ) : null}

      {volumes.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
        >
          <span>{errorMessage(volumes.error)}</span>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => void volumes.refetch()}
          >
            重试
          </Button>
        </div>
      ) : null}

      {volume ? (
        <DirectoryBrowserPanel
          key={volume.id}
          volume={volume}
          path={path}
          onPathChange={setPath}
          upAriaLabel="导出上级目录"
        />
      ) : null}

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          取消选择
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!volume || volumes.isError}
          onClick={() => {
            if (!volume) return;
            onSelect({
              locator: {
                volume_id: volume.id,
                logical_path: path,
                version_id: null,
              },
              path: `${volume.name} /${path}`,
            });
          }}
        >
          选择此目录
        </Button>
      </div>
    </div>
  );
}
