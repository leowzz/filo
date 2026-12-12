import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  FolderInput,
  FolderOpen,
  HardDrive,
  MemoryStick,
  RefreshCw,
  ShieldCheck,
  Square,
} from "lucide-react";
import { formatBytes, formatSpeed } from "@/lib/format";
import { getIpcErrorMessage, isDesktopAvailable } from "@/lib/ipc";
import {
  cancelCardCopy,
  copyLocalDirectory,
  listRemovableVolumes,
  listenCardCopyProgress,
  pickPhotoDirectory,
  type CardCopyConflictPolicy,
  type CardCopyProgress,
  type CopyDirectoryResult,
  type RemovableVolume,
} from "./photoApi";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  EmptyState,
  Input,
  Progress,
  SegmentedControl,
  Switch,
} from "@/ui";

const settingsKey = "filo.card-copy-settings";

export type SubfolderMode = "none" | "date" | "custom";

export type CardCopySettings = {
  sourceRelative: string;
  destination: string;
  autoPrompt: boolean;
  conflictPolicy?: CardCopyConflictPolicy;
  subfolderMode?: SubfolderMode;
  customSubfolder?: string;
};

function defaultDestinationForPlatform(): string {
  if (typeof navigator !== "undefined" && navigator.platform.toLowerCase().includes("win")) {
    return "Y:\\Camera";
  }
  return "/Users/leo/Pictures/FiloImports";
}

const defaultSettings: Required<CardCopySettings> = {
  sourceRelative: "DCIM",
  destination: defaultDestinationForPlatform(),
  autoPrompt: true,
  conflictPolicy: "skip_identical",
  subfolderMode: "date",
  customSubfolder: "",
};

export function loadCardCopySettings(): CardCopySettings {
  if (typeof localStorage === "undefined") return { ...defaultSettings };
  try {
    const value = JSON.parse(localStorage.getItem(settingsKey) ?? "null") as
      | Partial<CardCopySettings>
      | null;
    const conflictPolicy: CardCopyConflictPolicy =
      value?.conflictPolicy === "rename" ||
      value?.conflictPolicy === "overwrite" ||
      value?.conflictPolicy === "skip_identical"
        ? value.conflictPolicy
        : defaultSettings.conflictPolicy;
    const subfolderMode: SubfolderMode =
      value?.subfolderMode === "none" ||
      value?.subfolderMode === "date" ||
      value?.subfolderMode === "custom"
        ? value.subfolderMode
        : defaultSettings.subfolderMode;
    return {
      sourceRelative:
        typeof value?.sourceRelative === "string"
          ? value.sourceRelative
          : defaultSettings.sourceRelative,
      destination:
        typeof value?.destination === "string"
          ? value.destination
          : defaultSettings.destination,
      autoPrompt: value?.autoPrompt !== false,
      conflictPolicy,
      subfolderMode,
      customSubfolder:
        typeof value?.customSubfolder === "string"
          ? value.customSubfolder
          : defaultSettings.customSubfolder,
    };
  } catch {
    return { ...defaultSettings };
  }
}

function saveCardCopySettings(settings: CardCopySettings) {
  localStorage.setItem(settingsKey, JSON.stringify(settings));
}

function isWindowsPath(path: string): boolean {
  return /^[A-Za-z]:/.test(path) || path.includes("\\");
}

function todayStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function sanitizeSubfolderName(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/^\.+|\.+$/g, "");
}

function joinNativePath(base: string, relative: string): string {
  const trimmedBase = base.trim();
  const trimmedRel = relative.trim();
  if (!trimmedRel) return trimmedBase;
  const win = isWindowsPath(trimmedBase);
  const sep = win ? "\\" : "/";
  const cleanBase = trimmedBase.replace(/[\\/]+$/, "");
  const cleanRel = trimmedRel
    .replace(/[\\/]+/g, sep)
    .replace(/^[\\/]+|[\\/]+$/g, "");
  if (!cleanRel) return win && /^[A-Za-z]:$/.test(cleanBase) ? `${cleanBase}\\` : cleanBase;
  return `${cleanBase}${sep}${cleanRel}`;
}

