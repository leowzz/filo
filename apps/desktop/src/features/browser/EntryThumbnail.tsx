import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { browsingApi } from "@/browsingApi";
import { EntryIcon } from "@/components";
import { queryKeys } from "@/lib/queryKeys";
import { enqueueThumbnail, type ThumbnailPriority } from "@/lib/thumbnailPool";
import type { Entry } from "@/types";
import { cn } from "@/ui";

const THUMBNAIL_EXT_RE = /\.(png|jpe?g|gif|webp|svg|nef)$/i;

export function isThumbnailEntry(entry: Entry): boolean {
  return entry.kind === "file" && THUMBNAIL_EXT_RE.test(entry.name);
}

export interface EntryThumbnailProps {
  entry: Entry;
  remote?: boolean;
  size?: "sm" | "md" | "lg";
  priority?: ThumbnailPriority;
  className?: string;
}

export function EntryThumbnail({
  entry,
  remote = false,
  size = "sm",
  priority = "normal",
  className,
}: EntryThumbnailProps) {
  const image = isThumbnailEntry(entry);
  const frameRef = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(size === "lg");

  useEffect(() => {
    if (!image) return;
    if (size === "lg") {
      setVisible(true);
      return;
    }
    const node = frameRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (records) => {
        const hit = records[0];
        if (hit) setVisible(hit.isIntersecting);
      },
      { rootMargin: "160px", threshold: 0.01 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [image, size]);

  const stamp = `${entry.modified_at ?? ""}|${entry.etag ?? ""}|${entry.size ?? ""}`;
  const poolKey = `${entry.locator.volume_id}:${entry.locator.logical_path}:${entry.locator.version_id ?? ""}:${stamp}`;

  const query = useQuery({
    queryKey: queryKeys.thumbnail(
      entry.locator.volume_id,
      entry.locator.logical_path,
      entry.locator.version_id,
      stamp,
    ),
    queryFn: ({ signal }) =>
      enqueueThumbnail(
        () => browsingApi.preview(entry.locator, true),
        {
          remote,
          priority: size === "lg" ? "high" : priority,
          signal,
          key: poolKey,
        },
      ),
    enabled: image && visible,
    retry: false,
    staleTime: 60_000,
    gcTime: 120_000,
    refetchOnWindowFocus: false,
  });

  if (!image) {
    if (size === "lg") {
      return (
        <span
          className={cn(
            "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-subtle bg-surface",
            className,
          )}
        >
          <EntryIcon entry={entry} size={22} />
        </span>
      );
    }
    return (
      <span
        className={cn(
          "inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center",
          className,
        )}
      >
        <EntryIcon entry={entry} size={16} />
      </span>
    );
  }

  const previewData = query.data;
  const src =
    previewData && previewData.kind === "image"
      ? `data:${previewData.mime};base64,${previewData.content}`
      : null;

  if (size === "lg") {
    return (
      <span
        ref={frameRef}
        className={cn(
          "relative flex h-[144px] w-full items-center justify-center overflow-hidden rounded-[var(--radius-md)] border border-subtle bg-subtle/70",
          className,
        )}
      >
        {src ? (
          <img
            src={src}
            alt={entry.name}
            loading="lazy"
            className="h-full w-full object-contain transition-opacity duration-[var(--duration-normal)]"
          />
        ) : (
          <span className="flex flex-col items-center gap-1.5 text-muted">
            <EntryIcon entry={entry} size={28} />
            {query.isFetching && (
              <span className="text-[11px] text-muted">加载缩略图…</span>
            )}
          </span>
        )}
      </span>
    );
  }

  const boxClass = size === "md" ? "h-7 w-7" : "h-[22px] w-[22px]";

  return (
    <span
      ref={frameRef}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-xs)] border border-subtle bg-subtle/70",
        boxClass,
        className,
      )}
    >
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        <EntryIcon entry={entry} size={size === "md" ? 16 : 14} />
      )}
    </span>
  );
}
