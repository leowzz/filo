import { create } from "zustand";
import { ipcInvoke, setCredentialRetryHandler } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";

type CredentialRequest =
  | { key: string; kind: "unlock" }
  | { key: string; kind: "connection"; reference: string };
type Pending = {
  request: CredentialRequest;
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
};

const pending: Pending[] = [];

export const useCredentialPrompt = create<{
  request: CredentialRequest | null;
}>(() => ({ request: null }));

export function requestCredentialAccess(reference?: string): Promise<void> {
  const key = reference ? `connection:${reference}` : "unlock";
  const existing = pending.find((item) => item.request.key === key);
  if (existing) return existing.promise;
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  const request: CredentialRequest = reference
    ? { key, kind: "connection", reference }
    : { key, kind: "unlock" };
  pending.push({ request, promise, resolve, reject });
  if (pending.length === 1) useCredentialPrompt.setState({ request });
  return promise;
}

export function finishCredentialAccess(success: boolean) {
  const current = pending.shift();
  useCredentialPrompt.setState({ request: pending[0]?.request ?? null });
  if (success) current?.resolve();
  else current?.reject(new Error("已取消凭据输入"));
}

// Register the prompt bridge once so `@/lib/ipc`'s retry loop handles both
// `credentials_locked` and `credentials_required` transparently in Tauri.
setCredentialRetryHandler(async (context) => {
  if (context.kind === "unlock") {
    await requestCredentialAccess();
  } else {
    await requestCredentialAccess(context.reference);
  }
});

// Unified IPC bridge: routes through `@/lib/ipc` so dev browser / `?mock=1`
// gets live mock data while real Tauri runtime retains full credential retry
// and timeout semantics.
export async function credentialInvoke<T>(
  command: string,
  args?: Record<string, unknown>,
  timeout?: { ms: number; message: string },
  signal?: AbortSignal,
): Promise<T> {
  return ipcInvoke<T>(command, args, {
    timeoutMs: timeout?.ms,
    timeoutMessage: timeout?.message,
    signal,
  });
}

export type CredentialMode = "plain" | "master" | "memory";
export type CredentialStatus = {
  mode: CredentialMode;
  locked: boolean;
  legacy_import_available: boolean;
};

export const credentialSettingsKey = [...queryKeys.credentialSettings()];

export const credentialApi = {
  status: () => ipcInvoke<CredentialStatus>("get_credential_settings"),
  configure: (
    mode: CredentialMode,
    password: string,
    currentPassword: string,
  ) =>
    ipcInvoke<CredentialStatus>("save_credential_settings", {
      mode,
      password: password || null,
      currentPassword: currentPassword || null,
    }),
  unlock: (password: string) =>
    ipcInvoke<CredentialStatus>("unlock_credentials", { password }),
  reset: () =>
    ipcInvoke<CredentialStatus>("reset_credentials", { confirmed: true }),
  importLegacy: () => credentialInvoke<number>("import_legacy_credentials"),
};
