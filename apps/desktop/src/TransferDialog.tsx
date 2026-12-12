import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { parentPath } from "@/lib/format";
import { queryKeys } from "@/lib/queryKeys";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
} from "@/ui";
import { api, errorMessage } from "./api";
import { runBatch, type BatchFailure } from "./batch";
import { ConflictPolicyField } from "./ConflictPolicyField";
import { canWriteVolume } from "./fileClipboard";
import { DirectoryBrowserPanel } from "./StorageDirectoryPicker";
import { updateTransfer } from "./transferPresentation";
import {
  activeTransfer,
  isDirectory,
  type ConflictPolicy,
  type Entry,
  type TransferJob,
  type TransferKind,
  type Volume,
} from "./types";

export function TransferDialog({
  entries,
  kind,
  volumes,
  onClose,
  onStarted,
}: {
  entries: Entry[];
  kind: TransferKind;
  volumes: Volume[];
  onClose: () => void;
  onStarted: () => void;
}) {
  const entry = entries[0];
  const [remaining, setRemaining] = useState(entries);
  const [failures, setFailures] = useState<BatchFailure<Entry>[]>([]);
  const [submitted, setSubmitted] = useState(0);
  const multiple = entries.length > 1;
  const writable = volumes.filter(canWriteVolume);
  const [volumeId, setVolumeId] = useState(
    writable.find((volume) => volume.id !== entry.locator.volume_id)?.id ??
      writable[0]?.id ??
      "",
  );
  const [path, setPath] = useState("");
  const [name, setName] = useState(entry.name);
  const client = useQueryClient();
  const [conflictPolicy, setConflictPolicy] =
    useState<ConflictPolicy>("reject");

  const targetVolume = volumes.find((volume) => volume.id === volumeId);

  const targetPath = (item: Entry) =>
    path
      ? `${path}/${multiple ? item.name : name}`
      : multiple
        ? item.name
        : name;

  const sameFile = remaining.some(
    (item) =>
      volumeId === item.locator.volume_id &&
      ((conflictPolicy !== "rename" &&
        targetPath(item) === item.locator.logical_path) ||
        (isDirectory(item) &&
          targetPath(item).startsWith(`${item.locator.logical_path}/`))),
  );

  const valid =
    multiple ||
    (name.trim().length > 0 &&
      ![".", ".."].includes(name) &&
      !["/", "\\", ":", String.fromCharCode(0)].some((character) =>
        name.includes(character),
      ));

  const mutation = useMutation({
    mutationFn: () =>
      runBatch(remaining, (item) =>
        api.startTransfer(
          kind,
          item.locator,
          {
            volume_id: volumeId,
            logical_path: targetPath(item),
            version_id: null,
          },
          (job) => {
            client.setQueryData<TransferJob[]>(
              queryKeys.transfers(),
              (current) => updateTransfer(current, job),
            );
            if (!activeTransfer(job)) {
              const destParent = parentPath(job.destination.logical_path);
              void client.invalidateQueries({
                queryKey: queryKeys.entriesParent(
                  job.destination.volume_id,
                  destParent,
                ),
              });
              if (job.kind === "move") {
                const srcParent = parentPath(job.source.logical_path);
                void client.invalidateQueries({
                  queryKey: queryKeys.entriesParent(
                    job.source.volume_id,
                    srcParent,
                  ),
                });
              }
            }
          },
          conflictPolicy,
        ),
      ),
    onSuccess: async ({ completed, failed }) => {
      setSubmitted((count) => count + completed.length);
      setRemaining(failed.map(({ item }) => item));
      setFailures(failed);
      await client.invalidateQueries({ queryKey: queryKeys.transfers() });
      if (failed.length === 0) onStarted();
    },
  });

  const actionTitle = `${kind === "copy" ? "复制" : "移动"}${multiple ? ` ${entries.length} 个项目` : isDirectory(entry) ? "文件夹" : "文件"}`;

  return (
    <Dialog
      open
      onClose={onClose}
      title={actionTitle}
      description={
        multiple ? `已选 ${entries.length} 项，保留各自名称。` : entry.name
      }
      size="md"
      busy={mutation.isPending}
    >
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && volumeId && !sameFile && !mutation.isPending) {
            mutation.mutate();
          }
        }}
      >
        <DialogBody className="flex flex-col gap-3.5">
          {multiple ? (
            <ul className="m-0 max-h-24 list-none space-y-1 overflow-y-auto rounded-[var(--radius-sm)] border border-subtle bg-subtle/45 px-3 py-2 font-mono text-[11px] text-secondary">
              {entries.map((item) => (
                <li key={item.locator.logical_path} className="truncate">
                  {item.name}
                  {isDirectory(item) ? "（含全部内容）" : ""}
                </li>
              ))}
            </ul>
          ) : null}

          <fieldset
            disabled={mutation.isPending}
            className="m-0 flex flex-col gap-3 border-0 p-0"
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="target-volume"
                className="text-[12px] font-medium text-primary"
              >
                目标位置
              </label>
              <Select
                id="target-volume"
                value={volumeId}
                onChange={(event) => {
                  setVolumeId(event.target.value);
                  setPath("");
                }}
                options={
                  writable.length === 0
                    ? [{ value: "", label: "没有可写的位置" }]
                    : writable.map((volume) => ({
                        value: volume.id,
                        label: volume.name,
                      }))
                }
              />
            </div>

            {targetVolume ? (
              <DirectoryBrowserPanel
                key={targetVolume.id}
                volume={targetVolume}
                path={path}
                onPathChange={setPath}
                upAriaLabel="目标上级目录"
              />
            ) : null}

            {!multiple ? (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="target-name"
                  className="text-[12px] font-medium text-primary"
                >
                  目标名称
                </label>
                <Input
                  id="target-name"
                  value={name}
                  error={!valid}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </div>
            ) : null}

            <ConflictPolicyField
              value={conflictPolicy}
              onChange={setConflictPolicy}
            />

            <p className="text-[12px] leading-relaxed text-muted">
              {!volumeId
                ? "请先添加可写位置，或在存储设置中关闭只读访问。"
                : sameFile
                  ? "目标不能是源项目本身或源文件夹内部。"
                  : kind === "move"
                    ? "内容复制并校验成功后才会清理源位置。"
                    : "复制文件夹内全部内容，包括隐藏文件和空目录。"}
            </p>
          </fieldset>

          {failures.length > 0 ? (
            <div
              role="alert"
              className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              <p className="font-medium">
                已提交 {submitted} 项，{failures.length} 项未开始。再次提交仅处理未开始的项目。
              </p>
              <ul className="m-0 max-h-24 list-none space-y-1 overflow-y-auto p-0 text-[11px]">
                {failures.map(({ item, error }) => (
                  <li key={item.locator.logical_path} className="truncate">
                    <strong>{item.name}</strong>：{errorMessage(error)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {mutation.isError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              {errorMessage(mutation.error)}
            </p>
          ) : null}
        </DialogBody>

        <DialogFooter>
          <Button
            variant="secondary"
            disabled={mutation.isPending}
            onClick={onClose}
          >
            关闭
          </Button>
          {submitted > 0 ? (
            <Button
              variant="secondary"
              disabled={mutation.isPending}
              onClick={onStarted}
            >
              查看传输任务
            </Button>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            loading={mutation.isPending}
            disabled={!valid || !volumeId || sameFile}
          >
            {kind === "copy" ? "开始复制" : "开始移动"}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
