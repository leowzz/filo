import { Copy, MoveRight, Upload } from "lucide-react";
import { useState } from "react";
import { Button, Dialog, DialogBody, DialogFooter } from "@/ui";
import { ConflictPolicyField } from "./ConflictPolicyField";
import type { ConflictPolicy } from "./types";

export function UploadDialog({
  paths,
  sources,
  total,
  destination,
  operation = "upload",
  onClose,
  onStart,
}: {
  paths: string[];
  sources: string[];
  total: number;
  destination?: string;
  operation?: "upload" | "copy" | "move";
  onClose: () => void;
  onStart: (policy: ConflictPolicy) => void;
}) {
  const [policy, setPolicy] = useState<ConflictPolicy>("overwrite");
  const action =
    operation === "upload" ? "上传" : operation === "copy" ? "复制" : "移动";
  const ActionIcon =
    operation === "upload" ? Upload : operation === "copy" ? Copy : MoveRight;

  return (
    <Dialog
      open
      onClose={onClose}
      title="发现同名文件或文件夹"
      size="md"
    >
      <DialogBody className="flex flex-col gap-3.5">
        <p className="text-[13px] leading-relaxed text-secondary">
          将 <strong className="text-primary tabular-nums">{total}</strong> 个项目
          {action}到{" "}
          <span className="font-mono text-[12px] text-primary">
            {destination}
          </span>
          ，以下{" "}
          <strong className="text-primary tabular-nums">{paths.length}</strong>{" "}
          个项目存在同名，请选择处理方式。
        </p>

        <ul className="m-0 max-h-36 list-none space-y-1 overflow-y-auto rounded-[var(--radius-sm)] border border-subtle bg-subtle/45 px-3 py-2 font-mono text-[11px] text-secondary">
          {paths.map((path, index) => {
            const normalized = path.replaceAll("\\", "/");
            const root = sources
              .map((source) => source.replaceAll("\\", "/"))
              .find(
                (source) =>
                  normalized === source || normalized.startsWith(`${source}/`),
              );
            const display = root
              ? normalized.slice(root.lastIndexOf("/") + 1)
              : normalized.split("/").pop();
            return (
              <li key={`${index}:${path}`} className="truncate" title={display}>
                {display}
              </li>
            );
          })}
        </ul>

        <ConflictPolicyField
          presentation="choices"
          value={policy}
          onChange={setPolicy}
          sourceLabel={`${action}的项目`}
        />
      </DialogBody>

      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          取消
        </Button>
        <Button
          variant="primary"
          leadingIcon={<ActionIcon size={14} strokeWidth={1.75} />}
          onClick={() => onStart(policy)}
        >
          继续{action}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
