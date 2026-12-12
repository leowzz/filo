import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownUp,
  ArrowUpRight,
  Cloud,
  FolderOpen,
  HardDrive,
  HardDriveDownload,
  Images,
  MoreHorizontal,
  Network,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { isDesktopAvailable } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import {
  Badge,
  Button,
  DropdownMenu,
  EmptyState,
  IconButton,
  MenuItem,
  MenuSeparator,
  Skeleton,
  toast,
} from "@/ui";
import { api } from "./api";
import { EditLocationDialog } from "./EditLocationDialog";
import { RemoteStorageDialog } from "./RemoteStorageDialog";
import { RemoveLocationDialog } from "./RemoveLocationDialog";
import { S3StorageDialog } from "./S3StorageDialog";
import { useBrowser } from "./store";
import { StorageTypeLabel } from "./StorageProvider";
import { transferSummary } from "./transferPresentation";
import type { Volume } from "./types";

function volumeEndpointText(volume: Volume): string {
  if (volume.root.type === "local") return volume.root.root_path;
  if (volume.root.type === "s3") {
    return volume.root.prefix
      ? `s3://${volume.root.bucket}/${volume.root.prefix}`
      : `s3://${volume.root.bucket}`;
  }
  return volume.root.path || "/";
}

function VolumeIcon({ volume }: { volume: Volume }) {
  if (volume.root.type === "remote") {
    return <Network size={18} strokeWidth={1.75} />;
  }
  if (volume.root.type === "s3") {
    return <Cloud size={18} strokeWidth={1.75} />;
  }
  return <HardDrive size={18} strokeWidth={1.75} />;
}

