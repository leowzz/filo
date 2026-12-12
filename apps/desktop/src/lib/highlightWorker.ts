const MAX_HIGHLIGHT_LENGTH = 200_000;
const HIGHLIGHT_TIMEOUT_MS = 3_000;
const MAX_CACHE_ENTRIES = 64;

type HighlightJob = {
  name: string;
  content: string;
  cacheKey: string;
  signal?: AbortSignal;
  resolve: (html: string | null) => void;
  cleanupAbort?: () => void;
};

let worker: Worker | null = null;
let activeJob: HighlightJob | null = null;
let activeTimer: ReturnType<typeof setTimeout> | null = null;
const queue: HighlightJob[] = [];
const resultCache = new Map<string, string | null>();

function makeCacheKey(name: string, content: string): string {
  return `${name}\0${content.length}\0${content}`;
}

function cacheSet(key: string, value: string | null): void {
  if (resultCache.has(key)) {
    resultCache.delete(key);
  }
  resultCache.set(key, value);
  if (resultCache.size > MAX_CACHE_ENTRIES) {
    const oldest = resultCache.keys().next().value;
    if (oldest !== undefined) resultCache.delete(oldest);
  }
}

function clearActiveTimer(): void {
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
}

function terminateWorker(): void {
  clearActiveTimer();
  if (worker) {
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
    worker = null;
  }
}

function ensureWorker(): Worker | null {
  if (worker) return worker;
  if (typeof Worker === "undefined") return null;
  try {
    const instance = new Worker(
      new URL("../textHighlight.worker.ts", import.meta.url),
      { type: "module" },
    );
    instance.onmessage = ({ data }: MessageEvent<string | null>) => {
      clearActiveTimer();
      const job = activeJob;
      activeJob = null;
      if (job) {
        job.cleanupAbort?.();
        const html = typeof data === "string" ? data : null;
        cacheSet(job.cacheKey, html);
        if (!job.signal?.aborted) {
          job.resolve(html);
        }
      }
      pumpQueue();
    };
    instance.onerror = () => {
      const job = activeJob;
      activeJob = null;
      terminateWorker();
      if (job) {
        job.cleanupAbort?.();
        if (!job.signal?.aborted) {
          job.resolve(null);
        }
      }
      pumpQueue();
    };
    worker = instance;
    return worker;
  } catch {
    return null;
  }
}

function pumpQueue(): void {
  if (activeJob || queue.length === 0) return;

  while (queue.length > 0) {
    const next = queue.shift()!;
    if (next.signal?.aborted) {
      next.cleanupAbort?.();
      next.resolve(null);
      continue;
    }

    if (resultCache.has(next.cacheKey)) {
      next.cleanupAbort?.();
      next.resolve(resultCache.get(next.cacheKey) ?? null);
      continue;
    }

    const instance = ensureWorker();
    if (!instance) {
      next.cleanupAbort?.();
      next.resolve(null);
      continue;
    }

    activeJob = next;
    activeTimer = setTimeout(() => {
      const timedOut = activeJob;
      activeJob = null;
      terminateWorker();
      if (timedOut) {
        timedOut.cleanupAbort?.();
        if (!timedOut.signal?.aborted) {
          timedOut.resolve(null);
        }
      }
      pumpQueue();
    }, HIGHLIGHT_TIMEOUT_MS);

    try {
      instance.postMessage({ name: next.name, content: next.content });
      return;
    } catch {
      clearActiveTimer();
      activeJob = null;
      terminateWorker();
      next.cleanupAbort?.();
      next.resolve(null);
    }
  }
}

/**
 * Syntax-highlight source text via a single shared Web Worker.
 * Serializes work over the worker, caches recent results, respects AbortSignal,
 * and falls back gracefully to `null` (plain text) on timeout or huge inputs.
 */
export function highlightCode(
  name: string,
  content: string,
  signal?: AbortSignal,
): Promise<string | null> {
  if (!content || content.length > MAX_HIGHLIGHT_LENGTH || signal?.aborted) {
    return Promise.resolve(null);
  }

  const cacheKey = makeCacheKey(name, content);
  if (resultCache.has(cacheKey)) {
    const cached = resultCache.get(cacheKey) ?? null;
    // Refresh LRU position
    resultCache.delete(cacheKey);
    resultCache.set(cacheKey, cached);
    return Promise.resolve(cached);
  }

  return new Promise<string | null>((resolve) => {
    const job: HighlightJob = {
      name,
      content,
      cacheKey,
      signal,
      resolve,
    };

    if (signal) {
      const onAbort = () => {
        const idx = queue.indexOf(job);
        if (idx >= 0) {
          queue.splice(idx, 1);
          job.cleanupAbort?.();
          resolve(null);
        } else if (activeJob === job) {
          // Resolve caller immediately; worker message handler ignores aborted job.
          resolve(null);
        }
      };
      signal.addEventListener("abort", onAbort, { once: true });
      job.cleanupAbort = () => signal.removeEventListener("abort", onAbort);
    }

    queue.push(job);
    pumpQueue();
  });
}

/** Terminate the singleton highlight worker and clear cached results. */
export function disposeHighlightWorker(): void {
  terminateWorker();
  if (activeJob) {
    activeJob.cleanupAbort?.();
    activeJob.resolve(null);
    activeJob = null;
  }
  while (queue.length > 0) {
    const pending = queue.shift()!;
    pending.cleanupAbort?.();
    pending.resolve(null);
  }
  resultCache.clear();
}
