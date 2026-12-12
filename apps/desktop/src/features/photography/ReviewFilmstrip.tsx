import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { Flag, X } from "lucide-react";
import type { Photo } from "@/photoApi";
import { observeResize } from "@/observeResize";
import { cn } from "@/ui";
import { CacheDebugBadge, PhotoThumbnail } from "./PhotoThumbnail";
import { photoDisplayPath } from "./types";

const ITEM_WIDTH = 96;
const ITEM_HEIGHT = 68;
const ITEM_GAP = 8;
const ITEM_STRIDE = ITEM_WIDTH + ITEM_GAP;
const HORIZONTAL_PADDING = 12;
const OVERSCAN = 5;

export interface ReviewFilmstripProps {
  photos: Photo[];
  currentId: string | null;
  rawOnly: boolean;
  cacheDebug: boolean;
  onSelect: (id: string) => void;
}

export function ReviewFilmstrip({
  photos,
  currentId,
  rawOnly,
  cacheDebug,
  onSelect,
}: ReviewFilmstripProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ start: 0, end: 24 });

  const currentIndex = currentId
    ? photos.findIndex((photo) => photo.id === currentId)
    : -1;

  const syncVisibleRange = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const scrollLeft = el.scrollLeft;
    const viewportWidth = el.clientWidth || 1024;
    const start = Math.max(
      0,
      Math.floor((scrollLeft - HORIZONTAL_PADDING) / ITEM_STRIDE) - OVERSCAN,
    );
    const end = Math.min(
      photos.length,
      Math.ceil((scrollLeft + viewportWidth) / ITEM_STRIDE) + OVERSCAN,
    );
    setRange((prev) =>
      prev.start === start && prev.end === end ? prev : { start, end },
    );
  }, [photos.length]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    if (currentIndex >= 0) {
      const targetLeft =
        HORIZONTAL_PADDING +
        currentIndex * ITEM_STRIDE -
        (el.clientWidth - ITEM_WIDTH) / 2;
      const clamped = Math.max(0, targetLeft);
      if (Math.abs(el.scrollLeft - clamped) > 4) {
        el.scrollTo({ left: clamped, behavior: "smooth" });
      }
    }
    syncVisibleRange();
  }, [currentIndex, syncVisibleRange]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    syncVisibleRange();
    return observeResize([el], syncVisibleRange);
  }, [syncVisibleRange]);

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    const delta =
      Math.abs(event.deltaY) > Math.abs(event.deltaX)
        ? event.deltaY
        : event.deltaX;
    if (delta !== 0) {
      el.scrollLeft += delta;
      syncVisibleRange();
    }
  };

  const totalWidth =
    photos.length > 0
      ? HORIZONTAL_PADDING * 2 +
        photos.length * ITEM_WIDTH +
        Math.max(0, photos.length - 1) * ITEM_GAP
      : 0;

  return (
    <div
      id="review-filmstrip"
      aria-label="审图胶片带"
      ref={scrollerRef}
      onScroll={syncVisibleRange}
      onWheel={handleWheel}
      className="relative h-[92px] shrink-0 overflow-x-auto overflow-y-hidden border-t border-[var(--studio-border)] bg-[var(--studio-surface)] select-none"
    >
      {photos.length === 0 ? (
        <div className="flex h-full items-center justify-center text-[12px] text-[var(--studio-text-muted)]">
          当前筛选下无照片
        </div>
      ) : (
        <div className="relative h-full" style={{ width: `${totalWidth}px` }}>
          {photos.slice(range.start, range.end).map((photo, offset) => {
            const index = range.start + offset;
            const active = photo.id === currentId;
            const left = HORIZONTAL_PADDING + index * ITEM_STRIDE;
            return (
              <button
                key={photo.id}
                type="button"
                aria-label={`查看 ${photoDisplayPath(photo, rawOnly)}`}
                aria-current={active || undefined}
                onClick={() => onSelect(photo.id)}
                style={{
                  left: `${left}px`,
                  top: "12px",
                  width: `${ITEM_WIDTH}px`,
                  height: `${ITEM_HEIGHT}px`,
                }}
                className={cn(
                  "group absolute cursor-pointer overflow-hidden rounded-[5px] bg-[var(--studio-canvas)] transition-all duration-120 focus-visible:outline-none",
                  active
                    ? "z-10 ring-2 ring-[#639fdf] ring-offset-2 ring-offset-[var(--studio-surface)]"
                    : "border border-white/10 opacity-75 hover:border-white/30 hover:opacity-100",
                  photo.flag === "reject" && !active && "opacity-45",
                )}
              >
                <PhotoThumbnail photo={photo} rawOnly={rawOnly} />

                {/* Top-left index badge */}
                <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/65 px-1 py-[1px] font-mono text-[9.5px] leading-none text-white/80 tabular-nums backdrop-blur-xs">
                  {index + 1}
                </span>

                {/* Top-right pick / reject dot */}
                {photo.flag !== "none" ? (
                  <span
                    aria-label={photo.flag === "pick" ? "留用" : "排除"}
                    className={cn(
                      "pointer-events-none absolute right-1 top-1 inline-flex h-4 w-4 items-center justify-center rounded-full shadow-xs",
                      photo.flag === "pick"
                        ? "bg-[var(--studio-pick)] text-black"
                        : "bg-[var(--studio-reject)] text-white",
                    )}
                  >
                    {photo.flag === "pick" ? (
                      <Flag size={9} fill="currentColor" strokeWidth={2.2} />
                    ) : (
                      <X size={10} strokeWidth={2.5} />
                    )}
                  </span>
                ) : null}

                {/* Bottom star micro-badge */}
                {photo.rating > 0 ? (
                  <span className="pointer-events-none absolute bottom-1 left-1 right-1 flex items-center justify-end">
                    <span className="rounded bg-black/70 px-1 py-[1px] text-[9px] leading-none tracking-tight text-[var(--studio-star)] backdrop-blur-xs">
                      {"★".repeat(photo.rating)}
                    </span>
                  </span>
                ) : null}

                {cacheDebug ? (
                  <CacheDebugBadge id={photo.id} rawOnly={rawOnly} />
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
