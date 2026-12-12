import {
  ChevronRight,
  Cloud,
  HardDrive,
  LockKeyhole,
  Network,
  Pencil,
} from "lucide-react";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { selectPathEditTrigger, useUiStore } from "@/stores";
import { Tooltip, cn } from "@/ui";
import type { Volume } from "@/types";

export interface PathBarProps {
  volume: Volume;
  path: string;
  navigate: (volumeId: string, path: string) => void;
  className?: string;
}

function VolumeIcon({ type }: { type: Volume["root"]["type"] }) {
  if (type === "s3") {
    return <Cloud size={14} strokeWidth={1.75} className="shrink-0 text-muted" />;
  }
  if (type === "remote") {
    return (
      <Network size={14} strokeWidth={1.75} className="shrink-0 text-muted" />
    );
  }
  return (
    <HardDrive size={14} strokeWidth={1.75} className="shrink-0 text-muted" />
  );
}

function initialDraftFor(volume: Volume, path: string): string {
  if (volume.root.type === "s3") {
    const combined = [volume.root.prefix, path].filter(Boolean).join("/");
    return combined ? `${combined}/` : "";
  }
  return path;
}

function parseDraftPath(
  volume: Volume,
  draft: string,
): { ok: true; target: string } | { ok: false; error: string } {
  if (volume.root.type === "s3") {
    const rootPrefix = volume.root.prefix.replace(/^\/+|\/+$/g, "");
    const input = draft.trim().replace(/^\/+/, "");
    const parts = input.split("/");
    if (/[\\:\0]/.test(input) || parts.includes("..")) {
      return {
        ok: false,
        error: "请输入桶内目录前缀，不能包含上级路径、反斜杠或完整网址。",
      };
    }
    const prefix = parts.filter((part) => part && part !== ".").join("/");
    let target = prefix;
    if (rootPrefix) {
      if (!prefix || prefix === rootPrefix) target = "";
      else if (prefix.startsWith(`${rootPrefix}/`)) {
        target = prefix.slice(rootPrefix.length + 1);
      } else {
        return {
          ok: false,
          error: `此连接只能访问 ${rootPrefix}/ 内的目录。`,
        };
      }
    }
    if (!input.endsWith("/") && /\.[^/.]+$/.test(target)) {
      target = target.split("/").slice(0, -1).join("/");
    }
    return { ok: true, target };
  }

  const trimmed = draft.trim();
  if (!trimmed || trimmed === "/") {
    return { ok: true, target: "" };
  }
  if (/\0/.test(trimmed)) {
    return { ok: false, error: "路径包含无效字符。" };
  }
  const normalized = trimmed.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const parts = normalized.split("/");
  if (parts.includes("..")) {
    return { ok: false, error: "路径不能包含上级目录（..）。" };
  }
  const target = parts.filter((part) => part && part !== ".").join("/");
  return { ok: true, target };
}

