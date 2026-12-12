import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  AlertTriangle,
  CornerDownLeft,
  FileSearch,
  LoaderCircle,
  Search,
  Square,
  X,
} from "lucide-react";
import { browsingApi, type SearchState } from "./browsingApi";
import { errorMessage } from "./api";
import type { Entry, Locator } from "./types";
import { baseName, formatCount, parentPath } from "@/lib/format";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  IconButton,
  Kbd,
  cn,
} from "@/ui";

function renderHighlightedSnippet(snippet: string, query: string) {
  const needle = query.trim();
  if (!needle) return snippet;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = snippet.split(regex);
  if (parts.length <= 1) return snippet;
  return parts.map((part, index) =>
    part.toLowerCase() === needle.toLowerCase() ? (
      <mark
        key={index}
        className="rounded-[2px] bg-accent-soft px-0.5 font-medium text-accent-text"
      >
        {part}
      </mark>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

export function ContentSearchDialog({
  parent,
  showHidden,
  onClose,
  onPreview,
}: {
  parent: Locator;
  showHidden: boolean;
  onClose: () => void;
  onPreview: (entry: Entry, siblings: Entry[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [state, setState] = useState<SearchState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const activeSearchId = useRef<string | null>(null);
  const generation = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(
    () => () => {
      generation.current += 1;
      if (activeSearchId.current) {
        void browsingApi
          .searchStatus(activeSearchId.current, true)
          .catch(() => {});
      }
    },
    [],
  );

  const hits = useMemo(() => state?.hits ?? [], [state]);
  const hitEntries = useMemo(() => hits.map((hit) => hit.entry), [hits]);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (hits.length === 0) return 0;
      return Math.min(prev, hits.length - 1);
    });
  }, [hits.length]);

  useEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const stopSearch = useCallback(() => {
    if (activeSearchId.current) {
      void browsingApi
        .searchStatus(activeSearchId.current, true)
        .catch(() => {});
    }
  }, []);

  const start = useCallback(async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const run = ++generation.current;
    setBusy(true);
    setError("");
    setState(null);
    setActiveIndex(0);
    setSubmittedQuery(trimmed);

    try {
      if (activeSearchId.current) {
        await browsingApi
          .searchStatus(activeSearchId.current, true)
          .catch(() => {});
      }
      const id = await browsingApi.search(parent, trimmed, showHidden);
      if (run !== generation.current) {
        void browsingApi.searchStatus(id, true);
        return;
      }
      activeSearchId.current = id;

      const poll = async () => {
        if (run !== generation.current) return;
        try {
          const next = await browsingApi.searchStatus(id);
          if (run !== generation.current) return;
          setState(next);
          if (next.done) {
            setBusy(false);
            activeSearchId.current = null;
          } else {
            window.setTimeout(() => void poll(), 400);
          }
        } catch (e) {
          if (run === generation.current) {
            setError(errorMessage(e));
            setBusy(false);
          }
        }
      };
      void poll();
    } catch (e) {
      if (run === generation.current) {
        setError(errorMessage(e));
        setBusy(false);
      }
    }
  }, [parent, query, showHidden]);

  const openHit = useCallback(
    (index: number) => {
      const hit = hits[index];
      if (!hit) return;
      onPreview(hit.entry, hitEntries);
    },
    [hitEntries, hits, onPreview],
  );

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || hits.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % hits.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? hits.length - 1 : prev - 1));
    } else if (
      event.key === "Enter" &&
      document.activeElement !== inputRef.current
    ) {
      event.preventDefault();
      openHit(activeIndex);
    }
  };

  const scopeLabel = parent.logical_path ? `/${parent.logical_path}` : "/";

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      initialFocusRef={inputRef}
      className="max-h-[82vh]"
    >
      <div
        onKeyDown={handleKeyDown}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {/* Raycast / T3Code-Style Top Command Search Input */}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void start();
          }}
          className="flex shrink-0 items-center gap-2 border-b border-subtle bg-elevated px-4 py-3"
        >
          {busy ? (
            <LoaderCircle
              size={16}
              strokeWidth={1.75}
              className="shrink-0 animate-spin text-accent"
            />
          ) : (
            <Search
              size={16}
              strokeWidth={1.75}
              className="shrink-0 text-muted"
            />
          )}
          <input
            ref={inputRef}
            id="content-query"
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (
                event.key === "Enter" &&
                hits.length > 0 &&
                query.trim() === submittedQuery &&
                !busy
              ) {
                event.preventDefault();
                openHit(activeIndex);
              }
            }}
            placeholder="在当前目录及子文件夹中搜索文本内容…"
            aria-label="查找文件内容"
            maxLength={1024}
            className="h-7 min-w-0 flex-1 border-0 bg-transparent font-mono text-[13px] text-primary outline-none placeholder:font-sans placeholder:text-muted"
          />

          {state && (
            <Badge
              size="sm"
              tone={hits.length > 0 ? "accent" : "neutral"}
              className="shrink-0"
            >
              {formatCount(hits.length, "个匹配")}
            </Badge>
          )}

          {busy ? (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              leadingIcon={<Square size={10} fill="currentColor" />}
              onClick={stopSearch}
            >
              停止
            </Button>
          ) : (
            <Button
              type="submit"
              size="xs"
              variant="primary"
              disabled={!query.trim()}
            >
              搜索
            </Button>
          )}

          <IconButton
            aria-label="关闭搜索窗口"
            size="xs"
            variant="ghost"
            onClick={onClose}
          >
            <X size={15} strokeWidth={1.75} />
          </IconButton>
        </form>

        {/* Scope & Live Scan Metadata Strip */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-subtle bg-canvas px-4 py-1.5 text-[11px] text-muted tabular-nums">
          <div className="flex min-w-0 items-center gap-2 truncate">
            <span className="truncate font-mono text-secondary" title={scopeLabel}>
              {scopeLabel}
            </span>
            <span>·</span>
            <span>{showHidden ? "包含隐藏文件" : "不含隐藏文件"}</span>
          </div>
          {state ? (
            <div role="status" className="flex items-center gap-1.5 text-secondary">
              <span>
                {state.done
                  ? state.cancelled
                    ? "已停止"
                    : "完成"
                  : "扫描中…"}
              </span>
              <span>·</span>
              <span>已查 {formatCount(state.scanned)}</span>
              {state.skipped > 0 && (
                <>
                  <span>·</span>
                  <span>跳过 {formatCount(state.skipped)}</span>
                </>
              )}
            </div>
          ) : (
            <span>S3 远程文件需读取内容并产生流量</span>
          )}
        </div>

        {/* Error & Limit Banners */}
        {error && (
          <div
            role="alert"
            className="flex shrink-0 items-center gap-2 border-b border-[var(--danger)]/20 bg-danger-soft px-4 py-2 text-[12px] text-danger"
          >
            <AlertTriangle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {state?.limited && (
          <div className="flex shrink-0 items-center gap-2 border-b border-[var(--warning)]/20 bg-warning-soft px-4 py-2 text-[12px] text-warning">
            <AlertTriangle size={14} className="shrink-0" />
            <span>
              已达到本次上限（1,000 个结果或 100,000 个文件/目录），请缩小目录范围后重试。
            </span>
          </div>
        )}

        {state && state.errors.length > 0 && (
          <details className="shrink-0 border-b border-subtle bg-subtle/60 px-4 py-1.5 text-[11px] text-secondary">
            <summary className="cursor-pointer font-medium text-warning select-none">
              部分内容未能搜索（{state.errors.length} 项）
            </summary>
            <div className="mt-1.5 flex max-h-24 flex-col gap-1 overflow-y-auto font-mono text-[11px] text-muted">
              {state.errors.map((err, index) => (
                <p key={index} className="m-0">
                  {err}
                </p>
              ))}
            </div>
          </details>
        )}

        {/* Results Feed */}
        <div className="min-h-[260px] flex-1 overflow-y-auto p-2">
          {!state && !busy ? (
            <EmptyState
              icon={<FileSearch size={20} strokeWidth={1.6} />}
              title="搜索文件内容"
              description="输入关键字并按 Enter，将在当前目录及子目录的文本文件中查找匹配行。关闭窗口会自动停止扫描。"
            />
          ) : hits.length > 0 ? (
            <div
              role="listbox"
              aria-label="搜索结果"
              className="flex flex-col gap-0.5"
            >
              {hits.map((hit, index) => {
                const isActive = index === activeIndex;
                const fullPath = hit.entry.locator.logical_path;
                const file = baseName(fullPath) || hit.entry.name;
                const dir = parentPath(fullPath);

                return (
                  <button
                    key={`${fullPath}:${hit.line}:${index}`}
                    ref={(el) => {
                      itemRefs.current[index] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => openHit(index)}
                    className={cn(
                      "flex w-full min-w-0 cursor-pointer flex-col items-stretch justify-start gap-1 rounded-[var(--radius-sm)] border border-transparent px-3 py-2 text-left transition-colors duration-[var(--duration-fast)] outline-none",
                      isActive
                        ? "border-subtle bg-accent-soft/75"
                        : "bg-transparent hover:bg-hover",
                    )}
                  >
                    <div className="flex w-full min-w-0 items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="truncate text-[12px] font-semibold text-primary">
                          {file}
                        </span>
                        {dir && (
                          <span className="truncate font-mono text-[11px] text-muted">
                            {dir}
                          </span>
                        )}
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1.5">
                        <span className="rounded-[var(--radius-xs)] bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-accent-text tabular-nums">
                          L{hit.line}
                        </span>
                        {isActive && (
                          <CornerDownLeft
                            size={12}
                            className="text-accent-text"
                          />
                        )}
                      </span>
                    </div>
                    <p className="m-0 w-full min-w-0 truncate font-mono text-[11px] leading-relaxed text-secondary">
                      {renderHighlightedSnippet(hit.snippet, submittedQuery)}
                    </p>
                  </button>
                );
              })}
            </div>
          ) : state?.done && !state.errors.length ? (
            <EmptyState
              icon={<Search size={20} strokeWidth={1.6} />}
              title="没有匹配的文本内容"
              description={`在 ${scopeLabel} 中未找到包含 “${submittedQuery}” 的文本文件。`}
            />
          ) : (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 text-[12px] text-muted">
              <LoaderCircle size={18} className="animate-spin text-accent" />
              <span>正在扫描文本文件…</span>
            </div>
          )}
        </div>

        {/* Keyboard Hint Footer */}
        <footer className="flex h-8 shrink-0 items-center justify-between gap-2 border-t border-subtle bg-canvas px-4 text-[11px] text-muted">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Kbd keys={["↑", "↓"]} />
              选择结果
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd keys={["↵"]} />
              预览文件
            </span>
          </div>
          <span className="inline-flex items-center gap-1">
            <Kbd keys={["Esc"]} />
            关闭
          </span>
        </footer>
      </div>
    </Dialog>
  );
}
