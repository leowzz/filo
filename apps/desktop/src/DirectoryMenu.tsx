import { useCallback } from "react";
import {
  ArrowUpDown,
  ClipboardPaste,
  Eye,
  FolderPlus,
  Info,
  Pin,
  PinOff,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { useBrowser } from "./store";
import { useNavigationStore } from "@/stores";
import { defaultSortDirection } from "./useDirectoryQuery";
import type { EntrySort } from "./types";
import {
  sameFolder,
  useFolderFavorites,
  type FolderFavorite,
} from "./folderFavorites";
import {
  Button,
  ContextMenu,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  MenuItem,
  MenuSeparator,
  MenuSub,
  Select,
  Switch,
} from "@/ui";

const SORTS: { value: EntrySort; label: string }[] = [
  { value: "provider", label: "快速浏览（服务顺序）" },
  { value: "name", label: "名称" },
  { value: "size", label: "大小" },
  { value: "modified", label: "修改时间" },
];

export type MenuPosition = { x: number; y: number; trigger: HTMLElement };

export function DirectoryMenu({
  folder,
  position,
  onClose,
  canCreate,
  canPaste,
  refreshing,
  onCreate,
  onPaste,
  onRefresh,
  onDetails,
  onOptions,
}: {
  folder: FolderFavorite;
  position: MenuPosition;
  onClose: () => void;
  canCreate: boolean;
  canPaste: boolean;
  refreshing: boolean;
  onCreate: () => void;
  onPaste: () => void;
  onRefresh: () => void;
  onDetails: () => void;
  onOptions: () => void;
}) {
  const showHidden = useBrowser((s) => s.showHidden);
  const showDetails = useBrowser((s) => s.showDetails);
  const useGroups = useBrowser((s) => s.useGroups);
  const sort = useBrowser((s) => s.sort);
  const toggleHidden = useBrowser((s) => s.toggleHidden);
  const toggleDetails = useBrowser((s) => s.toggleDetails);
  const toggleGroups = useBrowser((s) => s.toggleGroups);
  const setSort = useBrowser((s) => s.setSort);

  const setVolumeSort = useNavigationStore((s) => s.setVolumeSort);

  const favorites = useFolderFavorites((s) => s.favorites);
  const toggleFavorite = useFolderFavorites((s) => s.toggle);
  const pinned = favorites.some((item) => sameFolder(item, folder));

  const handleClose = useCallback(() => {
    onClose();
    if (position.trigger.isConnected) {
      position.trigger.focus({ preventScroll: true });
    }
  }, [onClose, position.trigger]);

  const handleSelectSort = (value: EntrySort) => {
    setVolumeSort(folder.volumeId, value, defaultSortDirection(value));
    setSort(value);
  };

  return (
    <ContextMenu
      open
      x={position.x}
      y={position.y}
      onClose={handleClose}
      minWidth={216}
    >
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
        icon={<FolderPlus size={14} strokeWidth={1.75} />}
        shortcut={["⇧", "⌘", "N"]}
        disabled={!canCreate}
        onSelect={onCreate}
      >
        新建文件夹
      </MenuItem>
      <MenuItem
        icon={<ClipboardPaste size={14} strokeWidth={1.75} />}
        shortcut={["⌘", "V"]}
        disabled={!canPaste}
        onSelect={onPaste}
      >
        粘贴到当前目录
      </MenuItem>

      <MenuSeparator />
      <MenuItem
        icon={<Info size={14} strokeWidth={1.75} />}
        shortcut={["⌘", "I"]}
        onSelect={onDetails}
      >
        显示简介
      </MenuItem>
      <MenuItem
        icon={<RefreshCw size={14} strokeWidth={1.75} />}
        shortcut={["⌘", "R"]}
        disabled={refreshing}
        onSelect={onRefresh}
      >
        刷新
      </MenuItem>

      <MenuSeparator />
      <MenuSub
        label="显示"
        icon={<Eye size={14} strokeWidth={1.75} />}
        minWidth={184}
      >
        <MenuItem checked={showHidden} onSelect={toggleHidden}>
          显示隐藏文件
        </MenuItem>
        <MenuItem checked={showDetails} onSelect={toggleDetails}>
          显示详情栏
        </MenuItem>
      </MenuSub>
      <MenuItem checked={useGroups} onSelect={toggleGroups}>
        使用群组
      </MenuItem>
      <MenuSub
        label="排序方式"
        icon={<ArrowUpDown size={14} strokeWidth={1.75} />}
        minWidth={196}
      >
        {SORTS.map(({ value, label }) => (
          <MenuItem
            key={value}
            checked={sort === value}
            onSelect={() => handleSelectSort(value)}
          >
            {label}
          </MenuItem>
        ))}
      </MenuSub>

      <MenuSeparator />
      <MenuItem
        icon={<SlidersHorizontal size={14} strokeWidth={1.75} />}
        onSelect={onOptions}
      >
        查看显示选项…
      </MenuItem>
    </ContextMenu>
  );
}

export function BrowserViewOptions({ onClose }: { onClose: () => void }) {
  const sort = useBrowser((s) => s.sort);
  const useGroups = useBrowser((s) => s.useGroups);
  const showHidden = useBrowser((s) => s.showHidden);
  const showDetails = useBrowser((s) => s.showDetails);
  const setSort = useBrowser((s) => s.setSort);
  const toggleGroups = useBrowser((s) => s.toggleGroups);
  const toggleHidden = useBrowser((s) => s.toggleHidden);
  const toggleDetails = useBrowser((s) => s.toggleDetails);

  return (
    <Dialog open onClose={onClose} size="sm">
      <DialogHeader description="更改立即生效，并应用于后续打开的目录。">
        显示选项
      </DialogHeader>
      <DialogBody className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="browser-sort"
            className="text-[12px] font-medium text-primary"
          >
            排序方式
          </label>
          <Select
            id="browser-sort"
            size="md"
            value={sort}
            options={SORTS}
            onChange={(event) => setSort(event.target.value as EntrySort)}
          />
          <p className="text-[11px] leading-relaxed text-muted">
            快速浏览按需加载。名称、大小和修改时间排序以及名称筛选需要读取整个目录；大目录可能耗时较长。
          </p>
        </div>

        <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-subtle bg-canvas/60 p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-primary">
                使用群组
              </div>
              <div className="text-[11px] text-muted">
                按文件夹与文件分组展示
              </div>
            </div>
            <Switch
              size="sm"
              checked={useGroups}
              aria-label="使用群组"
              onCheckedChange={toggleGroups}
            />
          </div>

          <div className="h-px bg-[var(--border-subtle)]" />

          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-primary">
                显示隐藏文件
              </div>
              <div className="text-[11px] text-muted">
                显示以点号开头的配置文件与目录
              </div>
            </div>
            <Switch
              size="sm"
              checked={showHidden}
              aria-label="显示隐藏文件"
              onCheckedChange={toggleHidden}
            />
          </div>

          <div className="h-px bg-[var(--border-subtle)]" />

          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-primary">
                显示详情栏
              </div>
              <div className="text-[11px] text-muted">
                在右侧展示预览图与属性信息
              </div>
            </div>
            <Switch
              size="sm"
              checked={showDetails}
              aria-label="显示详情栏"
              onCheckedChange={toggleDetails}
            />
          </div>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" size="sm" onClick={onClose}>
          完成
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
