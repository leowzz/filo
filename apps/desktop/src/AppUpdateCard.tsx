import { Download, RefreshCw, RotateCcw } from "lucide-react";
import { Badge, Button, Dialog, DialogBody, Progress } from "@/ui";
import type { AppUpdater } from "./useAppUpdater";

export function UpdateProgressDialog({ updater }: { updater: AppUpdater }) {
  const isInstalling = updater.phase === "installing";

  return (
    <Dialog
      open
      onClose={() => {}}
      busy
      showCloseButton={false}
      closeOnBackdropClick={false}
      size="sm"
      title={isInstalling ? "正在安装更新…" : "正在下载更新…"}
      description="完成后将重启 Filo，请保持应用打开。"
    >
      <DialogBody className="flex flex-col gap-3">
        <Progress
          value={updater.progress}
          max={100}
          indeterminate={isInstalling}
          size="md"
          tone="accent"
          label={isInstalling ? "应用安装包" : "下载进度"}
          showValue={!isInstalling}
        />
      </DialogBody>
    </Dialog>
  );
}

export function AppUpdateCard({ updater }: { updater: AppUpdater }) {
  const statusText = !updater.enabled
    ? "开发与浏览器预览模式不检查更新。"
    : updater.phase === "checking"
      ? "正在检查更新…"
      : updater.phase === "current"
        ? "当前已是最新版本。"
        : updater.phase === "restart"
          ? "更新已安装，请重启 Filo 以应用新版本。"
          : updater.availableVersion
            ? `发现新版本 ${updater.availableVersion}，安装后将重启 Filo。`
            : "启动后自动检查更新，安装前会征求你的确认。";

  return (
    <section className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-3">
        <div className="flex items-center gap-2">
          <Download size={15} strokeWidth={1.75} className="text-secondary" />
          <h2 className="text-[13px] font-semibold text-primary">软件更新</h2>
        </div>
        <Badge tone="neutral" className="font-mono">
          Filo {updater.version}
        </Badge>
      </div>

      <div className="flex flex-col gap-3 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-medium text-primary">
                版本状态
              </span>
              {updater.availableVersion ? (
                <Badge size="xs" tone="accent">
                  新版本 {updater.availableVersion}
                </Badge>
              ) : updater.phase === "current" ? (
                <Badge size="xs" tone="success">
                  最新
                </Badge>
              ) : null}
            </div>
            <p role="status" className="mt-0.5 text-[12px] text-secondary">
              {statusText}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {updater.phase === "restart" ? (
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<RotateCcw size={14} strokeWidth={1.75} />}
                onClick={() => void updater.restart()}
              >
                重启 Filo
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={updater.phase === "checking"}
                  disabled={!updater.enabled || updater.busy}
                  leadingIcon={<RefreshCw size={13} strokeWidth={1.75} />}
                  onClick={() => void updater.check()}
                >
                  检查更新
                </Button>
                {updater.availableVersion ? (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={updater.busy || updater.phase === "checking"}
                    leadingIcon={<Download size={13} strokeWidth={1.75} />}
                    onClick={() => void updater.install()}
                  >
                    安装并重启
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </div>

        {updater.error ? (
          <p
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
          >
            {updater.error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
