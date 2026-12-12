import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { LoaderCircle, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { getIpcErrorMessage, isDesktopAvailable } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import {
  reviewApi,
  type Photo,
  type PhotoPosition,
  type PhotoReviewProgress,
  type PhotoSession,
  type PhotoSort,
} from "./photoApi";
import {
  PhotoReviewController,
  hasRaw,
  isReviewConflict,
  matchesPhoto,
  photoKeyAction,
  preparePhotoReviewExit,
  sortPhotos,
  type PhotoFeedback as Feedback,
} from "./photoReviewController";
import { WindowTitlebar } from "./WindowTitlebar";
import { windowsDesktop } from "./windowChrome";
import { useAppSettings } from "./appSettings";
import { useBrowser } from "./store";
import {
  photoPreview,
  photoPreviews,
  previewAhead,
  previewBehind,
  previewDataUrl,
} from "./photoPreviewCache";
import { ReviewTopBar } from "@/features/photography/ReviewTopBar";
import { ReviewStage } from "@/features/photography/ReviewStage";
import { ReviewFilmstrip } from "@/features/photography/ReviewFilmstrip";
import { ReviewGrid } from "@/features/photography/ReviewGrid";
import { ReviewControlBar } from "@/features/photography/ReviewControlBar";
import {
  ReviewExitDialog,
  ReviewHelpDialog,
} from "@/features/photography/ReviewDialogs";
import {
  computeReviewCounts,
  photoFileName,
  type ActivePreviewImage,
  type FilterFlag,
  type ReviewMode,
  type ReviewViewMode,
  type ZoomMode,
} from "@/features/photography/types";

function normalizeFilterFlag(value: string): FilterFlag {
  if (value === "pick" || value === "reject" || value === "none") return value;
  return "all";
}

export function PhotoReview({
  session,
  photos,
  onSaved,
  onBack,
  onPositionSaved,
  onReload,
}: {
  session: PhotoSession;
  photos: Photo[];
  onSaved: (photo: Photo) => void;
  onBack: () => void;
  onPositionSaved: () => void;
  onReload?: () => Promise<void>;
}) {
  const [controllerTick, render] = useReducer((n: number) => n + 1, 0);
  const suspended = useBrowser((state) => state.page === "settings");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [failure, setFailure] = useState<{
    message: string;
    retry: (() => void) | null;
    kind?: "dates";
    reload?: boolean;
  }>({ message: "", retry: null });
  const [reloading, setReloading] = useState(false);
  const reloadRef = useRef(false);
  const exitAttempt = useRef(0);
  const exitPromptTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [exitPromptVisible, setExitPromptVisible] = useState(false);
  const [exitStatus, setExitStatus] = useState<
    "saving" | "failed" | "pending" | null
  >(null);
  const positionWrites = useRef(new Set<Promise<void>>());

  const writePosition = useCallback(
    (position: PhotoPosition) => {
      const write = reviewApi.position(session.id, position);
      positionWrites.current.add(write);
      void write.then(
        () => positionWrites.current.delete(write),
        () => positionWrites.current.delete(write),
      );
      return write;
    },
    [session.id],
  );

  const callbacks = useRef({ onSaved, onPositionSaved });
  callbacks.current = { onSaved, onPositionSaved };

  const [controller] = useState(
    () =>
      new PhotoReviewController(
        sortPhotos(
          photos.filter(
            (p) =>
              !p.excluded &&
              p.files.some((f) => f.kind === "jpg" || f.kind === "raw"),
          ),
          session.position.sort ?? "name_asc",
        ),
        session.position.current,
        {
          save: (id, mark) =>
            reviewApi.mark(session.id, id, mark.rating, mark.flag),
          undo: () => reviewApi.undo(session.id),
          changed: render,
          saved: (photo) => {
            callbacks.current.onSaved(photo);
          },
          feedback: (value) => setFeedback(document.hidden ? null : value),
          error: (message, retry, reload) =>
            setFailure((previous) =>
              !message && previous.kind === "dates"
                ? previous
                : { message, retry, reload },
            ),
        },
        session.position.raw_only ?? false,
      ),
  );

  const [filter, setFilter] = useState<FilterFlag>(() =>
    normalizeFilterFlag(session.position.filter),
  );
  const [sort, setSort] = useState<PhotoSort>(
    session.position.sort ?? "name_asc",
  );
  const [captureTimes, setCaptureTimes] = useState<
    Record<string, string | null>
  >(() =>
    Object.fromEntries(
      photos
        .filter((p) => p.capture_time_loaded)
        .map((p) => [p.id, p.capture_time ?? null]),
    ),
  );
  const [dateProgress, setDateProgress] = useState<PhotoReviewProgress | null>(
    null,
  );
  const [dateAttempt, retryDates] = useReducer((n: number) => n + 1, 0);
  const [minimum, setMinimum] = useState(session.position.minimum_rating);
  const [auto, setAuto] = useState(session.position.auto_advance);
  const [mode, setMode] = useState<ReviewMode>("manual");
  const [viewMode, setViewMode] = useState<ReviewViewMode>("loupe");
  const [zoomMode, setZoomMode] = useState<ZoomMode>("fit");
  const [showExif, setShowExif] = useState(false);
  const [showFocusOverlay, setShowFocusOverlay] = useState(true);
  const [showFilmstrip, setShowFilmstrip] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const ratingDelay = useAppSettings((state) => state.ratingAdvanceDelay);
  const animationDuration = useAppSettings(
    (state) => state.reviewAnimationDuration,
  );
  const setRatingDelay = useAppSettings((state) => state.setRatingAdvanceDelay);
  const cacheDebug = useAppSettings((state) => state.debugMode);

  const rawOnly = controller.rawOnly;
  const original = zoomMode !== "fit";

  const [image, setImage] = useState<ActivePreviewImage | null>(null);
  const [previewFailure, setPreviewFailure] = useState("");
  const [previewAttempt, retryPreview] = useReducer((n: number) => n + 1, 0);
  const previewSeq = useRef(0);

  const containerRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef<PhotoPosition | null>(null);

  const photo = controller.photo;
  const currentId = controller.current;
  const controllerPhotos = controller.photos;

  const hasFocusCandidate = Boolean(
    photo?.files.some((file) => file.kind === "raw"),
  );
  const { data: focus } = useQuery({
    queryKey: queryKeys.reviewFocus(photo?.id ?? ""),
    queryFn: () => reviewApi.focus(photo!.id),
    enabled: Boolean(
      photo && hasFocusCandidate && (showFocusOverlay || original || showExif),
    ),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const { data: volumes = [] } = useQuery({
    queryKey: queryKeys.volumes(),
    queryFn: api.volumes,
  });
  const { data: catalog } = useQuery({
    queryKey: queryKeys.reviewCatalog(),
    queryFn: reviewApi.catalog,
    refetchOnWindowFocus: false,
  });

  const reviewRoot =
    session.directory ??
    catalog?.archives.find((archive) => archive.id === session.archive_id)?.jpg;
  const volume = volumes.find((item) => item.id === reviewRoot?.volume_id);
  const folderName = reviewRoot?.logical_path.split("/").filter(Boolean).at(-1);
  const locationName =
    [volume?.name, folderName].filter(Boolean).join(" / ") || session.name;
  const filename = photo ? photoFileName(photo, rawOnly) : undefined;

  // Memoized O(N log N) sort — only recomputes when photo array, captureTimes, or sort changes!
  const ordered = useMemo(() => {
    void controllerTick;
    return sortPhotos(
      controllerPhotos.map((p) =>
        Object.hasOwn(captureTimes, p.id)
          ? { ...p, capture_time: captureTimes[p.id] }
          : p,
      ),
      sort,
    );
  }, [controllerPhotos, captureTimes, sort, controllerTick]);

  const rawScoped = useMemo(
    () => (rawOnly ? ordered.filter(hasRaw) : ordered),
    [ordered, rawOnly],
  );

  const counts = useMemo(() => computeReviewCounts(rawScoped), [rawScoped]);
  const hasAnyRaw = useMemo(
    () => controllerPhotos.some(hasRaw),
    [controllerPhotos],
  );

  const activeFilter: FilterFlag =
    mode === "rating" ? "pick" : mode === "flags" ? "all" : filter;
  const activeMinimum = mode === "manual" ? minimum : 0;

  const visible = useMemo(
    () =>
      rawScoped.filter(
        (p) =>
          matchesPhoto(p, activeFilter, activeMinimum) || p.id === currentId,
      ),
    [rawScoped, activeFilter, activeMinimum, currentId],
  );

  const ids = useMemo(() => visible.map((p) => p.id), [visible]);
  const index = currentId ? ids.indexOf(currentId) : -1;

  const previewWindowIds = useMemo(
    () =>
      index < 0
        ? []
        : ids.slice(
            Math.max(0, index - previewBehind),
            index + previewAhead + 1,
          ),
    [ids, index],
  );
  const previewWindowKey = previewWindowIds.join("\n");

  const changeMode = useCallback(
    (nextMode: ReviewMode) => {
      setMode(nextMode);
      const nextFilter: FilterFlag =
        nextMode === "rating" ? "pick" : nextMode === "flags" ? "all" : filter;
      const nextMinimum = nextMode === "manual" ? minimum : 0;
      const eligible = rawScoped.filter((p) =>
        matchesPhoto(p, nextFilter, nextMinimum),
      );
      controller.select(
        eligible.find((p) => p.id === controller.current)?.id ??
          eligible[0]?.id ??
          null,
      );
    },
    [controller, filter, minimum, rawScoped],
  );

  const changeFilter = useCallback(
    (nextFilter: FilterFlag, nextMinimum: number) => {
      setFilter(nextFilter);
      setMinimum(nextMinimum);
      controller.select(
        rawScoped.find((p) => matchesPhoto(p, nextFilter, nextMinimum))?.id ??
          null,
      );
    },
    [controller, rawScoped],
  );

  const step = useCallback(
    (delta: number) => controller.step(delta, ids),
    [controller, ids],
  );

  const markRating = useCallback(
    (rating: number, advance = auto) => {
      const current = controller.photo;
      if (!current || mode === "flags") return;
      controller.mark(
        { rating, flag: current.flag },
        mode === "rating" ? rating > 0 : advance,
        () => actionsRef.current.step(1),
        mode === "rating"
          ? { delayMs: ratingDelay, background: true }
          : { delayMs: animationDuration, immediateFeedback: true },
      );
    },
    [animationDuration, auto, controller, mode, ratingDelay],
  );

  const markFlag = useCallback(
    (flag: Photo["flag"], advance = auto) => {
      const current = controller.photo;
      if (!current) return;
      const desired = mode === "manual" && current.flag === flag ? "none" : flag;
      const nextId =
        ids[index + 1] ??
        (desired === "pick" ? current.id : (ids[index - 1] ?? null));
      controller.mark(
        { rating: current.rating, flag: desired },
        mode !== "manual" ? desired !== "none" : advance,
        () =>
          mode === "rating"
            ? controller.select(nextId)
            : actionsRef.current.step(1),
        mode !== "manual"
          ? {
              delayMs: animationDuration,
              background: true,
              repeatFlagFeedback: true,
            }
          : { delayMs: animationDuration, immediateFeedback: true },
      );
    },
    [animationDuration, auto, controller, ids, index, mode],
  );

  const undo = useCallback(() => {
    setMode("manual");
    setFilter("all");
    setMinimum(0);
    controller.setRawOnly(false);
    controller.undo();
  }, [controller]);

  const cycleZoom = useCallback((level?: "fit" | "100" | "200" | "cycle") => {
    if (level && level !== "cycle") {
      setZoomMode(level);
      return;
    }
    setZoomMode((current) =>
      current === "fit" ? "100" : current === "100" ? "200" : "fit",
    );
  }, []);

  const back = useCallback(async () => {
    if (reloadRef.current) return;
    const attempt = ++exitAttempt.current;
    controller.cancelAdvance();
    clearTimeout(exitPromptTimer.current);
    setExitPromptVisible(false);
    exitPromptTimer.current = setTimeout(() => {
      if (attempt === exitAttempt.current) setExitPromptVisible(true);
    }, 1000);
    setExitStatus("saving");
    try {
      const status = await preparePhotoReviewExit(controller, async () => {
        await Promise.allSettled([...positionWrites.current]);
        if (attempt !== exitAttempt.current) return;
        if (positionRef.current) {
          await writePosition(positionRef.current);
          callbacks.current.onPositionSaved();
        }
      });
      if (attempt !== exitAttempt.current) return;
      if (status === "saved") {
        clearTimeout(exitPromptTimer.current);
        onBack();
      } else {
        setExitStatus(status);
      }
    } catch (error) {
      if (attempt === exitAttempt.current) {
        setExitStatus("failed");
        setFailure({
          message: getIpcErrorMessage(error),
          retry: null,
          reload: isReviewConflict(error),
        });
      }
    }
  }, [controller, onBack, writePosition]);

  const actionsRef = useRef({
    step,
    auto,
    markRating,
    markFlag,
    undo,
    cycleZoom,
    viewMode,
    zoomMode,
    back,
  });
  actionsRef.current = {
    step,
    auto,
    markRating,
    markFlag,
    undo,
    cycleZoom,
    viewMode,
    zoomMode,
    back,
  };

  const cancelExit = () => {
    exitAttempt.current += 1;
    clearTimeout(exitPromptTimer.current);
    setExitStatus(null);
  };

  const leave = () => {
    exitAttempt.current += 1;
    clearTimeout(exitPromptTimer.current);
    controller.dispose();
    onBack();
  };

  const reload = async () => {
    if (!onReload || reloadRef.current) return;
    reloadRef.current = true;
    setReloading(true);
    controller.dispose();
    try {
      await controller.settle();
      await Promise.allSettled([...positionWrites.current]);
      await onReload();
    } catch (error) {
      setFailure({
        message: getIpcErrorMessage(error),
        retry: null,
        reload: true,
      });
    } finally {
      controller.activate();
      reloadRef.current = false;
      setReloading(false);
    }
  };

  useEffect(() => {
    controller.activate();
    return () => {
      exitAttempt.current += 1;
      clearTimeout(exitPromptTimer.current);
      controller.dispose();
    };
  }, [controller]);

  useEffect(() => {
    const cancel = () => controller.cancelAdvance();
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [controller]);

  useEffect(() => {
    const changed = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  // Unified darkroom keyboard navigation & culling shortcuts.
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (reloadRef.current || suspended) return;
      if (
        (event.target instanceof Element &&
          event.target.closest(
            "input,textarea,select,[contenteditable=true],[role=textbox],dialog,[role=dialog]",
          )) ||
        document.querySelector("dialog[open],[role=dialog]")
      ) {
        return;
      }

      if (
        event.key.toLowerCase() === "t" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.repeat
      ) {
        event.preventDefault();
        controller.cancelAdvance();
        setShowFilmstrip((value) => !value);
        stageRef.current?.focus({ preventScroll: true });
        return;
      }

      if (
        event.key === "Enter" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        actionsRef.current.viewMode === "grid" &&
        controller.photo
      ) {
        event.preventDefault();
        setViewMode("loupe");
        return;
      }

      if (
        (event.code === "Space" || event.key === " ") &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        event.preventDefault();
      }

      const action = photoKeyAction(event, actionsRef.current.auto);
      if (!action) return;
      event.preventDefault();

      if (action.type !== "flag") controller.cancelAdvance();
      const current = controller.photo;

      switch (action.type) {
        case "step":
          actionsRef.current.step(action.delta);
          break;
        case "zoom":
          if (current) {
            if (actionsRef.current.viewMode === "grid") {
              setViewMode("loupe");
            } else {
              actionsRef.current.cycleZoom(action.level);
            }
            stageRef.current?.focus({ preventScroll: true });
          }
          break;
        case "view":
          setViewMode(action.mode);
          if (action.mode === "grid") setZoomMode("fit");
          break;
        case "toggleExif":
          setShowExif((value) => !value);
          break;
        case "toggleFocus":
          setShowFocusOverlay((value) => !value);
          break;
        case "toggleHelp":
          setShowHelp((value) => !value);
          break;
        case "undo":
          actionsRef.current.undo();
          break;
        case "escape":
          if (actionsRef.current.zoomMode !== "fit") {
            setZoomMode("fit");
          } else if (actionsRef.current.viewMode === "grid") {
            setViewMode("loupe");
          } else if (document.fullscreenElement) {
            void document.exitFullscreen();
          } else {
            void actionsRef.current.back();
          }
          break;
        case "rating":
          if (current) {
            actionsRef.current.markRating(
              action.relative ? current.rating + action.value : action.value,
              action.advance,
            );
          }
          break;
        case "flag":
          if (current) {
            actionsRef.current.markFlag(action.value, action.advance);
          }
          break;
      }
    };

    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [controller, suspended]);

  // Persist reading position with 500ms debounce.
  useEffect(() => {
    positionRef.current = {
      current: currentId,
      sort,
      filter,
      minimum_rating: minimum,
      auto_advance: auto,
      raw_only: rawOnly,
    };
    const timer = setTimeout(() => {
      if (positionRef.current && !reloadRef.current) {
        void writePosition(positionRef.current)
          .then(() => {
            if (!reloadRef.current) callbacks.current.onPositionSaved();
          })
          .catch((error) => {
            if (!reloadRef.current) {
              setFailure((previous) =>
                controller.hasFailedWrites
                  ? previous
                  : {
                      message: getIpcErrorMessage(error),
                      retry: null,
                      reload: isReviewConflict(error),
                    },
              );
            }
          });
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [currentId, filter, sort, minimum, auto, rawOnly, writePosition, controller]);

  // Keep LRU prefetch window updated without wiping cached neighbors.
  useEffect(() => {
    if (suspended) {
      photoPreviews.clearWindow();
      return;
    }
    photoPreviews.setWindow(
      previewWindowKey ? previewWindowKey.split("\n") : [],
      photo?.id ?? null,
      rawOnly,
    );
  }, [previewWindowKey, photo?.id, rawOnly, suspended]);

  useEffect(() => () => photoPreviews.clearWindow(), []);

  // Load EXIF capture times lazily only when sorting by capture date.
  const needsDates =
    sort.startsWith("capture") &&
    controllerPhotos.some((p) => !Object.hasOwn(captureTimes, p.id));

  useEffect(() => {
    if (!needsDates) {
      setDateProgress(null);
      return;
    }
    let live = true;
    const requestId = crypto.randomUUID();
    setDateProgress({
      stage: "connecting",
      found: 0,
      completed: 0,
      total: null,
      path: "",
    });
    void reviewApi
      .captureTimes(requestId, session.id, (progress) => {
        if (live) setDateProgress(progress);
        else void reviewApi.cancelScan(requestId).catch(() => {});
      })
      .then((times) => {
        if (!live) return;
        setCaptureTimes((previous) => ({
          ...previous,
          ...Object.fromEntries(times.map((p) => [p.id, p.capture_time])),
        }));
        setDateProgress(null);
        setFailure((previous) =>
          previous.kind === "dates" ? { message: "", retry: null } : previous,
        );
      })
      .catch((error) => {
        if (live) {
          setDateProgress(null);
          setFailure({
            message: `读取拍摄日期失败：${getIpcErrorMessage(error)}`,
            retry: retryDates,
            kind: "dates",
            reload: isReviewConflict(error),
          });
        }
      });
    return () => {
      live = false;
      void reviewApi.cancelScan(requestId).catch(() => {});
    };
  }, [needsDates, session.id, dateAttempt]);

  // Generation-tracked main preview loading — stale completions never flicker!
  useEffect(() => {
    const seq = ++previewSeq.current;
    setPreviewFailure("");
    if (!photo) return;
    void photoPreview(photo.id, original, false, rawOnly)
      .then((preview) => {
        if (seq !== previewSeq.current) return;
        const url =
          photoPreviews.peekUrl(photo.id, original, false, rawOnly) ??
          previewDataUrl(preview);
        setImage({ id: photo.id, preview, url, original, rawOnly });
      })
      .catch((error) => {
        if (seq === previewSeq.current) {
          setPreviewFailure(getIpcErrorMessage(error));
        }
      });
  }, [photo?.id, original, rawOnly, previewAttempt]);

  const cachedExact = photo
    ? photoPreviews.peek(photo.id, original, false, rawOnly)
    : undefined;
  const cachedFallback =
    !cachedExact && original && photo
      ? photoPreviews.peek(photo.id, false, false, rawOnly)
      : undefined;
  const readyPreview = cachedExact ?? cachedFallback;
  const readyUrl = photo
    ? (photoPreviews.peekUrl(
        photo.id,
        Boolean(cachedExact && original),
        false,
        rawOnly,
      ) ?? (readyPreview ? previewDataUrl(readyPreview) : null))
    : null;

  const shownImage: ActivePreviewImage | null =
    image?.id === photo?.id &&
    image?.rawOnly === rawOnly &&
    (original || !image.original)
      ? image
      : readyPreview && readyUrl && photo
        ? {
            id: photo.id,
            preview: readyPreview,
            url: readyUrl,
            original: original && Boolean(cachedExact),
            rawOnly,
          }
        : null;

  const isMacDesktop =
    isDesktopAvailable() &&
    typeof navigator !== "undefined" &&
    navigator.platform.toLowerCase().includes("mac");

  const saveStatusError = Boolean(
    controller.hasFailedWrites ||
      (failure.message && failure.kind !== "dates"),
  );
  const saveStatusText = saveStatusError
    ? "保存失败"
    : controller.slowSave
      ? `等待存储响应 · ${controller.pending} 项待保存`
      : controller.pending > 0
        ? "保存中…"
        : session.directory
          ? "已保存到目录 .filo"
          : "本机已保存";

  const handleToggleFullscreen = () => {
    const request = document.fullscreenElement
      ? document.exitFullscreen()
      : containerRef.current?.requestFullscreen();
    void request?.catch((error) =>
      setFailure({ message: getIpcErrorMessage(error), retry: null }),
    );
  };

  const handleOpenSettings = async () => {
    controller.cancelAdvance();
    setFeedback(null);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      useBrowser.getState().openReviewSettings();
    } catch (error) {
      setFailure({ message: getIpcErrorMessage(error), retry: null });
    }
  };

  return (
    <section
      ref={containerRef}
      data-photo-review="true"
      aria-label="暗房审图工作台"
      onPointerDownCapture={() => controller.cancelAdvance()}
      className="fixed inset-0 z-30 flex flex-col overflow-hidden bg-[var(--studio-canvas)] text-[var(--studio-text)]"
    >
      {windowsDesktop ? (
        <WindowTitlebar>
          <span
            className="truncate text-[12px] text-[var(--studio-text)]"
            data-tauri-drag-region
          >
            {[locationName, filename].filter(Boolean).join(" / ")}
          </span>
        </WindowTitlebar>
      ) : null}

      <ReviewTopBar
        session={session}
        locationName={locationName}
        filename={filename}
        currentIndex={index}
        visibleCount={visible.length}
        counts={counts}
        mode={mode}
        filter={filter}
        minimumRating={minimum}
        sort={sort}
        viewMode={viewMode}
        showExif={showExif}
        showFocusOverlay={showFocusOverlay}
        showFilmstrip={showFilmstrip}
        fullscreen={fullscreen}
        isMacDesktop={isMacDesktop && !windowsDesktop}
        exportDisabled={
          reloading || controller.pending > 0 || Boolean(failure.message)
        }
        settingsDisabled={reloading || Boolean(exitStatus)}
        onBack={() => void back()}
        onChangeFilter={changeFilter}
        onChangeSort={(nextSort) => {
          controller.cancelAdvance();
          setSort(nextSort);
        }}
        onChangeViewMode={(nextView) => {
          setViewMode(nextView);
          if (nextView === "grid") setZoomMode("fit");
        }}
        onToggleExif={() => setShowExif((value) => !value)}
        onToggleFocusOverlay={() => setShowFocusOverlay((value) => !value)}
        onToggleFilmstrip={() => setShowFilmstrip((value) => !value)}
        onToggleFullscreen={handleToggleFullscreen}
        onOpenHelp={() => setShowHelp(true)}
        onOpenSettings={() => void handleOpenSettings()}
        beforeExport={async () => {
          await controller.settle();
          if (positionRef.current) await writePosition(positionRef.current);
        }}
      />

      {/* Optional inline status banners (date loading / write failure) */}
      {dateProgress ? (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--studio-border)] bg-[#141923] px-4 py-1.5 text-[12px] text-[#9ecbff]"
        >
          <span className="inline-flex items-center gap-2 tabular-nums">
            <LoaderCircle size={13} className="animate-spin" />
            正在读取拍摄日期
            {dateProgress.total != null
              ? ` · ${dateProgress.completed} / ${dateProgress.total}`
              : "…"}
          </span>
          <button
            type="button"
            onClick={() => setSort("name_asc")}
            className="cursor-pointer rounded bg-white/10 px-2 py-0.5 text-[11px] text-white hover:bg-white/20"
          >
            取消读取
          </button>
        </div>
      ) : null}

      {failure.message ? (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--studio-reject)]/35 bg-[#231416] px-4 py-1.5 text-[12px] text-[#ffb3ae]"
        >
          <span className="truncate">{failure.message}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            {failure.reload && onReload ? (
              <button
                type="button"
                disabled={reloading}
                onClick={() => void reload()}
                className="cursor-pointer rounded bg-white/12 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-white/20 disabled:opacity-45"
              >
                {reloading ? "正在重新载入…" : "重新载入目录"}
              </button>
            ) : failure.retry ? (
              <button
                type="button"
                onClick={failure.retry}
                className="cursor-pointer rounded bg-white/12 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-white/20"
              >
                重试
              </button>
            ) : null}
            <button
              type="button"
              aria-label="关闭错误提示"
              onClick={() => setFailure({ message: "", retry: null })}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded hover:bg-white/10"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Content: Loupe Stage or Contact-Sheet Grid */}
      {viewMode === "loupe" ? (
        <ReviewStage
          stageRef={stageRef}
          photo={photo}
          shownImage={shownImage}
          focus={focus}
          rawOnly={rawOnly}
          mode={mode}
          hasAnyRaw={hasAnyRaw}
          zoomMode={zoomMode}
          showExif={showExif}
          showFocusOverlay={showFocusOverlay}
          previewFailure={previewFailure}
          feedback={feedback?.photoId === photo?.id ? feedback : null}
          canStepPrev={index > 0}
          canStepNext={index >= 0 && index < visible.length - 1}
          onChangeZoomMode={setZoomMode}
          onRetryPreview={retryPreview}
          onStep={step}
        />
      ) : (
        <ReviewGrid
          photos={visible}
          currentId={photo?.id ?? null}
          rawOnly={rawOnly}
          cacheDebug={cacheDebug}
          onSelect={(id) => controller.select(id)}
          onOpenLoupe={(id) => {
            controller.select(id);
            setViewMode("loupe");
          }}
        />
      )}

      {/* Slim Darkroom Culling Control Bar */}
      <ReviewControlBar
        photo={photo}
        mode={mode}
        viewMode={viewMode}
        autoAdvance={auto}
        rawOnly={rawOnly}
        ratingDelay={ratingDelay}
        zoomMode={zoomMode}
        canStepPrev={index > 0}
        canStepNext={index >= 0 && index < visible.length - 1}
        saveStatusText={saveStatusText}
        saveStatusError={saveStatusError}
        savePending={controller.pending > 0}
        onStep={step}
        onMarkRating={(rating) => markRating(rating)}
        onMarkFlag={(flag) => markFlag(flag)}
        onUndo={undo}
        onChangeZoomMode={(next) => {
          if (viewMode === "grid" && next !== "fit") setViewMode("loupe");
          setZoomMode(next);
        }}
        onChangeAutoAdvance={setAuto}
        onChangeRawOnly={(value) => {
          const current = controller.current;
          const eligible = ordered.filter(
            (p) =>
              (!value || hasRaw(p)) &&
              matchesPhoto(p, activeFilter, activeMinimum),
          );
          controller.setRawOnly(value);
          controller.select(
            eligible.find((p) => p.id === current)?.id ??
              eligible[0]?.id ??
              null,
          );
        }}
        onChangeMode={changeMode}
        onChangeRatingDelay={(delay) => {
          controller.cancelAdvance();
          setRatingDelay(delay);
        }}
      />

      {/* Virtualized Bottom Horizontal Filmstrip */}
      {showFilmstrip && viewMode === "loupe" ? (
        <ReviewFilmstrip
          photos={visible}
          currentId={photo?.id ?? null}
          rawOnly={rawOnly}
          cacheDebug={cacheDebug}
          onSelect={(id) => controller.select(id)}
        />
      ) : null}

      {/* Dark-Room Modals */}
      <ReviewHelpDialog open={showHelp} onClose={() => setShowHelp(false)} />
      <ReviewExitDialog
        status={exitPromptVisible ? exitStatus : null}
        onCancel={cancelExit}
        onLeave={leave}
      />
    </section>
  );
}
