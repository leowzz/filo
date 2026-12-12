import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, WrapText } from "lucide-react";
import { fileExtension, formatCount } from "@/lib/format";
import { highlightCode } from "@/lib/highlightWorker";
import { Badge, Button, cn, toast } from "@/ui";

export function TextPreview({
  name,
  content,
  truncated = false,
}: {
  name: string;
  content: string;
  truncated?: boolean;
}) {
  const [result, setResult] = useState<{
    name: string;
    content: string;
    html: string;
  } | null>(null);
  const [wordWrap, setWordWrap] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!content) return;
    const controller = new AbortController();
    void highlightCode(name, content, controller.signal).then((html) => {
      if (!controller.signal.aborted && html !== null) {
        setResult({ name, content, html });
      }
    });
    return () => controller.abort();
  }, [name, content]);

  const html =
    result?.name === name && result.content === content ? result.html : null;

  const lineCount = useMemo(() => {
    if (!content) return 0;
    let count = 1;
    for (let i = 0; i < content.length; i += 1) {
      if (content.charCodeAt(i) === 10) count += 1;
    }
    return count;
  }, [content]);

  const lineNumbers = useMemo(() => {
    if (wordWrap || lineCount === 0) return "";
    const lines = new Array<string>(lineCount);
    for (let i = 0; i < lineCount; i += 1) {
      lines[i] = String(i + 1);
    }
    return lines.join("\n");
  }, [lineCount, wordWrap]);

  const ext = fileExtension(name).toUpperCase() || "TEXT";

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      toast.success("已复制文件内容", { durationMs: 2000 });
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("无法访问剪贴板");
    }
  }, [content]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--hljs-bg)]">
      {/* Code Preview Toolbar */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-subtle bg-canvas/85 px-3">
        <div className="flex items-center gap-2">
          <Badge size="xs" tone="neutral">
            {ext}
          </Badge>
          <span className="text-[11px] text-muted tabular-nums">
            {formatCount(lineCount, "行")}
          </span>
          {truncated && (
            <Badge size="xs" tone="warning">
              仅预览前 1 MiB
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="xs"
            variant={wordWrap ? "subtle" : "ghost"}
            leadingIcon={<WrapText size={12} strokeWidth={1.75} />}
            aria-pressed={wordWrap}
            onClick={() => setWordWrap((prev) => !prev)}
          >
            自动换行
          </Button>
          <Button
            size="xs"
            variant="secondary"
            leadingIcon={
              copied ? (
                <Check size={12} strokeWidth={2} className="text-success" />
              ) : (
                <Copy size={12} strokeWidth={1.75} />
              )
            }
            onClick={() => void handleCopy()}
          >
            {copied ? "已复制" : "复制内容"}
          </Button>
        </div>
      </div>

      {/* Code Viewport with Aligned Line-Number Gutter */}
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="flex min-h-full min-w-full items-stretch">
          {!wordWrap && lineCount > 0 && (
            <pre
              aria-hidden="true"
              className="m-0 shrink-0 select-none border-r border-subtle bg-canvas/50 px-3 py-3.5 text-right font-mono text-[12px] leading-[1.65] text-muted/75 tabular-nums"
            >
              {lineNumbers}
            </pre>
          )}
          <pre
            className={cn(
              "hljs m-0 min-w-0 flex-1 px-4 py-3.5 font-mono text-[12px] leading-[1.65] text-[var(--hljs-fg)] select-text",
              wordWrap
                ? "whitespace-pre-wrap break-all"
                : "whitespace-pre overflow-x-visible",
            )}
          >
            {html !== null ? (
              // Only highlight.js output enters HTML; it escapes all source markup.
              <code
                className="font-mono"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            ) : (
              <code className="font-mono">{content}</code>
            )}
          </pre>
        </div>
      </div>
    </div>
  );
}
