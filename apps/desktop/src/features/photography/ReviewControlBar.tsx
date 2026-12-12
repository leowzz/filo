import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  LoaderCircle,
  Plus,
  Star,
  Undo2,
  X,
} from "lucide-react";
import type { Photo, PhotoFlag } from "@/photoApi";
import { cn } from "@/ui";
import type { ReviewMode, ReviewViewMode, ZoomMode } from "./types";

export interface ReviewControlBarProps {
  photo: Photo | undefined;
  mode: ReviewMode;
  viewMode: ReviewViewMode;
  autoAdvance: boolean;
  rawOnly: boolean;
  ratingDelay: number;
  zoomMode: ZoomMode;
  canStepPrev: boolean;
  canStepNext: boolean;
  saveStatusText: string;
  saveStatusError: boolean;
  savePending: boolean;
  onStep: (delta: number) => void;
  onMarkRating: (rating: number) => void;
  onMarkFlag: (flag: PhotoFlag) => void;
  onUndo: () => void;
  onChangeZoomMode: (mode: ZoomMode) => void;
  onChangeAutoAdvance: (value: boolean) => void;
  onChangeRawOnly: (value: boolean) => void;
  onChangeMode: (mode: ReviewMode) => void;
  onChangeRatingDelay: (delay: number) => void;
}

function DarkroomToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="group inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] px-1 text-[11.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#639fdf]/50"
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex h-[15px] w-[26px] shrink-0 items-center rounded-full border transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
          checked
            ? "border-[#639fdf]/60 bg-[#639fdf]"
            : "border-white/15 bg-[var(--studio-canvas)] group-hover:border-white/25 group-hover:bg-white/10",
        )}
      >
        <span
          className={cn(
            "pointer-events-none block h-[11px] w-[11px] rounded-full transition-transform duration-[var(--duration-fast)] ease-[var(--ease-standard)]",
            checked
              ? "translate-x-[12px] bg-white shadow-xs"
              : "translate-x-[1px] bg-[var(--studio-text-muted)] group-hover:bg-[var(--studio-text)]",
          )}
        />
      </span>
      <span
        className={cn(
          "transition-colors",
          checked
            ? "text-[var(--studio-text)]"
            : "text-[var(--studio-text-muted)] group-hover:text-[var(--studio-text)]",
        )}
      >
        {label}
      </span>
    </button>
  );
}

