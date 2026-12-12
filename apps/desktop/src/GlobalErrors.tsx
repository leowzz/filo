import { Component, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Copy, RotateCcw } from "lucide-react";
import { Button, Dialog, DialogBody, DialogFooter, toast } from "@/ui";
import { reportAppError, useAppErrors } from "./errors";

const sources = {
  backend: "后台操作异常",
  script: "界面脚本异常",
  promise: "未处理的异步异常",
  render: "界面渲染异常",
  notifications: "异常通知连接失败",
};

export class AppErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    reportAppError("render", "", undefined, error);
  }
  render() {
    if (this.state.failed)
      return (
        <main
          role="alert"
          className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-canvas px-6 text-center text-primary"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-lg)] bg-danger-soft text-danger">
            <AlertTriangle size={24} strokeWidth={1.75} />
          </div>
          <h1 className="m-0 text-[16px] font-semibold text-primary">
            界面发生异常
          </h1>
          <p className="m-0 max-w-sm text-[13px] leading-relaxed text-secondary">
            请重新加载界面。尚未保存的输入需要重新填写。
          </p>
          <div className="mt-2">
            <Button
              variant="primary"
              size="md"
              leadingIcon={<RotateCcw size={14} strokeWidth={1.75} />}
              onClick={() => window.location.reload()}
            >
              重新加载界面
            </Button>
          </div>
        </main>
      );
    return this.props.children;
  }
}

export function GlobalErrors() {
  const errors = useAppErrors((state) => state.errors);
  const dismiss = useAppErrors((state) => state.dismiss);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const active = errors.length > 0;

  useEffect(() => {
    setCopied(false);
    setCopyError("");
  }, [active, errors.length]);

  const details = errors
    .map(
      (error) =>
        `${sources[error.source]}${error.location ? ` · ${error.location}` : ""}\n诊断编号：${error.id}\n发生次数：${error.count}${error.details ? `\n${error.details}` : ""}`,
    )
    .join("\n\n");

  const handleCopy = () => {
    void navigator.clipboard
      .writeText(details)
      .then(() => {
        setCopied(true);
        setCopyError("");
        toast.success("诊断信息已复制");
      })
      .catch(() => {
        setCopied(false);
        setCopyError("复制失败，请手动选中下方诊断信息复制");
      });
  };

  return (
    <Dialog
      open={active}
      onClose={dismiss}
      size="lg"
      title={
        <span className="inline-flex items-center gap-2 text-primary">
          <AlertTriangle
            size={16}
            strokeWidth={1.75}
            className="shrink-0 text-warning"
          />
          发生异常
        </span>
      }
      description="部分操作发生异常，无法确认是否完成。请关闭提示，检查操作结果后重试。"
    >
      <DialogBody className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-secondary">
            诊断信息（{errors.length} 条）
          </span>
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={
              copied ? (
                <Check size={14} strokeWidth={2} className="text-success" />
              ) : (
                <Copy size={14} strokeWidth={1.75} />
              )
            }
            onClick={handleCopy}
          >
            {copied ? "已复制" : "复制"}
          </Button>
        </div>
        <pre
          role="alert"
          className="m-0 max-h-[42vh] overflow-auto rounded-[var(--radius-sm)] border border-default bg-subtle p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-primary select-text"
        >
          {details}
        </pre>
        {copyError ? (
          <p className="m-0 text-[12px] text-danger" role="status">
            {copyError}
          </p>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button
          variant="secondary"
          size="md"
          leadingIcon={<Copy size={14} strokeWidth={1.75} />}
          onClick={handleCopy}
        >
          复制诊断信息
        </Button>
        <Button variant="primary" size="md" onClick={dismiss}>
          知道了
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
