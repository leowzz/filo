import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

export const DEFAULT_ROW_HEIGHT = 32;
export const DEFAULT_HEADER_HEIGHT = 30;
export const DEFAULT_OVERSCAN = 8;

export type UseVirtualListOptions = {
  containerRef: RefObject<HTMLElement | null>;
  count: number;
  /** Fixed pixel row height or per-index height getter. Defaults to 32. */
  rowHeight?: number | ((index: number) => number);
  /** Extra rows rendered above and below the viewport. Defaults to 8. */
  overscan?: number;
  /** Fixed sticky header height in px. When omitted, measures `thead` or `[data-virtual-header]`. */
  headerHeight?: number;
};

export type VirtualListResult = {
  start: number;
  end: number;
  totalHeight: number;
  offsetTop: number;
  offsetBottom: number;
  headerHeight: number;
  viewportHeight: number;
  scrollTop: number;
  visibleIndices: number[];
  scrollToIndex: (
    index: number,
    align?: "auto" | "start" | "center" | "end",
  ) => void;
};

export function measureVirtualHeaderHeight(
  container: HTMLElement | null,
  fallback = DEFAULT_HEADER_HEIGHT,
): number {
  if (!container) return fallback;
  const header = container.querySelector<HTMLElement>(
    "thead, [data-virtual-header]",
  );
  if (!header) return 0;
  const height = header.getBoundingClientRect().height;
  return height > 0 ? height : fallback;
}

function binarySearchPrefix(offsets: number[], target: number): number {
  let low = 0;
  let high = offsets.length - 2; // offsets has length count + 1
  while (low < high) {
    const mid = (low + high + 1) >>> 1;
    if (offsets[mid] <= target) low = mid;
    else high = mid - 1;
  }
  return Math.max(0, low);
}

/**
 * ResizeObserver-driven virtual list supporting fixed or variable row heights
 * and overscan, without tearing down observers when item count changes.
 */