export function PathBar({ volume, path, navigate, className }: PathBarProps) {
  const pathEditTrigger = useUiStore(selectPathEditTrigger);
  const lastTriggerRef = useRef(pathEditTrigger);
  const inputRef = useRef<HTMLInputElement>(null);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => initialDraftFor(volume, path));
  const [error, setError] = useState("");

  const segments = useMemo(
    () => path.split("/").filter(Boolean),
    [path],
  );

  useEffect(() => {
    if (!editing) {
      setDraft(initialDraftFor(volume, path));
      setError("");
    }
  }, [editing, path, volume]);

  // Cancel editing when switching volumes or paths externally.
  useEffect(() => {
    setEditing(false);
    setError("");
  }, [volume.id, path]);

  useEffect(() => {
    if (pathEditTrigger === lastTriggerRef.current) return;
    lastTriggerRef.current = pathEditTrigger;
    setDraft(initialDraftFor(volume, path));
    setError("");
    setEditing(true);
  }, [path, pathEditTrigger, volume]);

  useEffect(() => {
    if (!editing) return;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editing]);

  const enterEdit = () => {
    setDraft(initialDraftFor(volume, path));
    setError("");
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setError("");
    setDraft(initialDraftFor(volume, path));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseDraftPath(volume, draft);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError("");
    setEditing(false);
    if (parsed.target !== path) {
      navigate(volume.id, parsed.target);
    }
  };

  const collapsedSegments = useMemo(() => {
    if (segments.length <= 4) {
      return {
        collapsed: false,
        visible: segments.map((label, index) => ({
          label,
          targetPath: segments.slice(0, index + 1).join("/"),
        })),
      };
    }
    const tailStart = segments.length - 3;
    return {
      collapsed: true,
      visible: segments.slice(tailStart).map((label, offset) => ({
        label,
        targetPath: segments.slice(0, tailStart + offset + 1).join("/"),
      })),
    };
  }, [segments]);

  if (editing) {
    const placeholder =
      volume.root.type === "s3"
        ? "输入桶内前缀，例如 assets/2026/"
        : "输入相对目录路径，按 Enter 跳转";

    return (
      <div className={cn("relative min-w-0 flex-1", className)}>
        <form
          onSubmit={handleSubmit}
          className={cn(
            "flex h-7 w-full items-center gap-1.5 rounded-[var(--radius-sm)] border bg-surface px-2 transition-colors",
            error
              ? "border-[var(--danger)] ring-2 ring-[var(--danger-soft)]"
              : "border-[var(--accent)] ring-2 ring-[var(--accent-ring)]",
          )}
        >
          <VolumeIcon type={volume.root.type} />
          <span className="shrink-0 text-[11px] font-medium text-muted">
            {volume.root.type === "s3"
              ? `${volume.root.bucket}/`
              : `${volume.name}/`}
          </span>
          <input
            ref={inputRef}
            type="text"
            aria-label="编辑当前路径"
            aria-invalid={Boolean(error)}
            placeholder={placeholder}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) setError("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                cancelEdit();
              }
            }}
            onBlur={() => {
              if (!error) cancelEdit();
            }}
            className="h-full min-w-0 flex-1 border-0 bg-transparent font-mono text-[12px] text-primary outline-none placeholder:text-muted"
          />
        </form>
        {error ? (
          <div
            role="alert"
            className="absolute top-full left-0 z-[var(--z-popover)] mt-1 max-w-full rounded-[var(--radius-sm)] border border-[var(--danger)]/30 bg-elevated px-2.5 py-1.5 text-[11px] text-danger shadow-[var(--shadow-popover)]"
          >
            {error}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "group relative flex h-7 min-w-0 flex-1 items-center gap-0.5 rounded-[var(--radius-sm)] border border-transparent bg-subtle/70 px-1.5 text-[12px] transition-colors hover:border-default hover:bg-subtle",
        className,
      )}
    >
      <nav
        aria-label="当前路径"
        className="flex min-w-0 items-center gap-0.5 overflow-hidden"
      >
        <button
          type="button"
          title={
            volume.root.type === "local"
              ? volume.root.root_path
              : volume.root.type === "s3"
                ? `s3://${volume.root.bucket}/${volume.root.prefix}`
                : volume.name
          }
          onClick={() => navigate(volume.id, "")}
          className={cn(
            "inline-flex h-5 max-w-[160px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-xs)] border-0 bg-transparent px-1.5 text-[12px] transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]",
            segments.length === 0
              ? "font-medium text-primary"
              : "font-normal text-secondary hover:text-primary",
          )}
        >
          <VolumeIcon type={volume.root.type} />
          <span className="truncate">{volume.name}</span>
        </button>

        {collapsedSegments.collapsed ? (
          <>
            <ChevronRight
              size={12}
              strokeWidth={1.75}
              aria-hidden="true"
              className="shrink-0 text-muted"
            />
            <Tooltip content={path} side="bottom">
              <button
                type="button"
                aria-label="编辑完整路径"
                onClick={enterEdit}
                className="inline-flex h-5 shrink-0 cursor-pointer items-center rounded-[var(--radius-xs)] border-0 bg-transparent px-1 text-[12px] text-muted transition-colors hover:bg-hover hover:text-primary"
              >
                …
              </button>
            </Tooltip>
          </>
        ) : null}

        {collapsedSegments.visible.map((segment, index) => {
          const isLast = index === collapsedSegments.visible.length - 1;
          return (
            <Fragment key={segment.targetPath}>
              <ChevronRight
                size={12}
                strokeWidth={1.75}
                aria-hidden="true"
                className="shrink-0 text-muted"
              />
              <button
                type="button"
                title={segment.targetPath}
                onClick={() => navigate(volume.id, segment.targetPath)}
                className={cn(
                  "inline-flex h-5 max-w-[160px] cursor-pointer items-center truncate rounded-[var(--radius-xs)] border-0 bg-transparent px-1.5 text-[12px] transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]",
                  isLast
                    ? "min-w-0 font-medium text-primary"
                    : "shrink-0 font-normal text-secondary hover:text-primary",
                )}
              >
                <span className="truncate">{segment.label}</span>
              </button>
            </Fragment>
          );
        })}
      </nav>

      {/* Clicking trailing empty space switches into inline path editor */}
      <button
        type="button"
        aria-label="编辑路径"
        title="点击编辑路径（⌘L）"
        onClick={enterEdit}
        className="flex h-full min-w-[24px] flex-1 cursor-text items-center justify-end border-0 bg-transparent px-1 text-muted opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none"
      >
        <Pencil size={11} strokeWidth={1.75} aria-hidden="true" />
      </button>

      {volume.read_only ? (
        <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-[var(--radius-xs)] bg-warning-soft px-1.5 text-[11px] font-medium text-warning">
          <LockKeyhole size={11} strokeWidth={1.75} aria-hidden="true" />
          只读
        </span>
      ) : null}
    </div>
  );
}
