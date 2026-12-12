import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FolderOpen } from "lucide-react";
import { useState, type FormEvent } from "react";
import { queryKeys } from "@/lib/queryKeys";
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
} from "@/ui";
import { api, errorMessage } from "./api";
import { useBrowser } from "./store";
import type { Volume } from "./types";

type LocalEditProps = {
  volume: Volume;
  onClose: () => void;
  onSaved: (rootChanged: boolean) => void;
};

export function EditLocationDialog({
  volume,
  onClose,
  onSaved,
}: LocalEditProps) {
  const client = useQueryClient();
  const [name, setName] = useState(volume.name);
  const [readOnly, setReadOnly] = useState(volume.read_only);
  const [changeDirectory, setChangeDirectory] = useState(false);
  const [cancelled, setCancelled] = useState(false);

  const mutation = useMutation({
    mutationFn: () =>
      api.updateLocal(volume.id, name.trim(), readOnly, changeDirectory),
    onSuccess: async (updated) => {
      if (!updated) {
        setCancelled(true);
        return;
      }
      const rootChanged =
        JSON.stringify(updated.root) !== JSON.stringify(volume.root);
      if (rootChanged) {
        await client.cancelQueries({
          queryKey: queryKeys.entriesVolume(volume.id),
        });
        useBrowser.getState().resetVolumeRoot(volume.id);
        await client.resetQueries({
          queryKey: queryKeys.entriesVolume(volume.id),
        });
      }
      await client.invalidateQueries({ queryKey: queryKeys.volumes() });
      onSaved(rootChanged);
    },
  });

  const valid =
    name.trim().length > 0 &&
    Array.from(name.trim()).length <= 100 &&
    !Array.from(name).some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || mutation.isPending) return;
    setCancelled(false);
    mutation.mutate();
  }

  const rootPath =
    volume.root.type === "local" ? volume.root.root_path : volume.name;

  return (
    <Dialog
      open
      onClose={onClose}
      title="编辑本地连接"
      size="md"
      busy={mutation.isPending}
    >
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <DialogBody className="flex flex-col gap-4">
          <fieldset
            disabled={mutation.isPending}
            className="m-0 flex flex-col gap-4 border-0 p-0"
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="connection-name"
                className="text-[12px] font-medium text-primary"
              >
                连接名称
              </label>
              <Input
                id="connection-name"
                data-autofocus
                value={name}
                error={!valid}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={100}
              />
              <p className="text-[11px] text-muted">
                仅修改 Filo 中的显示名称，不会重命名磁盘上的实际目录。
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-primary">
                本地目录
              </span>
              <div className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-subtle bg-subtle/50 px-3 py-2 text-[12px] text-secondary">
                <FolderOpen
                  size={15}
                  strokeWidth={1.75}
                  className="shrink-0 text-muted"
                />
                <span title={rootPath} className="min-w-0 flex-1 truncate font-mono">
                  {rootPath}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-subtle bg-subtle/30 p-3">
              <Checkbox
                checked={changeDirectory}
                onCheckedChange={setChangeDirectory}
                label="更换本地目录"
                description={
                  changeDirectory
                    ? "保存时打开系统目录选择器。取消选择会保留原配置，不会移动现有文件。"
                    : undefined
                }
              />
              <Checkbox
                checked={readOnly}
                onCheckedChange={setReadOnly}
                label="只读访问"
                description={
                  readOnly
                    ? "允许浏览，禁止新建、重命名和删除。"
                    : "允许在系统权限范围内新建、重命名和删除；保存后立即生效。"
                }
              />
            </div>
          </fieldset>

          {cancelled ? (
            <p
              role="status"
              className="rounded-[var(--radius-sm)] border border-subtle bg-subtle/50 px-3 py-2 text-[12px] text-secondary"
            >
              已取消选择，连接信息尚未更改。
            </p>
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
            取消
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={mutation.isPending}
            disabled={!valid}
          >
            {changeDirectory ? "选择目录并保存" : "保存"}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