function resolveVolumeSourcePath(volume: RemovableVolume, relative: string): string {
  const trimmed = relative.trim();
  if (!trimmed) return volume.path;
  if (/^[A-Za-z]:/.test(trimmed) || trimmed.startsWith("/")) {
    throw new Error("源目录请填写卡内相对路径，例如 DCIM");
  }
  const parts = trimmed.split(/[\\/]+/).filter(Boolean);
  if (parts.some((part) => part === ".." || part === ".")) {
    throw new Error("源目录不能包含 . 或 ..");
  }
  return joinNativePath(volume.path, parts.join("/"));
}

function resolveDestinationPath(settings: CardCopySettings): string {
  const base = settings.destination.trim();
  if (!base) return "";
  const mode = settings.subfolderMode ?? "none";
  if (mode === "date") {
    return joinNativePath(base, todayStamp());
  }
  if (mode === "custom") {
    const folder = sanitizeSubfolderName(settings.customSubfolder ?? "");
    return folder ? joinNativePath(base, folder) : base;
  }
  return base;
}

function formatVolumeTitle(volume: RemovableVolume): string {
  if (/^[A-Za-z]:/.test(volume.path)) {
    const drive = volume.drive_letter.replace(/:$/, "");
    return `${drive}:\\ ${volume.label || "可移动设备"}`;
  }
  return volume.label || volume.drive_letter || "可移动存储卡";
}

function displaySourcePathSafe(volume: RemovableVolume, relative: string): string {
  try {
    return resolveVolumeSourcePath(volume, relative);
  } catch {
    return "源目录配置无效";
  }
}

const CONFLICT_OPTIONS: Array<{
  value: CardCopyConflictPolicy;
  label: string;
  title: string;
}> = [
  {
    value: "skip_identical",
    label: "跳过相同文件 (推荐)",
    title: "大小与修改时间一致时跳过，内容不同时自动重命名保留",
  },
  {
    value: "rename",
    label: "重命名保留",
    title: "遇到同名文件自动追加序号，绝不覆盖目标文件",
  },
  {
    value: "overwrite",
    label: "覆盖同名",
    title: "通过临时文件校验后原子替换同名目标文件",
  },
];

const SUBFOLDER_OPTIONS: Array<{ value: SubfolderMode; label: string }> = [
  { value: "none", label: "直接写入目标" },
  { value: "date", label: "按今日日期子目录" },
  { value: "custom", label: "自定义批次名" },
];

function useCardCopyRunner() {
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<CardCopyProgress | null>(null);
  const [speedBps, setSpeedBps] = useState<number | null>(null);
  const [result, setResult] = useState<CopyDirectoryResult | null>(null);
  const [error, setError] = useState("");
  const activeRequestId = useRef<string | null>(null);
  const startedAtRef = useRef<number>(0);

  const reset = useCallback(() => {
    setResult(null);
    setError("");
    setProgress(null);
    setSpeedBps(null);
  }, []);

  const run = useCallback(
    async (
      source: string,
      destination: string,
      policy: CardCopyConflictPolicy,
    ) => {
      if (activeRequestId.current) return null;
      const requestId = crypto.randomUUID();
      activeRequestId.current = requestId;
      startedAtRef.current = performance.now();
      setBusy(true);
      setCancelling(false);
      setError("");
      setResult(null);
      setProgress(null);
      setSpeedBps(null);

      let unlisten: (() => void) | null = null;
      try {
        unlisten = await listenCardCopyProgress((payload) => {
          if (payload.request_id !== requestId) return;
          setProgress(payload);
          const elapsedSec = Math.max(
            0.15,
            (performance.now() - startedAtRef.current) / 1000,
          );
          if (payload.copied_bytes > 0) {
            setSpeedBps(payload.copied_bytes / elapsedSec);
          }
        });
        const copyResult = await copyLocalDirectory(
          source,
          destination,
          policy,
          requestId,
        );
        setResult(copyResult);
        return copyResult;
      } catch (err) {
        setError(getIpcErrorMessage(err));
        return null;
      } finally {
        unlisten?.();
        activeRequestId.current = null;
        setBusy(false);
        setCancelling(false);
      }
    },
    [],
  );

  const cancel = useCallback(async () => {
    const id = activeRequestId.current;
    if (!id || cancelling) return;
    setCancelling(true);
    try {
      await cancelCardCopy(id);
    } catch (err) {
      setError(getIpcErrorMessage(err));
      setCancelling(false);
    }
  }, [cancelling]);

  return {
    busy,
    cancelling,
    progress,
    speedBps,
    result,
    error,
    run,
    cancel,
    reset,
  };
}

