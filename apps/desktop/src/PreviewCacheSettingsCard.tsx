import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, HardDrive, Trash2 } from "lucide-react";
import { useState } from "react";
import { formatBytes } from "@/lib/format";
import { isDesktopAvailable } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import { Badge, Button, Input, Progress, Skeleton, toast } from "@/ui";
import { api, errorMessage } from "./api";
import type { PreviewCacheSettings } from "./types";

const cacheKey = queryKeys.previewCacheStats();
const GB = 1024 ** 3;

export function PreviewCacheSettingsCard() {
  const client = useQueryClient();
  const desktopAvailable = isDesktopAvailable();
  const query = useQuery({ queryKey: cacheKey, queryFn: api.previewCache });
  const save = useMutation({
    mutationFn: api.savePreviewCacheSettings,
    onSuccess: (info) => {
      client.setQueryData(cacheKey, info);
      toast.success("缓存设置已保存");
    },
  });
  const clear = useMutation({
    mutationFn: api.clearPreviewCache,
    onSuccess: (info) => {
      client.setQueryData(cacheKey, info);
      toast.success("已清空磁盘缓存");
    },
  });
  const open = useMutation({
    mutationFn: api.openPreviewCacheDirectory,
    onError: (err) => {
      toast.error("无法打开缓存目录", { description: errorMessage(err) });
    },
  });
  const pending = save.isPending || clear.isPending || open.isPending;

  const usedBytes = query.data?.used_bytes ?? 0;
  const maxBytes = query.data?.settings.max_bytes ?? GB;
  const ratio = maxBytes > 0 ? usedBytes / maxBytes : 0;
  const usageTone =
    ratio >= 0.95 ? "danger" : ratio >= 0.8 ? "warning" : "accent";

  return (
    <section className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-3">
        <div className="flex items-center gap-2">
          <HardDrive size={15} strokeWidth={1.75} className="text-secondary" />
          <h2 className="text-[13px] font-semibold text-primary">预览缓存</h2>
        </div>
        {query.data ? (
          <Badge tone={usageTone} className="font-mono">
            {formatBytes(usedBytes)} / {formatBytes(maxBytes)}
          </Badge>
        ) : null}
      </div>

      {query.isPending ? (
        <div className="flex flex-col gap-3 px-5 py-4">
          <Skeleton className="h-2 w-full" />
          <Skeleton className="h-3.5 w-1/2" />
        </div>
      ) : null}

      {query.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-5 py-4 text-[12px] text-danger"
        >
          <span>{errorMessage(query.error)}</span>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => void query.refetch()}
          >
            重试
          </Button>
        </div>
      ) : null}

      {query.data ? (
        <>
          {/* Usage progress bar */}
          <div className="border-b border-subtle bg-subtle/35 px-5 py-3.5">
            <Progress
              value={usedBytes}
              max={maxBytes}
              size="md"
              tone={usageTone}
              label={`已使用 ${formatBytes(usedBytes)}（上限 ${formatBytes(maxBytes)}）`}
              showValue
            />
            {query.data.directory ? (
              <p
                title={query.data.directory}
                className="mt-2 truncate font-mono text-[11px] text-muted"
              >
                {query.data.directory}
              </p>
            ) : null}
          </div>

          <CacheForm
            key={JSON.stringify(query.data.settings)}
            initial={query.data.settings}
            pending={pending}
            saving={save.isPending}
            clearing={clear.isPending}
            opening={open.isPending}
            usedBytes={usedBytes}
            desktopAvailable={desktopAvailable}
            errorText={
              save.isError || clear.isError || open.isError
                ? errorMessage(open.error ?? save.error ?? clear.error)
                : null
            }
            saved={save.isSuccess}
            onSave={(settings) => {
              clear.reset();
              open.reset();
              save.mutate(settings);
            }}
            onChange={() => {
              save.reset();
              clear.reset();
              open.reset();
            }}
            onClear={() => {
              save.reset();
              open.reset();
              clear.mutate();
            }}
            onOpen={() => open.mutate()}
          />
        </>
      ) : null}
    </section>
  );
}

