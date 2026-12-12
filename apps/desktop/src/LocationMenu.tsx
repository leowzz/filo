import { Pencil, Pin, PinOff, Unplug } from "lucide-react";
import { MenuItem, MenuLabel, MenuPanel, MenuSeparator } from "@/ui";
import type { Volume } from "./types";
import { sameFolder, useFolderFavorites } from "./folderFavorites";

export type LocationMenuTarget = {
  volume: Volume;
  x: number;
  y: number;
  trigger: HTMLElement;
};

export function LocationMenu({
  target,
  onEdit,
  onRemove,
  onClose,
}: {
  target: LocationMenuTarget;
  onEdit: (volume: Volume) => void;
  onRemove: (volume: Volume) => void;
  onClose: () => void;
}) {
  const favorites = useFolderFavorites((s) => s.favorites);
  const toggleFavorite = useFolderFavorites((s) => s.toggle);

  const folder = {
    volumeId: target.volume.id,
    path: "",
    name: target.volume.name,
  };
  const pinned = favorites.some((item) => sameFolder(item, folder));

  const handleClose = () => {
    onClose();
    if (target.trigger.isConnected) {
      target.trigger.focus({ preventScroll: true });
    }
  };

  return (
    <MenuPanel
      open
      onClose={handleClose}
      point={{ x: target.x, y: target.y }}
      minWidth={188}
    >
      <MenuLabel className="truncate">{target.volume.name}</MenuLabel>
      <MenuItem
        icon={
          pinned ? (
            <PinOff size={14} strokeWidth={1.75} />
          ) : (
            <Pin size={14} strokeWidth={1.75} />
          )
        }
        onSelect={() => {
          toggleFavorite(folder);
        }}
      >
        {pinned ? "取消收藏" : "固定到收藏"}
      </MenuItem>
      <MenuItem
        icon={<Pencil size={14} strokeWidth={1.75} />}
        onSelect={() => onEdit(target.volume)}
      >
        编辑连接…
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        danger
        icon={<Unplug size={14} strokeWidth={1.75} />}
        onSelect={() => onRemove(target.volume)}
      >
        移除位置…
      </MenuItem>
    </MenuPanel>
  );
}
