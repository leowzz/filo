import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { activeTransfer, type TransferJob } from "@/types";
import {
  ipcInvoke,
  isDesktopAvailable,
  parentPath,
  queryKeys,
} from "@/lib";

const PROGRESS_FLUSH_MS = 100;
const EWMA_ALPHA = 0.3;
const MIN_SPEED_WINDOW_MS = 250;
const STALE_SPEED_MS = 4_000;

type SpeedSample = {
  lastBytes: number;
  lastTimeMs: number;
  smoothedBps: number | null;
};

function isTerminalState(state: TransferJob["state"]): boolean {
  return (
    state === "completed" ||
    state === "failed" ||
    state === "cancelled" ||
    state === "interrupted" ||
    state === "skipped"
  );
}

function mergeTransferJobs(
  existing: TransferJob[] | undefined,
  updates: Map<string, TransferJob>,
): TransferJob[] {
  const list = existing ? [...existing] : [];
  const indexById = new Map<string, number>();
  list.forEach((job, idx) => indexById.set(job.id, idx));

  for (const job of updates.values()) {
    const idx = indexById.get(job.id);
    if (idx !== undefined) {
      list[idx] = job;
    } else {
      list.unshift(job);
      // Rebuild map offsets only when prepending new jobs.
      indexById.clear();
      list.forEach((item, i) => indexById.set(item.id, i));
    }
  }
  return list;
}

export type UseTransfersFeedOptions = {
  /** Poll interval in ms while at least one transfer is active. Defaults to 1000ms. */
  activePollMs?: number;
  /** Disable automatic fetching if mounted in an inactive context. */
  enabled?: boolean;
};

/**
 * Live transfer feed hook with:
 * - rAF / 100ms throttled channel progress ingestion (immediate flush on terminal states).
 * - EWMA-smoothed bytes/sec speed estimator (eliminates 0 B/s flicker).
 * - Deduplicated parent directory invalidation on job completion.
 */
