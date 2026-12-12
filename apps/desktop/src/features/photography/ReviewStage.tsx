import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  FileImage,
  Flag,
  LoaderCircle,
  Maximize2,
  RotateCcw,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { formatBytes, formatDateTime } from "@/lib/format";
import type { Photo, PhotoFocus } from "@/photoApi";
import type { PhotoFeedback as Feedback } from "@/photoReviewController";
import { PhotoFeedback } from "@/PhotoFeedback";
import { cn } from "@/ui";
import {
  FLAG_LABELS,
  photoDisplayPath,
  photoFileName,
  type ActivePreviewImage,
  type ReviewMode,
  type ZoomMode,
} from "./types";

export interface ReviewStageProps {
  stageRef: RefObject<HTMLDivElement | null>;
  photo: Photo | undefined;
  shownImage: ActivePreviewImage | null;
  focus: PhotoFocus | null | undefined;
  rawOnly: boolean;
  mode: ReviewMode;
  hasAnyRaw: boolean;
  zoomMode: ZoomMode;
  showExif: boolean;
  showFocusOverlay: boolean;
  previewFailure: string;
  feedback: Feedback | null;
  canStepPrev: boolean;
  canStepNext: boolean;
  onChangeZoomMode: (mode: ZoomMode) => void;
  onRetryPreview: () => void;
  onStep: (delta: number) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function ReviewStage({
  stageRef,
  photo,
  shownImage,
  focus,
  rawOnly,
  mode,
  hasAnyRaw,
  zoomMode,
  showExif,
  showFocusOverlay,
  previewFailure,
  feedback,
  canStepPrev,
  canStepNext,
  onChangeZoomMode,
  onRetryPreview,
  onStep,
}: ReviewStageProps) {
  const [customScale, setCustomScale] = useState<number | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOrigin = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);

  const isZoomed = zoomMode !== "fit" || customScale !== null;
  const effectiveScale =
    customScale ?? (zoomMode === "200" ? 2 : zoomMode === "100" ? 1 : 0);

  const clampPan = useCallback(
    (nextX: number, nextY: number, scale: number) => {
      const stage = stageRef.current;
      const preview = shownImage?.preview;
      if (!stage || !preview || scale <= 0) return { x: 0, y: 0 };
      const imgW = preview.width * scale;
      const imgH = preview.height * scale;
      const maxX = Math.max(0, (imgW - stage.clientWidth) / 2 + 48);
      const maxY = Math.max(0, (imgH - stage.clientHeight) / 2 + 48);
      return {
        x: clamp(nextX, -maxX, maxX),
        y: clamp(nextY, -maxY, maxY),
      };
    },
    [stageRef, shownImage?.preview],
  );