function CacheForm({
  initial,
  pending,
  saving,
  clearing,
  opening,
  usedBytes,
  desktopAvailable,
  errorText,
  saved,
  onSave,
  onChange,
  onClear,
  onOpen,
}: {
  initial: PreviewCacheSettings;
  pending: boolean;
  saving: boolean;
  clearing: boolean;
  opening: boolean;
  usedBytes: number;
  desktopAvailable: boolean;
  errorText: string | null;
  saved: boolean;
  onSave: (settings: PreviewCacheSettings) => void;
  onChange: () => void;
  onClear: () => void;
  onOpen: () => void;
}) {
  const [size, setSize] = useState(
    String(Number((initial.max_bytes / GB).toFixed(2))),
  );
  const [days, setDays] = useState(String(initial.max_age_days));
  const sizeValid =
    size.trim() !== "" &&
    Number.isFinite(Number(size)) &&
    Number(size) >= 0.01 &&
    Number(size) <= 1024;
  const daysValid =
    /^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= 3650;
  const valid = sizeValid && daysValid;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !pending) {
          onSave({
            max_bytes: Math.round(Number(size) * GB),
            max_age_days: Number(days),
          });
        }
      }}
    >
      <div className="divide-y divide-subtle">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="preview-cache-size"
              className="text-[13px] font-medium text-primary"
            >
              磁盘空间上限
            </label>
            <p className="mt-0.5 text-[12px] text-secondary">
              超出上限时优先清理最久未访问的预览文件（0.01 至 1024 GB）。
            </p>
          </div>
          <Input
            id="preview-cache-size"
            aria-label="缓存空间上限"
            size="sm"
            mono
            type="number"
            min={0.01}
            max={1024}
            step="any"
            required
            error={!sizeValid}
            disabled={pending}
            value={size}
            suffix={<span className="text-[11px] font-mono">GB</span>}
            containerClassName="w-36"
            onChange={(event) => {
              setSize(event.target.value);
              onChange();
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="preview-cache-days"
              className="text-[13px] font-medium text-primary"
            >
              未访问缓存保留时间
            </label>
            <p className="mt-0.5 text-[12px] text-secondary">
              自动清理超过指定天数未再访问的本地预览缓存。
            </p>
          </div>
          <Input
            id="preview-cache-days"
            aria-label="缓存保留天数"
            size="sm"
            mono
            type="number"
            min={1}
            max={3650}
            step={1}
            required
            error={!daysValid}
            disabled={pending}
            value={days}
            suffix={<span className="text-[11px]">天</span>}
            containerClassName="w-36"
            onChange={(event) => {
              setDays(event.target.value);
              onChange();
            }}
          />
        </div>
      </div>

      {errorText || saved ? (
        <div className="flex flex-col gap-2 px-5 pt-2">
          {errorText ? (
            <p
              role="alert"
              className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              {errorText}
            </p>
          ) : null}
          {saved ? (
            <p
              role="status"
              className="rounded-[var(--radius-sm)] border border-[var(--success)]/25 bg-success-soft px-3 py-2 text-[12px] text-success"
            >
              缓存设置已保存。
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle bg-canvas/50 px-5 py-3">
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={opening}
            disabled={pending || !desktopAvailable}
            leadingIcon={<FolderOpen size={13} strokeWidth={1.75} />}
            onClick={onOpen}
          >
            打开缓存位置
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={clearing}
            disabled={pending || usedBytes === 0}
            leadingIcon={<Trash2 size={13} strokeWidth={1.75} />}
            onClick={onClear}
          >
            清空缓存
          </Button>
        </div>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={saving}
          disabled={!valid || pending}
        >
          保存缓存设置
        </Button>
      </div>
    </form>
  );
}
