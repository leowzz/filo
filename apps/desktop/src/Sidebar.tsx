import {
  ArrowLeftRight,
  Cloud,
  createLucideIcon,
  HardDrive,
  Images,
  LayoutGrid,
  LockKeyhole,
  Monitor,
  Moon,
  MoreHorizontal,
  Network,
  PanelLeftClose,
  Plus,
  Settings2,
  Sun,
} from "lucide-react";
import { isTauri } from "@/lib/ipc";
import {
  selectTheme,
  useBrowserPrefsStore,
  useUiStore,
  type ThemePreference,
} from "@/stores";
import { Badge, IconButton, Tooltip, cn } from "@/ui";
import { type LocationMenuTarget } from "./LocationMenu";
import { useBrowser } from "./store";
import { type Volume } from "./types";
import { FavoriteFolders } from "./FavoriteFolders";
import filoIcon from "../src-tauri/icons/source.svg";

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

const THEME_LABELS: Record<ThemePreference, string> = {
  system: "主题：跟随系统（点击切换）",
  light: "主题：浅色模式（点击切换）",
  dark: "主题：深色模式（点击切换）",
};

function ThemeIcon({ mode }: { mode: ThemePreference }) {
  if (mode === "light") return <Sun size={15} strokeWidth={1.75} />;
  if (mode === "dark") return <Moon size={15} strokeWidth={1.75} />;
  return <Monitor size={15} strokeWidth={1.75} />;
}

