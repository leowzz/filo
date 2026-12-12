import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gauge } from "lucide-react";
import { useState } from "react";
import { queryKeys } from "@/lib/queryKeys";
import { Badge, Button, Input, Skeleton, toast } from "@/ui";
import { api, errorMessage } from "./api";
import type { TransferSettings } from "./types";

const settingsKey = queryKeys.transferSettings();

export function TransferSettingsCard() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: settingsKey,
    queryFn: api.transferSettings,
  });
  const save = useMutation({
    mutationFn: api.saveTransferSettings,
    onSuccess: (settings) => {
      client.setQueryData(settingsKey, settings);
      toast.success("传输速度设置已保存");
    },
  });

  const isLimited =
    (query.data?.upload_kib_per_second ?? 0) > 0 ||
    (query.data?.download_kib_per_second ?? 0) > 0;

  return (
    <section className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-3">
        <div className="flex items-center gap-2">
          <Gauge size={15} strokeWidth={1.75} className="text-secondary" />
          <h2 className="text-[13px] font-semibold text-primary">传输速度</h2>
        </div>
        {query.data ? (
          <Badge tone={isLimited ? "accent" : "neutral"}>
            {isLimited ? "已限速" : "不限速"}
          </Badge>
        ) : null}
      </div>

      {query.isPending ? (
        <div className="flex flex-col gap-3 px-5 py-4">
          <Skeleton className="h-3.5 w-2/5" />
          <Skeleton className="h-3 w-2/3" />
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
        <TransferSettingsForm
          key={JSON.stringify(query.data)}
          initial={query.data}
          pending={save.isPending}
          saveError={save.isError ? errorMessage(save.error) : null}
          saveSuccess={save.isSuccess}
          onChange={save.reset}
          onSave={save.mutate}
        />
      ) : null}
    </section>
  );
}

function TransferSettingsForm({
  initial,
  pending,
  saveError,
  saveSuccess,
  onSave,
  onChange,
}: {
  initial: TransferSettings;
  pending: boolean;
  saveError: string | null;
  saveSuccess: boolean;
  onSave: (settings: TransferSettings) => void;
  onChange: () => void;
}) {
  const [upload, setUpload] = useState(String(initial.upload_kib_per_second));
  const [download, setDownload] = useState(
    String(initial.download_kib_per_second),
  );
  const uploadValid = /^\d+$/.test(upload) && Number(upload) <= 1_048_576;
  const downloadValid = /^\d+$/.test(download) && Number(download) <= 1_048_576;
  const valid = uploadValid && downloadValid;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !pending) {
          onSave({
            upload_kib_per_second: Number(upload),
            download_kib_per_second: Number(download),
          });
        }
      }}
    >
      <div className="divide-y divide-subtle">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="upload-speed"
              className="text-[13px] font-medium text-primary"
            >
              上传速度上限
            </label>
            <p className="mt-0.5 text-[12px] text-secondary">
              设为 0 表示不限制上传带宽。
            </p>
          </div>
          <Input
            id="upload-speed"
            aria-label="上传速度上限"
            aria-describedby="transfer-speed-help"
            size="sm"
            mono
            type="number"
            min={0}
            max={1_048_576}
            step={1}
            required
            error={!uploadValid}
            disabled={pending}
            value={upload}
            suffix={<span className="text-[11px] font-mono">KiB/s</span>}
            containerClassName="w-40"
            onChange={(event) => {
              setUpload(event.target.value);
              onChange();
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="download-speed"
              className="text-[13px] font-medium text-primary"
            >
              下载速度上限
            </label>
            <p className="mt-0.5 text-[12px] text-secondary">
              含远程读取与校验流量，本地互拷不受限制。
            </p>
          </div>
          <Input
            id="download-speed"
            aria-label="下载速度上限"
            aria-describedby="transfer-speed-help"
            size="sm"
            mono
            type="number"
            min={0}
            max={1_048_576}
            step={1}
            required
            error={!downloadValid}
            disabled={pending}
            value={download}
            suffix={<span className="text-[11px] font-mono">KiB/s</span>}
            containerClassName="w-40"
            onChange={(event) => {
              setDownload(event.target.value);
              onChange();
            }}
          />
        </div>
      </div>

      {!valid || saveError || saveSuccess ? (
        <div className="flex flex-col gap-2 px-5 pt-2">
          {!valid ? (
            <p
              role="alert"
              className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              请输入 0 到 1048576 的整数。
            </p>
          ) : null}
          {saveError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              {saveError}
            </p>
          ) : null}
          {saveSuccess ? (
            <p
              role="status"
              className="rounded-[var(--radius-sm)] border border-[var(--success)]/25 bg-success-soft px-3 py-2 text-[12px] text-success"
            >
              传输速度设置已保存，正在进行的任务也会立即应用。
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle bg-canvas/50 px-5 py-3">
        <p id="transfer-speed-help" className="text-[11px] text-muted">
          0 为不限速，同方向任务共享带宽上限。
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={pending || (upload === "0" && download === "0")}
            onClick={() => {
              setUpload("0");
              setDownload("0");
              onChange();
            }}
          >
            恢复不限速
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={pending}
            disabled={!valid}
          >
            保存速度设置
          </Button>
        </div>
      </div>
    </form>
  );
}