export function useVirtualList(
  options: UseVirtualListOptions,
): VirtualListResult {
  const {
    containerRef,
    count,
    rowHeight = DEFAULT_ROW_HEIGHT,
    overscan = DEFAULT_OVERSCAN,
    headerHeight: explicitHeaderHeight,
  } = options;

  const explicitHeaderRef = useRef(explicitHeaderHeight);
  explicitHeaderRef.current = explicitHeaderHeight;

  const [viewport, setViewport] = useState(() => ({
    scrollTop: 0,
    height: 600,
    headerHeight: explicitHeaderHeight ?? DEFAULT_HEADER_HEIGHT,
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let rafId: number | null = null;
    const syncViewport = () => {
      const nextHeader =
        explicitHeaderRef.current !== undefined
          ? explicitHeaderRef.current
          : measureVirtualHeaderHeight(container, DEFAULT_HEADER_HEIGHT);
      const nextScrollTop = container.scrollTop;
      const nextHeight = container.clientHeight || 600;
      setViewport((prev) =>
        prev.scrollTop === nextScrollTop &&
        prev.height === nextHeight &&
        prev.headerHeight === nextHeader
          ? prev
          : {
              scrollTop: nextScrollTop,
              height: nextHeight,
              headerHeight: nextHeader,
            },
      );
    };

    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        syncViewport();
      });
    };

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(scheduleSync)
        : null;
    observer?.observe(container);
    const headerEl = container.querySelector<HTMLElement>(
      "thead, [data-virtual-header]",
    );
    if (headerEl) observer?.observe(headerEl);

    container.addEventListener("scroll", syncViewport, { passive: true });
    syncViewport();

    return () => {
      observer?.disconnect();
      container.removeEventListener("scroll", syncViewport);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [containerRef]);

  const metrics = useMemo(() => {
    if (count <= 0) {
      return {
        start: 0,
        end: 0,
        totalHeight: 0,
        offsetTop: 0,
        offsetBottom: 0,
        offsets: null as number[] | null,
      };
    }

    const effectiveHeader =
      explicitHeaderHeight !== undefined
        ? explicitHeaderHeight
        : viewport.headerHeight;
    const visibleTop = Math.max(0, viewport.scrollTop - effectiveHeader);
    const visibleBottom = visibleTop + viewport.height;

    if (typeof rowHeight === "number") {
      const safeRow = Math.max(1, rowHeight);
      const totalHeight = count * safeRow;
      const rawStart = Math.floor(visibleTop / safeRow);
      const rawEnd = Math.ceil(visibleBottom / safeRow);
      const start = Math.max(0, Math.min(count - 1, rawStart - overscan));
      const end = Math.min(count, Math.max(start, rawEnd + overscan));
      const offsetTop = start * safeRow;
      const offsetBottom = Math.max(0, (count - end) * safeRow);
      return {
        start,
        end,
        totalHeight,
        offsetTop,
        offsetBottom,
        offsets: null as number[] | null,
      };
    }

    const offsets = new Array<number>(count + 1);
    offsets[0] = 0;
    for (let i = 0; i < count; i += 1) {
      offsets[i + 1] = offsets[i] + Math.max(1, rowHeight(i));
    }
    const totalHeight = offsets[count];
    const firstVisible = binarySearchPrefix(offsets, visibleTop);
    const lastVisible = binarySearchPrefix(offsets, visibleBottom);
    const start = Math.max(0, firstVisible - overscan);
    const end = Math.min(count, lastVisible + 1 + overscan);
    const offsetTop = offsets[start];
    const offsetBottom = Math.max(0, totalHeight - offsets[end]);

    return { start, end, totalHeight, offsetTop, offsetBottom, offsets };
  }, [count, explicitHeaderHeight, overscan, rowHeight, viewport]);

  const visibleIndices = useMemo(() => {
    const indices: number[] = [];
    for (let i = metrics.start; i < metrics.end; i += 1) {
      indices.push(i);
    }
    return indices;
  }, [metrics.start, metrics.end]);

  const effectiveHeaderHeight =
    explicitHeaderHeight !== undefined
      ? explicitHeaderHeight
      : viewport.headerHeight;

  const scrollToIndex = useCallback(
    (index: number, align: "auto" | "start" | "center" | "end" = "auto") => {
      const container = containerRef.current;
      if (!container || count <= 0) return;
      const clamped = Math.max(0, Math.min(count - 1, index));
      const header =
        explicitHeaderRef.current !== undefined
          ? explicitHeaderRef.current
          : measureVirtualHeaderHeight(container, DEFAULT_HEADER_HEIGHT);

      let itemTop: number;
      let itemHeight: number;
      if (typeof rowHeight === "number") {
        itemHeight = Math.max(1, rowHeight);
        itemTop = header + clamped * itemHeight;
      } else if (metrics.offsets) {
        itemTop = header + metrics.offsets[clamped];
        itemHeight = metrics.offsets[clamped + 1] - metrics.offsets[clamped];
      } else {
        itemHeight = DEFAULT_ROW_HEIGHT;
        itemTop = header + clamped * itemHeight;
      }

      const itemBottom = itemTop + itemHeight;
      const viewTop = container.scrollTop + header;
      const viewBottom = container.scrollTop + container.clientHeight;

      if (align === "start") {
        container.scrollTop = Math.max(0, itemTop - header);
      } else if (align === "end") {
        container.scrollTop = Math.max(0, itemBottom - container.clientHeight);
      } else if (align === "center") {
        const usableHeight = Math.max(1, container.clientHeight - header);
        container.scrollTop = Math.max(
          0,
          itemTop - header - (usableHeight - itemHeight) / 2,
        );
      } else {
        if (itemTop < viewTop) {
          container.scrollTop = Math.max(0, itemTop - header);
        } else if (itemBottom > viewBottom) {
          container.scrollTop = Math.max(
            0,
            itemBottom - container.clientHeight,
          );
        }
      }
    },
    [containerRef, count, metrics.offsets, rowHeight],
  );

  return {
    start: metrics.start,
    end: metrics.end,
    totalHeight: metrics.totalHeight,
    offsetTop: metrics.offsetTop,
    offsetBottom: metrics.offsetBottom,
    headerHeight: effectiveHeaderHeight,
    viewportHeight: viewport.height,
    scrollTop: viewport.scrollTop,
    visibleIndices,
    scrollToIndex,
  };
}
