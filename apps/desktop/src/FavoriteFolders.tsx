import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Folder, X } from "lucide-react";
import { cn } from "@/ui";
import {
  sameFolder,
  useFolderFavorites,
  type FolderFavorite,
} from "./folderFavorites";
import { useBrowser } from "./store";
import type { Volume } from "./types";

export function FavoriteFolders({
  volumes,
  navigate,
}: {
  volumes: Volume[];
  navigate: (volumeId: string, path: string) => void;
}) {
  const favorites = useFolderFavorites((s) => s.favorites);
  const remove = useFolderFavorites((s) => s.remove);
  const move = useFolderFavorites((s) => s.move);

  const page = useBrowser((s) => s.page);
  const current = useBrowser((s) => s.history[s.index]);

  const list = useRef<HTMLElement>(null);
  const gesture = useRef<{
    folder: FolderFavorite;
    pointerId: number;
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState<FolderFavorite | null>(null);
  const [insertion, setInsertion] = useState<number | null>(null);

  const cancelDrag = () => {
    gesture.current = null;
    setDragging(null);
    setInsertion(null);
  };

  useEffect(() => {
    if (!dragging) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelDrag();
      }
    };
    window.addEventListener("keydown", cancel);
    window.addEventListener("blur", cancelDrag);
    return () => {
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("blur", cancelDrag);
    };
  }, [dragging]);

  function insertionAt(x: number, y: number) {
    const element = list.current;
    if (!element) return null;
    const bounds = element.getBoundingClientRect();
    if (
      x < bounds.left ||
      x > bounds.right ||
      y < bounds.top - 8 ||
      y > bounds.bottom + 8
    ) {
      return null;
    }
    const rows = Array.from(
      element.querySelectorAll<HTMLElement>("[data-favorite-row]"),
    );
    const index = rows.findIndex((row) => {
      const rect = row.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    return index < 0 ? rows.length : index;
  }

  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (
      !drag.active &&
      Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6
    ) {
      return;
    }
    drag.active = true;
    suppressClick.current = true;
    setDragging(drag.folder);
    const bounds = list.current?.getBoundingClientRect();
    if (
      bounds &&
      event.clientX >= bounds.left &&
      event.clientX <= bounds.right
    ) {
      if (event.clientY < bounds.top + 18) list.current?.scrollBy(0, -12);
      else if (event.clientY > bounds.bottom - 18)
        list.current?.scrollBy(0, 12);
    }
    setInsertion(insertionAt(event.clientX, event.clientY));
  }

  return (
    <nav
      ref={list}
      aria-label="收藏目录"
      className={cn(
        "flex flex-col gap-0.5",
        dragging && "cursor-grabbing select-none",
      )}
    >
      {favorites.length === 0 ? (
        <p className="m-0 px-2 py-1 text-[11px] text-muted select-none">
          右键目录可固定到这里
        </p>
      ) : null}
      {favorites.map((folder, index) => {
        const target = volumes.find((item) => item.id === folder.volumeId);
        const active =
          page === "browser" && Boolean(current && sameFolder(current, folder));
        const isSource = Boolean(dragging && sameFolder(dragging, folder));
        const showBefore = insertion === index;
        const showAfter =
          insertion === favorites.length && index === favorites.length - 1;

        return (
          <div
            key={`${folder.volumeId}:${folder.path}`}
            data-favorite-row="true"
            className={cn(
              "group relative flex items-center rounded-[var(--radius-sm)] transition-opacity",
              isSource && "opacity-45",
            )}
          >
            {showBefore ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1 -top-px z-10 h-[2px] rounded-full bg-accent"
              />
            ) : null}
            <button
              type="button"
              title={`${target?.name ?? "存储空间不可用"} / ${folder.path || folder.name}\n拖拽排序，或按 Alt + ↑ / ↓`}
              aria-current={active ? "page" : undefined}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              disabled={!target}
              onClick={(event) => {
                if (suppressClick.current) {
                  event.preventDefault();
                  suppressClick.current = false;
                  return;
                }
                if (target) navigate(folder.volumeId, folder.path);
              }}
              onPointerDown={(event) => {
                if (event.button !== 0 || !event.isPrimary) return;
                suppressClick.current = false;
                gesture.current = {
                  folder,
                  pointerId: event.pointerId,
                  x: event.clientX,
                  y: event.clientY,
                  active: false,
                };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={pointerMove}
              onPointerUp={(event) => {
                const drag = gesture.current;
                if (!drag || drag.pointerId !== event.pointerId) return;
                if (drag.active) {
                  const targetIndex = insertionAt(event.clientX, event.clientY);
                  if (targetIndex !== null) {
                    move(drag.folder, favorites[targetIndex] ?? null);
                  }
                }
                cancelDrag();
              }}
              onPointerCancel={cancelDrag}
              onLostPointerCapture={cancelDrag}
              onKeyDown={(event) => {
                if (
                  !event.altKey ||
                  !["ArrowUp", "ArrowDown"].includes(event.key)
                ) {
                  return;
                }
                event.preventDefault();
                if (event.key === "ArrowUp" && index > 0) {
                  move(folder, favorites[index - 1]);
                }
                if (event.key === "ArrowDown" && index < favorites.length - 1) {
                  move(folder, favorites[index + 2] ?? null);
                }
              }}
              className={cn(
                "flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border-0 pr-6 pl-2 text-left text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]",
                active
                  ? "bg-accent-soft font-medium text-accent-text"
                  : "bg-transparent text-secondary hover:bg-hover hover:text-primary",
                !target && "cursor-not-allowed opacity-45",
              )}
            >
              <Folder
                size={15}
                strokeWidth={1.75}
                className={cn(
                  "shrink-0",
                  active ? "text-accent-text" : "text-muted",
                )}
              />
              <span className="min-w-0 flex-1 truncate">{folder.name}</span>
            </button>
            <button
              type="button"
              title="取消收藏"
              aria-label={`取消收藏 ${folder.name}`}
              onClick={(event) => {
                event.stopPropagation();
                remove(folder);
              }}
              className="absolute right-1 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] border-0 bg-transparent text-muted opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-active hover:text-primary focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
            >
              <X size={12} strokeWidth={2} />
            </button>
            {showAfter ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1 -bottom-px z-10 h-[2px] rounded-full bg-accent"
              />
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
