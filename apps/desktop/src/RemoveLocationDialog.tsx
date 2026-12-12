import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Unlink } from "lucide-react";
import { queryKeys } from "@/lib/queryKeys";
import { Button, Dialog, DialogBody, DialogFooter } from "@/ui";
import { api, errorMessage } from "./api";
import { useBrowser } from "./store";
import type { Volume } from "./types";

export function RemoveLocationDialog({
  volume,
  onClose,
  onRemoved,
}: {
  volume: Volume;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => api.removeLocal(volume.id),
    onSuccess: async () => {
      await client.cancelQueries({
        queryKey: queryKeys.entriesVolume(volume.id),
      });
      useBrowser.getState().removeVolume(volume.id);
      client.setQueryData<Volume[]>(queryKeys.volumes(), (current) =>
        current?.filter((item) => item.id !== volume.id),
      );
      client.removeQueries({ queryKey: queryKeys.entriesVolume(volume.id) });
      await client.invalidateQueries({ queryKey: queryKeys.volumes() });
      onRemoved();
    },
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title="移除位置"
      size="sm"
      busy={mutation.isPending}
    >
      <DialogBody className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-subtle text-secondary"
          >
            <Unlink size={17} strokeWidth={1.75} />
          </span>
          <p className="text-[13px] leading-relaxed text-secondary">
            将「<strong className="font-semibold text-primary">{volume.name}</strong>
            」从 Filo
            的位置列表中移除？存储中的目录和文件会完整保留，你可以随时重新添加。
          </p>
        </div>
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
          取消
        </Button>
        <Button
          variant="danger"
          loading={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          移除位置
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
