import { useRef, useState } from "react";
import { Check, FolderOpen, FolderOutput, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { getIpcErrorMessage } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import { StorageDirectoryPicker } from "./StorageDirectoryPicker";
import {
  pickPhotoDirectory,
  reviewApi,
  type PhotoDirectory,
  type PhotoExport,
  type PhotoExportFilter,
  type PhotoProgress,
  type PhotoSession,
} from "./photoApi";
import {
  exportDirectoryKey,
  loadExportDirectories,
  saveExportDirectories,
  type ExportDirectories,
} from "./photoExportDirectories";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  IconButton,
  Progress,
  Select,
  cn,
} from "@/ui";

export function PhotoExportButton({
  session,
  disabled = false,
  beforeExport,
  darkroom = true,
  className,
}: {
  session: PhotoSession;
  disabled?: boolean;
  beforeExport?: () => Promise<void>;
  darkroom?: boolean;
  className?: string;
}) {
  const client = useQueryClient();
  const running = useRef(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [choosingStorage, setChoosingStorage] = useState(false);
  const [destinations, setDestinations] = useState(loadExportDirectories);
  const [filter, setFilter] = useState<PhotoExportFilter>({
    rating_mode: "at_least",
    rating: 3,
    flag: null,
  });
  const [progress, setProgress] = useState<PhotoProgress | null>(null);
  const [result, setResult] = useState<PhotoExport | null>(null);
  const [error, setError] = useState("");

  const selected = destinations.directories.find(
    (value) => exportDirectoryKey(value) === destinations.selectedPath,
  );
  const blocked = busy || picking;

  const updateDirectories = (value: ExportDirectories) => {
    setDestinations(value);
    setResult(null);
    setError("");
    try {
      saveExportDirectories(value);
    } catch {
      setError("目录列表未能保存，重新打开后需再次选择。");
    }
  };

  const changeFilter = (value: Partial<PhotoExportFilter>) => {
    setFilter((previous) => ({ ...previous, ...value }));
    setResult(null);
    setError("");
  };

  const addDirectory = (directory: PhotoDirectory) => {
    const key = exportDirectoryKey(directory);
    const directories = destinations.directories.filter(
      (value) => exportDirectoryKey(value) !== key,
    );
    updateDirectories({
      directories: [...directories, directory],
      selectedPath: key,
    });
    setChoosingStorage(false);
  };

  const pick = async () => {
    if (running.current) return;
    running.current = true;
    setPicking(true);
    setError("");
    try {
      const directory = await pickPhotoDirectory(false, "选择 RAW 导出目录");
      if (!directory) return;
      addDirectory(directory);
      await client.invalidateQueries({ queryKey: queryKeys.volumes() });
    } catch (err) {
      setError(getIpcErrorMessage(err));
    } finally {
      running.current = false;
      setPicking(false);
    }
  };

  const start = async () => {
    if (running.current || choosingStorage || !selected) return;
    running.current = true;
    setBusy(true);
    setError("");
    setResult(null);
    setProgress(null);
    try {
      await beforeExport?.();
      const exported = await reviewApi.export(
        session.id,
        selected.locator,
        filter,
        setProgress,
      );
      setResult(exported);
      await client.invalidateQueries({ queryKey: queryKeys.reviewCatalog() });
    } catch (err) {
      setError(getIpcErrorMessage(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setResult(null);
          setError("");
          setChoosingStorage(false);
          setDestinations(loadExportDirectories());
          setFilter({ rating_mode: "at_least", rating: 3, flag: null });
          setOpen(true);
        }}
        className={cn(
          darkroom
            ? "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-[#639fdf]/40 bg-[#639fdf]/18 px-2.5 text-[12px] font-medium text-[#9ecbff] transition-colors hover:bg-[#639fdf]/28 hover:text-white disabled:pointer-events-none disabled:opacity-40"
            : "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-default bg-surface px-2.5 text-[12px] font-medium text-primary hover:bg-hover disabled:pointer-events-none disabled:opacity-40",
          className,
        )}
      >
        <FolderOutput size={14} strokeWidth={1.8} aria-hidden="true" />
        <span>导出</span>
      </button>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        busy={blocked}
        size="md"
        title="导出 RAW 到目录"
        description="按星级与旗标筛选并复制对应的 RAW 文件，保留原有子目录结构。"
        className={darkroom ? "studio-dialog" : undefined}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void start();
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <DialogBody className="flex flex-col gap-4">
            <fieldset disabled={blocked} className="flex flex-col gap-3 border-0 p-0">
              <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                筛选条件
              </legend>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-[12px] text-secondary">
                  <span>星级条件</span>
                  <Select
                    aria-label="星级条件"
                    size="sm"
                    value={filter.rating_mode}
                    onChange={(event) =>
                      changeFilter({
                        rating_mode: event.target
                          .value as PhotoExportFilter["rating_mode"],
                      })
                    }
                    options={[
                      { value: "at_least", label: "大于等于" },
                      { value: "exactly", label: "等于" },
                      { value: "at_most", label: "小于等于" },
                      { value: "any", label: "不限星级" },
                    ]}
                  />
                </label>
                <label className="flex flex-col gap-1 text-[12px] text-secondary">
                  <span>星级</span>
                  <Select
                    aria-label="导出星级"
                    size="sm"
                    value={String(filter.rating)}
                    disabled={blocked || filter.rating_mode === "any"}
                    onChange={(event) =>
                      changeFilter({ rating: Number(event.target.value) })
                    }
                    options={[
                      { value: "0", label: "未评分（0 星）" },
                      { value: "1", label: "1 星" },
                      { value: "2", label: "2 星" },
                      { value: "3", label: "3 星" },
                      { value: "4", label: "4 星" },
                      { value: "5", label: "5 星" },
                    ]}
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-[12px] text-secondary">
                <span>旗标</span>
                <Select
                  aria-label="导出旗标"
                  size="sm"
                  value={filter.flag ?? "all"}
                  onChange={(event) =>
                    changeFilter({
                      flag:
                        event.target.value === "all"
                          ? null
                          : (event.target.value as PhotoExportFilter["flag"]),
                    })
                  }
                  options={[
                    { value: "all", label: "不限旗标" },
                    { value: "pick", label: "留用" },
                    { value: "reject", label: "排除" },
                    { value: "none", label: "未标" },
                  ]}
                />
              </label>
            </fieldset>

            <fieldset disabled={blocked} className="flex flex-col gap-2.5 border-0 p-0">
              <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                目标导出目录
              </legend>
              {destinations.directories.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {destinations.directories.map((directory) => {
                    const key = exportDirectoryKey(directory);
                    const isSelected = key === destinations.selectedPath;
                    return (
                      <div key={key} className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() =>
                            updateDirectories({
                              ...destinations,
                              selectedPath: key,
                            })
                          }
                          className={cn(
                            "flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border px-2.5 py-2 text-left text-[12px] transition-colors",
                            isSelected
                              ? "border-[var(--accent)] bg-accent-soft text-primary"
                              : "border-default bg-surface text-secondary hover:border-strong hover:text-primary",
                          )}
                        >
                          <FolderOpen size={14} className="shrink-0 opacity-75" />
                          <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">
                            {directory.path}
                          </span>
                          {isSelected ? (
                            <Check
                              size={14}
                              className="shrink-0 text-accent"
                              aria-hidden="true"
                            />
                          ) : null}
                        </button>
                        <IconButton
                          size="sm"
                          variant="ghost"
                          aria-label={`移除常用目录 ${directory.path}`}
                          onClick={() => {
                            const nextDirs = destinations.directories.filter(
                              (value) => exportDirectoryKey(value) !== key,
                            );
                            updateDirectories({
                              directories: nextDirs,
                              selectedPath:
                                destinations.selectedPath === key
                                  ? nextDirs[0]
                                    ? exportDirectoryKey(nextDirs[0])
                                    : null
                                  : destinations.selectedPath,
                            });
                          }}
                        >
                          <X size={14} />
                        </IconButton>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {choosingStorage ? (
                <div className="rounded-[var(--radius-md)] border border-default bg-subtle/60 p-2.5">
                  <StorageDirectoryPicker
                    initialVolumeId={
                      selected?.locator.volume_id ??
                      session.directory?.volume_id
                    }
                    onSelect={addDirectory}
                    onCancel={() => setChoosingStorage(false)}
                  />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={picking}
                    leadingIcon={<FolderOpen size={14} />}
                    onClick={() => void pick()}
                  >
                    {picking ? "正在选择…" : "添加本机目录"}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<FolderOpen size={14} />}
                    onClick={() => setChoosingStorage(true)}
                  >
                    从存储中选择
                  </Button>
                </div>
              )}
            </fieldset>

            {busy ? (
              <div
                role="status"
                className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-default bg-subtle/60 p-3"
              >
                <Progress
                  size="sm"
                  showValue={Boolean(progress && progress.total > 0)}
                  indeterminate={!progress || progress.total === 0}
                  value={progress?.completed ?? 0}
                  max={progress?.total ?? 100}
                  label={
                    progress
                      ? `正在复制 ${progress.completed} / ${progress.total}`
                      : "正在准备导出…"
                  }
                />
                {progress?.path ? (
                  <p className="truncate font-mono text-[11px] text-muted">
                    {progress.path}
                  </p>
                ) : null}
              </div>
            ) : null}

            {result ? (
              <div
                role="status"
                className="flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-[var(--success)]/35 bg-success-soft px-3 py-2.5 text-[12px] text-primary"
              >
                <p className="font-medium tabular-nums">
                  {result.failures.length
                    ? result.copied + result.skipped > 0
                      ? "部分导出完成"
                      : "导出失败"
                    : "导出完成"}
                  ：已复制 {result.copied} 个，跳过 {result.skipped} 个相同文件。
                </p>
                {result.failures.length > 0 ? (
                  <details open className="mt-1">
                    <summary className="cursor-pointer text-danger">
                      {result.failures.length} 个文件未导出
                    </summary>
                    <div className="mt-1 flex max-h-28 flex-col gap-1 overflow-y-auto">
                      {result.failures.map((failure, index) => (
                        <p
                          className="font-mono text-[11px] text-danger"
                          key={index}
                        >
                          {failure}
                        </p>
                      ))}
                    </div>
                  </details>
                ) : null}
              </div>
            ) : null}

            {error ? (
              <p
                className="rounded-[var(--radius-sm)] border border-[var(--danger)]/35 bg-danger-soft px-3 py-2 text-[12px] text-danger"
                role="alert"
              >
                {error}
              </p>
            ) : null}
          </DialogBody>

          <DialogFooter>
            <Button
              variant="secondary"
              size="sm"
              disabled={blocked}
              onClick={() => setOpen(false)}
            >
              关闭
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              loading={busy}
              disabled={blocked || choosingStorage || !selected}
            >
              {busy ? "正在导出…" : result ? "再次导出" : "开始导出"}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </>
  );
}
