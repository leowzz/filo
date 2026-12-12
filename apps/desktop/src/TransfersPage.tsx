import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownUp,
  ArrowRight,
  CircleCheck,
  CircleMinus,
  CircleX,
  Copy,
  Download,
  FileSymlink,
  FolderOpen,
  Loader2,
  Play,
  RefreshCw,
  RotateCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { formatBytes, formatRelativeTime, parentPath } from "@/lib/format";
import { queryKeys } from "@/lib/queryKeys";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  EmptyState,
  IconButton,
  SearchInput,
  SegmentedControl,
  Select,
  SkeletonRows,
  toast,
  type BadgeTone,
} from "@/ui";
import { api, errorMessage } from "./api";
import { TransferProgress } from "./TransferProgress";
import {
  isTerminalTransfer,
  sortTransfers,
  transferDirection,
  transferOperationLabel,
  transferStateLabels,
  transferSummary,
  updateTransfer,
} from "./transferPresentation";
import {
  activeTransfer,
  type ConflictPolicy,
  type Locator,
  type TransferJob,
  type Volume,
} from "./types";

type TransferFilter = "all" | "active" | "completed" | "failed";

function stateBadgeTone(state: TransferJob["state"]): BadgeTone {
  if (state === "completed") return "success";
  if (state === "verifying") return "warning";
  if (state === "failed" || state === "cancelled" || state === "interrupted") {
    return "danger";
  }
  if (state === "running") return "accent";
  return "neutral";
}

function isFailedCategory(job: TransferJob): boolean {
  return (
    job.state === "failed" ||
    job.state === "interrupted" ||
    job.state === "cancelled"
  );
}