export function useTransfersFeed(options: UseTransfersFeedOptions = {}) {
  const { activePollMs = 1_000, enabled = true } = options;
  const client = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.transfers(),
    queryFn: ({ signal }) =>
      ipcInvoke<TransferJob[]>("list_transfers", undefined, { signal }),
    enabled: enabled && isDesktopAvailable(),
    staleTime: 2_000,
    refetchInterval: (q) => {
      const data = q.state.data;
      return data && data.some(activeTransfer) ? activePollMs : false;
    },
  });

  // Deduplicated parent invalidation for newly completed jobs.
  const completedIdsRef = useRef<Set<string> | null>(null);

  // EWMA speed samples per running job.
  const samplesRef = useRef<Map<string, SpeedSample>>(new Map());
  const [speeds, setSpeeds] = useState<Record<string, number>>({});

  const updateSpeeds = useCallback((jobs: TransferJob[]) => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const samples = samplesRef.current;
    const activeIds = new Set<string>();
    const nextSpeeds: Record<string, number> = {};

    for (const job of jobs) {
      if (job.state !== "running") continue;
      activeIds.add(job.id);
      const prev = samples.get(job.id);
      if (!prev) {
        samples.set(job.id, {
          lastBytes: job.bytes_transferred,
          lastTimeMs: now,
          smoothedBps: null,
        });
        continue;
      }

      const deltaMs = now - prev.lastTimeMs;
      const deltaBytes = Math.max(0, job.bytes_transferred - prev.lastBytes);

      if (deltaMs >= MIN_SPEED_WINDOW_MS) {
        if (deltaBytes > 0) {
          const instantBps = (deltaBytes * 1000) / deltaMs;
          const smoothed =
            prev.smoothedBps === null
              ? instantBps
              : EWMA_ALPHA * instantBps + (1 - EWMA_ALPHA) * prev.smoothedBps;
          prev.smoothedBps = smoothed;
          prev.lastBytes = job.bytes_transferred;
          prev.lastTimeMs = now;
        } else if (deltaMs >= STALE_SPEED_MS) {
          // Decay gradually instead of hard-snapping to 0 on brief network pauses.
          prev.smoothedBps = prev.smoothedBps ? prev.smoothedBps * 0.5 : 0;
          prev.lastTimeMs = now;
        }
      }

      if (prev.smoothedBps !== null) {
        nextSpeeds[job.id] = Math.round(prev.smoothedBps);
      }
    }

    for (const id of samples.keys()) {
      if (!activeIds.has(id)) samples.delete(id);
    }

    setSpeeds((current) => {
      const currentKeys = Object.keys(current);
      const nextKeys = Object.keys(nextSpeeds);
      if (
        currentKeys.length === nextKeys.length &&
        nextKeys.every((key) => current[key] === nextSpeeds[key])
      ) {
        return current;
      }
      return nextSpeeds;
    });
  }, []);

  // Process newly completed jobs & update EWMA speeds whenever feed data changes.
  useEffect(() => {
    const jobs = query.data;
    if (!jobs) return;

    updateSpeeds(jobs);

    if (completedIdsRef.current === null) {
      // Seed initial completed set without firing spurious invalidations on mount.
      completedIdsRef.current = new Set(
        jobs.filter((j) => j.state === "completed").map((j) => j.id),
      );
      return;
    }

    const seenCompleted = completedIdsRef.current;
    const uniqueParents = new Map<string, { volumeId: string; dir: string }>();

    for (const job of jobs) {
      if (job.state !== "completed" || seenCompleted.has(job.id)) continue;
      seenCompleted.add(job.id);

      const destDir = parentPath(job.destination.logical_path);
      uniqueParents.set(`${job.destination.volume_id}\0${destDir}`, {
        volumeId: job.destination.volume_id,
        dir: destDir,
      });

      if (job.kind === "move") {
        const srcDir = parentPath(job.source.logical_path);
        uniqueParents.set(`${job.source.volume_id}\0${srcDir}`, {
          volumeId: job.source.volume_id,
          dir: srcDir,
        });
      }
    }

    for (const { volumeId, dir } of uniqueParents.values()) {
      void client.invalidateQueries({
        queryKey: queryKeys.entriesParent(volumeId, dir),
      });
    }
  }, [client, query.data, updateSpeeds]);

  // rAF + 100ms throttled progress ingestion for Tauri `Channel<TransferJob>`.
  const pendingUpdatesRef = useRef<Map<string, TransferJob>>(new Map());
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFlushMsRef = useRef(0);

  const flushProgress = useCallback(() => {
    if (flushTimerRef.current !== null) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (pendingUpdatesRef.current.size === 0) return;

    const batch = new Map(pendingUpdatesRef.current);
    pendingUpdatesRef.current.clear();
    lastFlushMsRef.current =
      typeof performance !== "undefined" ? performance.now() : Date.now();

    client.setQueryData<TransferJob[]>(queryKeys.transfers(), (prev) =>
      mergeTransferJobs(prev, batch),
    );
  }, [client]);

  const pushProgress = useCallback(
    (job: TransferJob) => {
      pendingUpdatesRef.current.set(job.id, job);
      if (isTerminalState(job.state)) {
        flushProgress();
        return;
      }

      if (flushTimerRef.current !== null || rafIdRef.current !== null) return;

      const now =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      const elapsed = now - lastFlushMsRef.current;
      const delay = Math.max(0, PROGRESS_FLUSH_MS - elapsed);

      const scheduleRaf = () => {
        if (typeof requestAnimationFrame !== "undefined") {
          rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            flushProgress();
          });
        } else {
          flushProgress();
        }
      };

      if (delay === 0) {
        scheduleRaf();
      } else {
        flushTimerRef.current = setTimeout(() => {
          flushTimerRef.current = null;
          scheduleRaf();
        }, delay);
      }
    },
    [flushProgress],
  );

  useEffect(() => {
    return () => {
      if (flushTimerRef.current !== null) clearTimeout(flushTimerRef.current);
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
    };
  }, []);

  const jobs = useMemo(() => query.data ?? [], [query.data]);
  const activeCount = useMemo(
    () => jobs.filter(activeTransfer).length,
    [jobs],
  );

  const getSpeed = useCallback(
    (jobId: string): number | null =>
      jobId in speeds ? speeds[jobId] : null,
    [speeds],
  );

  return {
    jobs,
    activeCount,
    speeds,
    getSpeed,
    pushProgress,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}
