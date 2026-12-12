import { Search, X } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";
import { Kbd } from "./Kbd";

export interface CommandItem {
  id: string;
  label: string;
  group?: string;
  hint?: string;
  keywords?: string[];
  icon?: ReactNode;
  shortcut?: string | string[];
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
  placeholder?: string;
  emptyText?: string;
  footerHint?: ReactNode;
  className?: string;
}

interface ScoredItem {
  item: CommandItem;
  score: number;
  originalIndex: number;
}

function fuzzyScore(text: string, query: string): number {
  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();

  if (haystack === needle) return 120;
  if (haystack.startsWith(needle)) return 100;

  const index = haystack.indexOf(needle);
  if (index !== -1) {
    const wordBoundary =
      index === 0 || /[\s/._-]/.test(haystack[index - 1] ?? "");
    return wordBoundary ? 86 - index * 0.1 : 72 - index * 0.1;
  }

  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let hi = 0; hi < haystack.length && qi < needle.length; hi++) {
    if (haystack[hi] === needle[qi]) {
      qi++;
      streak++;
      score += 4 + streak * 2;
    } else {
      streak = 0;
    }
  }

  if (qi < needle.length) return -1;
  return Math.max(1, score - (haystack.length - needle.length) * 0.15);
}

function scoreCommandItem(item: CommandItem, query: string): number {
  const trimmed = query.trim();
  if (!trimmed) return 1;

  const labelScore = fuzzyScore(item.label, trimmed);
  const groupScore = item.group ? fuzzyScore(item.group, trimmed) * 0.65 : -1;
  const hintScore = item.hint ? fuzzyScore(item.hint, trimmed) * 0.75 : -1;
  let keywordScore = -1;
  if (item.keywords) {
    for (const keyword of item.keywords) {
      const s = fuzzyScore(keyword, trimmed);
      if (s > keywordScore) keywordScore = s;
    }
  }

  return Math.max(labelScore, groupScore, hintScore, keywordScore * 0.85);
}

