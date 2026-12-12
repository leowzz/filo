import { useState } from "react";
import { CornerDownLeft, FolderSearch } from "lucide-react";
import { Button, Input } from "@/ui";

export function BucketPrefixNavigation({
  volumeId,
  rootPrefix,
  path,
  navigate,
}: {
  volumeId: string;
  rootPrefix: string;
  path: string;
  navigate: (volumeId: string, path: string) => void;
}) {
  const currentPrefix = [rootPrefix, path].filter(Boolean).join("/");
  const [draft, setDraft] = useState(currentPrefix ? `${currentPrefix}/` : "");
  const [error, setError] = useState("");

  return (
    <form
      className="flex min-w-0 flex-1 flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        const input = draft.trim().replace(/^\/+/, "");
        const parts = input.split("/");
        if (/[\\:\0]/.test(input) || parts.includes("..")) {
          setError("请输入桶内目录前缀，不能包含上级路径、反斜杠或完整网址。");
          return;
        }
        const prefix = parts.filter((part) => part && part !== ".").join("/");
        let target = prefix;
        if (rootPrefix) {
          if (!prefix || prefix === rootPrefix) target = "";
          else if (prefix.startsWith(`${rootPrefix}/`))
            target = prefix.slice(rootPrefix.length + 1);
          else {
            setError(`此连接只能访问 ${rootPrefix}/ 内的目录。`);
            return;
          }
        }
        if (!input.endsWith("/") && /\.[^/.]+$/.test(target))
          target = target.split("/").slice(0, -1).join("/");
        setError("");
        const destinationPrefix = [rootPrefix, target]
          .filter(Boolean)
          .join("/");
        setDraft(destinationPrefix ? `${destinationPrefix}/` : "");
        if (target !== path) navigate(volumeId, target);
      }}
    >
      <div className="flex items-center gap-1.5">
        <Input
          size="sm"
          mono
          error={!!error}
          aria-label="桶内目录前缀"
          aria-describedby={error ? "bucket-prefix-error" : undefined}
          placeholder="输入 S3 目录前缀，例如 assets/2026/"
          prefix={<FolderSearch size={13} strokeWidth={1.75} />}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setError("");
          }}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setDraft(currentPrefix ? `${currentPrefix}/` : "");
              setError("");
              event.currentTarget.blur();
            }
          }}
          containerClassName="max-w-[420px]"
        />
        <Button
          type="submit"
          size="xs"
          variant="secondary"
          trailingIcon={<CornerDownLeft size={11} strokeWidth={1.75} />}
          className="h-7"
        >
          跳转
        </Button>
      </div>
      {error && (
        <span
          id="bucket-prefix-error"
          role="alert"
          className="text-[11px] leading-snug text-danger"
        >
          {error}
        </span>
      )}
    </form>
  );
}
