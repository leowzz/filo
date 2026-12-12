import { reviewApi, type PhotoPreview } from "./photoApi";

export const previewAhead = 5;
export const previewBehind = 3;

const PREVIEW_BUDGET_BYTES = 256 * 1024 * 1024;
const PREVIEW_MAX_ITEMS = 80;
const ORIGINAL_MAX_ITEMS = 4;
const THUMBNAIL_BUDGET_BYTES = 24 * 1024 * 1024;
const THUMBNAIL_MAX_ITEMS = 240;

type Args = [string, boolean, boolean, boolean];
type Cached = {
  value: PhotoPreview;
  objectUrl: string | null;
  bytes: number;
  decoded?: unknown;
};
type Request = {
  key: string;
  args: Args;
  foreground: boolean;
  generation: number;
  promise: Promise<PhotoPreview>;
  resolve: (value: PhotoPreview) => void;
  reject: (error: unknown) => void;
};

export const photoPreviewKey = (
  id: string,
  original = false,
  thumbnail = false,
  rawOnly = false,
) => `${id}:${original}:${thumbnail}:${rawOnly}`;

const keyFor = (args: Args) => photoPreviewKey(...args);

function createPreviewObjectUrl(value: PhotoPreview): string | null {
  if (
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    typeof atob !== "function"
  ) {
    return null;
  }
  try {
    const binary = atob(value.content);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([bytes], { type: value.mime }));
  } catch {
    return null;
  }
}

function revokePreviewObjectUrl(url: string | null) {
  if (url && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(url);
  }
}

export function previewDataUrl(value: PhotoPreview): string {
  return `data:${value.mime};base64,${value.content}`;
}

async function decodePreview(value: PhotoPreview, objectUrl: string | null) {
  if (typeof Image === "undefined") return undefined;
  const image = new Image();
  image.src = objectUrl ?? previewDataUrl(value);
  await image.decode();
  return image;
}

function estimateBytes(value: PhotoPreview, decoded: boolean): number {
  // Base64 payload decoded to binary bytes is ~3/4 of content.length.
  const encodedBytes = Math.ceil((value.content.length * 3) / 4);
  if (!decoded) return encodedBytes;
  // Cap estimated decoded surface so 45MP+ originals never exceed the cache budget
  // and get silently dropped from the LRU cache.
  const pixelBytes = Math.min(value.width * value.height * 4, 64 * 1024 * 1024);
  return encodedBytes + pixelBytes;
}

export class PhotoPreviewCache {
  private cache = new Map<string, Cached>();
  private originals = new Map<string, Cached>();
  private thumbnails = new Map<string, Cached>();
  private requests = new Map<string, Request>();
  private queue: Request[] = [];
  private priorityKeys = new Set<string>();
  private currentPhotoId: string | null = null;
  private generation = 0;
  private running = 0;
  private background = 0;
  private thumbnailRunning = 0;
  private listeners = new Set<() => void>();
  private keyListeners = new Map<string, Set<() => void>>();

  constructor(
    private load = reviewApi.preview,
    private decode: (
      value: PhotoPreview,
      objectUrl: string | null,
    ) => Promise<unknown> = decodePreview,
  ) {}

  private bucketFor(args: Args): Map<string, Cached> {
    if (args[2]) return this.thumbnails;
    if (args[1]) return this.originals;
    return this.cache;
  }

  peek(id: string, original = false, thumbnail = false, rawOnly = false) {
    return this.bucketFor([id, original, thumbnail, rawOnly]).get(
      keyFor([id, original, thumbnail, rawOnly]),
    )?.value;
  }

  peekUrl(
    id: string,
    original = false,
    thumbnail = false,
    rawOnly = false,
  ): string | null {
    const cached = this.bucketFor([id, original, thumbnail, rawOnly]).get(
      keyFor([id, original, thumbnail, rawOnly]),
    );
    if (!cached) return null;
    return cached.objectUrl ?? previewDataUrl(cached.value);
  }

  get(id: string, original = false, thumbnail = false, rawOnly = false) {
    return this.request([id, original, thumbnail, rawOnly], !thumbnail);
  }

  /** Global subscription (used only by debug cache overlay). */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Key-scoped subscription so thumbnails and preview slots ONLY re-render
   * when their own cache entry changes (eliminates filmstrip re-render storms).
   */
  subscribeKey = (key: string, listener: () => void) => {
    let set = this.keyListeners.get(key);
    if (!set) {
      set = new Set();
      this.keyListeners.set(key, set);
    }
    set.add(listener);
    return () => {
      const listeners = this.keyListeners.get(key);
      if (!listeners) return;
      listeners.delete(listener);
      if (listeners.size === 0) {
        this.keyListeners.delete(key);
      }
    };
  };