export function ReviewControlBar({
  photo,
  mode,
  viewMode,
  autoAdvance,
  rawOnly,
  ratingDelay,
  zoomMode,
  canStepPrev,
  canStepNext,
  saveStatusText,
  saveStatusError,
  savePending,
  onStep,
  onMarkRating,
  onMarkFlag,
  onUndo,
  onChangeZoomMode,
  onChangeAutoAdvance,
  onChangeRawOnly,
  onChangeMode,
  onChangeRatingDelay,
}: ReviewControlBarProps) {
  return (
    <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-t border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 text-[12px] text-[var(--studio-text)] select-none">
      {/* Left: Save status & Review Mode */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          role="group"
          aria-label="审图模式"
          className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-0.5"
        >
          {(
            [
              ["manual", "自由"],
              ["flags", "快筛"],
              ["rating", "星级"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => onChangeMode(value)}
              className={cn(
                "h-6 cursor-pointer rounded-[4px] px-2 text-[11px] font-medium transition-colors",
                mode === value
                  ? "bg-[var(--studio-elevated)] text-white"
                  : "text-[var(--studio-text-muted)] hover:text-[var(--studio-text)]",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <span
          role="status"
          className={cn(
            "hidden items-center gap-1.5 text-[11px] xl:inline-flex",
            saveStatusError
              ? "text-[var(--studio-reject)]"
              : "text-[var(--studio-text-muted)]",
          )}
        >
          {savePending ? (
            <LoaderCircle size={12} className="animate-spin text-[#639fdf]" />
          ) : !saveStatusError ? (
            <CheckCircle2 size={12} className="text-[var(--studio-pick)]/80" />
          ) : null}
          <span className="truncate">{saveStatusText}</span>
        </span>
      </div>

      {/* Center: Primary Culling Actions (Prev/Next, Flags, Stars, Undo) */}
      <div className="flex items-center gap-2">
        <div className="inline-flex items-center gap-0.5">
          <button
            type="button"
            aria-label="上一张"
            disabled={!canStepPrev}
            onClick={() => onStep(-1)}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-text)] transition-colors hover:border-white/20 disabled:pointer-events-none disabled:opacity-35"
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            aria-label="下一张"
            disabled={!canStepNext}
            onClick={() => onStep(1)}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-text)] transition-colors hover:border-white/20 disabled:pointer-events-none disabled:opacity-35"
          >
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={!photo}
            aria-pressed={photo?.flag === "pick"}
            aria-keyshortcuts="C P"
            onClick={() => onMarkFlag("pick")}
            className={cn(
              "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-[12px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-35",
              photo?.flag === "pick"
                ? "border-[var(--studio-pick)]/60 bg-[var(--studio-pick-soft)] text-[var(--studio-pick)]"
                : "border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-text)] hover:border-[var(--studio-pick)]/40 hover:text-[var(--studio-pick)]",
            )}
          >
            <Flag
              size={13}
              fill={photo?.flag === "pick" ? "currentColor" : "none"}
            />
            <span>留用</span>
            <kbd
              className={cn(
                "rounded px-1 font-mono text-[10px]",
                photo?.flag === "pick"
                  ? "bg-[var(--studio-pick)]/25 font-semibold text-[#c5f7d5]"
                  : "bg-white/10 text-[var(--studio-text-muted)]",
              )}
            >
              C
            </kbd>
          </button>

          <button
            type="button"
            disabled={!photo}
            aria-pressed={photo?.flag === "reject"}
            aria-keyshortcuts="X"
            onClick={() => onMarkFlag("reject")}
            className={cn(
              "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-[12px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-35",
              photo?.flag === "reject"
                ? "border-[var(--studio-reject)]/60 bg-[var(--studio-reject-soft)] text-[var(--studio-reject)]"
                : "border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-text)] hover:border-[var(--studio-reject)]/40 hover:text-[var(--studio-reject)]",
            )}
          >
            <X size={13} strokeWidth={2.2} />
            <span>排除</span>
            <kbd
              className={cn(
                "rounded px-1 font-mono text-[10px]",
                photo?.flag === "reject"
                  ? "bg-[var(--studio-reject)]/25 font-semibold text-[#ffd1ce]"
                  : "bg-white/10 text-[var(--studio-text-muted)]",
              )}
            >
              X
            </kbd>
          </button>
        </div>

        {mode !== "flags" ? (
          <div
            className="inline-flex items-center gap-0.5 rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-1.5 py-0.5"
            aria-label="星级"
          >
            {[1, 2, 3, 4, 5].map((star) => {
              const filled = (photo?.rating ?? 0) >= star;
              return (
                <button
                  key={star}
                  type="button"
                  disabled={!photo}
                  aria-label={`${star} 星`}
                  aria-pressed={photo?.rating === star}
                  title={
                    photo?.rating === star ? "再次点击清除星级 (0)" : `${star} 星`
                  }
                  onClick={() => onMarkRating(photo?.rating === star ? 0 : star)}
                  className={cn(
                    "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-transform hover:scale-110 disabled:pointer-events-none disabled:opacity-35",
                    filled
                      ? "text-[var(--studio-star)]"
                      : "text-white/25 hover:text-[var(--studio-star)]/70",
                  )}
                >
                  <Star size={14} fill={filled ? "currentColor" : "none"} />
                </button>
              );
            })}
            {mode === "rating" ? (
              <button
                type="button"
                disabled={!photo || photo.rating >= 5}
                onClick={() => onMarkRating((photo?.rating ?? 0) + 1)}
                title="升一星 (])"
                className="ml-1 inline-flex h-6 cursor-pointer items-center gap-0.5 rounded bg-white/10 px-1.5 text-[11px] text-white hover:bg-white/15 disabled:pointer-events-none disabled:opacity-35"
              >
                <Plus size={12} />
                升星
              </button>
            ) : null}
          </div>
        ) : null}

        <button
          type="button"
          title="撤销标记 (⌘Z)"
          aria-label="撤销标记"
          onClick={onUndo}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-text-muted)] transition-colors hover:border-white/20 hover:text-white"
        >
          <Undo2 size={14} />
        </button>
      </div>

      {/* Right: Zoom presets (Loupe only), Auto-advance, RAW-only */}
      <div className="flex shrink-0 items-center gap-2.5">
        {viewMode === "loupe" ? (
          <div
            role="group"
            aria-label="缩放比例"
            className="hidden items-center rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-0.5 lg:inline-flex"
          >
            {(
              [
                ["fit", "适应"],
                ["100", "100%"],
                ["200", "200%"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={zoomMode === value}
                onClick={() => onChangeZoomMode(value)}
                className={cn(
                  "h-6 cursor-pointer rounded-[4px] px-2 font-mono text-[11px] tabular-nums transition-colors",
                  zoomMode === value
                    ? "bg-[var(--studio-elevated)] text-white"
                    : "text-[var(--studio-text-muted)] hover:text-[var(--studio-text)]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}

        {mode === "manual" ? (
          <DarkroomToggle
            label="自动前进"
            checked={autoAdvance}
            onChange={onChangeAutoAdvance}
          />
        ) : mode === "rating" ? (
          <select
            aria-label="星级等待时间"
            value={ratingDelay}
            onChange={(event) => onChangeRatingDelay(Number(event.target.value))}
            className="h-7 cursor-pointer rounded-[var(--radius-sm)] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-2 text-[11px] text-[var(--studio-text)] outline-none"
          >
            {[200, 500, 800, 1000, 1500, 2000].map((delay) => (
              <option key={delay} value={delay}>
                延迟 {delay}ms
              </option>
            ))}
          </select>
        ) : null}

        <DarkroomToggle
          label="仅 RAW"
          checked={rawOnly}
          onChange={onChangeRawOnly}
        />
      </div>
    </div>
  );
}
