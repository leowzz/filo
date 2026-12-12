import {
  ArrowDownUp,
  CircleCheck,
  CircleMinus,
  CircleX,
  FileSymlink,
  FolderOpen,
  Loader2,
  X,
} from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import {
  Badge,
  Button,
  cn,
  EmptyState,
  IconButton,
  Popover,
  toast,
  type BadgeTone,
} from "@/ui";
import { api, errorMessage } from "./api";
import { TransferProgress } from "./TransferProgress";
import {
  sortTransfers,
  transferDirection,
  transferPercent,
  transferStateLabels,
  transferSummary,
} from "./transferPresentation";
import { activeTransfer, type TransferJob, type Volume } from "./types";

function stateBadgeTone(state: TransferJob["state"]): BadgeTone {
  if (state === "completed") return "success";
  if (state === "verifying") return "warning";
  if (state === "failed" || state === "cancelled" || state === "interrupted") {
    return "danger";
  }
  if (state === "running") return "accent";
  return "neutral";
}

export function TransferTasksMenu({
  jobs,
  volumes,
  uploadIds,
  recentTransfer,
  loading,
  error,
  onRetry,
  onViewAll,
  onOpenDirectory,
}: {
  jobs: TransferJob[];
  volumes: Volume[];
  uploadIds: Set<string>;
  recentTransfer: { id: number; jobIds: string[] } | null;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onViewAll: () => void;
  onOpenDirectory: (job: TransferJob) => Promise<string | null | void>;
}) {
  const [open, setOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [highlightedTransfer, setHighlightedTransfer] = useState<number | null>(
    null,
  );
  const announcedTransferRef = useRef<number | null>(null);
  const prevStateByIdRef = useRef<Map<string, TransferJob["state"]> | null>(
    null,
  );
  const onViewAllRef = useRef(onViewAll);
  onViewAllRef.current = onViewAll;
  const popoverId = useId();

  const { active, running, label: summary } = transferSummary(jobs);
  const uploading = active.filter(
    (job) =>
      transferDirection(job, volumes, uploadIds) === "upload" &&
      job.state !== "queued",
  ).length;
  const downloading = active.filter(
    (job) =>
      transferDirection(job, volumes, uploadIds) === "download" &&
      job.state !== "queued",
  ).length;

  const label = active.length
    ? !running
      ? `等待中 ${active.length}`
      : uploading === running
        ? `上传中 ${uploading}`
        : downloading === running
          ? `下载中 ${downloading}`
          : `传输中 ${running}`
    : "传输任务";

  const aggregatePercent = (() => {
    const runningJobs = active.filter((job) => job.state !== "queued");
    if (runningJobs.length === 0) return null;
    const percents = runningJobs
      .map(transferPercent)
      .filter((value): value is number => value !== undefined);
    if (percents.length === 0) return null;
    return Math.round(
      percents.reduce((sum, value) => sum + value, 0) / percents.length,
    );
  })();

  const recent = sortTransfers(jobs);
  const batchIds = new Set(recentTransfer?.jobIds ?? []);
  const batchJobs = recent
    .filter((job) => batchIds.has(job.id))
    .sort(
      (a, b) =>
        b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
    );
  const otherJobs = recent.filter((job) => !batchIds.has(job.id));
  const highlighting =
    recentTransfer !== null && highlightedTransfer === recentTransfer.id;
  const visible = [
    ...batchJobs,
    ...otherJobs.filter(activeTransfer),
    ...otherJobs.filter((job) => !activeTransfer(job)).slice(0, 4),
  ];

  // Non-blocking toast + subtle highlight when a new transfer starts — NEVER steals focus or force-opens popover.
  useEffect(() => {
    if (!recentTransfer) return;
    if (announcedTransferRef.current !== recentTransfer.id) {
      announcedTransferRef.current = recentTransfer.id;
      const count = recentTransfer.jobIds.length;
      toast.info(count > 1 ? `已开始 ${count} 项传输任务` : "已开始传输任务", {
        id: `transfer-batch-${recentTransfer.id}`,
        description: "可在右上角状态栏或传输任务页面查看实时进度",
        action: {
          label: "查看全部",
          onClick: () => onViewAllRef.current(),
        },
      });
    }
    setHighlightedTransfer(recentTransfer.id);
    const timer = window.setTimeout(() => setHighlightedTransfer(null), 5000);
    return () => window.clearTimeout(timer);
  }, [recentTransfer]);

  // Surface terminal transitions (completed / failed) via non-blocking toast without stealing focus.
  useEffect(() => {
    if (prevStateByIdRef.current === null) {
      prevStateByIdRef.current = new Map(jobs.map((job) => [job.id, job.state]));
      return;
    }

    const prev = prevStateByIdRef.current;
    for (const job of jobs) {
      const previousState = prev.get(job.id);
      if (
        previousState &&
        previousState !== job.state &&
        ["queued", "running", "verifying"].includes(previousState)
      ) {
        const name = job.source.logical_path.split("/").at(-1) ?? "文件";
        if (job.state === "completed") {
          toast.success(`传输完成 · ${name}`, {
            id: `transfer-done-${job.id}`,
          });
        } else if (job.state === "failed") {
          toast.error(`传输失败 · ${name}`, {
            id: `transfer-fail-${job.id}`,
            description: job.error_message ?? undefined,
            action: {
              label: "查看任务",
              onClick: () => onViewAllRef.current(),
            },
          });
        }
      }
      prev.set(job.id, job.state);
    }
  }, [jobs]);

  async function openResult(job: TransferJob, directory: boolean) {
    setPendingAction(job.id);
    try {
      const notice = directory
        ? await onOpenDirectory(job)
        : await api.openTransferFile(job.id, false);
      if (notice) {
        toast.info(notice);
      }
    } catch (failure) {
      toast.error("打开失败", { description: errorMessage(failure) });
    } finally {
      setPendingAction(null);
    }
  }

  const triggerButton = (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={open}
      aria-controls={open ? popoverId : undefined}
      aria-haspopup="dialog"
      className={cn(
        "relative inline-flex h-7 cursor-pointer items-center gap-1.5 overflow-hidden rounded-[var(--radius-sm)] border px-2 text-[12px] font-medium leading-none select-none transition-[background-color,border-color,color,box-shadow] duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]",
        active.length > 0
          ? "border-[var(--accent)]/30 bg-accent-soft text-accent-text hover:border-[var(--accent)]/50"
          : open
            ? "border-strong bg-active text-primary"
            : "border-transparent bg-transparent text-secondary hover:bg-hover hover:text-primary",
        highlighting && "ring-2 ring-[var(--accent-ring)]",
      )}
    >
      {active.length > 0 ? (
        <Loader2
          size={14}
          strokeWidth={2}
          aria-hidden="true"
          className="shrink-0 animate-spin text-accent"
        />
      ) : (
        <ArrowDownUp
          size={15}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0"
        />
      )}
      {active.length > 0 ? (
        <span className="whitespace-nowrap tabular-nums">{label}</span>
      ) : null}
      {active.length > 0 && aggregatePercent !== null ? (
        <span
          aria-hidden="true"
          style={{ width: `${aggregatePercent}%` }}
          className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-accent transition-[width] duration-200"
        />
      ) : null}
    </button>
  );

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger={triggerButton}
      side="bottom"
      align="end"
      sideOffset={6}
      className="w-[372px] max-w-[calc(100vw-24px)] overflow-hidden p-0"
    >
      <section
        id={popoverId}
        role="dialog"
        aria-label="传输任务列表"
        className="flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 border-b border-subtle px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-[13px] font-semibold text-primary">传输任务</h2>
            <span className="truncate text-[11px] text-muted tabular-nums">
              {active.length > 0 ? summary : "最近记录"}
            </span>
          </div>
          <IconButton
            aria-label="关闭任务列表"
            size="xs"
            variant="ghost"
            onClick={() => setOpen(false)}
          >
            <X size={14} strokeWidth={1.75} />
          </IconButton>
        </div>

        {error ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-b border-subtle bg-danger-soft px-3.5 py-2 text-[12px] text-danger"
          >
            <span>无法刷新任务列表</span>
            <Button size="xs" variant="secondary" onClick={onRetry}>
              重试
            </Button>
          </div>
        ) : null}

        {loading && jobs.length === 0 ? (
          <div className="flex items-center justify-center gap-2 px-4 py-8 text-[12px] text-muted">
            <Loader2 size={14} className="animate-spin" />
            <span>正在读取任务…</span>
          </div>
        ) : !error && jobs.length === 0 ? (
          <EmptyState
            compact
            icon={<ArrowDownUp size={18} strokeWidth={1.6} />}
            title="暂无传输任务"
            description="上传、下载或复制文件后可在这里查看实时进度。"
          />
        ) : (
          <div className="max-h-[340px] divide-y divide-subtle overflow-y-auto">
            {batchJobs.length > 0 ? (
              <div
                role="status"
                className={cn(
                  "bg-subtle/60 px-3.5 py-1.5 text-[11px] font-medium text-secondary",
                  highlighting && "bg-accent-soft text-accent-text",
                )}
              >
                本次传输 · {batchJobs.length} 项
              </div>
            ) : null}

            {visible.map((job, index) => {
              const direction = transferDirection(job, volumes, uploadIds);
              const operation =
                direction === "upload"
                  ? "上传"
                  : direction === "download"
                    ? "下载"
                    : job.kind === "move"
                      ? "移动"
                      : "复制";
              const name =
                (direction === "download" ? job.destination : job.source)
                  .logical_path.split("/")
                  .at(-1) ?? "";
              const isHighlighted = highlighting && batchIds.has(job.id);

              return (
                <Fragment key={job.id}>
                  {batchJobs.length > 0 && index === batchJobs.length ? (
                    <div className="bg-subtle/60 px-3.5 py-1.5 text-[11px] font-medium text-muted">
                      其他任务
                    </div>
                  ) : null}
                  <article
                    data-transfer-id={job.id}
                    className={cn(
                      "flex flex-col gap-1.5 px-3.5 py-2.5 transition-colors hover:bg-hover",
                      isHighlighted && "bg-accent-soft/45",
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {activeTransfer(job) ? (
                        <Loader2
                          size={14}
                          strokeWidth={2}
                          className="shrink-0 animate-spin text-accent"
                        />
                      ) : job.state === "completed" ? (
                        <CircleCheck
                          size={14}
                          strokeWidth={1.75}
                          className="shrink-0 text-success"
                        />
                      ) : job.state === "skipped" ? (
                        <CircleMinus
                          size={14}
                          strokeWidth={1.75}
                          className="shrink-0 text-muted"
                        />
                      ) : (
                        <CircleX
                          size={14}
                          strokeWidth={1.75}
                          className="shrink-0 text-danger"
                        />
                      )}
                      <span
                        title={name}
                        className="min-w-0 flex-1 truncate text-[12px] font-medium text-primary"
                      >
                        {name}
                      </span>
                      <Badge size="xs" tone={stateBadgeTone(job.state)}>
                        {job.state === "running"
                          ? `${operation}中`
                          : transferStateLabels[job.state]}
                      </Badge>
                      {direction === "download" && job.state === "completed" ? (
                        <div className="flex shrink-0 items-center gap-0.5">
                          <IconButton
                            size="xs"
                            variant="ghost"
                            aria-label="打开文件"
                            tooltip="打开文件"
                            disabled={pendingAction !== null}
                            onClick={() => void openResult(job, false)}
                          >
                            <FileSymlink size={13} strokeWidth={1.75} />
                          </IconButton>
                          <IconButton
                            size="xs"
                            variant="ghost"
                            aria-label="打开所在目录"
                            tooltip="打开所在目录"
                            disabled={pendingAction !== null}
                            onClick={() => void openResult(job, true)}
                          >
                            <FolderOpen size={13} strokeWidth={1.75} />
                          </IconButton>
                        </div>
                      ) : null}
                    </div>
                    <TransferProgress
                      compact
                      showSpeed
                      job={job}
                      operation={operation}
                    />
                    {job.error_message ? (
                      <p
                        title={job.error_message}
                        className="truncate text-[11px] text-danger"
                      >
                        {job.error_message}
                      </p>
                    ) : null}
                  </article>
                </Fragment>
              );
            })}
          </div>
        )}

        <div className="border-t border-subtle bg-canvas/50 p-2">
          <Button
            variant="subtle"
            size="sm"
            fullWidth
            onClick={() => {
              setOpen(false);
              onViewAll();
            }}
          >
            查看全部任务
          </Button>
        </div>
      </section>
    </Popover>
  );
}
