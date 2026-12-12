import { LoaderCircle } from "lucide-react";
import { Button, Progress } from "@/ui";
import type { useReviewScan } from "./useReviewScan";

export function ReviewScanStatus({
  scan,
}: {
  scan: ReturnType<typeof useReviewScan>;
}) {
  const progress = scan.progress;
  const status = !scan.pending
    ? "正在载入审图界面…"
    : !progress || progress.stage === "connecting"
      ? "正在连接照片目录…"
      : progress.stage === "listing"
        ? `正在扫描目录 · 已找到 ${progress.found} 个照片文件`
        : progress.stage === "pairing"
          ? `正在核对照片 · ${progress.completed} / ${progress.total ?? "…"}`
          : "正在保存审图进度…";

  const hasDeterminate =
    progress?.stage === "pairing" &&
    progress.total !== null &&
    progress.total > 0;

  return (
    <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-default bg-surface px-4 py-3.5 shadow-[var(--shadow-sm)]">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <LoaderCircle
            size={16}
            className="shrink-0 animate-spin text-accent"
            aria-hidden="true"
          />
          <span
            role="status"
            className="truncate text-[13px] font-medium text-primary tabular-nums"
          >
            {scan.cancelling ? "正在取消…" : status}
          </span>
        </div>
        <Button
          variant="secondary"
          size="xs"
          disabled={!scan.canCancel}
          onClick={() => void scan.cancel()}
        >
          取消
        </Button>
      </div>
      <Progress
        size="sm"
        indeterminate={!hasDeterminate}
        value={hasDeterminate ? progress.completed : undefined}
        max={hasDeterminate ? progress.total ?? 100 : undefined}
      />
      {progress?.path ? (
        <p className="truncate font-mono text-[11px] text-muted">
          {progress.path}
        </p>
      ) : null}
      {scan.error ? (
        <p className="text-[12px] text-danger" role="alert">
          {scan.error}
        </p>
      ) : null}
    </div>
  );
}