export function CommandPalette({
  open,
  onClose,
  items,
  placeholder = "输入命令、位置或操作...",
  emptyText = "没有匹配的命令",
  footerHint,
  className,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const { flatItems, groups } = useMemo(() => {
    const scored: ScoredItem[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const score = scoreCommandItem(item, query);
      if (score > 0) {
        scored.push({ item, score, originalIndex: i });
      }
    }

    const isSearching = query.trim().length > 0;
    if (isSearching) {
      scored.sort(
        (a, b) => b.score - a.score || a.originalIndex - b.originalIndex,
      );
    }

    const groupMap = new Map<string, CommandItem[]>();
    for (const entry of scored) {
      const key = entry.item.group ?? "";
      const bucket = groupMap.get(key);
      if (bucket) {
        bucket.push(entry.item);
      } else {
        groupMap.set(key, [entry.item]);
      }
    }

    const orderedGroups: Array<{ label: string; items: CommandItem[] }> = [];
    const flattened: CommandItem[] = [];
    for (const [label, groupItems] of groupMap.entries()) {
      orderedGroups.push({ label, items: groupItems });
      for (const item of groupItems) {
        flattened.push(item);
      }
    }

    return { flatItems: flattened, groups: orderedGroups };
  }, [items, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
      return;
    }

    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleGlobalKeyDown);
      if (previousActive && previousActive.isConnected) {
        previousActive.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    const firstEnabled = flatItems.findIndex((item) => !item.disabled);
    setActiveIndex(firstEnabled === -1 ? 0 : firstEnabled);
  }, [query, flatItems]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-command-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const moveSelection = (delta: 1 | -1) => {
    if (flatItems.length === 0) return;
    let cursor = activeIndex;
    for (let step = 0; step < flatItems.length; step++) {
      cursor = (cursor + delta + flatItems.length) % flatItems.length;
      if (!flatItems[cursor]?.disabled) {
        setActiveIndex(cursor);
        return;
      }
    }
  };

  const executeItem = (item: CommandItem | undefined) => {
    if (!item || item.disabled) return;
    onClose();
    item.onSelect();
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveSelection(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveSelection(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      executeItem(flatItems[activeIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  const indexById = new Map<string, number>();
  flatItems.forEach((item, index) => {
    indexById.set(item.id, index);
  });

  return createPortal(
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[var(--z-command)] flex items-start justify-center bg-[var(--overlay-backdrop)] px-4 pt-[13vh] backdrop-blur-[2px] animate-[filo-fade-in_110ms_var(--ease-standard)]"
    >
      <div
        role="dialog"
        data-open="true"
        data-command-palette="true"
        aria-modal="true"
        aria-label="命令面板"
        className={cn(
          "flex w-full max-w-[560px] flex-col overflow-hidden rounded-[var(--radius-lg)] bg-elevated text-primary shadow-[var(--shadow-dialog)] animate-[filo-scale-in_130ms_var(--ease-standard)]",
          className,
        )}
      >
        <div className="flex h-11 shrink-0 items-center gap-2.5 border-b border-subtle px-3.5">
          <Search
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
            className="shrink-0 text-muted"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-full min-w-0 flex-1 border-0 bg-transparent text-[13px] text-primary outline-none focus-visible:outline-none placeholder:text-muted"
          />
          {query ? (
            <button
              type="button"
              aria-label="清除搜索"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] border-0 bg-transparent text-muted transition-colors hover:bg-hover hover:text-primary"
            >
              <X size={13} strokeWidth={2} />
            </button>
          ) : null}
          <Kbd>Esc</Kbd>
        </div>

        <div
          ref={listRef}
          role="listbox"
          className="max-h-[min(54vh,380px)] overflow-y-auto p-1.5"
        >
          {flatItems.length === 0 ? (
            <div className="px-3 py-10 text-center text-[12px] text-muted">
              {emptyText}
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.label || "__default"} className="mb-1 last:mb-0">
                {group.label ? (
                  <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted select-none">
                    {group.label}
                  </div>
                ) : null}
                {group.items.map((item) => {
                  const idx = indexById.get(item.id) ?? 0;
                  const isActive = idx === activeIndex;
                  const shortcutKeys =
                    typeof item.shortcut === "string"
                      ? [item.shortcut]
                      : Array.isArray(item.shortcut)
                        ? item.shortcut
                        : undefined;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      disabled={item.disabled}
                      data-command-index={idx}
                      onMouseEnter={() => {
                        if (!item.disabled) {
                          setActiveIndex(idx);
                        }
                      }}
                      onClick={() => executeItem(item)}
                      className={cn(
                        "flex h-9 w-full cursor-pointer items-center justify-start gap-2.5 rounded-[var(--radius-sm)] border-0 px-2.5 text-left text-[13px] font-normal select-none outline-none transition-colors duration-[var(--duration-fast)]",
                        isActive
                          ? item.danger
                            ? "bg-danger-soft text-danger"
                            : "bg-accent-soft text-accent-text"
                          : item.danger
                            ? "bg-transparent text-danger hover:bg-danger-soft"
                            : "bg-transparent text-primary hover:bg-hover",
                        item.disabled && "pointer-events-none opacity-40",
                      )}
                    >
                      {item.icon ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "inline-flex h-4 w-4 shrink-0 items-center justify-center",
                            isActive
                              ? item.danger
                                ? "text-danger"
                                : "text-accent-text"
                              : item.danger
                                ? "text-danger"
                                : "text-secondary",
                          )}
                        >
                          {item.icon}
                        </span>
                      ) : null}
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {item.label}
                      </span>
                      {item.hint ? (
                        <span className="max-w-[180px] shrink-0 truncate text-[11px] text-muted">
                          {item.hint}
                        </span>
                      ) : null}
                      {shortcutKeys && shortcutKeys.length > 0 ? (
                        <Kbd keys={shortcutKeys} className="ml-1 shrink-0" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex h-8 shrink-0 items-center justify-between border-t border-subtle bg-canvas/60 px-3.5 text-[11px] text-muted select-none">
          {footerHint ?? (
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
                <span>选择</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>↵</Kbd>
                <span>执行</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>Esc</Kbd>
                <span>关闭</span>
              </span>
            </div>
          )}
          <span className="tabular-nums">{flatItems.length} 项</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
