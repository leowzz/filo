import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Locator } from "@/types";
import {
  getIpcErrorMessage,
  ipcInvoke,
  isDesktopAvailable,
  queryKeys,
} from "@/lib";
import { useBrowserPrefsStore } from "@/stores";

export type UseDirectoryRefreshOptions = {
  parent: Locator;
  remote: boolean;
  active: boolean;
  /** Optional override for persisted auto-refresh preference. */
  enabled?: boolean;
  /** Base polling interval in ms (defaults to 5000ms local, 15000ms remote). */
  intervalMs?: number;
  /** Maximum exponential backoff delay in ms. Defaults to 120000ms. */
  maxBackoffMs?: number;
  /** Custom stamp fetcher (defaults to `ipcInvoke("directory_stamp")`). */
  fetchStamp?: (parent: Locator, signal: AbortSignal) => Promise<string>;
};

const LOCAL_POLL_MS = 5_000;
const REMOTE_POLL_MS = 15_000;
const DEFAULT_MAX_BACKOFF_MS = 120_000;

function defaultFetchStamp(
  parent: Locator,
  signal: AbortSignal,
): Promise<string> {
  return ipcInvoke<string>("directory_stamp", { parent }, { signal });
}

/**
 * Visibility-aware directory stamp poller with exponential backoff on errors
 * and targeted parent-only cache invalidation (never nukes global thumbnail
 * or preview caches).
 */
export function useDirectoryRefresh(options: UseDirectoryRefreshOptions) {
  const {
    parent,
    remote,
    active,
    enabled: enabledOverride,
    intervalMs,
    maxBackoffMs = DEFAULT_MAX_BACKOFF_MS,
    fetchStamp = defaultFetchStamp,
  } = options;

  const client = useQueryClient();
  const scope = remote ? "remote" : "local";
  const prefEnabled = useBrowserPrefsStore(
    (s) => s.autoRefreshEnabled[scope],
  );
  const setAutoRefresh = useBrowserPrefsStore((s) => s.setAutoRefresh);
  const enabled = enabledOverride ?? prefEnabled;

  const [error, setError] = useState("");
  const [consecutiveErrors, setConsecutiveErrors] = useState(0);
  const [retryTick, setRetryTick] = useState(0);

  const stampRef = useRef<string | null>(null);
  const fetchStampRef = useRef(fetchStamp);
  fetchStampRef.current = fetchStamp;

  const volumeId = parent.volume_id;
  const logicalPath = parent.logical_path;
  const versionId = parent.version_id;
  const baseInterval = intervalMs ?? (remote ? REMOTE_POLL_MS : LOCAL_POLL_MS);

  const setEnabled = useCallback(
    (value: boolean) => {
      setAutoRefresh(scope, value);
    },
    [scope, setAutoRefresh],
  );

  const retry = useCallback(() => {
    setError("");
    setConsecutiveErrors(0);
    setRetryTick((n) => n + 1);
  }, []);

  const refreshNow = useCallback(async () => {
    if (!volumeId) return;
    await client.invalidateQueries({
      queryKey: queryKeys.entriesParent(volumeId, logicalPath),
    });
  }, [client, volumeId, logicalPath]);

  useEffect(() => {
    if (!enabled || !active || !volumeId || !isDesktopAvailable()) {
      return;
    }

    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    let failures = 0;
    stampRef.current = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const scheduleNext = (delay: number) => {
      clearTimer();
      if (disposed) return;
      timer = setTimeout(() => {
        void poll();
      }, delay);
    };

    const poll = async () => {
      if (disposed) return;
      if (typeof document !== "undefined" && document.hidden) {
        return;
      }

      controller?.abort();
      controller = new AbortController();

      try {
        const nextStamp = await fetchStampRef.current(
          {
            volume_id: volumeId,
            logical_path: logicalPath,
            version_id: versionId,
          },
          controller.signal,
        );
        if (disposed) return;

        if (stampRef.current !== null && nextStamp !== stampRef.current) {
          // Targeted invalidation ONLY for this directory's entry queries.
          await client.invalidateQueries({
            queryKey: queryKeys.entriesParent(volumeId, logicalPath),
          });
        }
        stampRef.current = nextStamp;

        if (failures > 0) {
          failures = 0;
          setConsecutiveErrors(0);
          setError("");
        }
        scheduleNext(baseInterval);
      } catch (err) {
        if (disposed || controller.signal.aborted) return;
        failures += 1;
        setConsecutiveErrors(failures);
        setError(getIpcErrorMessage(err));
        const backoff = Math.min(
          maxBackoffMs,
          baseInterval * 2 ** Math.min(failures, 4),
        );
        scheduleNext(backoff);
      }
    };

    const onVisibilityChange = () => {
      if (disposed) return;
      if (document.hidden) {
        clearTimer();
        controller?.abort();
      } else {
        void poll();
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    void poll();

    return () => {
      disposed = true;
      clearTimer();
      controller?.abort();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [
    active,
    baseInterval,
    client,
    enabled,
    logicalPath,
    maxBackoffMs,
    retryTick,
    versionId,
    volumeId,
  ]);

  return {
    enabled,
    setEnabled,
    error,
    consecutiveErrors,
    retry,
    refreshNow,
  };
}
