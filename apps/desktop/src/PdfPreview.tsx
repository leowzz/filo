import { useCallback, useEffect, useRef, useState } from "react";
// System WebViews may lack APIs required by PDF.js's modern build.
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { errorMessage } from "./api";
import { Button, EmptyState, IconButton } from "@/ui";

GlobalWorkerOptions.workerSrc = pdfWorker;

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export default function PdfPreview({ content }: { content: string }) {
  const [loaded, setLoaded] = useState<{
    content: string;
    document?: PDFDocumentProxy;
    error?: string;
  } | null>(null);

  useEffect(() => {
    let stopped = false;
    let data: Uint8Array;
    try {
      const binary = atob(content);
      data = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
    } catch (e) {
      setLoaded({
        content,
        error: `PDF 数据解码失败：${errorMessage(e)}`,
      });
      return;
    }
    const task = getDocument({
      data,
      disableAutoFetch: true,
    });
    void task.promise
      .then((document) => {
        if (!stopped) setLoaded({ content, document });
      })
      .catch((e) => {
        if (!stopped) setLoaded({ content, error: errorMessage(e) });
      });
    return () => {
      stopped = true;
      void task.destroy();
    };
  }, [content]);

  if (loaded?.content !== content) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 p-8 text-[12px] text-muted">
        <LoaderCircle size={20} className="animate-spin text-accent" />
        <span>正在加载 PDF 预览…</span>
      </div>
    );
  }
  if (loaded.error) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-8">
        <EmptyState
          role="alert"
          icon={<AlertCircle size={20} className="text-danger" />}
          title="PDF 预览失败"
          description={loaded.error}
        />
      </div>
    );
  }
  return loaded.document ? (
    <PdfPages
      key={loaded.document.loadingTask.docId}
      document={loaded.document}
    />
  ) : null;
}

function PdfPages({ document }: { document: PDFDocumentProxy }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoomMode, setZoomMode] = useState<"fit" | number>("fit");
  const [stageWidth, setStageWidth] = useState(760);
  const [effectiveScale, setEffectiveScale] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const sync = () => {
      const nextWidth = Math.max(320, stage.clientWidth - 48);
      setStageWidth((prev) => (Math.abs(prev - nextWidth) > 4 ? nextWidth : prev));
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const goPrev = useCallback(() => {
    setPageNumber((prev) => Math.max(1, prev - 1));
  }, []);

  const goNext = useCallback(() => {
    setPageNumber((prev) => Math.min(document.numPages, prev + 1));
  }, [document.numPages]);

  const zoomOut = useCallback(() => {
    setZoomMode((current) => {
      const base = current === "fit" ? effectiveScale : current;
      const lower = [...ZOOM_STEPS].reverse().find((step) => step < base - 0.04);
      return lower ?? ZOOM_STEPS[0];
    });
  }, [effectiveScale]);

  const zoomIn = useCallback(() => {
    setZoomMode((current) => {
      const base = current === "fit" ? effectiveScale : current;
      const higher = ZOOM_STEPS.find((step) => step > base + 0.04);
      return higher ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
    });
  }, [effectiveScale]);

  // Keyboard ArrowLeft/ArrowRight & PageUp/PageDown paging
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea, select, [contenteditable]")
      ) {
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        goPrev();
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goNext, goPrev]);

  useEffect(() => {
    let stopped = false;
    let rendering: RenderTask | undefined;
    const target = canvasRef.current;
    setError("");

    void document
      .getPage(pageNumber)
      .then(async (page) => {
        if (stopped || !target) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = Math.min(1.5, Math.max(0.5, stageWidth / baseViewport.width));
        const scale = zoomMode === "fit" ? fitScale : zoomMode;
        if (!stopped) setEffectiveScale(scale);

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssViewport = page.getViewport({ scale });
        const renderViewport = page.getViewport({ scale: scale * dpr });

        target.width = Math.floor(renderViewport.width);
        target.height = Math.floor(renderViewport.height);
        target.style.width = `${Math.floor(cssViewport.width)}px`;
        target.style.height = `${Math.floor(cssViewport.height)}px`;

        rendering = page.render({ canvas: target, viewport: renderViewport });
        await rendering.promise;
      })
      .catch((e) => {
        if (!stopped) setError(errorMessage(e));
      });

    return () => {
      stopped = true;
      rendering?.cancel();
    };
  }, [document, pageNumber, stageWidth, zoomMode]);

  const zoomPercent = Math.round(
    (zoomMode === "fit" ? effectiveScale : zoomMode) * 100,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-subtle/80">
      {/* Crisp PDF Toolbar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-subtle bg-canvas/90 px-3 backdrop-blur-sm">
        {/* Page Stepper */}
        <div
          role="group"
          aria-label="PDF 翻页控制"
          className="flex items-center gap-1"
        >
          <IconButton
            aria-label="上一页"
            tooltip="上一页"
            tooltipShortcut="←"
            size="xs"
            variant="ghost"
            disabled={pageNumber <= 1}
            onClick={goPrev}
          >
            <ChevronLeft size={15} strokeWidth={1.75} />
          </IconButton>
          <span className="min-w-[64px] text-center text-[12px] font-medium text-primary tabular-nums">
            {pageNumber} / {document.numPages}
          </span>
          <IconButton
            aria-label="下一页"
            tooltip="下一页"
            tooltipShortcut="→"
            size="xs"
            variant="ghost"
            disabled={pageNumber >= document.numPages}
            onClick={goNext}
          >
            <ChevronRight size={15} strokeWidth={1.75} />
          </IconButton>
        </div>

        {/* Zoom Controls */}
        <div
          role="group"
          aria-label="PDF 缩放控制"
          className="flex items-center gap-1"
        >
          <IconButton
            aria-label="缩小"
            tooltip="缩小"
            size="xs"
            variant="ghost"
            disabled={zoomMode !== "fit" && zoomMode <= ZOOM_STEPS[0]}
            onClick={zoomOut}
          >
            <ZoomOut size={14} strokeWidth={1.75} />
          </IconButton>
          <Button
            size="xs"
            variant={zoomMode === 1 ? "subtle" : "ghost"}
            className="min-w-[48px] tabular-nums"
            onClick={() => setZoomMode(1)}
            title="重置为 100%"
          >
            {zoomPercent}%
          </Button>
          <IconButton
            aria-label="放大"
            tooltip="放大"
            size="xs"
            variant="ghost"
            disabled={
              zoomMode !== "fit" &&
              zoomMode >= ZOOM_STEPS[ZOOM_STEPS.length - 1]
            }
            onClick={zoomIn}
          >
            <ZoomIn size={14} strokeWidth={1.75} />
          </IconButton>
          <Button
            size="xs"
            variant={zoomMode === "fit" ? "subtle" : "ghost"}
            leadingIcon={<Maximize2 size={11} strokeWidth={1.75} />}
            onClick={() => setZoomMode("fit")}
          >
            适合
          </Button>
        </div>
      </div>

      {/* PDF Stage */}
      <div
        ref={stageRef}
        className="flex min-h-0 flex-1 items-start justify-center overflow-auto p-6"
      >
        {error ? (
          <div className="my-auto">
            <EmptyState
              role="alert"
              icon={<AlertCircle size={20} className="text-danger" />}
              title="PDF 渲染失败"
              description={error}
            />
          </div>
        ) : (
          <canvas
            key={`${pageNumber}-${zoomMode}`}
            ref={canvasRef}
            className="block rounded-[var(--radius-xs)] bg-white shadow-[var(--shadow-popover)] ring-1 ring-[var(--border-default)]"
          />
        )}
      </div>
    </div>
  );
}
