import {
  ChevronLeft,
  Cloud,
  FolderOpen,
  HardDrive,
  Loader2,
  Network,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { isDesktopAvailable } from "@/lib/ipc";
import {
  Button,
  Checkbox,
  cn,
  Dialog,
  DialogBody,
  DialogFooter,
} from "@/ui";
import { errorMessage } from "./api";
import { RemoteForm } from "./RemoteStorageDialog";
import { s3Providers } from "./s3Providers";
import { S3Form } from "./S3StorageDialog";
import {
  isRemoteProtocol,
  RemoteProviderIcon,
  remoteProtocols,
  S3ProviderIcon,
} from "./StorageProvider";
import type { RemoteProtocol, S3Provider, Volume } from "./types";

type RemoteChoice = Exclude<RemoteProtocol, "ftps">;
type StorageChoice = S3Provider | RemoteChoice;

export function AddStorageDialog({
  mutation,
  submit,
  readOnly,
  setReadOnly,
  onClose,
  onSaved,
}: {
  mutation: { isPending: boolean; isError: boolean; error: unknown };
  submit: (event: FormEvent) => void;
  readOnly: boolean;
  setReadOnly: (value: boolean) => void;
  onClose: () => void;
  onSaved: (volume: Omit<Volume, "capabilities">) => void;
}) {
  const desktopAvailable = isDesktopAvailable();
  const [selected, setSelected] = useState<StorageChoice | null>(null);
  const [visited, setVisited] = useState<StorageChoice[]>([]);
  const [providerBusy, setProviderBusy] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const busy = mutation.isPending || providerBusy;

  useEffect(() => {
    if (selected) {
      bodyRef.current
        ?.querySelector<HTMLInputElement>(
          '[data-storage-detail-panel="true"]:not([hidden]) input',
        )
        ?.focus({
          preventScroll: window.matchMedia("(min-width: 681px)").matches,
        });
    }
  }, [selected]);

  function select(provider: StorageChoice) {
    setVisited((current) =>
      current.includes(provider) ? current : [...current, provider],
    );
    setSelected(provider);
  }

  function back() {
    const previous = selected;
    setSelected(null);
    requestAnimationFrame(() => {
      bodyRef.current
        ?.querySelector<HTMLButtonElement>(`[data-provider="${previous}"]`)
        ?.focus({ preventScroll: false });
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="添加存储位置"
      description={
        selected
          ? `配置 ${isRemoteProtocol(selected) ? remoteProtocols[selected].name : s3Providers[selected].name} 连接参数`
          : "选择本地目录、对象存储或远程文件服务器协议"
      }
      size={selected ? "xl" : "lg"}
      busy={busy}
    >
      <div
        ref={bodyRef}
        className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row"
      >
        {/* Left: provider catalog */}
        <form
          onSubmit={submit}
          className={cn(
            "flex min-h-0 flex-col overflow-y-auto px-5 py-4",
            selected
              ? "hidden w-full shrink-0 border-r border-subtle bg-canvas/40 md:flex md:w-[270px]"
              : "flex-1",
          )}
        >
          <fieldset
            disabled={busy}
            className="m-0 flex flex-1 flex-col gap-5 border-0 p-0"
          >
            {/* Local filesystem */}
            <section
              aria-labelledby="local-storage-heading"
              className="flex flex-col gap-2.5"
            >
              <h3
                id="local-storage-heading"
                className="flex items-center gap-1.5 text-[12px] font-semibold text-secondary"
              >
                <HardDrive size={14} strokeWidth={1.75} />
                本地文件系统
              </h3>
              <button
                type="submit"
                disabled={!desktopAvailable || busy}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-[var(--radius-md)] border border-default bg-surface px-3.5 py-3 text-left transition-colors duration-[var(--duration-fast)] hover:border-strong hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:pointer-events-none disabled:opacity-45",
                )}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-subtle bg-accent-soft text-accent-text"
                >
                  {mutation.isPending ? (
                    <Loader2 size={18} className="animate-spin" />
                  ) : (
                    <FolderOpen size={18} strokeWidth={1.75} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-primary">
                    {mutation.isPending ? "正在处理…" : "选择本地目录"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    挂载本机文件夹或外接硬盘
                  </div>
                </div>
              </button>
              <Checkbox
                checked={readOnly}
                onCheckedChange={setReadOnly}
                label="以只读方式添加"
              />
            </section>

            {/* S3 providers */}
            <section
              aria-labelledby="s3-storage-heading"
              className="flex flex-col gap-2.5"
            >
              <h3
                id="s3-storage-heading"
                className="flex items-center gap-1.5 text-[12px] font-semibold text-secondary"
              >
                <Cloud size={14} strokeWidth={1.75} />
                S3 对象存储
              </h3>
              <div
                className={cn(
                  "grid gap-2",
                  selected
                    ? "grid-cols-1"
                    : "grid-cols-2 sm:grid-cols-4",
                )}
              >
                {(Object.keys(s3Providers) as S3Provider[]).map((provider) => {
                  const isActive = selected === provider;
                  return (
                    <button
                      key={provider}
                      type="button"
                      data-provider={provider}
                      aria-pressed={isActive}
                      aria-controls={`storage-panel-${provider}`}
                      disabled={!desktopAvailable || busy}
                      onClick={() => select(provider)}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-[var(--radius-md)] border px-3 py-2.5 text-left transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:pointer-events-none disabled:opacity-45",
                        !selected && "flex-col items-center py-3.5 text-center",
                        isActive
                          ? "border-[var(--accent)] bg-accent-soft/50 text-primary"
                          : "border-default bg-surface text-primary hover:border-strong hover:bg-hover",
                      )}
                    >
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-subtle bg-subtle [&_img]:h-5 [&_img]:w-5 [&_img]:object-contain [&_svg]:h-4 [&_svg]:w-4">
                        <S3ProviderIcon provider={provider} />
                      </span>
                      <span className="truncate text-[12px] font-medium">
                        {s3Providers[provider].name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Remote protocols */}
            <section
              aria-labelledby="remote-storage-heading"
              className="flex flex-col gap-2.5"
            >
              <h3
                id="remote-storage-heading"
                className="flex items-center gap-1.5 text-[12px] font-semibold text-secondary"
              >
                <Network size={14} strokeWidth={1.75} />
                远程文件协议
              </h3>
              <div
                className={cn(
                  "grid gap-2",
                  selected
                    ? "grid-cols-1"
                    : "grid-cols-2 sm:grid-cols-3",
                )}
              >
                {(Object.keys(remoteProtocols) as RemoteChoice[]).map(
                  (protocol) => {
                    const isActive = selected === protocol;
                    return (
                      <button
                        key={protocol}
                        type="button"
                        data-provider={protocol}
                        aria-pressed={isActive}
                        aria-controls={`storage-panel-${protocol}`}
                        disabled={!desktopAvailable || busy}
                        onClick={() => select(protocol)}
                        className={cn(
                          "flex cursor-pointer items-center gap-2.5 rounded-[var(--radius-md)] border px-3 py-2.5 text-left transition-colors duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:pointer-events-none disabled:opacity-45",
                          !selected &&
                            "flex-col items-center py-3.5 text-center",
                          isActive
                            ? "border-[var(--accent)] bg-accent-soft/50 text-primary"
                            : "border-default bg-surface text-primary hover:border-strong hover:bg-hover",
                        )}
                      >
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-subtle bg-subtle text-secondary [&_svg]:h-4 [&_svg]:w-4">
                          <RemoteProviderIcon protocol={protocol} />
                        </span>
                        <span className="truncate text-[12px] font-medium">
                          {remoteProtocols[protocol].name}
                        </span>
                      </button>
                    );
                  },
                )}
              </div>
            </section>
          </fieldset>

          {!desktopAvailable ? (
            <p className="mt-4 rounded-[var(--radius-sm)] border border-[var(--warning)]/25 bg-warning-soft px-3 py-2 text-[12px] text-warning">
              当前处于非桌面环境，无法打开系统目录选择器。
            </p>
          ) : null}

          {mutation.isError ? (
            <p
              role="alert"
              className="mt-4 rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              {errorMessage(mutation.error)}
            </p>
          ) : null}
        </form>

        {/* Right: provider form panel */}
        {selected ? (
          <DialogBody className="flex flex-1 flex-col gap-3 px-5 py-4">
            <div className="flex items-center gap-2 md:hidden">
              <Button
                variant="ghost"
                size="xs"
                disabled={busy}
                leadingIcon={<ChevronLeft size={14} strokeWidth={1.75} />}
                onClick={back}
              >
                返回选择
              </Button>
            </div>
            {visited.map((provider) => {
              const remote = isRemoteProtocol(provider);
              return (
                <section
                  key={provider}
                  id={`storage-panel-${provider}`}
                  data-storage-detail-panel="true"
                  hidden={selected !== provider}
                  aria-labelledby={`storage-heading-${provider}`}
                  className="flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-subtle pb-2.5">
                    <h3
                      id={`storage-heading-${provider}`}
                      className="text-[14px] font-semibold text-primary"
                    >
                      {remote
                        ? remoteProtocols[provider].name
                        : s3Providers[provider].name}
                    </h3>
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={busy}
                      leadingIcon={<ChevronLeft size={13} strokeWidth={1.75} />}
                      onClick={back}
                    >
                      切换协议
                    </Button>
                  </div>
                  {remote ? (
                    <RemoteForm
                      protocol={provider}
                      embedded
                      externalBusy={mutation.isPending}
                      onBusyChange={setProviderBusy}
                      onClose={back}
                      onSaved={onSaved}
                    />
                  ) : (
                    <S3Form
                      provider={provider}
                      embedded
                      externalBusy={mutation.isPending}
                      onBusyChange={setProviderBusy}
                      onClose={back}
                      onSaved={onSaved}
                    />
                  )}
                </section>
              );
            })}
          </DialogBody>
        ) : null}
      </div>

      {!selected ? (
        <DialogFooter>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            取消
          </Button>
        </DialogFooter>
      ) : null}
    </Dialog>
  );
}
