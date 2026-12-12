import {
  ArrowLeftRight,
  ClipboardPaste,
  Cloud,
  Database,
  Eye,
  EyeOff,
  FileSearch,
  Folder,
  FolderPlus,
  HardDrive,
  Images,
  Layers,
  LayoutGrid,
  Monitor,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sun,
  X,
  createLucideIcon,
} from "lucide-react";
import { useMemo } from "react";
import {
  selectSidebarCollapsed,
  selectTheme,
  selectCommandPaletteOpen,
  useBrowserPrefsStore,
  useUiStore,
} from "@/stores";
import { CommandPalette, type CommandItem } from "@/ui";
import { useFolderFavorites } from "@/folderFavorites";
import { useBrowser } from "@/store";
import type { Volume } from "@/types";

const SdCard = createLucideIcon("SdCard", [
  [
    "path",
    {
      d: "M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z",
      fill: "none",
      key: "outline",
    },
  ],
  ["path", { d: "M8 3v5m3-5v5m3-5v5", key: "contacts" }],
]);

export interface AppCommandPaletteProps {
  volumes: Volume[];
  activeVolume?: Volume;
  path: string;
  onNavigate: (volumeId: string, path: string) => void;
  onOpenVolume: (volume: Volume) => void;
  onAddStorage: () => void;
  onCreateFolder: () => void;
  onContentSearch: () => void;
  onOpenReview: () => void;
  onRefresh: () => void;
  onManageS3: () => void;
  onPaste: () => void;
  canPaste: boolean;
}

