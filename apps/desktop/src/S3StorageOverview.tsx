import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Database, RefreshCw } from "lucide-react";
import { errorMessage } from "./api";
import { browsingApi } from "./browsingApi";
import { formatBytes, formatCount, formatTime } from "@/lib/format";
import { queryKeys } from "@/lib/queryKeys";
import type { Volume } from "./types";
import { Button, IconButton, SkeletonText, cn } from "@/ui";

type StorageOverview = {
  object_count: number;
  total_size: number;
  complete: boolean;
  source?: "tos_bucket_stat";
  bucket_stats_error?: string;
};

export function S3StorageOverview({ volume }: { volume: Volume }) {
  const bucket = volume.root.type === "s3" ? volume.root.bucket : "";
  const prefix = volume.root.type === "s3" ? volume.root.prefix : "";

  const query = useQuery({
    queryKey: queryKeys.s3Overview(volume.id, bucket, prefix),
    queryFn: () =>
      browsingApi.s3<StorageOverview>(
        { volume_id: volume.id, logical_path: "", version_id: null },
        { action: "storage_overview" },
      ),
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const overview = query.data;
  const bucketStats = overview?.source === "tos_bucket_stat";

  return (
    <section
      aria-label="存储概览"
      aria-busy={query.isFetching}
      className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-subtle bg-surface p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-secondary uppercase">
          <Database size={12} strokeWidth={1.75} className="text-muted" />
          <h4>{bucketStats ? "存储桶概览" : "存储概览"}</h4>
        </div>
        <IconButton
          aria-label="刷新存储概览"
          tooltip="刷新存储概览"
          size="xs"
          variant="ghost"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw
            size={12}
            strokeWidth={1.75}
            className={cn(query.isFetching && "animate-spin")}
          />
        </IconButton>
      </div>

      <p className="text-[11px] leading-relaxed text-muted">
        {bucketStats && volume.root.type === "s3"
          ? `范围：整个桶（${volume.root.bucket}）`
          : prefix
            ? `范围：${prefix}/（含子目录）`
            : "范围：整个 Bucket（含子目录）"}
      </p>

      {bucketStats && (
        <p className="text-[11px] leading-relaxed text-muted">
          桶级别数据，覆盖桶内所有路径，并非当前配置位置的单独统计。
        </p>
      )}

      {query.isPending ? (
        <div className="py-1" role="status" aria-label="正在读取概览">
          <SkeletonText lines={2} />
        </div>
      ) : query.isError ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-[var(--radius-sm)] border border-[var(--danger)]/20 bg-danger-soft/50 p-2"
        >
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-danger">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            <span>概览读取失败：{errorMessage(query.error)}</span>
          </p>
          <div>
            <Button
              size="xs"
              variant="secondary"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              重试
            </Button>
          </div>
        </div>
      ) : overview ? (
        <>
          {overview.bucket_stats_error && (
            <p className="rounded-[var(--radius-xs)] bg-warning-soft px-2 py-1 text-[11px] leading-relaxed text-warning">
              {overview.bucket_stats_error}。当前显示的是配置位置的统计。
            </p>
          )}
          <dl className="grid grid-cols-2 gap-2 rounded-[var(--radius-sm)] bg-subtle/60 p-2">
            <div className="flex flex-col gap-0.5">
              <dt className="text-[11px] text-secondary">
                {bucketStats
                  ? "桶内对象"
                  : overview.complete
                    ? "对象数量"
                    : "已统计对象"}
              </dt>
              <dd className="text-[13px] font-semibold text-primary tabular-nums">
                {formatCount(overview.object_count)}
                {overview.complete ? "" : "+"}
              </dd>
            </div>
            {overview.complete && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-[11px] text-secondary">
                  {bucketStats ? "桶占用空间" : "对象总容量"}
                </dt>
                <dd className="text-[13px] font-semibold text-primary tabular-nums">
                  {formatBytes(overview.total_size)}
                </dd>
              </div>
            )}
          </dl>
          <p className="text-[11px] leading-relaxed text-muted">
            {bucketStats
              ? "由 TOS 提供，非实时数据，延迟可能超过一小时。"
              : overview.complete
                ? "仅统计当前版本，不含历史版本和未完成的上传。"
                : "仅统计了部分对象，尚未取得完整数量。"}
          </p>
          <p className="text-[11px] text-muted tabular-nums">
            {bucketStats ? "获取于" : "更新于"}{" "}
            {formatTime(query.dataUpdatedAt)}
          </p>
        </>
      ) : null}
    </section>
  );
}
