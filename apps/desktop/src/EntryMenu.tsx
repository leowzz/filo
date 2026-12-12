import { useCallback } from "react";
import {
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FolderInput,
  Images,
  Info,
  Link,
  Pencil,
  Pin,
  PinOff,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { canCutVolume, canWriteVolume } from "./fileClipboard";
import { sameFolder, useFolderFavorites } from "./folderFavorites";
import {
  isDirectory,
  type DeleteMode,
  type Entry,
  type TransferKind,
  type Volume,
} from "./types";
import { ContextMenu, MenuItem, MenuLabel, MenuSeparator } from "@/ui";

export function EntryMenu({
  entry,
  entries,
  volume,
  position,
  onClose,
  onOpen,
  onDetails,
  onPreview,
  onCopy,
  onCopyLinks,
  onCopyPaths,
  onCut,
  onPaste,
  hasClipboard,
  canPaste,
  onUpload,
  onDownload,
  downloadPending,
  onManage,
  onRename,
  onTransfer,
  onDelete,
  onReview,
}: {
  entry: Entry;
  entries: Entry[];
  volume: Volume;
  position: { x: number; y: number; trigger: HTMLElement };
  onClose: () => void;
  onOpen: () => void;
  onDetails: () => void;
  onPreview: () => void;
  onCopy: () => void;
  onCopyLinks: () => void;
  onCopyPaths: () => void;
  onCut: () => void;
  onPaste: () => void;
  hasClipboard: boolean;
  canPaste: boolean;
  onUpload: () => void;
  onDownload: () => void;
  downloadPending: boolean;
  onManage: () => void;
  onRename: () => void;
  onTransfer: (kind: TransferKind) => void;
  onDelete: (mode: DeleteMode) => void;
  onReview: () => void;
}) {
  const favorites = useFolderFavorites((s) => s.favorites);
  const toggleFavorite = useFolderFavorites((s) => s.toggle);

  const folder = {
    volumeId: entry.locator.volume_id,
    path: entry.locator.logical_path,
    name: entry.name,
  };
  const pinned = favorites.some((item) => sameFolder(item, folder));

  const handleClose = useCallback(() => {
    onClose();
    if (position.trigger.isConnected) {
      position.trigger.focus({ preventScroll: true });
    }
  }, [onClose, position.trigger]);

  const canOpen =
    entries.length === 1 &&
    (isDirectory(entry) ||
      (entry.kind === "file" && volume.capabilities.native_open));
  const canOperate =
    entries.length > 0 && entries.every((item) => item.kind !== "symlink");
  const canWrite = canWriteVolume(volume);
  const canCut = canCutVolume(volume);
  const remote = volume.root.type !== "local";
  const singleDirectory = entries.length === 1 && isDirectory(entry);
  const canDownload =
    !downloadPending &&
    entries.length > 0 &&
    entries.every((item) => item.kind === "file");

  return (
    <ContextMenu
      open
      x={position.x}
      y={position.y}
      onClose={handleClose}
      minWidth={220}
    >
      {entries.length > 1 && (
        <MenuLabel>已选择 {entries.length} 个项目</MenuLabel>
      )}
      <MenuItem
        icon={<ExternalLink size={14} strokeWidth={1.75} />}
        shortcut="↵"
        disabled={!canOpen}
        onSelect={onOpen}
      >
        {isDirectory(entry) ? "打开文件夹" : "打开"}
      </MenuItem>
      <MenuItem
        icon={<Eye size={14} strokeWidth={1.75} />}
        shortcut="Space"
        onSelect={onPreview}
      >
        预览
      </MenuItem>
      <MenuItem
        icon={<Info size={14} strokeWidth={1.75} />}
        shortcut={["⌘", "I"]}
        disabled={entries.length !== 1}
        onSelect={onDetails}
      >
        显示简介
      </MenuItem>

      {singleDirectory && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={
              pinned ? (
                <PinOff size={14} strokeWidth={1.75} />
              ) : (
                <Pin size={14} strokeWidth={1.75} />
              )
            }
            onSelect={() => toggleFavorite(folder)}
          >
            {pinned ? "取消收藏" : "固定到收藏"}
          </MenuItem>
          <MenuItem
            icon={<Images size={14} strokeWidth={1.75} />}
            onSelect={onReview}
          >
            进入审图
          </MenuItem>
        </>
      )}

      <MenuSeparator />
      <MenuItem
        icon={<Download size={14} strokeWidth={1.75} />}
        disabled={!canDownload}
        onSelect={onDownload}
      >
        下载到本地
      </MenuItem>
      <MenuItem
        icon={<Copy size={14} strokeWidth={1.75} />}
        onSelect={onCopyPaths}
      >
        复制路径
      </MenuItem>
      <MenuItem
        icon={<Link size={14} strokeWidth={1.75} />}
        onSelect={onCopyLinks}
      >
        复制链接
      </MenuItem>
      {entries.length === 1 &&
        entry.kind === "file" &&
        volume.root.type === "s3" && (
          <MenuItem
            icon={<SlidersHorizontal size={14} strokeWidth={1.75} />}
            onSelect={onManage}
          >
            对象管理…
          </MenuItem>
        )}

      {remote && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<Upload size={14} strokeWidth={1.75} />}
            disabled={!canWrite}
            onSelect={onUpload}
          >
            上传到此处…
          </MenuItem>
        </>
      )}

      {canOperate && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<Copy size={14} strokeWidth={1.75} />}
            shortcut={["⌘", "C"]}
            onSelect={onCopy}
          >
            复制
          </MenuItem>
          <MenuItem
            icon={<Scissors size={14} strokeWidth={1.75} />}
            shortcut={["⌘", "X"]}
            disabled={!canCut}
            onSelect={onCut}
          >
            剪切
          </MenuItem>
          {hasClipboard && (
            <MenuItem
              icon={<ClipboardPaste size={14} strokeWidth={1.75} />}
              shortcut={["⌘", "V"]}
              disabled={!canPaste}
              onSelect={onPaste}
            >
              粘贴到当前目录
            </MenuItem>
          )}
          <MenuItem
            icon={<Copy size={14} strokeWidth={1.75} />}
            onSelect={() => onTransfer("copy")}
          >
            复制到…
          </MenuItem>
          <MenuItem
            icon={<FolderInput size={14} strokeWidth={1.75} />}
            disabled={!canCut}
            onSelect={() => onTransfer("move")}
          >
            移动到…
          </MenuItem>
          <MenuItem
            icon={<Pencil size={14} strokeWidth={1.75} />}
            shortcut="F2"
            disabled={
              entries.length !== 1 ||
              volume.capabilities.rename === "unsupported"
            }
            onSelect={onRename}
          >
            重命名
          </MenuItem>
        </>
      )}

      {!canOperate && hasClipboard && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<ClipboardPaste size={14} strokeWidth={1.75} />}
            shortcut={["⌘", "V"]}
            disabled={!canPaste}
            onSelect={onPaste}
          >
            粘贴到当前目录
          </MenuItem>
        </>
      )}

      {canOperate && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 size={14} strokeWidth={1.75} />}
            shortcut={["⌘", "⌫"]}
            disabled={!volume.capabilities.delete}
            onSelect={() => onDelete("default")}
          >
            {volume.capabilities.trash ? "移入回收站…" : "删除…"}
          </MenuItem>
          <MenuItem
            icon={<XCircle size={14} strokeWidth={1.75} />}
            danger
            disabled={!volume.capabilities.delete}
            onSelect={() => onDelete("permanent")}
          >
            永久删除…
          </MenuItem>
        </>
      )}
    </ContextMenu>
  );
}