export function TransfersPage({
  volumes,
  uploadIds,
  onOpenDirectory,
}: {
  volumes: Volume[];
  uploadIds?: Set<string>;
  onOpenDirectory: (job: TransferJob) => Promise<string | null | void>;
}) {
  const client = useQueryClient();
  const [filter, setFilter] = useState<TransferFilter>("all");
  const [search, setSearch] = useState("");
  const [clearedIds, setClearedIds] = useState<Set<string>>(() => new Set());
  const [retryJob, setRetryJob] = useState<TransferJob | null>(null);
  const [retryPolicy, setRetryPolicy] = useState<ConflictPolicy>("reject");

  const query = useQuery({
    queryKey: queryKeys.transfers(),
    queryFn: api.transfers,
    refetchInterval: (q) => (q.state.data?.some(activeTransfer) ? 1000 : false),
  });

  const cancel = useMutation({
    mutationFn: api.cancelTransfer,
    onSuccess: () => {
      toast.info("已请求取消传输任务");
      void client.invalidateQueries({ queryKey: queryKeys.transfers() });
    },
    onError: (err) => {
      toast.error("取消任务失败", { description: errorMessage(err) });
    },
  });

  const opening = useMutation({
    mutationFn: async ({
      job,
      directory,
    }: {
      job: TransferJob;
      directory: boolean;
    }) =>
      (await (directory
        ? onOpenDirectory(job)
        : api.openTransferFile(job.id, false))) ?? null,
    onSuccess: (notice) => {
      if (notice) toast.info(notice);
    },
    onError: (err) => {
      toast.error("打开失败", { description: errorMessage(err) });
    },
  });

  const retry = useMutation({
    mutationFn: ({
      job,
      policy,
    }: {
      job: TransferJob;
      policy: ConflictPolicy;
    }) =>
      api.retryTransfer(job.id, policy, (progress) => {
        client.setQueryData<TransferJob[]>(queryKeys.transfers(), (current) =>
          updateTransfer(current, progress),
        );
        if (!activeTransfer(progress)) {
          const destParent = parentPath(progress.destination.logical_path);
          void client.invalidateQueries({
            queryKey: queryKeys.entriesParent(
              progress.destination.volume_id,
              destParent,
            ),
          });
          if (progress.kind === "move") {
            const srcParent = parentPath(progress.source.logical_path);
            void client.invalidateQueries({
              queryKey: queryKeys.entriesParent(
                progress.source.volume_id,
                srcParent,
              ),
            });
          }
        }
      }),
    onSuccess: (job) => {
      client.setQueryData<TransferJob[]>(queryKeys.transfers(), (current) =>
        updateTransfer(current, job),
      );
      setClearedIds((prev) => {
        if (!prev.has(job.id)) return prev;
        const next = new Set(prev);
        next.delete(job.id);
        return next;
      });
      setRetryJob(null);
      toast.info("已重新提交传输任务");
    },
  });

  const locationName = (locator: Locator, directory = false) => {
    const path = directory
      ? locator.logical_path.split("/").slice(0, -1).join("/")
      : locator.logical_path;
    return [
      volumes.find((volume) => volume.id === locator.volume_id)?.name ??
        "已移除的位置",
      path,
    ]
      .filter(Boolean)
      .join(" / ");
  };

  const allJobs = useMemo(
    () =>
      sortTransfers(query.data ?? []).filter(
        (job) => !clearedIds.has(job.id) || activeTransfer(job),
      ),
    [clearedIds, query.data],
  );

  const counts = useMemo(() => {
    let active = 0;
    let completed = 0;
    let failed = 0;
    for (const job of allJobs) {
      if (activeTransfer(job)) active += 1;
      else if (job.state === "completed" || job.state === "skipped")
        completed += 1;
      else if (isFailedCategory(job)) failed += 1;
    }
    return { all: allJobs.length, active, completed, failed };
  }, [allJobs]);

  const clearableCount = useMemo(
    () => allJobs.filter((job) => isTerminalTransfer(job)).length,
    [allJobs],
  );

  const filteredJobs = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return allJobs.filter((job) => {
      if (filter === "active" && !activeTransfer(job)) return false;
      if (
        filter === "completed" &&
        job.state !== "completed" &&
        job.state !== "skipped"
      ) {
        return false;
      }
      if (filter === "failed" && !isFailedCategory(job)) return false;
      if (!keyword) return true;
      const src = job.source.logical_path.toLowerCase();
      const dst = job.destination.logical_path.toLowerCase();
      const err = (job.error_message ?? "").toLowerCase();
      return (
        src.includes(keyword) || dst.includes(keyword) || err.includes(keyword)
      );
    });
  }, [allJobs, filter, search]);

  const summary = transferSummary(allJobs);
  const effectiveUploadIds = useMemo(
    () => uploadIds ?? new Set<string>(),
    [uploadIds],
  );

  const handleClearCompleted = () => {
    const terminalIds = allJobs
      .filter((job) => isTerminalTransfer(job))
      .map((job) => job.id);
    if (terminalIds.length === 0) return;
    setClearedIds((prev) => {
      const next = new Set(prev);
      for (const id of terminalIds) next.add(id);
      return next;
    });
    toast.info(`已清除 ${terminalIds.length} 项已结束任务`);
  };

  const handleCopyError = async (message: string) => {
    try {
      await navigator.clipboard.writeText(message);
      toast.success("已复制错误信息");
    } catch {
      toast.error("无法复制到剪贴板");
    }
  };

  const retryDestinationExists = retryJob
    ? volumes.some((volume) => volume.id === retryJob.destination.volume_id)
    : false;

  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-6 py-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2.5">
              <h1 className="text-[18px] font-semibold tracking-tight text-primary">
                传输任务
              </h1>
              {summary.active.length > 0 ? (
                <Badge tone="accent" dot>
                  {summary.label}
                </Badge>
              ) : (
                <Badge tone="neutral">最近 {allJobs.length} 项</Badge>
              )}
            </div>
            <p className="text-[12px] text-secondary">
              查看正在进行和最近 200 项文件复制、移动、上传与下载任务。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<Trash2 size={14} strokeWidth={1.75} />}
              disabled={clearableCount === 0}
              onClick={handleClearCompleted}
            >
              清除已完成
            </Button>
            <IconButton
              aria-label="刷新传输列表"
              tooltip="刷新"
              variant="secondary"
              size="sm"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw
                size={14}
                strokeWidth={1.75}
                className={query.isFetching ? "animate-spin" : undefined}
              />
            </IconButton>
          </div>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl<TransferFilter>
            aria-label="筛选传输状态"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: `全部 (${counts.all})` },
              { value: "active", label: `进行中 (${counts.active})` },
              { value: "completed", label: `已完成 (${counts.completed})` },
              { value: "failed", label: `失败 (${counts.failed})` },
            ]}
          />
          <SearchInput
            size="sm"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch("")}
            placeholder="搜索文件名、路径或错误…"
            containerClassName="w-60 max-w-full"
          />
        </div>

        {query.isError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--danger)]/30 bg-danger-soft px-4 py-3 text-[12px] text-danger"
          >
            <span>{errorMessage(query.error)}</span>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => void query.refetch()}
            >
              重试
            </Button>
          </div>
        ) : null}

        {query.isPending ? (
          <div className="rounded-[var(--radius-md)] border border-default bg-surface p-3">
            <SkeletonRows rows={5} />
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="rounded-[var(--radius-md)] border border-default bg-surface">
            <EmptyState
              icon={<ArrowDownUp size={20} strokeWidth={1.6} />}
              title={
                allJobs.length === 0 ? "还没有传输任务" : "没有匹配的传输任务"
              }
              description={
                allJobs.length === 0
                  ? "在文件浏览器中选中项目，选择「复制到…」或「移动到…」即可开始传输。"
                  : "尝试切换状态筛选或清空搜索关键词。"
              }
              action={
                allJobs.length > 0 ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setFilter("all");
                      setSearch("");
                    }}
                  >
                    重置筛选
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface divide-y divide-subtle">
            {filteredJobs.map((job) => {
              const filename =
                job.source.logical_path.split("/").at(-1) ??
                job.source.logical_path;
              const destinationName = job.destination.logical_path
                .split("/")
                .at(-1);
              const direction = transferDirection(
                job,
                volumes,
                effectiveUploadIds,
              );
              const operation = transferOperationLabel(
                job,
                volumes,
                effectiveUploadIds,
              );
              const fileLocations =
                job.kind === "move"
                  ? [job.destination]
                  : [job.destination, job.source];
              const canOpenFile = fileLocations.some((locator) => {
                const volume = volumes.find(
                  (item) => item.id === locator.volume_id,
                );
                return !volume || volume.root.type === "local";
              });
              const isActive = activeTransfer(job);
              const canRetry =
                job.state === "failed" || job.state === "interrupted";

              return (
                <article
                  key={job.id}
                  data-transfer-id={job.id}
                  className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-hover"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-subtle bg-subtle text-secondary"
                    >
                      {isActive ? (
                        <Loader2
                          size={15}
                          strokeWidth={2}
                          className="animate-spin text-accent"
                        />
                      ) : job.state === "completed" ? (
                        <CircleCheck
                          size={15}
                          strokeWidth={1.75}
                          className="text-success"
                        />
                      ) : job.state === "skipped" ? (
                        <CircleMinus
                          size={15}
                          strokeWidth={1.75}
                          className="text-muted"
                        />
                      ) : isFailedCategory(job) ? (
                        <CircleX
                          size={15}
                          strokeWidth={1.75}
                          className="text-danger"
                        />
                      ) : direction === "upload" ? (
                        <Upload size={15} strokeWidth={1.75} />
                      ) : direction === "download" ? (
                        <Download size={15} strokeWidth={1.75} />
                      ) : (
                        <ArrowDownUp size={15} strokeWidth={1.75} />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          title={filename}
                          className="truncate text-[13px] font-medium text-primary"
                        >
                          {operation} · {filename}
                        </span>
                        <Badge size="xs" tone={stateBadgeTone(job.state)}>
                          {job.state === "running"
                            ? `${operation}中`
                            : transferStateLabels[job.state]}
                        </Badge>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted">
                        <span
                          className="max-w-[42%] truncate"
                          title={`从 ${locationName(job.source)}`}
                        >
                          {locationName(job.source, true)}
                        </span>
                        <ArrowRight
                          size={11}
                          strokeWidth={2}
                          aria-label="到"
                          className="shrink-0 text-muted"
                        />
                        <span
                          className="max-w-[46%] truncate"
                          title={`到 ${locationName(job.destination)}`}
                        >
                          {locationName(
                            job.destination,
                            destinationName === filename,
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {!isActive ? (
                        <div className="hidden flex-col items-end gap-0.5 text-right font-mono text-[11px] text-muted tabular-nums sm:flex">
                          <span className="text-secondary">
                            {formatBytes(
                              job.bytes_total ?? job.bytes_transferred,
                            )}
                          </span>
                          <span>{formatRelativeTime(job.updated_at)}</span>
                        </div>
                      ) : null}

                      <div className="flex items-center gap-1">
                        {canRetry ? (
                          <Button
                            size="xs"
                            variant="secondary"
                            disabled={retry.isPending}
                            leadingIcon={
                              job.state === "failed" ? (
                                <RotateCw size={12} strokeWidth={1.75} />
                              ) : (
                                <Play size={12} strokeWidth={1.75} />
                              )
                            }
                            onClick={() => {
                              retry.reset();
                              setRetryPolicy("reject");
                              setRetryJob(job);
                            }}
                          >
                            {job.state === "failed" ? "重试" : "继续"}
                          </Button>
                        ) : null}

                        {job.state === "completed" ? (
                          <>
                            {canOpenFile ? (
                              <IconButton
                                size="xs"
                                variant="ghost"
                                aria-label="打开文件"
                                tooltip="打开文件"
                                disabled={opening.isPending}
                                onClick={() =>
                                  opening.mutate({ job, directory: false })
                                }
                              >
                                <FileSymlink size={14} strokeWidth={1.75} />
                              </IconButton>
                            ) : null}
                            <IconButton
                              size="xs"
                              variant="ghost"
                              aria-label="打开所在目录"
                              tooltip="打开所在目录"
                              disabled={opening.isPending}
                              onClick={() =>
                                opening.mutate({ job, directory: true })
                              }
                            >
                              <FolderOpen size={14} strokeWidth={1.75} />
                            </IconButton>
                          </>
                        ) : null}

                        {isActive ? (
                          <IconButton
                            size="xs"
                            variant="danger"
                            aria-label={`取消 ${job.source.logical_path}`}
                            tooltip="取消传输"
                            disabled={cancel.isPending}
                            onClick={() => cancel.mutate(job.id)}
                          >
                            <X size={14} strokeWidth={1.75} />
                          </IconButton>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {isActive ? (
                    <div className="pl-9">
                      <TransferProgress
                        showSpeed
                        job={job}
                        operation={operation}
                      />
                    </div>
                  ) : null}

                  {job.error_message ? (
                    <div className="ml-9 flex items-start justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--danger)]/20 bg-danger-soft/60 px-2.5 py-1.5 text-[12px] text-danger">
                      <span className="min-w-0 flex-1 break-words">
                        {job.error_message}
                      </span>
                      <IconButton
                        size="xs"
                        variant="ghost"
                        aria-label="复制错误信息"
                        tooltip="复制错误信息"
                        onClick={() =>
                          void handleCopyError(job.error_message ?? "")
                        }
                      >
                        <Copy size={12} strokeWidth={1.75} />
                      </IconButton>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </div>

      <Dialog
        open={Boolean(retryJob)}
        onClose={() => setRetryJob(null)}
        title={retryJob?.state === "failed" ? "重试传输" : "继续传输"}
        description={
          retryJob
            ? retryJob.source.logical_path.split("/").at(-1)
            : undefined
        }
        size="sm"
        busy={retry.isPending}
      >
        {retryJob ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!retry.isPending) {
                retry.mutate({ job: retryJob, policy: retryPolicy });
              }
            }}
          >
            <DialogBody className="flex flex-col gap-3">
              <p className="text-[12px] leading-relaxed text-secondary">
                {retryPolicy === "rename"
                  ? "使用新名称重新传输，保留已有内容。"
                  : "校验并跳过内容一致的完整文件，未完成的文件重新传输。"}
              </p>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="retry-conflict-policy"
                  className="text-[12px] font-medium text-primary"
                >
                  遇到不同内容的同名项目
                </label>
                <Select
                  id="retry-conflict-policy"
                  disabled={retry.isPending}
                  value={retryPolicy}
                  onChange={(event) =>
                    setRetryPolicy(event.target.value as ConflictPolicy)
                  }
                  options={[
                    { value: "reject", label: "停止，保留已有内容" },
                    { value: "overwrite", label: "覆盖同名文件" },
                    ...(retryDestinationExists
                      ? [{ value: "rename", label: "自动改名，保留两份" }]
                      : []),
                  ]}
                />
              </div>
              {retryPolicy === "overwrite" ? (
                <p className="rounded-[var(--radius-sm)] border border-[var(--warning)]/25 bg-warning-soft px-3 py-2 text-[12px] text-warning">
                  不同内容的同名文件将被替换，旧内容无法在 Filo 中撤销。
                </p>
              ) : null}
              {retry.isError ? (
                <p
                  role="alert"
                  className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
                >
                  {errorMessage(retry.error)}
                </p>
              ) : null}
            </DialogBody>
            <DialogFooter>
              <Button
                variant="secondary"
                disabled={retry.isPending}
                onClick={() => setRetryJob(null)}
              >
                取消
              </Button>
              <Button type="submit" variant="primary" loading={retry.isPending}>
                {retryJob.state === "failed" ? "重试" : "继续"}
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}