  // Reset custom scale & center on AF focus point when switching photo or zoom mode.
  useEffect(() => {
    setCustomScale(null);
    if (zoomMode === "fit") {
      setPan({ x: 0, y: 0 });
      return;
    }
    const scale = zoomMode === "200" ? 2 : 1;
    const preview = shownImage?.preview;
    if (preview && focus) {
      const targetX = (0.5 - focus.x) * preview.width * scale;
      const targetY = (0.5 - focus.y) * preview.height * scale;
      setPan(clampPan(targetX, targetY, scale));
    } else {
      setPan({ x: 0, y: 0 });
    }
  }, [
    photo?.id,
    zoomMode,
    focus?.x,
    focus?.y,
    shownImage?.preview?.width,
    shownImage?.preview?.height,
    clampPan,
  ]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isZoomed || event.button !== 0) return;
    if ((event.target as Element)?.closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragOrigin.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    setDragging(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = dragOrigin.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    const nextX = origin.panX + (event.clientX - origin.startX);
    const nextY = origin.panY + (event.clientY - origin.startY);
    setPan(clampPan(nextX, nextY, effectiveScale));
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragOrigin.current?.pointerId === event.pointerId) {
      dragOrigin.current = null;
      setDragging(false);
    }
  };

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!shownImage) return;
    event.preventDefault();
    const zoomingIn = event.deltaY < 0;
    if (!isZoomed) {
      if (zoomingIn) {
        onChangeZoomMode("100");
      }
      return;
    }
    const factor = zoomingIn ? 1.2 : 1 / 1.2;
    const nextScale = Number((effectiveScale * factor).toFixed(2));
    if (nextScale < 0.85) {
      setCustomScale(null);
      onChangeZoomMode("fit");
      return;
    }
    const clampedScale = clamp(nextScale, 0.85, 4);
    setCustomScale(clampedScale);
    setPan((prev) => clampPan(prev.x, prev.y, clampedScale));
  };

  const zoomBadgeLabel = !isZoomed
    ? "适应"
    : `${Math.round(effectiveScale * 100)}%`;

  const cycleZoomBadge = () => {
    setCustomScale(null);
    if (zoomMode === "fit") onChangeZoomMode("100");
    else if (zoomMode === "100") onChangeZoomMode("200");
    else onChangeZoomMode("fit");
  };

  const fileSummary = useMemo(() => {
    if (!photo) return null;
    const rawFile = photo.files.find((f) => f.kind === "raw");
    const jpgFile = photo.files.find((f) => f.kind === "jpg");
    const totalBytes = photo.files.reduce((sum, f) => sum + f.size, 0);
    const formats = [
      rawFile ? rawFile.original_name.split(".").pop()?.toUpperCase() || "RAW" : null,
      jpgFile ? "JPG" : null,
    ]
      .filter(Boolean)
      .join(" + ");
    return {
      filename: photoFileName(photo, rawOnly),
      path: photoDisplayPath(photo, rawOnly),
      formats: formats || "图像",
      rawSize: rawFile?.size ?? null,
      jpgSize: jpgFile?.size ?? null,
      totalBytes,
      captureLabel: photo.capture_time
        ? formatDateTime(photo.capture_time)
        : photo.capture_date ?? "未知拍摄时间",
    };
  }, [photo, rawOnly]);

  const megapixels =
    shownImage && shownImage.preview.width > 0 && shownImage.preview.height > 0
      ? ((shownImage.preview.width * shownImage.preview.height) / 1_000_000).toFixed(1)
      : null;

  return (
    <div
      ref={stageRef}
      tabIndex={-1}
      aria-label="照片预览画布"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      onDoubleClick={() => {
        setCustomScale(null);
        onChangeZoomMode(isZoomed ? "fit" : "100");
      }}
      className={cn(
        "group/stage relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[var(--studio-canvas)] outline-none select-none",
        isZoomed ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-default",
      )}
    >
      {/* Main photograph + AF Focus Reticle */}
      {shownImage ? (
        <div
          className={cn(
            "relative flex items-center justify-center",
            !isZoomed && "h-full w-full p-5",
          )}
          style={
            isZoomed
              ? {
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
                  willChange: dragging ? "transform" : undefined,
                }
              : undefined
          }
        >
          <div className="relative inline-flex max-h-full max-w-full items-center justify-center">
            <img
              src={shownImage.url}
              alt={fileSummary?.path ?? "照片预览"}
              draggable={false}
              className={cn(
                "block rounded-[2px] shadow-[0_18px_64px_rgba(0,0,0,0.65)] select-none",
                !isZoomed && "max-h-[calc(100vh-210px)] max-w-full object-contain",
              )}
              style={
                isZoomed
                  ? {
                      width: `${Math.round(shownImage.preview.width * effectiveScale)}px`,
                      height: `${Math.round(shownImage.preview.height * effectiveScale)}px`,
                      maxWidth: "none",
                      maxHeight: "none",
                    }
                  : undefined
              }
            />

            {/* AF Focus-Box Reticle Overlay */}
            {showFocusOverlay && focus ? (
              <div
                aria-label="AF 对焦点框"
                className="pointer-events-none absolute"
                style={{
                  left: `${focus.x * 100}%`,
                  top: `${focus.y * 100}%`,
                  width: `${Math.max(focus.width * 100, 3.5)}%`,
                  height: `${Math.max(focus.height * 100, 3.5)}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                <div className="relative h-full w-full border border-[#3fb96f]/85 bg-[#3fb96f]/[0.06] shadow-[0_0_0_1px_rgba(0,0,0,0.65)]">
                  <span className="absolute -left-[2px] -top-[2px] h-2 w-2 border-l-2 border-t-2 border-[#3fb96f]" />
                  <span className="absolute -right-[2px] -top-[2px] h-2 w-2 border-r-2 border-t-2 border-[#3fb96f]" />
                  <span className="absolute -bottom-[2px] -left-[2px] h-2 w-2 border-b-2 border-l-2 border-[#3fb96f]" />
                  <span className="absolute -bottom-[2px] -right-[2px] h-2 w-2 border-b-2 border-r-2 border-[#3fb96f]" />
                  <span className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#3fb96f]" />
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2.5 text-center text-[var(--studio-text-muted)]">
          {photo ? (
            <>
              <LoaderCircle size={22} className="animate-spin text-[#639fdf]" />
              <p className="text-[12.5px]">正在读取预览…</p>
            </>
          ) : (
            <p className="max-w-[340px] text-[13px] leading-relaxed">
              {rawOnly && !hasAnyRaw
                ? "此目录没有 RAW 照片"
                : mode === "rating"
                  ? "还没有留用照片，请先在「旗标快筛」或自由审图中标记留用"
                  : "没有符合当前筛选条件的照片"}
            </p>
          )}
        </div>
      )}

      {/* Subtle Prev / Next Canvas Edge Navigation */}
      {canStepPrev ? (
        <button
          type="button"
          aria-label="上一张照片"
          onClick={() => onStep(-1)}
          className="absolute left-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-[#14161a]/65 text-white/75 opacity-0 backdrop-blur-md transition-all hover:border-white/25 hover:bg-[#14161a]/90 hover:text-white focus-visible:opacity-100 group-hover/stage:opacity-100"
          style={{ opacity: undefined }}
        >
          <ChevronLeft size={20} />
        </button>
      ) : null}
      {canStepNext ? (
        <button
          type="button"
          aria-label="下一张照片"
          onClick={() => onStep(1)}
          className="absolute right-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-[#14161a]/65 text-white/75 opacity-0 backdrop-blur-md transition-all hover:border-white/25 hover:bg-[#14161a]/90 hover:text-white focus-visible:opacity-100 group-hover/stage:opacity-100"
          style={{ opacity: undefined }}
        >
          <ChevronRight size={20} />
        </button>
      ) : null}

      {/* Toggleable EXIF & Metadata HUD (I) */}
      {showExif && photo && fileSummary ? (
        <aside
          aria-label="照片 EXIF 与元数据"
          className="pointer-events-none absolute left-3.5 top-3.5 z-10 flex max-w-[300px] flex-col gap-2 rounded-[var(--radius-md)] border border-white/10 bg-[#101216]/82 px-3 py-2.5 text-[11.5px] text-[var(--studio-text)] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[12px] font-medium text-white">
              {fileSummary.filename}
            </span>
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium",
                photo.flag === "pick" &&
                  "bg-[var(--studio-pick-soft)] text-[var(--studio-pick)]",
                photo.flag === "reject" &&
                  "bg-[var(--studio-reject-soft)] text-[var(--studio-reject)]",
                photo.flag === "none" && "bg-white/[0.08] text-white/70",
              )}
            >
              {photo.flag === "pick" ? (
                <Flag size={10} fill="currentColor" />
              ) : photo.flag === "reject" ? (
                <X size={10} />
              ) : null}
              {FLAG_LABELS[photo.flag]}
            </span>
          </div>

          <div className="flex items-center gap-1 text-[var(--studio-star)]">
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                size={11}
                fill={star <= photo.rating ? "currentColor" : "none"}
                className={
                  star <= photo.rating
                    ? "text-[var(--studio-star)]"
                    : "text-white/20"
                }
              />
            ))}
            <span className="ml-1 font-mono text-[10.5px] text-[var(--studio-text-muted)] tabular-nums">
              {photo.rating > 0 ? `${photo.rating} 星` : "未评级"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-1 border-t border-white/[0.08] pt-1.5 text-[11px] text-[var(--studio-text-muted)] tabular-nums">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1">
                <FileImage size={11} aria-hidden="true" />
                {fileSummary.formats}
              </span>
              <span className="font-mono text-[var(--studio-text)]">
                {formatBytes(fileSummary.totalBytes)}
              </span>
            </div>
            {shownImage ? (
              <div className="flex items-center justify-between gap-3">
                <span>
                  {shownImage.original ? "原图分辨率" : "预览分辨率"}
                </span>
                <span className="font-mono text-[var(--studio-text)]">
                  {shownImage.preview.width} × {shownImage.preview.height}
                  {megapixels ? ` · ${megapixels} MP` : ""}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1">
                <Calendar size={11} aria-hidden="true" />
                拍摄时间
              </span>
              <span className="font-mono text-[var(--studio-text)]">
                {fileSummary.captureLabel}
              </span>
            </div>
            {focus ? (
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1">
                  <Crosshair size={11} className="text-[#3fb96f]" aria-hidden="true" />
                  AF 对焦点
                </span>
                <span className="font-mono text-[var(--studio-text)]">
                  {Math.round(focus.x * 100)}%, {Math.round(focus.y * 100)}%
                </span>
              </div>
            ) : null}
          </div>
        </aside>
      ) : null}

      {/* Floating Zoom Indicator & Controls */}
      {shownImage ? (
        <div className="absolute bottom-3.5 left-3.5 z-10 inline-flex items-center gap-0.5 rounded-full border border-white/10 bg-[#14161a]/85 p-0.5 text-[11px] text-[var(--studio-text)] shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md">
          <button
            type="button"
            title="缩小"
            aria-label="缩小"
            disabled={!isZoomed}
            onClick={() => {
              setCustomScale(null);
              if (zoomMode === "200") onChangeZoomMode("100");
              else onChangeZoomMode("fit");
            }}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--studio-text-muted)] transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-35"
          >
            <ZoomOut size={12} />
          </button>
          <button
            type="button"
            title="点击切换 适应 / 100% / 200% (空格)"
            onClick={cycleZoomBadge}
            className="inline-flex h-6 min-w-[46px] cursor-pointer items-center justify-center rounded-full px-2 font-mono text-[11px] font-medium text-white tabular-nums transition-colors hover:bg-white/10"
          >
            {zoomBadgeLabel}
          </button>
          <button
            type="button"
            title="放大"
            aria-label="放大"
            onClick={() => {
              setCustomScale(null);
              if (zoomMode === "fit") onChangeZoomMode("100");
              else onChangeZoomMode("200");
            }}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--studio-text-muted)] transition-colors hover:bg-white/10 hover:text-white"
          >
            <ZoomIn size={12} />
          </button>
          {isZoomed ? (
            <button
              type="button"
              title="复位为适应窗口"
              aria-label="复位适应窗口"
              onClick={() => {
                setCustomScale(null);
                onChangeZoomMode("fit");
              }}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--studio-text-muted)] transition-colors hover:bg-white/10 hover:text-white"
            >
              <RotateCcw size={11} />
            </button>
          ) : (
            <button
              type="button"
              title="100% 原尺寸查看 (空格)"
              aria-label="100% 原尺寸"
              onClick={() => onChangeZoomMode("100")}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--studio-text-muted)] transition-colors hover:bg-white/10 hover:text-white"
            >
              <Maximize2 size={11} />
            </button>
          )}
        </div>
      ) : null}

      {/* Preview Failure Banner */}
      {previewFailure ? (
        <div
          role="alert"
          className="absolute right-3.5 top-3.5 z-20 flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--studio-reject)]/40 bg-[#1f1213]/92 px-3 py-2 text-[12px] text-[#ffb3ae] shadow-lg backdrop-blur-md"
        >
          <span>{previewFailure}</span>
          <button
            type="button"
            onClick={onRetryPreview}
            className="cursor-pointer rounded bg-white/10 px-2 py-0.5 text-[11.5px] font-medium text-white hover:bg-white/20"
          >
            重试预览
          </button>
        </div>
      ) : null}

      {/* Pro Restrained Micro-Feedback HUD Pill */}
      <PhotoFeedback feedback={feedback} />
    </div>
  );
}
