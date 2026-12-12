import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import {
  DEFAULT_HEADER_HEIGHT,
  DEFAULT_ROW_HEIGHT,
  measureVirtualHeaderHeight,
} from "./useVirtualList";

export type SelectionModifiers = {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
};

export type SelectionRectangle = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type UseFileSelectionOptions = {
  /** Logical directory/filter scope. Selection resets cleanly when scope changes. */
  scope: string;
  /** Selectable entry paths in display order. */
  paths: string[];
  /** Visual row paths (including `null` for group header rows). Defaults to `paths`. */
  rowPaths?: (string | null)[];
  /** Dynamic row height in pixels (no hardcoded 29px!). Defaults to 32. */
  rowHeight?: number;
  /** Optional explicit sticky header height in px; auto-measured if omitted. */
  headerHeight?: number;
  /** Optional debounce in ms before committing scope transitions (e.g. search typing). */
  scopeDebounceMs?: number;
};

type InternalSelection = {
  scope: string;
  paths: Set<string>;
  anchor: string | null;
};

/**
 * Bug-free multi-select + Shift-range + marquee drag + keyboard navigation hook:
 * - Zero render-time `setState` (stale scope is masked via pure memo derivation).
 * - Optional debounced scope alignment.
 * - Drag-safe pagination: loading additional pages updates refs without cancelling
 *   an active marquee drag gesture.
 * - Dynamic `rowHeight` parameter for accurate hit-testing and scroll-into-view.
 */