export function Sidebar({
  version,
  volumes,
  volume,
  onAdd,
  openVolume,
  navigate,
  onLocationMenu,
  activeTransferCount = 0,
  onToggleCollapse,
}: {
  version: string;
  volumes: Volume[];
  volume?: Volume;
  onAdd: () => void;
  openVolume: (volume: Volume) => void;
  navigate: (volumeId: string, path: string) => void;
  onLocationMenu: (target: LocationMenuTarget) => void;
  activeTransferCount?: number;
  onToggleCollapse?: () => void;
}) {
  const page = useBrowser((s) => s.page);
  const setPage = useBrowser((s) => s.setPage);
  const theme = useUiStore(selectTheme);
  const cycleTheme = useUiStore((s) => s.cycleTheme);
  const toggleSidebarCollapsed = useBrowserPrefsStore(
    (s) => s.toggleSidebarCollapsed,
  );

  const macTauri =
    isTauri() &&
    typeof navigator !== "undefined" &&
    navigator.platform.toLowerCase().includes("mac");

  const navigation = [
    { id: "overview", label: "概览", Icon: LayoutGrid, badge: 0 },
    { id: "photo-library", label: "审图", Icon: Images, badge: 0 },
    { id: "photo-import", label: "拷卡", Icon: SdCard, badge: 0 },
    {
      id: "transfers",
      label: "传输任务",
      Icon: ArrowLeftRight,
      badge: activeTransferCount,
    },
  ] as const;

  const handleCollapse = onToggleCollapse ?? toggleSidebarCollapsed;

  return (
    <aside
      aria-label="侧边导航"
      className="flex h-full min-h-0 w-full flex-col bg-canvas text-primary select-none"
    >
      {/* Unified 44px top header aligned on exact same hairline as AppHeader */}
      <div
        data-tauri-drag-region
        className={cn(
          "flex h-11 shrink-0 items-center justify-between gap-2 border-b border-subtle pr-2",
          macTauri ? "pl-[76px]" : "pl-3",
        )}
      >
        <div
          data-tauri-drag-region
          className="flex min-w-0 items-center gap-2"
        >
          <img
            src={filoIcon}
            alt=""
            width={18}
            height={18}
            draggable={false}
            className="shrink-0"
          />
          <span
            data-tauri-drag-region
            className="truncate text-[13px] font-semibold tracking-tight text-primary"
          >
            Filo
          </span>
        </div>

        <Tooltip content="折叠侧栏" shortcut={["⌘", "B"]} side="bottom">
          <IconButton
            size="sm"
            variant="ghost"
            aria-label="折叠侧栏"
            onClick={handleCollapse}
          >
            <PanelLeftClose size={16} strokeWidth={1.75} />
          </IconButton>
        </Tooltip>
      </div>

      {/* Scrollable navigation sections */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-2.5">
        <nav aria-label="主导航" className="flex flex-col gap-0.5">
          {navigation.map(({ id, label, Icon, badge }) => {
            const active =
              page === id ||
              (id === "photo-library" && page === "photo-review");
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setPage(id)}
                className={cn(
                  "flex h-7 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border-0 px-2 text-left text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]",
                  active
                    ? "bg-accent-soft font-medium text-accent-text"
                    : "bg-transparent text-secondary hover:bg-hover hover:text-primary",
                )}
              >
                <Icon
                  size={16}
                  strokeWidth={1.75}
                  className={cn(
                    "shrink-0",
                    active ? "text-accent-text" : "text-muted",
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {badge > 0 ? (
                  <Badge tone="accent" size="sm" className="tabular-nums">
                    {badge}
                  </Badge>
                ) : null}
              </button>
            );
          })}
        </nav>

        <section aria-label="个人收藏">
          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-[11px] font-medium tracking-wide text-muted">
              个人收藏
            </span>
          </div>
          <FavoriteFolders volumes={volumes} navigate={navigate} />
        </section>

        <section aria-label="位置">
          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-[11px] font-medium tracking-wide text-muted">
              位置
            </span>
            <Tooltip content="添加存储空间" side="right">
              <IconButton
                size="xs"
                variant="ghost"
                aria-label="添加存储空间"
                onClick={() => onAdd()}
              >
                <Plus size={14} strokeWidth={1.75} />
              </IconButton>
            </Tooltip>
          </div>

          <nav className="flex flex-col gap-0.5" aria-label="存储空间">
            {volumes.length === 0 ? (
              <button
                type="button"
                onClick={() => onAdd()}
                className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-dashed border-default bg-transparent px-2 text-left text-[12px] text-muted transition-colors hover:border-strong hover:bg-hover hover:text-primary"
              >
                <Plus size={14} strokeWidth={1.75} className="shrink-0" />
                <span className="truncate">添加第一个存储空间</span>
              </button>
            ) : (
              volumes.map((item) => {
                const active =
                  (page === "browser" || page === "photo-review") &&
                  volume?.id === item.id;
                const Icon =
                  item.root.type === "remote"
                    ? Network
                    : item.root.type === "s3"
                      ? Cloud
                      : HardDrive;

                return (
                  <div
                    key={item.id}
                    className="group relative flex items-center rounded-[var(--radius-sm)]"
                  >
                    <button
                      type="button"
                      title={
                        item.root.type === "local"
                          ? item.root.root_path
                          : item.root.type === "s3"
                            ? `s3://${item.root.bucket}${item.root.prefix ? `/${item.root.prefix}` : ""}`
                            : item.name
                      }
                      aria-current={active ? "page" : undefined}
                      aria-haspopup="menu"
                      onClick={() => openVolume(item)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        onLocationMenu({
                          volume: item,
                          x: event.clientX,
                          y: event.clientY,
                          trigger: event.currentTarget,
                        });
                      }}
                      onKeyDown={(event) => {
                        if (
                          (event.shiftKey && event.key === "F10") ||
                          event.key === "ContextMenu"
                        ) {
                          event.preventDefault();
                          const rect =
                            event.currentTarget.getBoundingClientRect();
                          onLocationMenu({
                            volume: item,
                            x: rect.right,
                            y: rect.top,
                            trigger: event.currentTarget,
                          });
                        }
                      }}
                      className={cn(
                        "flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border-0 pr-7 pl-2 text-left text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]",
                        active
                          ? "bg-accent-soft font-medium text-accent-text"
                          : "bg-transparent text-secondary hover:bg-hover hover:text-primary",
                      )}
                    >
                      <Icon
                        size={16}
                        strokeWidth={1.75}
                        className={cn(
                          "shrink-0",
                          active ? "text-accent-text" : "text-muted",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {item.name}
                      </span>
                      {item.read_only ? (
                        <LockKeyhole
                          size={12}
                          strokeWidth={1.75}
                          aria-label="只读"
                          className="shrink-0 text-muted group-hover:opacity-0"
                        />
                      ) : null}
                    </button>

                    <button
                      type="button"
                      aria-label={`${item.name} 更多操作`}
                      title="位置操作"
                      onClick={(event) => {
                        event.stopPropagation();
                        const rect =
                          event.currentTarget.getBoundingClientRect();
                        onLocationMenu({
                          volume: item,
                          x: rect.right + 4,
                          y: rect.top,
                          trigger: event.currentTarget,
                        });
                      }}
                      className="absolute right-1 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] border-0 bg-transparent text-muted opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-active hover:text-primary focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
                    >
                      <MoreHorizontal size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                );
              })
            )}
          </nav>
        </section>
      </div>

      {/* Compact footer: Settings + Theme cycle + version */}
      <div className="flex h-10 shrink-0 items-center gap-1 border-t border-subtle px-2">
        <Tooltip content="打开设置" shortcut={["⌘", ","]} side="top">
          <button
            type="button"
            aria-current={page === "settings" ? "page" : undefined}
            onClick={() => setPage("settings")}
            className={cn(
              "flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border-0 px-2 text-left text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]",
              page === "settings"
                ? "bg-accent-soft font-medium text-accent-text"
                : "bg-transparent text-secondary hover:bg-hover hover:text-primary",
            )}
          >
            <Settings2
              size={16}
              strokeWidth={1.75}
              className={cn(
                "shrink-0",
                page === "settings" ? "text-accent-text" : "text-muted",
              )}
            />
            <span className="truncate">设置</span>
          </button>
        </Tooltip>

        <Tooltip content={THEME_LABELS[theme]} side="top">
          <IconButton
            size="sm"
            variant="ghost"
            aria-label={THEME_LABELS[theme]}
            onClick={cycleTheme}
          >
            <ThemeIcon mode={theme} />
          </IconButton>
        </Tooltip>

        <span className="shrink-0 px-1 text-[11px] text-muted tabular-nums">
          v{version}
        </span>
      </div>
    </aside>
  );
}
