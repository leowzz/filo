import {
  Channel,
  invoke as tauriInvoke,
  isTauri as tauriIsTauri,
} from "@tauri-apps/api/core";

export type NormalizedIpcError = {
  code: string;
  message: string;
  credentialRef?: string;
  raw: unknown;
};

export class IpcError extends Error {
  readonly code: string;
  readonly credentialRef?: string;
  readonly raw: unknown;

  constructor(normalized: NormalizedIpcError) {
    super(normalized.message);
    this.name = "IpcError";
    this.code = normalized.code;
    this.credentialRef = normalized.credentialRef;
    this.raw = normalized.raw;
  }
}

export type CredentialRetryContext =
  | { kind: "unlock" }
  | { kind: "connection"; reference: string };

export type CredentialRetryHandler = (
  context: CredentialRetryContext,
) => Promise<void>;

let credentialRetryHandler: CredentialRetryHandler | null = null;

/**
 * Register the UI prompt handler that unlocks credentials or asks for
 * missing connection secrets when the backend returns `credentials_locked`
 * or `credentials_required`.
 */
export function setCredentialRetryHandler(
  handler: CredentialRetryHandler | null,
): void {
  credentialRetryHandler = handler;
}

export function isTauri(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return tauriIsTauri();
  } catch {
    return false;
  }
}

/**
 * Dev-only browser mock mode: enabled when running Vite in a regular browser
 * (`import.meta.env.DEV && !isTauri()`, unless `?mock=0`), or explicitly
 * requested via `?mock=1` / `?mock=true` (for Playwright / E2E verification).
 */
export function isMockMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get("mock");
    if (param === "1" || param === "true") return true;
    if (param === "0" || param === "false") return false;
  } catch {
    // Ignore restricted location access.
  }
  return Boolean(import.meta.env.DEV) && !isTauri();
}

export function isDesktopAvailable(): boolean {
  return isTauri() || isMockMode();
}

export function normalizeIpcError(error: unknown): NormalizedIpcError {
  if (error instanceof IpcError) {
    return {
      code: error.code,
      message: error.message,
      credentialRef: error.credentialRef,
      raw: error.raw,
    };
  }
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    const code =
      typeof record.code === "string" && record.code
        ? record.code
        : error instanceof Error && error.name === "AbortError"
          ? "aborted"
          : "ipc_error";
    const message =
      typeof record.message === "string" && record.message
        ? record.message
        : error instanceof Error && error.message
          ? error.message
          : "操作失败，请重试";
    const credentialRef =
      typeof record.credential_ref === "string"
        ? record.credential_ref
        : typeof record.credentialRef === "string"
          ? record.credentialRef
          : undefined;
    return { code, message, credentialRef, raw: error };
  }
  if (typeof error === "string" && error.trim()) {
    return { code: "ipc_error", message: error, raw: error };
  }
  return { code: "unknown", message: "操作失败，请重试", raw: error };
}

export function getIpcErrorMessage(error: unknown): string {
  return normalizeIpcError(error).message;
}

export type IpcInvokeOptions = {
  timeoutMs?: number;
  timeoutMessage?: string;
  signal?: AbortSignal;
};

function createAbortIpcError(): IpcError {
  return new IpcError({
    code: "aborted",
    message: "操作已取消",
    raw: null,
  });
}

function raceWithAbortAndTimeout<T>(
  promise: Promise<T>,
  options?: IpcInvokeOptions,
): Promise<T> {
  const { timeoutMs, timeoutMessage, signal } = options ?? {};
  if (!timeoutMs && !signal) return promise;

  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortIpcError());
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      if (timer !== undefined) clearTimeout(timer);
      reject(createAbortIpcError());
    };

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    if (timeoutMs && timeoutMs > 0) {
      timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        reject(
          new IpcError({
            code: "timeout",
            message: timeoutMessage ?? "请求超时，请稍后重试",
            raw: null,
          }),
        );
      }, timeoutMs);
    }

    promise.then(
      (value) => {
        if (timer !== undefined) clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        if (timer !== undefined) clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/**
 * Unified Filo IPC invoker.
 * - Routes to the lazy dev/browser mock backend when `isMockMode()` is true.
 * - Handles `credentials_locked` / `credentials_required` retries transparently
 *   via the registered credential retry handler (excluding prompt time from timeouts).
 * - Normalizes all backend/transport errors into structured `IpcError` instances.
 */
export async function ipcInvoke<T>(
  command: string,
  args?: Record<string, unknown>,
  options?: IpcInvokeOptions,
): Promise<T> {
  if (options?.signal?.aborted) {
    throw createAbortIpcError();
  }

  if (isMockMode()) {
    const { mockInvoke } = await import("@/mocks/tauriMock");
    try {
      return await raceWithAbortAndTimeout(
        mockInvoke<T>(command, args),
        options,
      );
    } catch (error) {
      throw new IpcError(normalizeIpcError(error));
    }
  }

  if (!isTauri()) {
    throw new IpcError({
      code: "not_tauri",
      message: "当前处于浏览器预览模式，此功能仅在桌面应用中可用",
      raw: null,
    });
  }

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await raceWithAbortAndTimeout(
        tauriInvoke<T>(command, args),
        options,
      );
    } catch (error) {
      const normalized = normalizeIpcError(error);
      if (attempt >= 3 || !credentialRetryHandler) {
        throw new IpcError(normalized);
      }

      if (normalized.code === "credentials_locked") {
        const status = await tauriInvoke<{ locked: boolean }>(
          "get_credential_settings",
        );
        if (status.locked) {
          await credentialRetryHandler({ kind: "unlock" });
        }
        continue;
      }

      if (
        normalized.code === "credentials_required" &&
        normalized.credentialRef
      ) {
        await credentialRetryHandler({
          kind: "connection",
          reference: normalized.credentialRef,
        });
        continue;
      }

      throw new IpcError(normalized);
    }
  }
}

export type IpcChannel<T> = Channel<T> | { onmessage: ((payload: T) => void) | null };

/**
 * Create a Tauri progress `Channel<T>` in desktop mode, or a compatible
 * lightweight channel object in browser mock mode.
 */
export function createIpcChannel<T>(
  onMessage: (payload: T) => void,
): IpcChannel<T> {
  if (isTauri() && !isMockMode()) {
    const channel = new Channel<T>();
    channel.onmessage = onMessage;
    return channel;
  }
  return { onmessage: onMessage };
}