export function AppCommandPalette({
  volumes,
  activeVolume,
  path,
  onNavigate,
  onOpenVolume,
  onAddStorage,
  onCreateFolder,
  onContentSearch,
  onOpenReview,
  onRefresh,
  onManageS3,
  onPaste,
  canPaste,
}: AppCommandPaletteProps) {
  const open = useUiStore(selectCommandPaletteOpen);
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const theme = useUiStore(selectTheme);
  const setTheme = useUiStore((s) => s.setTheme);
  const triggerPathEdit = useUiStore((s) => s.triggerPathEdit);
  const triggerSearchFocus = useUiStore((s) => s.triggerSearchFocus);

  const sidebarCollapsed = useBrowserPrefsStore(selectSidebarCollapsed);
  const toggleSidebarCollapsed = useBrowserPrefsStore(
    (s) => s.toggleSidebarCollapsed,
  );

  const page = useBrowser((s) => s.page);
  const setPage = useBrowser((s) => s.setPage);
  const showHidden = useBrowser((s) => s.showHidden);
  const toggleHidden = useBrowser((s) => s.toggleHidden);
  const showDetails = useBrowser((s) => s.showDetails);
  const toggleDetails = useBrowser((s) => s.toggleDetails);
  const useGroups = useBrowser((s) => s.useGroups);
  const toggleGroups = useBrowser((s) => s.toggleGroups);
  const clipboardCount = useBrowser((s) => s.clipboard?.entries.length ?? 0);
  const clearClipboard = useBrowser((s) => s.clearClipboard);

  const favorites = useFolderFavorites((s) => s.favorites);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];

    // 1. Page navigation
    list.push(
      {
        id: "page-overview",
        group: "工作区",
        label: "前往概览",
        keywords: ["overview", "home", "gailan"],
        icon: <LayoutGrid size={15} strokeWidth={1.75} />,
        onSelect: () => setPage("overview"),
      },
      {
        id: "page-review",
        group: "工作区",
        label: "前往审图",
        keywords: ["photo", "review", "library", "shentu"],
        icon: <Images size={15} strokeWidth={1.75} />,
        onSelect: () => setPage("photo-library"),
      },
      {
        id: "page-import",
        group: "工作区",
        label: "前往拷卡导入",
        keywords: ["sd", "card", "import", "kaoka"],
        icon: <SdCard size={15} strokeWidth={1.75} />,
        onSelect: () => setPage("photo-import"),
      },
      {
        id: "page-transfers",
        group: "工作区",
        label: "前往传输任务",
        keywords: ["transfers", "queue", "upload", "download", "chuanshu"],
        icon: <ArrowLeftRight size={15} strokeWidth={1.75} />,
        onSelect: () => setPage("transfers"),
      },
      {
        id: "page-settings",
        group: "工作区",
        label: "打开设置",
        keywords: ["settings", "preferences", "shezhi"],
        shortcut: ["⌘", ","],
        icon: <Settings2 size={15} strokeWidth={1.75} />,
        onSelect: () => setPage("settings"),
      },
    );

    // 2. Volumes
    for (const volume of volumes) {
      const hint =
        volume.root.type === "local"
          ? volume.root.root_path
          : volume.root.type === "s3"
            ? `s3://${volume.root.bucket}${volume.root.prefix ? `/${volume.root.prefix}` : ""}`
            : volume.root.path || "/";
      const icon =
        volume.root.type === "s3" ? (
          <Cloud size={15} strokeWidth={1.75} />
        ) : volume.root.type === "remote" ? (
          <Network size={15} strokeWidth={1.75} />
        ) : (
          <HardDrive size={15} strokeWidth={1.75} />
        );
      list.push({
        id: `volume-${volume.id}`,
        group: "存储位置",
        label: volume.name,
        hint,
        keywords: [volume.root.type, hint],
        icon,
        onSelect: () => onOpenVolume(volume),
      });
    }

    // 3. Favorite folders
    for (const favorite of favorites) {
      const targetVolume = volumes.find((v) => v.id === favorite.volumeId);
      if (!targetVolume) continue;
      list.push({
        id: `fav-${favorite.volumeId}:${favorite.path}`,
        group: "个人收藏",
        label: favorite.name,
        hint: `${targetVolume.name}${favorite.path ? ` / ${favorite.path}` : ""}`,
        keywords: ["favorite", "pin", favorite.path, targetVolume.name],
        icon: <Folder size={15} strokeWidth={1.75} />,
        onSelect: () => onNavigate(favorite.volumeId, favorite.path),
      });
    }

    // 4. Contextual browser actions
    if (page === "browser" && activeVolume) {
      list.push(
        {
          id: "browser-new-folder",
          group: "当前目录",
          label: "新建文件夹",
          shortcut: ["⌘", "⇧", "N"],
          keywords: ["mkdir", "folder", "new"],
          disabled: !activeVolume.capabilities.create_directory,
          icon: <FolderPlus size={15} strokeWidth={1.75} />,
          onSelect: onCreateFolder,
        },
        {
          id: "browser-content-search",
          group: "当前目录",
          label: "搜索文件内容",
          keywords: ["grep", "search", "content", "find"],
          icon: <FileSearch size={15} strokeWidth={1.75} />,
          onSelect: onContentSearch,
        },
        {
          id: "browser-review",
          group: "当前目录",
          label: "审阅当前目录照片",
          keywords: ["photo", "review", "gallery"],
          icon: <Images size={15} strokeWidth={1.75} />,
          onSelect: onOpenReview,
        },
        {
          id: "browser-edit-path",
          group: "当前目录",
          label: "编辑路径 / 跳转到目录",
          shortcut: ["⌘", "L"],
          keywords: ["path", "goto", "prefix", "cd"],
          icon: <Pencil size={15} strokeWidth={1.75} />,
          onSelect: triggerPathEdit,
        },
        {
          id: "browser-filter",
          group: "当前目录",
          label: "筛选当前目录",
          shortcut: ["⌘", "F"],
          keywords: ["filter", "search"],
          icon: <Search size={15} strokeWidth={1.75} />,
          onSelect: triggerSearchFocus,
        },
        {
          id: "browser-refresh",
          group: "当前目录",
          label: "刷新当前目录",
          keywords: ["reload", "refresh"],
          icon: <RefreshCw size={15} strokeWidth={1.75} />,
          onSelect: onRefresh,
        },
        {
          id: "browser-toggle-hidden",
          group: "当前目录",
          label: showHidden ? "隐藏点文件（隐藏文件）" : "显示隐藏文件",
          hint: showHidden ? "已开启" : "已关闭",
          keywords: ["hidden", "dotfiles"],
          icon: showHidden ? (
            <EyeOff size={15} strokeWidth={1.75} />
          ) : (
            <Eye size={15} strokeWidth={1.75} />
          ),
          onSelect: toggleHidden,
        },
        {
          id: "browser-toggle-groups",
          group: "当前目录",
          label: useGroups ? "关闭文件夹分组" : "开启文件夹分组",
          hint: useGroups ? "已开启" : "已关闭",
          keywords: ["group", "folders"],
          icon: <Layers size={15} strokeWidth={1.75} />,
          onSelect: toggleGroups,
        },
        {
          id: "browser-toggle-details",
          group: "当前目录",
          label: showDetails ? "隐藏右侧详情面板" : "显示右侧详情面板",
          shortcut: ["⌘", "I"],
          keywords: ["inspector", "details", "info"],
          icon: <PanelRight size={15} strokeWidth={1.75} />,
          onSelect: toggleDetails,
        },
      );

      if (canPaste) {
        list.push({
          id: "browser-paste",
          group: "当前目录",
          label: `粘贴剪贴板中的 ${clipboardCount} 项`,
          shortcut: ["⌘", "V"],
          keywords: ["paste", "clipboard"],
          icon: <ClipboardPaste size={15} strokeWidth={1.75} />,
          onSelect: onPaste,
        });
      }

      if (clipboardCount > 0) {
        list.push({
          id: "browser-clear-clipboard",
          group: "当前目录",
          label: "清空文件剪贴板",
          keywords: ["clear", "clipboard"],
          icon: <X size={15} strokeWidth={1.75} />,
          onSelect: clearClipboard,
        });
      }

      if (activeVolume.root.type === "s3") {
        list.push({
          id: "browser-s3-manage",
          group: "当前目录",
          label:
            path || activeVolume.root.prefix
              ? "目录版本管理…"
              : "S3 Bucket 管理…",
          keywords: ["s3", "bucket", "versions", "acl"],
          icon: <Database size={15} strokeWidth={1.75} />,
          onSelect: onManageS3,
        });
      }
    }

    // 5. General actions
    list.push(
      {
        id: "action-add-storage",
        group: "通用操作",
        label: "添加存储空间…",
        keywords: ["add", "storage", "s3", "sftp", "local", "volume"],
        icon: <Plus size={15} strokeWidth={1.75} />,
        onSelect: onAddStorage,
      },
      {
        id: "action-toggle-sidebar",
        group: "通用操作",
        label: sidebarCollapsed ? "展开左侧栏" : "折叠左侧栏",
        shortcut: ["⌘", "B"],
        keywords: ["sidebar", "toggle", "collapse"],
        icon: <PanelLeft size={15} strokeWidth={1.75} />,
        onSelect: toggleSidebarCollapsed,
      },
    );

    // 6. Theme switching
    list.push(
      {
        id: "theme-system",
        group: "外观主题",
        label: "主题：跟随系统",
        hint: theme === "system" ? "当前" : undefined,
        keywords: ["theme", "system", "auto", "appearance"],
        icon: <Monitor size={15} strokeWidth={1.75} />,
        onSelect: () => setTheme("system"),
      },
      {
        id: "theme-light",
        group: "外观主题",
        label: "主题：浅色模式",
        hint: theme === "light" ? "当前" : undefined,
        keywords: ["theme", "light", "bright"],
        icon: <Sun size={15} strokeWidth={1.75} />,
        onSelect: () => setTheme("light"),
      },
      {
        id: "theme-dark",
        group: "外观主题",
        label: "主题：深色模式",
        hint: theme === "dark" ? "当前" : undefined,
        keywords: ["theme", "dark", "night"],
        icon: <Moon size={15} strokeWidth={1.75} />,
        onSelect: () => setTheme("dark"),
      },
    );

    return list;
  }, [
    activeVolume,
    canPaste,
    clearClipboard,
    clipboardCount,
    favorites,
    onAddStorage,
    onContentSearch,
    onCreateFolder,
    onManageS3,
    onNavigate,
    onOpenReview,
    onOpenVolume,
    onPaste,
    onRefresh,
    page,
    path,
    setPage,
    setTheme,
    showDetails,
    showHidden,
    sidebarCollapsed,
    theme,
    toggleDetails,
    toggleGroups,
    toggleHidden,
    toggleSidebarCollapsed,
    triggerPathEdit,
    triggerSearchFocus,
    useGroups,
    volumes,
  ]);

  return (
    <CommandPalette
      open={open}
      onClose={() => setOpen(false)}
      items={items}
      placeholder="输入命令、存储位置、收藏目录或主题…"
      emptyText="没有匹配的命令或位置"
    />
  );
}
