import { useEffect, useRef, useState } from "react";
import { formatBytes, formatDuration, formatSpeed } from "@/lib/format";
import { Progress, type ProgressTone } from "@/ui";
import {
  estimateTransferEtaSeconds,
  transferPercent,
} from "./transferPresentation";
import { activeTransfer, type TransferJob } from "./types";

const EWMA_ALPHA = 0.3;
const MIN_SPEED_WINDOW_MS = 250;
const STALE_SPEED_MS = 4_000;

function progressToneForState(state: TransferJob["state"]): ProgressTone {
  if (state === "completed") return "success";
  if (state === "verifying") return "warning";
  if (state === "failed" || state === "cancelled" || state === "interrupted") {
    return "danger";
  }
  return "accent";
}

/**
 * Smooth EWMA speed estimator for a single running job.
 * Avoids 0 B/s flicker between irregular IPC progress packets.
 */
function useSmoothedTransferSpeed(
  jobId: string,
  bytes: number,
  enabled: boolean,
): number | null {
  const sampleRef = useRef<{
    jobId: string;
    lastBytes: number;
    lastTimeMs: number;
    smoothedBps: number | null;
  }>({
    jobId,
    lastBytes: bytes,
    lastTimeMs: typeof performance !== "undefined" ? performance.now() : Date.now(),
    smoothedBps: null,
  });
  const [speed, setSpeed] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) {
      setSpeed(null);
      return;
    }

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const sample = sampleRef.current;

    if (sample.jobId !== jobId) {
      sample.jobId = jobId;
      sample.lastBytes = bytes;
      sample.lastTimeMs = now;
      sample.smoothedBps = null;
      setSpeed(null);
      return;
    }

    const deltaMs = now - sample.lastTimeMs;
    const deltaBytes = Math.max(0, bytes - sample.lastBytes);

    if (deltaMs >= MIN_SPEED_WINDOW_MS && deltaBytes > 0) {
      const instantBps = (deltaBytes * 1000) / deltaMs;
      const next =
        sample.smoothedBps === null
          ? instantBps
          : EWMA_ALPHA * instantBps + (1 - EWMA_ALPHA) * sample.smoothedBps;
      sample.smoothedBps = next;
      sample.lastBytes = bytes;
      sample.lastTimeMs = now;
      setSpeed(Math.round(next));
    }
  }, [bytes, enabled, jobId]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      const now =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      const sample = sampleRef.current;
      const elapsed = now - sample.lastTimeMs;
      if (elapsed >= STALE_SPEED_MS && sample.smoothedBps !== null) {
        const decayed =
          sample.smoothedBps < 64 ? 0 : Math.round(sample.smoothedBps * 0.5);
        sample.smoothedBps = decayed;
        sample.lastTimeMs = now;
        setSpeed(decayed);
      }
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [enabled, jobId]);

  return enabled ? speed : null;
}

export function TransferProgress({
  job,
  operation,
  showSpeed = false,
  speedBps,
  compact = false,
}: {
  job: TransferJob;
  operation?: string;
  showSpeed?: boolean;
  speedBps?: number | null;
  compact?: boolean;
}) {
  const percent = transferPercent(job);
  const needsInternalSpeed =
    showSpeed && job.state === "running" && speedBps === undefined;
  const computedSpeed = useSmoothedTransferSpeed(
    job.id,
    job.bytes_transferred,
    needsInternalSpeed,
  );
  const resolvedSpeed = speedBps !== undefined ? speedBps : computedSpeed;
  const etaSeconds =
    showSpeed && job.state === "running"
      ? estimateTransferEtaSeconds(job, resolvedSpeed)
      : null;

  if (job.state === "skipped") {
    return (
      <p className="text-[11px] leading-snug text-muted">
        目标已存在，已跳过；源内容保持不变。
      </p>
    );
  }

  const filename = job.source.logical_path.split("/").at(-1) ?? "";
  const isIndeterminate =
    job.state === "verifying" ||
    (activeTransfer(job) && job.state !== "queued" && percent === undefined);

  const percentLabel =
    job.state === "verifying"
      ? "正在校验"
      : job.state === "queued"
        ? "等待开始"
        : percent === undefined
          ? activeTransfer(job)
            ? "计算大小…"
            : "—"
          : `${Math.floor(percent)}%`;

  return (
    <div className={compact ? "flex flex-col gap-1" : "flex flex-col gap-1.5"}>
      <Progress
        value={isIndeterminate ? undefined : (percent ?? 0)}
        max={100}
        indeterminate={isIndeterminate}
        size={compact ? "xs" : "sm"}
        tone={progressToneForState(job.state)}
        aria-label={`${filename} ${job.state === "verifying" ? "校验进度" : "传输进度"}`}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] leading-none text-muted tabular-nums">
        <span className="truncate font-mono">
          {operation ? (
            <span className="font-sans text-secondary">{operation} · </span>
          ) : null}
          {formatBytes(job.bytes_transferred)}
          {job.bytes_total !== null ? ` / ${formatBytes(job.bytes_total)}` : ""}
        </span>
        <div className="flex shrink-0 items-center gap-2 font-mono">
          {showSpeed && job.state === "running" ? (
            <span className="text-secondary" aria-label="传输速度">
              {resolvedSpeed === null
                ? "测速中…"
                : formatSpeed(resolvedSpeed)}
            </span>
          ) : null}
          {etaSeconds !== null && etaSeconds > 0 ? (
            <span className="text-muted" aria-label="预计剩余时间">
              剩余 {formatDuration(etaSeconds)}
            </span>
          ) : null}
          <span className="font-medium text-primary">{percentLabel}</span>
        </div>
      </div>
    </div>
  );
}
