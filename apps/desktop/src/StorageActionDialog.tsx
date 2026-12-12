import { type FormEvent } from "react";
import {
  Button,
  Dialog as UiDialog,
  DialogBody,
  DialogFooter,
  Input,
} from "@/ui";
import { AddStorageDialog } from "./AddStorageDialog";
import { errorMessage } from "./api";
import { ConflictPolicyField } from "./ConflictPolicyField";
import type { ConflictPolicy, Entry, Volume } from "./types";

export type Dialog =
  | { type: "add" }
  | { type: "folder" }
  | { type: "rename"; entry: Entry };

export function StorageActionDialog({
  dialog,
  conflictPolicy,
  setConflictPolicy,
  mutation,
  submit,
  name,
  setName,
  readOnly,
  setReadOnly,
  onClose,
  onSavedS3,
}: {
  dialog: Dialog;
  conflictPolicy: ConflictPolicy;
  setConflictPolicy: (policy: ConflictPolicy) => void;
  mutation: { isPending: boolean; isError: boolean; error: unknown };
  submit: (event: FormEvent) => void;
  name: string;
  setName: (name: string) => void;
  readOnly: boolean;
  setReadOnly: (readOnly: boolean) => void;
  onClose: () => void;
  onSavedS3: (volume: Omit<Volume, "capabilities">) => void;
}) {
  if (dialog.type === "add") {
    return (
      <AddStorageDialog
        mutation={mutation}
        submit={submit}
        readOnly={readOnly}
        setReadOnly={setReadOnly}
        onClose={onClose}
        onSaved={onSavedS3}
      />
    );
  }

  const invalidName =
    !name.trim() || name === "." || name === ".." || /[/\\:\0]/.test(name);

  return (
    <UiDialog
      open
      onClose={onClose}
      title={dialog.type === "folder" ? "新建文件夹" : "重命名"}
      size="sm"
      busy={mutation.isPending}
    >
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <DialogBody className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="entry-name"
              className="text-[12px] font-medium text-primary"
            >
              {dialog.type === "folder" ? "文件夹名称" : "新名称"}
            </label>
            <Input
              id="entry-name"
              data-autofocus
              value={name}
              error={name.length > 0 && invalidName}
              disabled={mutation.isPending}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={255}
              placeholder="输入名称"
            />
          </div>

          {dialog.type === "rename" ? (
            <ConflictPolicyField
              value={conflictPolicy}
              onChange={setConflictPolicy}
            />
          ) : null}

          <p className="text-[12px] leading-relaxed text-muted">
            {dialog.type === "folder"
              ? "将在当前目录中创建，不会覆盖已有项目。"
              : "文件夹内的内容会一并处理，远程操作进度可在传输任务中查看。"}
          </p>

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
            disabled={invalidName}
          >
            {dialog.type === "folder" ? "创建文件夹" : "保存名称"}
          </Button>
        </DialogFooter>
      </form>
    </UiDialog>
  );
}
