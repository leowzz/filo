import { useState } from "react";
import { FolderOpen } from "lucide-react";
import { getIpcErrorMessage } from "@/lib/ipc";
import {
  photoApi,
  pickPhotoDirectory,
  type PhotoDirectory,
  type PhotoPlan,
} from "./photoApi";
import type { Volume } from "./types";
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
  cn,
} from "@/ui";

export function PhotoImportDialog({
  preset,
  volumes,
  onClose,
  onPlanned,
  onPicked,
}: {
  preset: PhotoPlan | null;
  volumes: Volume[];
  onClose: () => void;
  onPlanned: (id: string) => void;
  onPicked: () => void;
}) {
  const [name, setName] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}_拍摄`;
  });
  const [cardName, setCardName] = useState(preset?.card_name || "主卡");
  const [directories, setDirectories] = useState<
    Partial<Record<"source" | "jpg" | "raw", PhotoDirectory>>
  >(() =>
    preset
      ? Object.fromEntries(
          (["source", "jpg", "raw"] as const).map((field) => {
            const volume = volumes.find(
              (v) => v.id === preset[field].volume_id,
            );
            return [
              field,
              {
                locator: preset[field],
                path:
                  volume?.root.type === "local"
                    ? volume.root.root_path
                    : "请重新选择目录",
              },
            ];
          }),
        )
      : {},
  );
  const [layout, setLayout] = useState<PhotoPlan["layout"]>(
    preset?.layout ?? "date",
  );
  const [keep, setKeep] = useState(preset?.keep_hierarchy ?? false);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const choose = async (field: "source" | "jpg" | "raw") => {
    try {
      const value = await pickPhotoDirectory(field === "source");
      if (value) {
        setDirectories((old) => ({ ...old, [field]: value }));
        onPicked();
      }
    } catch (err) {
      setError(getIpcErrorMessage(err));
    }
  };

  const submit = async () => {
    const { source, jpg, raw } = directories;
    if (!source || !jpg || !raw) return;
    setBusy(true);
    setError("");
    try {
      const session = await photoApi.plan({
        name,
        card_name: cardName,
        source: source.locator,
        jpg: jpg.locator,
        raw: raw.locator,
        layout,
        keep_hierarchy: keep,
        date_override: date || null,
      });
      onPlanned(session.id);
    } catch (err) {
      setError(getIpcErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const presets = [
    { label: "按拍摄日期", layout: "date", keep: false },
    { label: "按日期并保留层级", layout: "date", keep: true },
    { label: "按批次并保留层级", layout: "batch", keep: true },
    { label: "保留原始目录", layout: "original", keep: true },
  ] as const;

  return (
    <Dialog
      open
      title="从存储卡导入"
      description="配置来源与 JPG/RAW 归档根目录，导入会完整保留存储卡原始文件。"
      onClose={onClose}
      busy={busy}
      size="lg"
    >
      <DialogBody className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-[12px] text-secondary">
            <span>拍摄批次</span>
            <Input
              size="sm"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-secondary">
            <span>存储卡别名</span>
            <Input
              size="sm"
              value={cardName}
              onChange={(e) => setCardName(e.target.value)}
              disabled={busy}
            />
          </label>
        </div>

        <div className="flex flex-col gap-2">
          {(["source", "jpg", "raw"] as const).map((field) => (
            <div
              key={field}
              className="flex items-center justify-between gap-3"
            >
              <span className="w-24 shrink-0 text-[12px] font-medium text-secondary">
                {field === "source"
                  ? "照片来源"
                  : field === "jpg"
                    ? "JPG 根目录"
                    : "RAW 根目录"}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void choose(field)}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-default bg-surface px-2.5 py-1.5 text-left text-[12px] text-primary transition-colors hover:border-strong hover:bg-hover disabled:opacity-50"
              >
                <FolderOpen size={14} className="shrink-0 text-accent" />
                <span className="truncate font-mono">
                  {directories[field]?.path ?? "选择目录"}
                </span>
              </button>
            </div>
          ))}
          <p className="text-[11.5px] text-muted">
            RAW 目录建议放在图库扫描范围之外。导入不会删除存储卡上的文件。
          </p>
        </div>

        <fieldset className="flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            整理预设
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => {
              const selected = layout === p.layout && keep === p.keep;
              return (
                <button
                  key={p.label}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setLayout(p.layout);
                    setKeep(p.keep);
                  }}
                  className={cn(
                    "cursor-pointer rounded-[var(--radius-sm)] border px-2.5 py-1 text-[12px] font-medium transition-colors",
                    selected
                      ? "border-accent bg-accent-soft text-accent-text"
                      : "border-default bg-surface text-secondary hover:border-strong hover:text-primary",
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid grid-cols-2 items-end gap-3">
          <label className="flex flex-col gap-1 text-[12px] text-secondary">
            <span>归档方式</span>
            <Select
              size="sm"
              disabled={busy}
              value={layout}
              onChange={(e) => setLayout(e.target.value as PhotoPlan["layout"])}
              options={[
                { value: "date", label: "拍摄日期" },
                { value: "batch", label: "自定义批次" },
                { value: "original", label: "不新增分组" },
              ]}
            />
          </label>
          <Checkbox
            checked={keep}
            disabled={busy}
            onCheckedChange={setKeep}
            label="保留原始文件夹层级"
          />
        </div>

        <label className="flex flex-col gap-1 text-[12px] text-secondary">
          <span>缺失或冲突的拍摄日期（可选）</span>
          <Input
            size="sm"
            type="date"
            disabled={busy}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <span className="text-[11px] text-muted">
            时间或相机矛盾仍需检查配对。
          </span>
        </label>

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
        <Button variant="secondary" size="sm" disabled={busy} onClick={onClose}>
          取消
        </Button>
        <Button
          variant="primary"
          size="sm"
          loading={busy}
          disabled={
            busy ||
            !name.trim() ||
            !directories.source ||
            !directories.jpg ||
            !directories.raw
          }
          onClick={() => void submit()}
        >
          {busy ? "正在扫描并校验来源内容…" : "扫描并预览实际路径"}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
