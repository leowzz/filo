import { memo, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ImageOff } from "lucide-react";
import { getIpcErrorMessage } from "@/lib/ipc";
import type { Photo } from "@/photoApi";
import {
  photoPreview,
  photoPreviewKey,
  photoPreviews,
} from "@/photoPreviewCache";
import { cn } from "@/ui";

function isUnsupportedError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "unsupported"
  );
}

/**
 * Key-scoped thumbnail renderer: subscribes ONLY to its own `(id, false, true, rawOnly)`
 * thumbnail slot, avoiding filmstrip re-render storms when main previews change.
 */
export const PhotoThumbnail = memo(function PhotoThumbnail({
  photo,
  rawOnly,
  className,
}: {
  photo: Photo;
  rawOnly: boolean;
  className?: string;
}) {
  const thumbKey = photoPreviewKey(photo.id, false, true, rawOnly);
  const subscribe = useCallback(
    (listener: () => void) => photoPreviews.subscribeKey(thumbKey, listener),
    [thumbKey],
  );
  const getSnapshot = useCallback(
    () => photoPreviews.peekUrl(photo.id, false, true, rawOnly),
    [photo.id, rawOnly],
  );
  const cachedUrl = useSyncExternalStore(subscribe, getSnapshot);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    if (cachedUrl) {
      setFailure("");
      return;
    }
    let live = true;
    setFailure("");
    void photoPreview(photo.id, false, true, rawOnly).catch((err) => {
      if (live && !isUnsupportedError(err)) {
        setFailure(getIpcErrorMessage(err));
      }
    });
    return () => {
      live = false;
    };
  }, [photo.id, rawOnly, cachedUrl]);

  if (cachedUrl) {
    return (
      <img
        src={cachedUrl}
        alt=""
        draggable={false}
        decoding="async"
        className={cn(
          "h-full w-full object-cover select-none transition-opacity duration-150",
          className,
        )}
      />
    );
  }

  return (
    <span
      title={failure || undefined}
      className={cn(
        "flex h-full w-full flex-col items-center justify-center gap-1 bg-[var(--studio-elevated)] text-[10px] text-[var(--studio-text-muted)] select-none",
        className,
      )}
    >
      {failure ? (
        <>
          <ImageOff size={14} strokeWidth={1.6} aria-hidden="true" />
          <span>失败</span>
        </>
      ) : (
        <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-white/10" />
      )}
    </span>
  );
});

export const CacheDebugBadge = memo(function CacheDebugBadge({
  id,
  rawOnly,
}: {
  id: string;
  rawOnly: boolean;
}) {
  const state = useSyncExternalStore(photoPreviews.subscribe, () =>
    photoPreviews.state(id, rawOnly),
  );
  const label = { ready: "已缓存", pending: "加载中", empty: "未缓存" }[state];
  return (
    <span
      data-cache-state={state}
      className={cn(
        "pointer-events-none absolute inset-x-1 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-center text-[10px] font-medium backdrop-blur-sm",
        state === "ready" && "bg-[#3fb96f]/85 text-black",
        state === "pending" && "bg-[#f2b84b]/85 text-black",
        state === "empty" && "bg-black/75 text-white/70",
      )}
    >
      {label}
    </span>
  );
});