export function useFileSelection(options: UseFileSelectionOptions) {
  const {
    scope,
    paths,
    rowPaths = paths,
    rowHeight = DEFAULT_ROW_HEIGHT,
    headerHeight,
    scopeDebounceMs = 0,
  } = options;

  const [effectiveScope, setEffectiveScope] = useState(scope);
  useEffect(() => {
    if (scopeDebounceMs <= 0) {
      setEffectiveScope(scope);
      return;
    }
    const timer = setTimeout(() => setEffectiveScope(scope), scopeDebounceMs);
    return () => clearTimeout(timer);
  }, [scope, scopeDebounceMs]);

  const [state, setState] = useState<InternalSelection>(() => ({
    scope: effectiveScope,
    paths: new Set(),
    anchor: null,
  }));
  const [rectangle, setRectangle] = useState<SelectionRectangle | null>(null);

  const areaRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ scope: string; path: string } | null>(null);
  const stopDragRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);

  // Refs keep live pagination / rowHeight changes from killing an active marquee drag.
  const pathsRef = useRef(paths);
  pathsRef.current = paths;
  const rowPathsRef = useRef(rowPaths);
  rowPathsRef.current = rowPaths;
  const rowHeightRef = useRef(Math.max(1, rowHeight));
  rowHeightRef.current = Math.max(1, rowHeight);
  const headerHeightRef = useRef(headerHeight);
  headerHeightRef.current = headerHeight;
  const scopeRef = useRef(effectiveScope);
  scopeRef.current = effectiveScope;

  // Cancel any in-flight drag only when scope changes or component unmounts.
  useEffect(() => {
    pendingFocus.current = null;
    return () => {
      stopDragRef.current?.();
    };
  }, [effectiveScope]);

  const selectedPaths = useMemo(() => {
    if (state.scope !== effectiveScope || state.paths.size === 0) {
      return new Set<string>();
    }
    const visible = new Set(paths);
    const filtered = new Set<string>();
    for (const path of state.paths) {
      if (visible.has(path)) filtered.add(path);
    }
    return filtered;
  }, [paths, state.scope, state.paths, effectiveScope]);

  const anchor = state.scope === effectiveScope ? state.anchor : null;

  const selectedPathsRef = useRef(selectedPaths);
  selectedPathsRef.current = selectedPaths;
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;

  const getHeaderHeight = useCallback((area: HTMLElement | null): number => {
    if (headerHeightRef.current !== undefined) return headerHeightRef.current;
    return measureVirtualHeaderHeight(area, DEFAULT_HEADER_HEIGHT);
  }, []);

  const scrollRowIntoView = useCallback(
    (area: HTMLElement, path: string) => {
      const visualIndex = rowPathsRef.current.indexOf(path);
      if (visualIndex < 0) return;
      const hdr = getHeaderHeight(area);
      const rh = rowHeightRef.current;
      const top = hdr + visualIndex * rh;
      if (top < area.scrollTop + hdr) {
        area.scrollTop = Math.max(0, top - hdr);
      } else if (top + rh > area.scrollTop + area.clientHeight) {
        area.scrollTop = Math.max(0, top + rh - area.clientHeight);
      }
    },
    [getHeaderHeight],
  );

  const setSelection = useCallback((path: string | null) => {
    pendingFocus.current = null;
    setState({
      scope: scopeRef.current,
      paths: new Set(path === null ? [] : [path]),
      anchor: path,
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelection(null);
  }, [setSelection]);

  const selectAll = useCallback(() => {
    pendingFocus.current = null;
    const currentPaths = pathsRef.current;
    setState({
      scope: scopeRef.current,
      paths: new Set(currentPaths),
      anchor: currentPaths[0] ?? null,
    });
  }, []);

  const select = useCallback((path: string, modifiers: SelectionModifiers) => {
    pendingFocus.current = null;
    const currentScope = scopeRef.current;
    const currentPaths = pathsRef.current;
    const additive = modifiers.metaKey || modifiers.ctrlKey;
    const currentAnchor = anchorRef.current;
    const currentSelected = selectedPathsRef.current;

    if (
      modifiers.shiftKey &&
      currentAnchor !== null &&
      currentPaths.includes(currentAnchor)
    ) {
      const start = currentPaths.indexOf(currentAnchor);
      const end = currentPaths.indexOf(path);
      if (start >= 0 && end >= 0) {
        const range = currentPaths.slice(
          Math.min(start, end),
          Math.max(start, end) + 1,
        );
        setState({
          scope: currentScope,
          paths: new Set([...(additive ? currentSelected : []), ...range]),
          anchor: currentAnchor,
        });
        return;
      }
    }

    const next = additive ? new Set(currentSelected) : new Set<string>();
    if (additive && next.has(path)) next.delete(path);
    else next.add(path);
    setState({ scope: currentScope, paths: next, anchor: path });
  }, []);

  const reveal = useCallback(
    (path: string) => {
      if (!pathsRef.current.includes(path)) return;
      const currentScope = scopeRef.current;
      pendingFocus.current = { scope: currentScope, path };
      setState({
        scope: currentScope,
        paths: new Set([path]),
        anchor: path,
      });
      const area = areaRef.current;
      if (area) scrollRowIntoView(area, path);
    },
    [scrollRowIntoView],
  );

  const focusPendingRow = useCallback(() => {
    const pending = pendingFocus.current;
    const area = areaRef.current;
    if (!pending || !area) return;
    if (pending.scope !== scopeRef.current) {
      pendingFocus.current = null;
      return;
    }
    if (document.activeElement !== area) return;
    const row = Array.from(
      area.querySelectorAll<HTMLElement>("[data-entry-path]"),
    ).find((element) => element.dataset.entryPath === pending.path);
    if (row) {
      row.focus({ preventScroll: true });
      pendingFocus.current = null;
    }
  }, []);

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      suppressClickRef.current = false;
      const area = event.currentTarget;
      const target = event.target;
      if (
        event.button !== 0 ||
        !event.isPrimary ||
        event.pointerType === "touch" ||
        !(target instanceof Element) ||
        target.closest("button, input, a, thead, [role=menu]")
      ) {
        return;
      }

      const bounds = area.getBoundingClientRect();
      if (
        event.clientX >= bounds.left + area.clientWidth ||
        event.clientY >= bounds.top + area.clientHeight
      ) {
        return;
      }

      stopDragRef.current?.();
      event.preventDefault();

      const row = target.closest<HTMLElement>("[data-entry-path]");
      (row ?? area).focus({ preventScroll: true });

      const pointerId = event.pointerId;
      const dragScope = scopeRef.current;
      const origin = { x: event.clientX, y: event.clientY };
      const start = {
        x: event.clientX - bounds.left + area.scrollLeft,
        y: event.clientY - bounds.top + area.scrollTop,
      };
      const base =
        event.metaKey || event.ctrlKey || event.shiftKey
          ? new Set(selectedPathsRef.current)
          : new Set<string>();

      let pointer = origin;
      let dragging = false;
      let frame = 0;

      const update = () => {
        const rect = area.getBoundingClientRect();
        const end = {
          x:
            Math.max(0, Math.min(area.clientWidth, pointer.x - rect.left)) +
            area.scrollLeft,
          y:
            Math.max(0, Math.min(area.clientHeight, pointer.y - rect.top)) +
            area.scrollTop,
        };
        const box: SelectionRectangle = {
          x: Math.min(start.x, end.x),
          y: Math.min(start.y, end.y),
          width: Math.abs(end.x - start.x),
          height: Math.abs(end.y - start.y),
        };

        const currentRows = rowPathsRef.current;
        const rh = rowHeightRef.current;
        const hdr = getHeaderHeight(area);
        const firstIndex = Math.max(0, Math.floor((box.y - hdr) / rh));
        const lastIndex = Math.min(
          currentRows.length - 1,
          Math.floor((box.y + box.height - hdr) / rh),
        );

        const next = new Set(base);
        let first: string | null = null;
        for (let i = firstIndex; i <= lastIndex; i += 1) {
          const entryPath = currentRows[i];
          if (entryPath == null) continue;
          next.add(entryPath);
          first ??= entryPath;
        }
        setRectangle(box);
        setState({
          scope: dragScope,
          paths: next,
          anchor: row?.dataset.entryPath ?? first,
        });
      };

      const tick = () => {
        const rect = area.getBoundingClientRect();
        const hdr = getHeaderHeight(area);
        const topEdge = rect.top + hdr + 24;
        const bottomEdge = rect.top + area.clientHeight - 24;
        const delta =
          pointer.y < topEdge
            ? -Math.min(18, (topEdge - pointer.y) / 3)
            : pointer.y > bottomEdge
              ? Math.min(18, (pointer.y - bottomEdge) / 3)
              : 0;
        const prevTop = area.scrollTop;
        area.scrollTop += delta;
        if (area.scrollTop !== prevTop) update();
        frame = requestAnimationFrame(tick);
      };

      const move = (moveEvent: globalThis.PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        pointer = { x: moveEvent.clientX, y: moveEvent.clientY };
        if (
          !dragging &&
          Math.hypot(pointer.x - origin.x, pointer.y - origin.y) < 4
        ) {
          return;
        }
        if (!dragging) {
          dragging = true;
          suppressClickRef.current = true;
          try {
            area.setPointerCapture(pointerId);
          } catch {
            // Pointer capture may fail in synthetic test environments.
          }
          frame = requestAnimationFrame(tick);
        }
        moveEvent.preventDefault();
        update();
      };

      const onScroll = () => {
        if (dragging) update();
      };

      const stop = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        window.removeEventListener("blur", stop);
        area.removeEventListener("lostpointercapture", stop);
        area.removeEventListener("scroll", onScroll);
        if (area.hasPointerCapture?.(pointerId)) {
          area.releasePointerCapture(pointerId);
        }
        setRectangle(null);
        stopDragRef.current = null;
      };

      const end = (endEvent: globalThis.PointerEvent) => {
        if (endEvent.pointerId === pointerId) stop();
      };

      stopDragRef.current = stop;
      window.addEventListener("pointermove", move, { passive: false });
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
      window.addEventListener("blur", stop);
      area.addEventListener("lostpointercapture", stop);
      area.addEventListener("scroll", onScroll);
    },
    [getHeaderHeight],
  );

  const onClickCapture = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (
        event.target instanceof Element &&
        !event.target.closest("[data-entry-path], thead, button, input, a")
      ) {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
          clearSelection();
        }
      }
    },
    [clearSelection],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.defaultPrevented || event.nativeEvent.isComposing) return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          "button, input, textarea, select, a, [contenteditable], [role=menu]",
        )
      ) {
        return;
      }

      const currentPaths = pathsRef.current;
      if (
        (event.key === "ArrowUp" || event.key === "ArrowDown") &&
        !event.altKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        currentPaths.length > 0
      ) {
        event.preventDefault();
        const focusedPath =
          event.target instanceof HTMLElement
            ? event.target.dataset.entryPath
            : undefined;
        const currentPath =
          pendingFocus.current?.path ?? focusedPath ?? anchorRef.current;
        const currentIndex =
          currentPath == null ? -1 : currentPaths.indexOf(currentPath);
        const nextIndex =
          currentIndex < 0
            ? event.key === "ArrowDown"
              ? 0
              : currentPaths.length - 1
            : Math.max(
                0,
                Math.min(
                  currentPaths.length - 1,
                  currentIndex + (event.key === "ArrowDown" ? 1 : -1),
                ),
              );
        const nextPath = currentPaths[nextIndex];
        select(nextPath, event);
        pendingFocus.current = { scope: scopeRef.current, path: nextPath };
        const area = event.currentTarget;
        area.focus({ preventScroll: true });
        scrollRowIntoView(area, nextPath);
      } else if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "a"
      ) {
        event.preventDefault();
        selectAll();
      } else if (event.key === "Escape") {
        stopDragRef.current?.();
        clearSelection();
      } else if (event.key === " " && event.target instanceof HTMLElement) {
        const entryPath = event.target.dataset.entryPath;
        if (entryPath !== undefined) {
          event.preventDefault();
          select(entryPath, event);
        }
      }
    },
    [clearSelection, scrollRowIntoView, select, selectAll],
  );

  return {
    areaRef,
    selectedPaths,
    anchor,
    rectangle,
    focusPendingRow,
    setSelection,
    clearSelection,
    selectAll,
    reveal,
    select,
    onPointerDown,
    onClickCapture,
    onKeyDown,
  };
}