  state(id: string, rawOnly: boolean) {
    const previewKey = keyFor([id, false, false, rawOnly]);
    const originalKey = keyFor([id, true, false, rawOnly]);
    if (this.cache.has(previewKey) || this.originals.has(originalKey)) {
      return "ready";
    }
    if (this.requests.has(previewKey) || this.requests.has(originalKey)) {
      return "pending";
    }
    return "empty";
  }

  private notifyKey(key: string, notifyGlobal: boolean) {
    const scoped = this.keyListeners.get(key);
    if (scoped) {
      for (const listener of scoped) listener();
    }
    if (notifyGlobal) {
      for (const listener of this.listeners) listener();
    }
  }

  private evictEntry(bucket: Map<string, Cached>, key: string) {
    const entry = bucket.get(key);
    if (!entry) return;
    bucket.delete(key);
    revokePreviewObjectUrl(entry.objectUrl);
  }

  private enforceBudget(
    bucket: Map<string, Cached>,
    maxBytes: number,
    maxItems: number,
    protectKey?: string,
  ) {
    let total = 0;
    for (const entry of bucket.values()) total += entry.bytes;

    // First evict oldest non-priority entries, then oldest non-protected entries if still over budget.
    const evictPass = (skipPriority: boolean) => {
      for (const key of bucket.keys()) {
        if (total <= maxBytes && bucket.size <= maxItems) break;
        if (key === protectKey) continue;
        if (skipPriority && this.priorityKeys.has(key)) continue;
        const entry = bucket.get(key);
        if (!entry) continue;
        total -= entry.bytes;
        this.evictEntry(bucket, key);
      }
    };

    if (total > maxBytes || bucket.size > maxItems) {
      evictPass(true);
    }
    if (total > maxBytes || bucket.size > maxItems) {
      evictPass(false);
    }
  }

  /**
   * Updates the prefetch window around `current` (`[index - 3, index + 5]`)
   * WITHOUT wiping already-cached LRU entries outside the window.
   */
  setWindow(ids: string[], current: string | null, rawOnly: boolean) {
    if (current !== this.currentPhotoId) {
      this.currentPhotoId = current;
      this.generation += 1;
    }

    const index = current ? ids.indexOf(current) : -1;
    const windowIds =
      index < 0
        ? []
        : ids.slice(
            Math.max(0, index - previewBehind),
            index + previewAhead + 1,
          );
    const ahead =
      index < 0 ? [] : ids.slice(index + 1, index + previewAhead + 1);
    const behind =
      index < 0
        ? []
        : ids.slice(Math.max(0, index - previewBehind), index).reverse();

    this.priorityKeys = new Set(
      windowIds.map((id) => keyFor([id, false, false, rawOnly])),
    );
    if (current) {
      this.priorityKeys.add(keyFor([current, true, false, rawOnly]));
    }

    const wantedQueue = new Set(this.priorityKeys);
    this.queue = this.queue.filter((request) => {
      // Keep thumbnail requests queued independently.
      if (request.args[2]) return true;
      if (wantedQueue.has(request.key)) {
        request.foreground = request.args[0] === current;
        return true;
      }
      this.requests.delete(request.key);
      request.reject(new Error("预览已移出预加载范围"));
      return false;
    });

    // Speculatively prefetch ahead first, then immediate behind neighbor.
    for (const id of [...ahead, ...behind.slice(0, 1)]) {
      void this.request([id, false, false, rawOnly], false).catch(() => {});
    }

    const orderMap = new Map<string, number>();
    if (current) orderMap.set(current, 0);
    ahead.forEach((id, offset) => orderMap.set(id, offset + 1));
    behind.forEach((id, offset) => orderMap.set(id, ahead.length + offset + 1));

    this.queue.sort((a, b) => {
      if (a.args[2] !== b.args[2]) return a.args[2] ? 1 : -1;
      if (a.foreground !== b.foreground) return a.foreground ? -1 : 1;
      return (orderMap.get(a.args[0]) ?? 999) - (orderMap.get(b.args[0]) ?? 999);
    });

    for (const listener of this.listeners) listener();
  }

