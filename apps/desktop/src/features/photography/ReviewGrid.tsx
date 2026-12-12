import { Flag, Star, X } from "lucide-react";
import type { Photo } from "@/photoApi";
import { cn } from "@/ui";
import { CacheDebugBadge, PhotoThumbnail } from "./PhotoThumbnail";
import { photoFileName } from "./types";

export interface ReviewGridProps {
  photos: Photo[];
  currentId: string | null;
  rawOnly: boolean;
  cacheDebug: boolean;
  onSelect: (id: string) => void;
  onOpenLoupe: (id: string) => void;
}

export function ReviewGrid({
  photos,
  currentId,
  rawOnly,
  cacheDebug,
  onSelect,
  onOpenLoupe,
}: ReviewGridProps) {
  if (photos.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-text-muted)]">
        没有符合当前筛选条件的照片
      </div>
    );
  }

  return (
    <div
      aria-label="暗房网格视图"
      className="min-h-0 flex-1 overflow-y-auto bg-[var(--studio-canvas)] p-4 select-none"
    >
      <div className="grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-3">
        {photos.map((photo, idx) => {
          const active = photo.id === currentId;
          const name = photoFileName(photo, rawOnly);
          const hasRawFile = photo.files.some((file) => file.kind === "raw");
          return (
            <button
              key={photo.id}
              type="button"
              aria-current={active || undefined}
              onClick={() => onSelect(photo.id)}
              onDoubleClick={() => onOpenLoupe(photo.id)}
              className={cn(
                "group flex cursor-pointer flex-col overflow-hidden rounded-[var(--radius-md)] border bg-[var(--studio-surface)] text-left transition-all focus-visible:outline-none",
                active
                  ? "border-[#639fdf] ring-2 ring-[#639fdf]/60"
                  : "border-[var(--studio-border)] hover:border-white/25",
                photo.flag === "reject" && !active && "opacity-55",
              )}
            >
              <div className="relative aspect-[3/2] w-full overflow-hidden bg-[var(--studio-canvas)]">
                <PhotoThumbnail photo={photo} rawOnly={rawOnly} />

                <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] leading-none text-white/85 tabular-nums backdrop-blur-xs">
                  {idx + 1}
                </span>

                {photo.flag !== "none" ? (
                  <span
                    className={cn(
                      "pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium shadow-xs backdrop-blur-xs",
                      photo.flag === "pick"
                        ? "bg-[var(--studio-pick)]/90 text-black"
                        : "bg-[var(--studio-reject)]/90 text-white",
                    )}
                  >
                    {photo.flag === "pick" ? (
                      <>
                        <Flag size={9} fill="currentColor" strokeWidth={2.2} />
                        留用
                      </>
                    ) : (
                      <>
                        <X size={10} strokeWidth={2.4} />
                        排除
                      </>
                    )}
                  </span>
                ) : null}

                {cacheDebug ? (
                  <CacheDebugBadge id={photo.id} rawOnly={rawOnly} />
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-mono text-[11px] text-[var(--studio-text)]">
                    {name}
                  </span>
                  {hasRawFile ? (
                    <span className="shrink-0 rounded bg-white/[0.08] px-1 py-[1px] font-mono text-[9.5px] text-[var(--studio-text-muted)]">
                      RAW
                    </span>
                  ) : null}
                </div>
                <div
                  className="inline-flex shrink-0 items-center gap-0.5"
                  aria-label={`${photo.rating} 星`}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      size={10}
                      fill={n <= photo.rating ? "currentColor" : "none"}
                      className={
                        n <= photo.rating
                          ? "text-[var(--studio-star)]"
                          : "text-white/15"
                      }
                    />
                  ))}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
