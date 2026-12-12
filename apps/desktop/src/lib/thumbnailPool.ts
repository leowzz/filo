export type ThumbnailPriority = "high" | "normal" | "low";

const PRIORITY_WEIGHT: Record<ThumbnailPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

type QueuedTask<T> = {
  id: number;
  key?: string;
  priority: ThumbnailPriority;
  signal?: AbortSignal;
  run: (signal?: AbortSignal) => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
  cleanupAbort?: () => void;
};

function createAbortError(): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException("Thumbnail request aborted", "AbortError");
  }
  const error = new Error("Thumbnail request aborted");
  error.name = "AbortError";
  return error;
}

/**
 * Bounded async concurrency pool for thumbnail/preview IPC requests.
 * Supports priority ordering, AbortSignal cancellation while queued, and
 * optional key-based in-flight deduplication so scrolling never fires
 * unbounded IPC storms.
 */
export class ThumbnailPool {
  private readonly concurrency: number;
  private active = 0;
  private seq = 0;
  private queue: QueuedTask<unknown>[] = [];
  private inFlight = new Map<string, Promise<unknown>>();

  constructor(concurrency: number) {
    this.concurrency = Math.max(1, Math.floor(concurrency));
  }

  get activeCount(): number {
    return this.active;
  }

  get queuedCount(): number {
    return this.queue.length;
  }

  enqueue<T>(
    run: (signal?: AbortSignal) => Promise<T>,
    options: {
      priority?: ThumbnailPriority;
      signal?: AbortSignal;
      key?: string;
    } = {},
  ): Promise<T> {
    const { priority = "normal", signal, key } = options;

    if (signal?.aborted) {
      return Promise.reject(createAbortError());
    }

    if (key) {
      const existing = this.inFlight.get(key) as Promise<T> | undefined;
      if (existing) {
        if (!signal) return existing;
        return new Promise<T>((resolve, reject) => {
          const onAbort = () => reject(createAbortError());
          signal.addEventListener("abort", onAbort, { once: true });
          existing.then(
            (value) => {
              signal.removeEventListener("abort", onAbort);
              resolve(value);
            },
            (error) => {
              signal.removeEventListener("abort", onAbort);
              reject(error);
            },
          );
        });
      }
    }

    const promise = new Promise<T>((resolve, reject) => {
      const task: QueuedTask<T> = {
        id: ++this.seq,
        key,
        priority,
        signal,
        run,
        resolve,
        reject,
      };

      if (signal) {
        const onAbort = () => {
          const idx = this.queue.indexOf(task as QueuedTask<unknown>);
          if (idx >= 0) {
            this.queue.splice(idx, 1);
            task.cleanupAbort?.();
            reject(createAbortError());
          }
        };
        signal.addEventListener("abort", onAbort, { once: true });
        task.cleanupAbort = () => signal.removeEventListener("abort", onAbort);
      }

      this.insertTask(task as QueuedTask<unknown>);
      this.pump();
    });

    if (key) {
      this.inFlight.set(key, promise);
      const clear = () => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      };
      promise.then(clear, clear);
    }

    return promise;
  }

  clearQueue(): void {
    const pending = this.queue.splice(0, this.queue.length);
    for (const task of pending) {
      task.cleanupAbort?.();
      task.reject(createAbortError());
    }
  }

  private insertTask(task: QueuedTask<unknown>): void {
    const weight = PRIORITY_WEIGHT[task.priority];
    let insertAt = this.queue.length;
    for (let i = 0; i < this.queue.length; i += 1) {
      if (PRIORITY_WEIGHT[this.queue[i].priority] > weight) {
        insertAt = i;
        break;
      }
    }
    this.queue.splice(insertAt, 0, task);
  }

  private pump(): void {
    while (this.active < this.concurrency && this.queue.length > 0) {
      const task = this.queue.shift()!;
      task.cleanupAbort?.();

      if (task.signal?.aborted) {
        task.reject(createAbortError());
        continue;
      }

      this.active += 1;
      Promise.resolve()
        .then(() => task.run(task.signal))
        .then(
          (result) => {
            task.resolve(result);
          },
          (error) => {
            task.reject(error);
          },
        )
        .finally(() => {
          this.active -= 1;
          this.pump();
        });
    }
  }
}

export const LOCAL_THUMBNAIL_CONCURRENCY = 4;
export const REMOTE_THUMBNAIL_CONCURRENCY = 2;

export const localThumbnailPool = new ThumbnailPool(
  LOCAL_THUMBNAIL_CONCURRENCY,
);
export const remoteThumbnailPool = new ThumbnailPool(
  REMOTE_THUMBNAIL_CONCURRENCY,
);

export function enqueueThumbnail<T>(
  run: (signal?: AbortSignal) => Promise<T>,
  options: {
    remote?: boolean;
    priority?: ThumbnailPriority;
    signal?: AbortSignal;
    key?: string;
  } = {},
): Promise<T> {
  const pool = options.remote ? remoteThumbnailPool : localThumbnailPool;
  return pool.enqueue(run, options);
}
