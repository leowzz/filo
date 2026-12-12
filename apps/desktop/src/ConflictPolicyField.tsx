import { useId } from "react";
import { cn, Select } from "@/ui";
import type { ConflictPolicy } from "./types";

export function ConflictPolicyField({
  value,
  onChange,
  presentation = "select",
  sourceLabel = "上传的文件",
}: {
  presentation?: "select" | "choices";
  value: ConflictPolicy;
  onChange: (value: ConflictPolicy) => void;
  sourceLabel?: string;
}) {
  const groupId = useId();

  if (presentation === "choices") {
    const options: {
      value: ConflictPolicy;
      title: string;
      description: string;
    }[] = [
      {
        value: "overwrite",
        title: "覆盖同名文件",
        description: `用${sourceLabel}替换已有文件，文件夹合并。`,
      },
      {
        value: "rename",
        title: "自动改名",
        description: "为新文件添加编号，保留两份内容。",
      },
    ];

    return (
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-[12px] font-medium text-primary">
          遇到同名项目时
        </legend>
        <div className="flex flex-col gap-2">
          {options.map((option) => {
            const selected = value === option.value;
            return (
              <label
                key={option.value}
                className={cn(
                  "flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-md)] border px-3 py-2.5 transition-colors duration-[var(--duration-fast)]",
                  selected
                    ? "border-[var(--accent)] bg-accent-soft/45"
                    : "border-default bg-surface hover:border-strong hover:bg-hover",
                )}
              >
                <input
                  type="radio"
                  name={groupId}
                  value={option.value}
                  checked={selected}
                  onChange={() => onChange(option.value)}
                  aria-describedby={`${groupId}-${option.value}`}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-primary">
                    {option.title}
                  </span>
                  <span
                    id={`${groupId}-${option.value}`}
                    className="text-[12px] leading-snug text-secondary"
                  >
                    {option.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        {value === "overwrite" ? (
          <p className="rounded-[var(--radius-sm)] border border-[var(--warning)]/25 bg-warning-soft px-3 py-2 text-[12px] leading-relaxed text-warning">
            旧内容无法在 Filo
            中撤销。文件夹合并时保留目标独有的内容；文件和文件夹不能互相覆盖。
          </p>
        ) : null}
      </fieldset>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={groupId}
        className="text-[12px] font-medium text-primary"
      >
        遇到同名项目
      </label>
      <Select
        id={groupId}
        value={value}
        onChange={(event) => onChange(event.target.value as ConflictPolicy)}
        options={[
          { value: "reject", label: "停止同名项目，不覆盖" },
          { value: "overwrite", label: "覆盖同名文件" },
          { value: "skip", label: "跳过已有项目" },
          { value: "rename", label: "自动改名，保留两份" },
        ]}
      />
      <p
        className={
          value === "overwrite"
            ? "rounded-[var(--radius-sm)] border border-[var(--warning)]/25 bg-warning-soft px-3 py-2 text-[12px] leading-relaxed text-warning"
            : "text-[12px] leading-relaxed text-muted"
        }
      >
        {value === "overwrite"
          ? "同名文件将被替换，旧内容无法在 Filo 中撤销。文件夹会合并，目标独有的内容保留；文件和文件夹不能互相覆盖。"
          : value === "skip"
            ? "目标已存在时跳过整个项目；移动时也保留源内容。"
            : value === "rename"
              ? "自动使用“名称 (1)”“名称 (2)”等可用名称，文件扩展名保留。"
              : "同名时停止该项，其他项目继续处理。"}
      </p>
    </div>
  );
}
