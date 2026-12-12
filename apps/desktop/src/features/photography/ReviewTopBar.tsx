import {
  ArrowLeft,
  Crosshair,
  GalleryHorizontalEnd,
  HelpCircle,
  Info,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Settings2,
  Square,
  Star,
} from "lucide-react";
import type { PhotoSession, PhotoSort } from "@/photoApi";
import { PhotoExportButton } from "@/PhotoExportButton";
import { cn } from "@/ui";
import type {
  FilterFlag,
  ReviewCounts,
  ReviewMode,
  ReviewViewMode,
} from "./types";

const FILTER_PILLS: Array<{
  value: FilterFlag;
  label: string;
  dotClass?: string;
}> = [
  { value: "all", label: "全部" },
  { value: "pick", label: "留用", dotClass: "bg-[var(--studio-pick)]" },
  { value: "reject", label: "排除", dotClass: "bg-[var(--studio-reject)]" },
  { value: "none", label: "未标", dotClass: "bg-white/35" },
];

export interface ReviewTopBarProps {
  session: PhotoSession;
  locationName: string;
  filename?: string;
  currentIndex: number;
  visibleCount: number;
  counts: ReviewCounts;
  mode: ReviewMode;
  filter: FilterFlag;
  minimumRating: number;
  sort: PhotoSort;
  viewMode: ReviewViewMode;
  showExif: boolean;
  showFocusOverlay: boolean;
  showFilmstrip: boolean;
  fullscreen: boolean;
  isMacDesktop: boolean;
  exportDisabled: boolean;
  settingsDisabled: boolean;
  onBack: () => void;
  onChangeFilter: (filter: FilterFlag, minimumRating: number) => void;
  onChangeSort: (sort: PhotoSort) => void;
  onChangeViewMode: (mode: ReviewViewMode) => void;
  onToggleExif: () => void;
  onToggleFocusOverlay: () => void;
  onToggleFilmstrip: () => void;
  onToggleFullscreen: () => void;
  onOpenHelp: () => void;
  onOpenSettings: () => void;
  beforeExport: () => Promise<void>;
}