function CopySummaryBanner({ result }: { result: CopyDirectoryResult }) {
  const cancelled = Boolean(result.cancelled);
  return (
    <div
      role="status"
      className={
        cancelled
          ? "flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--warning)]/35 bg-warning-soft px-3.5 py-3 text-[12.5px] text-primary"
          : "flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--success)]/35 bg-success-soft px-3.5 py-3 text-[12.5px] text-primary"
      }
    >
      <div
        className={
          cancelled
            ? "flex items-center gap-2 font-medium text-warning"
            : "flex items-center gap-2 font-medium text-success"
        }
      >
        {cancelled ? (
          <AlertTriangle size={16} aria-hidden="true" />
        ) : (
          <CheckCircle2 size={16} aria-hidden="true" />
        )}
        <span>
          {cancelled ? "拷卡已取消（已完成文件已保留）" : "安全拷卡完成"}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-secondary tabular-nums">
        <span>
          已复制 <strong className="text-primary">{result.files}</strong> 个文件（
          {formatBytes(result.bytes)}）
        </span>
        <span>
          跳过相同 <strong className="text-primary">{result.skipped}</strong> 个
        </span>
        <span>
          自动重命名 <strong className="text-primary">{result.renamed}</strong> 个
        </span>
        {result.overwritten > 0 ? (
          <span>
            覆盖 <strong className="text-primary">{result.overwritten}</strong> 个
          </span>
        ) : null}
      </div>
    </div>
  );
}

function CopyProgressCard({
  sourceLabel,
  destination,
  progress,
  speedBps,
  cancelling,
  onCancel,
}: {
  sourceLabel?: string;
  destination?: string;
  progress: CardCopyProgress | null;
  speedBps: number | null;
  cancelling: boolean;
  onCancel: () => void;
}) {
  const totalBytes = progress?.total_bytes ?? 0;
  const copiedBytes = progress?.copied_bytes ?? 0;
  const totalFiles = progress?.total_files ?? 0;
  const completedFiles = progress?.completed_files ?? 0;
  const determinate = totalBytes > 0 || totalFiles > 0;

  return (
    <div
      role="status"
      className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-default bg-subtle/70 px-3.5 py-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-[12.5px] font-medium text-primary tabular-nums">
            {cancelling
              ? "正在安全取消（等待当前文件收尾）…"
              : progress
                ? `正在拷卡 · ${completedFiles} / ${totalFiles} 个文件`
                : "正在扫描源目录与规划拷贝…"}
          </span>
          {sourceLabel && destination ? (
            <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-secondary">
              <span className="shrink-0 font-medium text-primary">
                {sourceLabel}
              </span>
              <ArrowRight size={12} className="shrink-0 text-muted" />
              <code className="min-w-0 truncate font-mono text-[11px] text-muted">
                {destination}
              </code>
            </div>
          ) : null}
        </div>
        <Button
          variant="danger"
          size="xs"
          loading={cancelling}
          leadingIcon={<Square size={11} fill="currentColor" />}
          onClick={onCancel}
          className="shrink-0"
        >
          取消拷卡
        </Button>
      </div>

      <Progress
        size="md"
        indeterminate={!determinate}
        value={totalBytes > 0 ? copiedBytes : completedFiles}
        max={totalBytes > 0 ? totalBytes : Math.max(1, totalFiles)}
        showValue={determinate}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted tabular-nums">
        <span className="min-w-0 flex-1 truncate font-mono">
          {progress?.current_file || "准备文件中…"}
        </span>
        <span className="shrink-0 font-mono">
          {totalBytes > 0
            ? `${formatBytes(copiedBytes)} / ${formatBytes(totalBytes)}`
            : null}
          {speedBps ? ` · ${formatSpeed(speedBps)}` : null}
        </span>
      </div>
    </div>
  );
}

