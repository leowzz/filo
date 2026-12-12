import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Trash2 } from "lucide-react";
import { useState } from "react";
import { queryKeys } from "@/lib/queryKeys";
import { Button, Dialog, DialogBody, DialogFooter } from "@/ui";
import { api, errorMessage } from "./api";
import { runBatch, type BatchFailure } from "./batch";
import { isDirectory, type DeleteMode, type Entry, type Volume } from "./types";

function unavailable(error: unknown) {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "trash_unavailable"
  );
}

export function DeleteEntryDialog({
  entries,
  mode,
  volume,
  onClose,
  onDeleted,
}: {
  entries: Entry[];
  mode: DeleteMode;
  volume: Volume;
  onClose: () => void;
  onDeleted: (message: string) => void;
}) {
  const client = useQueryClient();
  const [remaining, setRemaining] = useState(entries);
  const [failures, setFailures] = useState<BatchFailure<Entry>[]>([]);
  const [totals, setTotals] = useState({ trashed: 0, permanent: 0 });
  const [confirmPermanent, setConfirmPermanent] = useState(false);

  const toTrash =
    mode === "default" && volume.capabilities.trash && !confirmPermanent;
  const unavailableEntries = failures
    .filter(({ error }) => unavailable(error))
    .map(({ item }) => item);
  const targets = confirmPermanent ? unavailableEntries : remaining;

  const mutation = useMutation({
    mutationFn: () =>
      runBatch(targets, (entry) =>
        api.delete(
          entry.locator,
          confirmPermanent ? "permanent" : mode,
          isDirectory(entry),
        ),
      ),
    onSuccess: async ({ completed, failed }) => {
      const processed = new Set(
        targets.map((entry) => entry.locator.logical_path),
      );
      const nextFailures = [
        ...failures.filter(
          ({ item }) => !processed.has(item.locator.logical_path),
        ),
        ...failed,
      ];
      const nextRemaining = [
        ...remaining.filter(
          (item) => !processed.has(item.locator.logical_path),
        ),
        ...failed.map(({ item }) => item),
      ];
      const nextTotals = {
        trashed:
          totals.trashed +
          completed.filter(({ result }) => result === "trashed").length,
        permanent:
          totals.permanent +
          completed.filter(({ result }) => result === "permanently_deleted")
            .length,
      };
      setTotals(nextTotals);
      setFailures(nextFailures);
      setRemaining(nextRemaining);
      setConfirmPermanent(false);
      await client.invalidateQueries({
        queryKey: queryKeys.entriesVolume(volume.id),
      });
      if (nextRemaining.length === 0) {
        onDeleted(
          [
            nextTotals.trashed ? `${nextTotals.trashed} 项已移入回收站` : "",
            nextTotals.permanent ? `${nextTotals.permanent} 项已永久删除` : "",
          ]
            .filter(Boolean)
            .join("，"),
        );
      }
    },
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={toTrash ? "移入回收站" : "永久删除"}
      size="sm"
      busy={mutation.isPending}
    >
      <DialogBody className="flex flex-col gap-3.5">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className={
              toTrash
                ? "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-warning-soft text-warning"
                : "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-danger-soft text-danger"
            }
          >
            {toTrash ? (
              <Trash2 size={18} strokeWidth={1.75} />
            ) : (
              <AlertTriangle size={18} strokeWidth={1.75} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] leading-relaxed text-primary">
              {toTrash ? "将" : "确定永久删除"}{" "}
              <strong className="font-semibold">
                {targets.length === 1
                  ? targets[0].name
                  : `选中的 ${targets.length} 个项目`}
              </strong>
              {targets.length === 1 && isDirectory(targets[0])
                ? "（含全部文件及子文件夹）"
                : ""}
              {toTrash ? " 移入系统回收站？" : "？"}
            </p>
            {targets.length > 1 ? (
              <ul className="mt-2 max-h-28 list-none space-y-1 overflow-y-auto rounded-[var(--radius-sm)] border border-subtle bg-subtle/45 px-2.5 py-2 font-mono text-[11px] text-secondary">
                {targets.map((entry) => (
                  <li key={entry.locator.logical_path} className="truncate">
                    {entry.name}
                    {isDirectory(entry) ? "（含全部文件及子文件夹）" : ""}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>

        <p
          className={
            toTrash
              ? "rounded-[var(--radius-sm)] border border-subtle bg-subtle/45 px-3 py-2 text-[12px] leading-relaxed text-secondary"
              : "rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] leading-relaxed text-danger"
          }
        >
          {toTrash
            ? "文件夹会连同全部内容一起移入回收站，可以在系统回收站中找回。"
            : "将永久删除所选项目及文件夹内全部内容，包括隐藏文件。此操作无法撤销。"}
        </p>

        {confirmPermanent ? (
          <p className="rounded-[var(--radius-sm)] border border-[var(--warning)]/25 bg-warning-soft px-3 py-2 text-[12px] text-warning">
            以下项目未能移入回收站，仅在再次确认后永久删除。
          </p>
        ) : null}

        {failures.length > 0 ? (
          <div
            role="alert"
            className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
          >
            <p className="font-medium">
              已处理 {totals.trashed + totals.permanent} 项，{remaining.length}{" "}
              项未完成。重试仅处理未完成项。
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
          onClick={
            confirmPermanent ? () => setConfirmPermanent(false) : onClose
          }
        >
          {confirmPermanent ? "返回" : "取消"}
        </Button>
        {!confirmPermanent && unavailableEntries.length > 0 ? (
          <Button
            variant="secondary"
            disabled={mutation.isPending}
            onClick={() => setConfirmPermanent(true)}
          >
            改为永久删除 {unavailableEntries.length} 项…
          </Button>
        ) : null}
        <Button
          variant={toTrash ? "primary" : "danger"}
          loading={mutation.isPending}
          disabled={targets.length === 0}
          onClick={() => mutation.mutate()}
        >
          {toTrash
            ? failures.length
              ? "重试移入回收站"
              : "移入回收站"
            : "确认永久删除"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