  clearWindow() {
    this.generation += 1;
    this.currentPhotoId = null;
    this.priorityKeys.clear();
    for (const request of this.queue) {
      this.requests.delete(request.key);
      request.reject(new Error("已退出审图"));
    }
    this.queue = [];
    for (const key of [...this.originals.keys()]) {
      this.evictEntry(this.originals, key);
    }
    for (const key of [...this.cache.keys()]) {
      this.evictEntry(this.cache, key);
    }
    for (const listener of this.listeners) listener();
  }

  private request(args: Args, foreground: boolean): Promise<PhotoPreview> {
    const key = keyFor(args);
    const bucket = this.bucketFor(args);
    const cached = bucket.get(key);
    if (cached) {
      // Refresh LRU recency.
      bucket.delete(key);
      bucket.set(key, cached);
      return Promise.resolve(cached.value);
    }

    const pending = this.requests.get(key);
    if (pending) {
      if (foreground) {
        pending.foreground = true;
        pending.generation = this.generation;
      }
      queueMicrotask(() => this.drain());
      return pending.promise;
    }

    let resolve!: Request["resolve"];
    let reject!: Request["reject"];
    const promise = new Promise<PhotoPreview>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    const request: Request = {
      key,
      args,
      foreground,
      generation: this.generation,
      promise,
      resolve,
      reject,
    };
    this.requests.set(key, request);
    this.queue.push(request);
    if (!args[2]) {
      this.notifyKey(key, true);
    }
    // Let the active foreground photo promote before starting speculative prefetch.
    queueMicrotask(() => this.drain());
    return promise;
  }

  private drain() {
    for (;;) {
      let index =
        this.running < 2
          ? this.queue.findIndex(
              (request) => request.foreground && !request.args[2],
            )
          : -1;
      if (index < 0 && this.running < 2 && this.background === 0) {
        index = this.queue.findIndex((request) => !request.args[2]);
      }
      // Thumbnails run on their own concurrency lane and never starve foreground previews.
      if (index < 0 && this.thumbnailRunning < 2) {
        index = this.queue.findIndex((request) => request.args[2]);
      }
      if (index < 0) return;

      const request = this.queue.splice(index, 1)[0];
      const thumbnail = request.args[2];
      const background = !thumbnail && !request.foreground;
      if (thumbnail) this.thumbnailRunning += 1;
      else this.running += 1;
      if (background) this.background += 1;

      void this.run(request).finally(() => {
        if (thumbnail) this.thumbnailRunning -= 1;
        else this.running -= 1;
        if (background) this.background -= 1;
        this.requests.delete(request.key);
        this.notifyKey(request.key, !thumbnail);
        this.drain();
      });
    }
  }

  private async run(request: Request) {
    try {
      const value = await this.load(...request.args);
      const [, original, thumbnail] = request.args;

      // Drop preview work if the user already exited darkroom review.
      if (!thumbnail && this.currentPhotoId === null) {
        request.resolve(value);
        return;
      }

      const objectUrl = createPreviewObjectUrl(value);
      const decoded = thumbnail
        ? undefined
        : await this.decode(value, objectUrl).catch(() => undefined);

      // Re-check after async decode so exited darkroom sessions never leak Blob ObjectURLs.
      if (!thumbnail && this.currentPhotoId === null) {
        revokePreviewObjectUrl(objectUrl);
        request.resolve(value);
        return;
      }

      const bucket = this.bucketFor(request.args);
      const existing = bucket.get(request.key);
      if (existing) {
        revokePreviewObjectUrl(existing.objectUrl);
      }

      const bytes = estimateBytes(value, Boolean(decoded));
      bucket.delete(request.key);
      bucket.set(request.key, { value, objectUrl, bytes, decoded });

      if (thumbnail) {
        this.enforceBudget(
          this.thumbnails,
          THUMBNAIL_BUDGET_BYTES,
          THUMBNAIL_MAX_ITEMS,
          request.key,
        );
      } else if (original) {
        // Always retain active + recent originals regardless of megapixel count (e.g. 45MP Z8).
        this.enforceBudget(
          this.originals,
          Number.POSITIVE_INFINITY,
          ORIGINAL_MAX_ITEMS,
          request.key,
        );
      } else {
        this.enforceBudget(
          this.cache,
          PREVIEW_BUDGET_BYTES,
          PREVIEW_MAX_ITEMS,
          request.key,
        );
      }

      request.resolve(value);
    } catch (error) {
      request.reject(error);
    }
  }
}

export const photoPreviews = new PhotoPreviewCache();
export const photoPreview = (
  id: string,
  original = false,
  thumbnail = false,
  rawOnly = false,
) => photoPreviews.get(id, original, thumbnail, rawOnly);