export function PhotoImportPage() {
  const desktopAvailable = isDesktopAvailable();
  const [settings, setSettings] = useState<CardCopySettings>(loadCardCopySettings);
  const [saved, setSaved] = useState(false);
  const [volumes, setVolumes] = useState<RemovableVolume[]>([]);
  const [loading, setLoading] = useState(false);
  const [deviceError, setDeviceError] = useState("");
  const [manualSource, setManualSource] = useState("");
  const [activeSourceLabel, setActiveSourceLabel] = useState("");
  const [pickingDir, setPickingDir] = useState<"source" | "dest" | null>(null);
  const runner = useCardCopyRunner();

  const refresh = useCallback(async () => {
    setLoading(true);
    setDeviceError("");
    try {
      setVolumes(await listRemovableVolumes());
    } catch (err) {
      setDeviceError(getIpcErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (desktopAvailable) void refresh();
  }, [desktopAvailable, refresh]);

  const conflictPolicy: CardCopyConflictPolicy =
    settings.conflictPolicy ?? "skip_identical";
  const subfolderMode: SubfolderMode = settings.subfolderMode ?? "none";

  const effectiveDestination = useMemo(
    () => resolveDestinationPath(settings),
    [settings],
  );

  const relativeValid =
    !settings.sourceRelative.includes("..") &&
    !/^[A-Za-z]:/.test(settings.sourceRelative.trim()) &&
    !settings.sourceRelative.trim().startsWith("/");

  const settingsValid =
    relativeValid && settings.destination.trim().length > 0;

  const updateSettings = (patch: Partial<CardCopySettings>) => {
    setSettings((old) => ({ ...old, ...patch }));
    setSaved(false);
  };

  const pickDirectoryFor = async (target: "source" | "dest") => {
    setPickingDir(target);
    try {
      const picked = await pickPhotoDirectory(
        target === "source",
        target === "source" ? "选择要拷贝的存储卡或源目录" : "选择拷卡目标目录",
      );
      if (!picked) return;
      if (target === "source") {
        setManualSource(picked.path);
      } else {
        updateSettings({ destination: picked.path });
      }
    } catch (err) {
      setDeviceError(getIpcErrorMessage(err));
    } finally {
      setPickingDir(null);
    }
  };

  const startCopy = async (source: string, label: string) => {
    if (!effectiveDestination) {
      setDeviceError("请先配置或选择目标目录");
      return;
    }
    setActiveSourceLabel(label);
    await runner.run(source, effectiveDestination, conflictPolicy);
  };

  return (
    <section className="flex h-full flex-col overflow-y-auto bg-canvas">
      <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5 px-6 py-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-4">
          <div className="flex flex-col gap-1">
            <h1 className="flex items-center gap-2 text-[17px] font-semibold tracking-tight text-primary">
              <MemoryStick size={18} strokeWidth={1.8} className="text-accent" />
              <span>安全拷卡</span>
              <Badge tone="success" size="xs">
                <ShieldCheck size={11} />
                临时文件校验 + 原子落盘
              </Badge>
            </h1>
            <p className="text-[12.5px] text-secondary">
              跨平台自动识别 macOS / Windows 相机存储卡，支持增量跳过、冲突保护、实时进度与一键取消。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={pickingDir === "source"}
              disabled={!desktopAvailable || runner.busy}
              leadingIcon={<FolderInput size={14} />}
              onClick={() => void pickDirectoryFor("source")}
            >
              手动选择源目录
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              disabled={!desktopAvailable}
              leadingIcon={<RefreshCw size={14} />}
              onClick={() => void refresh()}
            >
              刷新存储卡
            </Button>
          </div>
        </header>

        {/* Active Copy Progress or Result */}
        {runner.busy ? (
          <CopyProgressCard
            sourceLabel={activeSourceLabel}
            destination={effectiveDestination}
            progress={runner.progress}
            speedBps={runner.speedBps}
            cancelling={runner.cancelling}
            onCancel={() => void runner.cancel()}
          />
        ) : null}

        {!runner.busy && runner.result ? (
          <CopySummaryBanner result={runner.result} />
        ) : null}

        {runner.error || deviceError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--danger)]/35 bg-danger-soft px-3.5 py-2.5 text-[12.5px] text-danger"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0" />
              {runner.error || deviceError}
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                setDeviceError("");
                runner.reset();
              }}
            >
              关闭
            </Button>
          </div>
        ) : null}

        {/* Detected Removable Cards / Drives */}
        <section className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-default bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[13.5px] font-semibold text-primary">
                已检测到的存储卡与外置盘
              </h2>
              <Badge tone="neutral" size="xs">
                {volumes.length} 个设备
              </Badge>
            </div>
            <span className="text-[11.5px] text-muted">
              按卷序列号 + 容量唯一识别
            </span>
          </div>

          {!desktopAvailable ? (
            <EmptyState
              compact
              icon={<MemoryStick size={20} />}
              title="设备检测仅在桌面应用中可用"
              description="请在 Filo 桌面端打开以自动识别 SD / CFexpress 存储卡。"
            />
          ) : volumes.length === 0 ? (
            <EmptyState
              compact
              icon={<HardDrive size={20} />}
              title="当前未检测到存储卡"
              description="插入 SD / CFexpress 读卡器后会自动识别，或点击右上角「手动选择源目录」直接拷贝任意文件夹。"
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={<FolderInput size={14} />}
                  onClick={() => void pickDirectoryFor("source")}
                >
                  手动选择源目录
                </Button>
              }
            />
          ) : (
            <div className="flex flex-col gap-2.5">
              {volumes.map((volume) => {
                const hasFree =
                  typeof volume.free_bytes === "number" &&
                  volume.size > 0 &&
                  volume.free_bytes <= volume.size;
                const usedBytes = hasFree
                  ? Math.max(0, volume.size - (volume.free_bytes ?? 0))
                  : 0;
                const resolvedSource = displaySourcePathSafe(
                  volume,
                  settings.sourceRelative,
                );
                const canStart =
                  !runner.busy &&
                  settingsValid &&
                  resolvedSource !== "源目录配置无效";

                return (
                  <div
                    key={volume.id}
                    className="flex flex-col gap-3 rounded-[var(--radius-sm)] border border-subtle bg-canvas/60 p-3.5 transition-colors hover:border-default"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-subtle bg-surface text-accent">
                          <MemoryStick size={18} strokeWidth={1.75} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <strong className="truncate text-[13.5px] font-semibold text-primary">
                              {formatVolumeTitle(volume)}
                            </strong>
                            {volume.has_dcim ? (
                              <Badge tone="accent" size="xs">
                                DCIM
                              </Badge>
                            ) : null}
                            {volume.file_system ? (
                              <Badge tone="neutral" size="xs">
                                {volume.file_system}
                              </Badge>
                            ) : null}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-muted tabular-nums">
                            <span className="font-mono">{volume.path}</span>
                            <span>·</span>
                            <span>总容量 {formatBytes(volume.size)}</span>
                            {hasFree ? (
                              <>
                                <span>·</span>
                                <span>
                                  可用 {formatBytes(volume.free_bytes)}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!canStart}
                        leadingIcon={<Copy size={14} />}
                        onClick={() =>
                          void startCopy(
                            resolveVolumeSourcePath(
                              volume,
                              settings.sourceRelative,
                            ),
                            formatVolumeTitle(volume),
                          )
                        }
                      >
                        立即拷卡
                      </Button>
                    </div>

                    {hasFree ? (
                      <div className="flex items-center gap-3">
                        <Progress
                          size="xs"
                          value={usedBytes}
                          max={volume.size}
                          tone={
                            usedBytes / volume.size > 0.9
                              ? "warning"
                              : "accent"
                          }
                        />
                        <span className="shrink-0 font-mono text-[11px] text-muted tabular-nums">
                          已用 {formatBytes(usedBytes)} / {formatBytes(volume.size)}
                        </span>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1.5 rounded bg-subtle/70 px-2.5 py-1.5 font-mono text-[11px] text-secondary">
                      <span className="truncate">{resolvedSource}</span>
                      <ArrowRight size={12} className="shrink-0 text-muted" />
                      <span className="truncate text-primary">
                        {effectiveDestination || "请先设置目标目录"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Manual Source Fallback Strip */}
          {manualSource ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-accent/35 bg-accent-soft/50 px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-[11.5px] font-medium text-accent-text">
                  已选手动源目录
                </div>
                <div className="truncate font-mono text-[12px] text-primary">
                  {manualSource}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={runner.busy}
                  onClick={() => setManualSource("")}
                >
                  清除
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={runner.busy || !effectiveDestination}
                  leadingIcon={<Copy size={14} />}
                  onClick={() => void startCopy(manualSource, "手动源目录")}
                >
                  拷贝此目录
                </Button>
              </div>
            </div>
          ) : null}
        </section>

        {/* Safe Copy Configuration */}
        <section className="flex flex-col gap-4 rounded-[var(--radius-md)] border border-default bg-surface p-4">
          <div>
            <h2 className="text-[13.5px] font-semibold text-primary">
              拷卡规则与冲突策略
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              配置自动弹卡与手动拷卡共用的目标位置、子目录规则与安全写入策略。
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-secondary">
                卡内相对源目录
              </span>
              <Input
                size="md"
                mono
                error={!relativeValid}
                value={settings.sourceRelative}
                disabled={runner.busy}
                onChange={(event) =>
                  updateSettings({ sourceRelative: event.target.value })
                }
                placeholder="DCIM（留空则拷贝整张卡）"
              />
              <span className="text-[11px] text-muted">
                相对存储卡根目录填写，如 DCIM 或 DCIM/100NCZ_8。
              </span>
            </label>

            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-secondary">
                目标保存目录
              </span>
              <div className="flex items-center gap-2">
                <Input
                  size="md"
                  mono
                  value={settings.destination}
                  disabled={runner.busy}
                  onChange={(event) =>
                    updateSettings({ destination: event.target.value })
                  }
                  placeholder={defaultDestinationForPlatform()}
                  containerClassName="flex-1"
                />
                <Button
                  variant="secondary"
                  size="md"
                  loading={pickingDir === "dest"}
                  disabled={!desktopAvailable || runner.busy}
                  leadingIcon={<FolderOpen size={14} />}
                  onClick={() => void pickDirectoryFor("dest")}
                >
                  选择
                </Button>
              </div>
              <span className="truncate font-mono text-[11px] text-muted">
                实际写入：{effectiveDestination || "未设置"}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-medium text-secondary">
              目标子目录命名
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              <SegmentedControl
                size="sm"
                aria-label="目标子目录命名"
                value={subfolderMode}
                options={SUBFOLDER_OPTIONS}
                onChange={(next) => updateSettings({ subfolderMode: next })}
              />
              {subfolderMode === "custom" ? (
                <Input
                  size="sm"
                  value={settings.customSubfolder ?? ""}
                  disabled={runner.busy}
                  onChange={(event) =>
                    updateSettings({ customSubfolder: event.target.value })
                  }
                  placeholder="例如：2026-12_京都外拍"
                  containerClassName="max-w-[240px]"
                />
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-medium text-secondary">
              同名文件冲突策略
            </span>
            <SegmentedControl
              size="sm"
              aria-label="同名文件冲突策略"
              value={conflictPolicy}
              options={CONFLICT_OPTIONS}
              onChange={(next) => updateSettings({ conflictPolicy: next })}
              className="self-start"
            />
            <span className="text-[11.5px] text-muted">
              {
                CONFLICT_OPTIONS.find((item) => item.value === conflictPolicy)
                  ?.title
              }
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-3.5">
            <Switch
              checked={settings.autoPrompt}
              disabled={runner.busy}
              onCheckedChange={(checked) =>
                updateSettings({ autoPrompt: checked })
              }
              label="插入新存储卡时自动弹出拷卡窗口"
              description="在后台轻量轮询，仅在应用窗口可见时检测新挂载设备。"
            />

            <div className="flex items-center gap-2.5">
              {saved ? (
                <span
                  role="status"
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-success"
                >
                  <Check size={14} /> 已保存规则
                </span>
              ) : null}
              <Button
                variant="primary"
                size="sm"
                disabled={!settingsValid || runner.busy}
                onClick={() => {
                  saveCardCopySettings(settings);
                  setSaved(true);
                }}
              >
                保存规则
              </Button>
            </div>
          </div>
        </section>
      </div>
    </section>
  );
}

/**
 * Overlap-guarded, visibility-aware removable volume watcher.
 * Never fires overlapping `list_removable_volumes` queries and pauses
 * automatically when the app tab/window is hidden.
 */
export function CardCopyWatcher({
  onNewVolume,
}: {
  onNewVolume: (volume: RemovableVolume) => void;
}) {
  const desktopAvailable = isDesktopAvailable();

  useEffect(() => {
    if (!desktopAvailable) return;
    let cancelled = false;
    let inFlight = false;
    let known: Set<string> | null = null;
    let timer: number | undefined;

    const scheduleNext = () => {
      if (cancelled || document.hidden) return;
      timer = window.setTimeout(() => void poll(), 3000);
    };

    const poll = async () => {
      if (cancelled || inFlight || document.hidden) return;
      inFlight = true;
      try {
        const volumes = await listRemovableVolumes();
        if (cancelled) return;
        const current = new Set(volumes.map((volume) => volume.id));
        if (known) {
          const settings = loadCardCopySettings();
          if (settings.autoPrompt) {
            for (const volume of volumes) {
              if (!known.has(volume.id)) onNewVolume(volume);
            }
          }
        }
        known = current;
      } catch {
        // Transient unmount / OS scan error; retried on next scheduled cycle.
      } finally {
        inFlight = false;
        scheduleNext();
      }
    };

    const handleVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) {
        void poll();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    void poll();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [desktopAvailable, onNewVolume]);

  return null;
}

export function CardCopyPrompt({
  volume,
  onClose,
}: {
  volume: RemovableVolume;
  onClose: () => void;
}) {
  const settings = useMemo(loadCardCopySettings, [volume.id]);
  const [policy, setPolicy] = useState<CardCopyConflictPolicy>(
    settings.conflictPolicy ?? "skip_identical",
  );
  const runner = useCardCopyRunner();

  const sourceState = useMemo(() => {
    try {
      return {
        source: resolveVolumeSourcePath(volume, settings.sourceRelative),
        error: "",
      };
    } catch (err) {
      return { source: "", error: getIpcErrorMessage(err) };
    }
  }, [settings.sourceRelative, volume]);

  const destination = useMemo(
    () => resolveDestinationPath(settings),
    [settings],
  );

  return (
    <Dialog
      open
      title="检测到新存储卡"
      description="按您的安全拷卡规则复制到本机目录，临时文件校验后原子落盘。"
      onClose={onClose}
      busy={runner.busy}
      size="md"
    >
      <DialogBody className="flex flex-col gap-4">
        <div className="flex items-center gap-3 rounded-[var(--radius-sm)] border border-subtle bg-subtle/60 p-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-subtle bg-surface text-accent">
            <MemoryStick size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <strong className="truncate text-[13.5px] font-semibold text-primary">
                {formatVolumeTitle(volume)}
              </strong>
              {volume.has_dcim ? (
                <Badge tone="accent" size="xs">
                  DCIM
                </Badge>
              ) : null}
            </div>
            <div className="mt-0.5 text-[11.5px] text-muted tabular-nums">
              {volume.volume_serial} · {formatBytes(volume.size)}
              {typeof volume.free_bytes === "number"
                ? ` · 可用 ${formatBytes(volume.free_bytes)}`
                : ""}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-subtle bg-canvas px-3 py-2.5 font-mono text-[11.5px]">
          <div className="truncate text-secondary">
            {sourceState.source || "源目录配置无效"}
          </div>
          <div className="flex items-center gap-1.5 text-primary">
            <ArrowRight size={12} className="shrink-0 text-accent" />
            <span className="truncate">{destination || "未设置目标目录"}</span>
          </div>
        </div>

        {!runner.busy && !runner.result ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium text-secondary">
              冲突策略
            </span>
            <SegmentedControl
              size="sm"
              fullWidth
              aria-label="拷卡冲突策略"
              value={policy}
              options={CONFLICT_OPTIONS}
              onChange={setPolicy}
            />
          </div>
        ) : null}

        {runner.busy ? (
          <CopyProgressCard
            progress={runner.progress}
            speedBps={runner.speedBps}
            cancelling={runner.cancelling}
            onCancel={() => void runner.cancel()}
          />
        ) : null}

        {!runner.busy && runner.result ? (
          <CopySummaryBanner result={runner.result} />
        ) : null}

        {runner.error || sourceState.error ? (
          <p
            className="rounded-[var(--radius-sm)] border border-[var(--danger)]/35 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            role="alert"
          >
            {runner.error || sourceState.error}
          </p>
        ) : null}
      </DialogBody>

      <DialogFooter>
        <Button
          variant="secondary"
          size="sm"
          disabled={runner.busy}
          onClick={onClose}
        >
          稍后处理
        </Button>
        {runner.result ? (
          <Button variant="primary" size="sm" onClick={onClose}>
            完成
          </Button>
        ) : (
          <Button
            variant="primary"
            size="sm"
            loading={runner.busy}
            disabled={runner.busy || !sourceState.source || !destination}
            leadingIcon={<Copy size={14} />}
            onClick={() =>
              void runner.run(sourceState.source, destination, policy)
            }
          >
            {runner.busy ? "正在拷卡…" : "开始安全拷卡"}
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  );
}