export function ReviewTopBar({
  session,
  locationName,
  filename,
  currentIndex,
  visibleCount,
  counts,
  mode,
  filter,
  minimumRating,
  sort,
  viewMode,
  showExif,
  showFocusOverlay,
  showFilmstrip,
  fullscreen,
  isMacDesktop,
  exportDisabled,
  settingsDisabled,
  onBack,
  onChangeFilter,
  onChangeSort,
  onChangeViewMode,
  onToggleExif,
  onToggleFocusOverlay,
  onToggleFilmstrip,
  onToggleFullscreen,
  onOpenHelp,
  onOpenSettings,
  beforeExport,
}: ReviewTopBarProps) {
  const countFor = (flag: FilterFlag) => counts[flag];

  return (
    <header
      data-tauri-drag-region
      className={cn(
        "flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 text-[var(--studio-text)] select-none",
        isMacDesktop && !fullscreen && "pl-[80px]",
      )}
    >
      {/* Left: Back, Session / File title, Counter */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onBack}
          title="退出审图 (Esc)"
          aria-label="退出审图"
          className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 text-[12px] font-medium text-[var(--studio-text)] transition-colors hover:border-white/20 hover:bg-white/10"
        >
          <ArrowLeft size={14} strokeWidth={1.8} />
          <span>退出</span>
        </button>

        <div
          data-tauri-drag-region
          className="flex min-w-0 items-center gap-1.5 text-[12.5px]"
          title={[locationName, filename].filter(Boolean).join(" / ")}
        >
          <span
            data-tauri-drag-region
            className="max-w-[180px] truncate font-medium text-[var(--studio-text)]"
          >
            {locationName}
          </span>
          {filename ? (
            <>
              <span
                aria-hidden="true"
                className="text-[var(--studio-text-muted)]/60"
              >
                /
              </span>
              <span
                data-tauri-drag-region
                className="max-w-[150px] truncate font-mono text-[11.5px] text-[var(--studio-text-muted)]"
              >
                {filename}
              </span>
            </>
          ) : null}
        </div>

        <span
          className="inline-flex h-5 shrink-0 items-center rounded bg-white/[0.06] px-1.5 font-mono text-[11px] text-[var(--studio-text-muted)] tabular-nums"
          aria-label="当前进度"
        >
          {currentIndex < 0 ? 0 : currentIndex + 1} / {visibleCount}
        </span>
      </div>

      {/* Center: Unified Filter Pills + Star Filter + Sort */}
      <div className="flex min-w-0 items-center gap-1.5">
        {mode === "manual" ? (
          <>
            <div
              role="group"
              aria-label="状态筛选"
              className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-0.5"
            >
              {FILTER_PILLS.map((pill) => {
                const active = filter === pill.value;
                return (
                  <button
                    key={pill.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeFilter(pill.value, minimumRating)}
                    className={cn(
                      "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[4px] px-2 text-[11.5px] font-medium transition-colors",
                      active
                        ? "bg-[var(--studio-elevated)] text-white shadow-xs"
                        : "text-[var(--studio-text-muted)] hover:text-[var(--studio-text)]",
                    )}
                  >
                    {pill.dotClass ? (
                      <span
                        aria-hidden="true"
                        className={cn("h-1.5 w-1.5 rounded-full", pill.dotClass)}
                      />
                    ) : null}
                    <span>{pill.label}</span>
                    <span className="font-mono text-[10.5px] opacity-65 tabular-nums">
                      {countFor(pill.value)}
                    </span>
                  </button>
                );
              })}
            </div>

            <label className="relative inline-flex items-center">
              <Star
                size={12}
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute left-2",
                  minimumRating > 0
                    ? "fill-[var(--studio-star)] text-[var(--studio-star)]"
                    : "text-[var(--studio-text-muted)]",
                )}
              />
              <select
                aria-label="星级筛选"
                value={minimumRating}
                onChange={(event) =>
                  onChangeFilter(filter, Number(event.target.value))
                }
                className="h-7 cursor-pointer appearance-none rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-canvas)] pl-6 pr-5 text-[11.5px] text-[var(--studio-text)] outline-none transition-colors hover:border-white/20 focus-visible:border-[#639fdf]"
              >
                <option value={0}>全星级</option>
                <option value={1}>≥1 星</option>
                <option value={2}>≥2 星</option>
                <option value={3}>≥3 星</option>
                <option value={4}>≥4 星</option>
                <option value={5}>5 星</option>
              </select>
            </label>
          </>
        ) : (
          <span className="inline-flex h-6 items-center rounded-[var(--radius-sm)] border border-[#639fdf]/35 bg-[#639fdf]/15 px-2.5 text-[11.5px] font-medium text-[#9ecbff]">
            {mode === "flags" ? "旗标快筛模式" : "星级筛选模式 · 仅留用"}
          </span>
        )}

        <select
          aria-label="照片排序"
          value={sort}
          onChange={(event) => onChangeSort(event.target.value as PhotoSort)}
          className="hidden h-7 cursor-pointer appearance-none rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-2 text-[11.5px] text-[var(--studio-text-muted)] outline-none transition-colors hover:border-white/20 hover:text-[var(--studio-text)] focus-visible:border-[#639fdf] xl:inline-block"
        >
          <option value="name_asc">文件名 ↑</option>
          <option value="name_desc">文件名 ↓</option>
          <option value="capture_asc">拍摄时间 ↑</option>
          <option value="capture_desc">拍摄时间 ↓</option>
        </select>
      </div>

      {/* Right: View Mode, HUD toggles, Help, Settings, Export */}
      <div className="flex shrink-0 items-center gap-1">
        <div
          role="group"
          aria-label="视图模式"
          className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-0.5"
        >
          <button
            type="button"
            title="大图模式 (E)"
            aria-label="大图模式"
            aria-pressed={viewMode === "loupe"}
            onClick={() => onChangeViewMode("loupe")}
            className={cn(
              "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[4px] px-2 text-[11.5px] font-medium transition-colors",
              viewMode === "loupe"
                ? "bg-[var(--studio-elevated)] text-white"
                : "text-[var(--studio-text-muted)] hover:text-[var(--studio-text)]",
            )}
          >
            <Square size={12} strokeWidth={1.8} />
            <span className="hidden lg:inline">大图</span>
          </button>
          <button
            type="button"
            title="网格模式 (G)"
            aria-label="网格模式"
            aria-pressed={viewMode === "grid"}
            onClick={() => onChangeViewMode("grid")}
            className={cn(
              "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[4px] px-2 text-[11.5px] font-medium transition-colors",
              viewMode === "grid"
                ? "bg-[var(--studio-elevated)] text-white"
                : "text-[var(--studio-text-muted)] hover:text-[var(--studio-text)]",
            )}
          >
            <LayoutGrid size={12} strokeWidth={1.8} />
            <span className="hidden lg:inline">网格</span>
          </button>
        </div>

        <button
          type="button"
          title="EXIF 信息 HUD (I)"
          aria-label="切换 EXIF 信息"
          aria-pressed={showExif}
          onClick={onToggleExif}
          className={cn(
            "inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] transition-colors",
            showExif
              ? "bg-white/14 text-white"
              : "text-[var(--studio-text-muted)] hover:bg-white/[0.07] hover:text-[var(--studio-text)]",
          )}
        >
          <Info size={15} strokeWidth={1.8} />
        </button>

        <button
          type="button"
          title="AF 对焦点框 (F)"
          aria-label="切换对焦点框"
          aria-pressed={showFocusOverlay}
          onClick={onToggleFocusOverlay}
          className={cn(
            "inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] transition-colors",
            showFocusOverlay
              ? "bg-white/14 text-[#3fb96f]"
              : "text-[var(--studio-text-muted)] hover:bg-white/[0.07] hover:text-[var(--studio-text)]",
          )}
        >
          <Crosshair size={15} strokeWidth={1.8} />
        </button>

        <button
          type="button"
          title={showFilmstrip ? "隐藏底部胶片带 (T)" : "显示底部胶片带 (T)"}
          aria-label="切换胶片带"
          aria-pressed={showFilmstrip}
          onClick={onToggleFilmstrip}
          className={cn(
            "inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] transition-colors",
            showFilmstrip
              ? "bg-white/14 text-white"
              : "text-[var(--studio-text-muted)] hover:bg-white/[0.07] hover:text-[var(--studio-text)]",
          )}
        >
          <GalleryHorizontalEnd size={15} strokeWidth={1.8} />
        </button>

        <button
          type="button"
          title={fullscreen ? "退出全屏" : "全屏审图"}
          aria-label={fullscreen ? "退出全屏" : "全屏审图"}
          onClick={onToggleFullscreen}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-[var(--studio-text-muted)] transition-colors hover:bg-white/[0.07] hover:text-[var(--studio-text)]"
        >
          {fullscreen ? (
            <Minimize2 size={14} strokeWidth={1.8} />
          ) : (
            <Maximize2 size={14} strokeWidth={1.8} />
          )}
        </button>

        <button
          type="button"
          title="快捷键说明 (?)"
          aria-label="快捷键说明"
          onClick={onOpenHelp}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-[var(--studio-text-muted)] transition-colors hover:bg-white/[0.07] hover:text-[var(--studio-text)]"
        >
          <HelpCircle size={15} strokeWidth={1.8} />
        </button>

        <button
          type="button"
          title="审图设置"
          aria-label="审图设置"
          disabled={settingsDisabled}
          onClick={onOpenSettings}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-[var(--studio-text-muted)] transition-colors hover:bg-white/[0.07] hover:text-[var(--studio-text)] disabled:pointer-events-none disabled:opacity-40"
        >
          <Settings2 size={15} strokeWidth={1.8} />
        </button>

        <div className="mx-0.5 h-4 w-px bg-[var(--studio-border)]" aria-hidden="true" />

        <PhotoExportButton
          session={session}
          disabled={exportDisabled}
          beforeExport={beforeExport}
          darkroom
        />
      </div>
    </header>
  );
}