export function OverviewPage({
  volumes,
  loading,
  openVolume,
  onAdd,
  onEditVolume,
  onRemoveVolume,
  onNavigate,
}: {
  volumes: Volume[];
  loading: boolean;
  openVolume: (volume: Volume) => void;
  onAdd: () => void;
  onEditVolume?: (volume: Volume) => void;
  onRemoveVolume?: (volume: Volume) => void;
  onNavigate?: (page: "photo-library" | "photo-import" | "transfers") => void;
}) {
  const [editingVolume, setEditingVolume] = useState<Volume | null>(null);
  const [removingVolume, setRemovingVolume] = useState<Volume | null>(null);

  const transfersQuery = useQuery({
    queryKey: queryKeys.transfers(),
    queryFn: api.transfers,
    enabled: isDesktopAvailable(),
    staleTime: 10_000,
  });
  const summary = transferSummary(transfersQuery.data ?? []);

  const navigatePage = (
    page: "photo-library" | "photo-import" | "transfers",
  ) => {
    if (onNavigate) {
      onNavigate(page);
    } else {
      useBrowser.getState().setPage(page);
    }
  };

  const handleEdit = (volume: Volume) => {
    if (onEditVolume) {
      onEditVolume(volume);
    } else {
      setEditingVolume(volume);
    }
  };

  const handleRemove = (volume: Volume) => {
    if (onRemoveVolume) {
      onRemoveVolume(volume);
    } else {
      setRemovingVolume(volume);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6 px-6 py-6">
        {/* Top quick summary strip */}
        <section
          aria-label="工作区概览"
          className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-default bg-surface p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[16px] font-semibold tracking-tight text-primary">
                  工作区概览
                </h1>
                {!loading ? (
                  <Badge tone="neutral">{volumes.length} 个存储位置</Badge>
                ) : null}
                <button
                  type="button"
                  onClick={() => navigatePage("transfers")}
                  className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] rounded-[var(--radius-xs)]"
                >
                  <Badge
                    tone={summary.active.length > 0 ? "accent" : "neutral"}
                    dot
                  >
                    {summary.active.length > 0 ? summary.label : "传输空闲"}
                  </Badge>
                </button>
              </div>
              <p className="text-[12px] text-secondary">
                统一管理本地目录、S3 对象存储与远程文件服务器。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="subtle"
                size="sm"
                leadingIcon={<Images size={14} strokeWidth={1.75} />}
                onClick={() => navigatePage("photo-library")}
              >
                审图
              </Button>
              <Button
                variant="subtle"
                size="sm"
                leadingIcon={<HardDriveDownload size={14} strokeWidth={1.75} />}
                onClick={() => navigatePage("photo-import")}
              >
                拷卡
              </Button>
              <Button
                variant="subtle"
                size="sm"
                leadingIcon={<ArrowDownUp size={14} strokeWidth={1.75} />}
                onClick={() => navigatePage("transfers")}
              >
                传输任务
                {summary.active.length > 0 ? (
                  <span className="ml-0.5 rounded-full bg-accent-soft px-1.5 text-[11px] font-semibold text-accent-text tabular-nums">
                    {summary.active.length}
                  </span>
                ) : null}
              </Button>
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<Plus size={14} strokeWidth={2} />}
                onClick={onAdd}
              >
                添加存储位置
              </Button>
            </div>
          </div>
        </section>

        {/* Storage locations section */}
        <section aria-labelledby="overview-locations-heading" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="overview-locations-heading"
              className="text-[13px] font-semibold text-primary"
            >
              存储位置
            </h2>
            {volumes.length > 0 ? (
              <span className="text-[11px] text-muted tabular-nums">
                点击卡片直接浏览文件
              </span>
            ) : null}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }, (_, idx) => (
                <div
                  key={idx}
                  className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-default bg-surface p-4"
                >
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-9 w-9 shrink-0" rounded="md" />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <Skeleton className="h-3.5 w-3/5" />
                      <Skeleton className="h-3 w-4/5" />
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <Skeleton className="h-4.5 w-18" />
                    <Skeleton className="h-3.5 w-12" />
                  </div>
                </div>
              ))}
            </div>
          ) : volumes.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-default bg-surface">
              <EmptyState
                icon={<HardDrive size={22} strokeWidth={1.6} />}
                title="还没有存储位置"
                description="添加本地文件夹、对象存储（S3 / OSS / TOS / RustFS）或 SFTP / FTP / SMB 服务器以开始管理文件。"
                action={
                  <Button
                    variant="primary"
                    size="md"
                    leadingIcon={<Plus size={15} strokeWidth={2} />}
                    onClick={onAdd}
                  >
                    添加存储位置
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {volumes.map((item) => {
                const endpoint = volumeEndpointText(item);
                return (
                  <div
                    key={item.id}
                    className="group relative flex flex-col justify-between gap-3.5 rounded-[var(--radius-md)] border border-default bg-surface p-4 transition-colors duration-[var(--duration-fast)] hover:border-strong"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => openVolume(item)}
                        className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 border-0 bg-transparent p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] rounded-[var(--radius-sm)]"
                      >
                        <span
                          aria-hidden="true"
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-subtle bg-subtle text-secondary transition-colors group-hover:border-[var(--accent)]/25 group-hover:bg-accent-soft group-hover:text-accent-text"
                        >
                          <VolumeIcon volume={item} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h3
                            title={item.name}
                            className="truncate text-[14px] font-semibold leading-snug text-primary"
                          >
                            {item.name}
                          </h3>
                          <p
                            title={endpoint}
                            className="mt-0.5 truncate font-mono text-[11px] text-muted"
                          >
                            {endpoint}
                          </p>
                        </div>
                      </button>

                      <DropdownMenu
                        align="end"
                        trigger={
                          <IconButton
                            size="xs"
                            variant="ghost"
                            aria-label={`${item.name} 更多操作`}
                            className="opacity-70 transition-opacity group-hover:opacity-100"
                          >
                            <MoreHorizontal size={15} strokeWidth={1.75} />
                          </IconButton>
                        }
                      >
                        <MenuItem
                          icon={<FolderOpen size={14} strokeWidth={1.75} />}
                          onSelect={() => openVolume(item)}
                        >
                          打开浏览
                        </MenuItem>
                        <MenuItem
                          icon={<Pencil size={14} strokeWidth={1.75} />}
                          onSelect={() => handleEdit(item)}
                        >
                          编辑连接
                        </MenuItem>
                        <MenuSeparator />
                        <MenuItem
                          danger
                          icon={<Trash2 size={14} strokeWidth={1.75} />}
                          onSelect={() => handleRemove(item)}
                        >
                          移除位置
                        </MenuItem>
                      </DropdownMenu>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-subtle pt-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <Badge size="xs" tone="neutral">
                          {item.root.type === "local" ? (
                            "本地"
                          ) : (
                            <StorageTypeLabel volume={item} />
                          )}
                        </Badge>
                        {item.read_only ? (
                          <Badge size="xs" tone="warning">
                            只读
                          </Badge>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() => openVolume(item)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border-0 bg-transparent px-1.5 py-0.5 text-[12px] font-medium text-secondary transition-colors hover:bg-hover hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
                      >
                        <span>打开</span>
                        <ArrowUpRight size={13} strokeWidth={1.8} />
                      </button>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={onAdd}
                className="flex min-h-[124px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[var(--radius-md)] border border-dashed border-default bg-surface/50 p-4 text-center transition-colors duration-[var(--duration-fast)] hover:border-strong hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-subtle bg-subtle text-secondary"
                >
                  <Plus size={16} strokeWidth={1.8} />
                </span>
                <div className="flex flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-primary">
                    添加存储位置
                  </span>
                  <span className="text-[11px] text-muted">
                    本地目录、S3、SFTP / FTP / SMB
                  </span>
                </div>
              </button>
            </div>
          )}
        </section>

        <footer className="flex items-center gap-2 text-[11px] text-muted">
          <ShieldCheck size={14} strokeWidth={1.75} className="shrink-0" />
          <span>连接信息与凭据仅保存在本机，文件始终保留在原始位置。</span>
        </footer>
      </div>

      {/* Local fallback dialogs when parent doesn't supply onEditVolume/onRemoveVolume */}
      {editingVolume?.root.type === "local" ? (
        <EditLocationDialog
          key={editingVolume.id}
          volume={editingVolume}
          onClose={() => setEditingVolume(null)}
          onSaved={() => {
            setEditingVolume(null);
            toast.success("连接信息已保存");
          }}
        />
      ) : null}
      {editingVolume?.root.type === "s3" ? (
        <S3StorageDialog
          key={editingVolume.id}
          volume={editingVolume}
          onClose={() => setEditingVolume(null)}
          onSaved={() => {
            setEditingVolume(null);
            toast.success("S3 连接已保存");
          }}
        />
      ) : null}
      {editingVolume?.root.type === "remote" ? (
        <RemoteStorageDialog
          key={editingVolume.id}
          volume={editingVolume}
          onClose={() => setEditingVolume(null)}
          onSaved={() => {
            setEditingVolume(null);
            toast.success("远程连接已保存");
          }}
        />
      ) : null}
      {removingVolume ? (
        <RemoveLocationDialog
          volume={removingVolume}
          onClose={() => setRemovingVolume(null)}
          onRemoved={() => {
            setRemovingVolume(null);
            toast.info("已移除存储位置");
          }}
        />
      ) : null}
    </div>
  );
}
