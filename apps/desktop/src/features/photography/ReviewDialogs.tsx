import { Button, Dialog, DialogBody, DialogFooter, Kbd } from "@/ui";

const SHORTCUT_GROUPS: Array<{
  title: string;
  span?: boolean;
  items: Array<{ keys: string[]; desc: string }>;
}> = [
  {
    title: "浏览与视图",
    items: [
      { keys: ["←", "→"], desc: "切换上一张 / 下一张照片" },
      { keys: ["E"], desc: "切换大图视图 (Loupe)" },
      { keys: ["G"], desc: "切换网格视图 (Contact Sheet)" },
      { keys: ["T"], desc: "显示 / 隐藏底部胶片带" },
      { keys: ["I"], desc: "显示 / 隐藏 EXIF 信息 HUD" },
      { keys: ["F"], desc: "显示 / 隐藏 AF 对焦点框" },
      { keys: ["?"], desc: "打开 / 关闭快捷键列表" },
      { keys: ["Esc"], desc: "退出缩放、弹窗或退出审图" },
    ],
  },
  {
    title: "初选标记与星级",
    items: [
      { keys: ["C", "P"], desc: "标记为留用" },
      { keys: ["X"], desc: "标记为排除" },
      { keys: ["U"], desc: "清除旗标（设为未标）" },
      { keys: ["1", "–", "5"], desc: "设置 1 至 5 星评级" },
      { keys: ["0"], desc: "清除星级" },
      { keys: ["[", "]"], desc: "降一星 / 升一星（Shift 自动前进）" },
      { keys: ["⌘", "Z"], desc: "撤销上一步标记" },
    ],
  },
  {
    title: "缩放与平移",
    span: true,
    items: [
      { keys: ["Space", "Z"], desc: "循环切换 适应 / 100% / 200%" },
      { keys: ["⌘", "0"], desc: "适应窗口" },
      { keys: ["⌘", "1"], desc: "100% 原始像素（居中于对焦点）" },
      { keys: ["⌘", "2"], desc: "200% 细节放大" },
      { keys: ["滚轮"], desc: "大图画布平滑缩放，放大后拖拽平移" },
    ],
  },
];

export function ReviewHelpDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="审图快捷键"
      description="专业键盘流初选操作，无需离开键盘即可高速筛选与检视焦点。"
      className="studio-dialog"
    >
      <DialogBody className="grid gap-5 md:grid-cols-2">
        {SHORTCUT_GROUPS.map((group) => (
          <div
            key={group.title}
            className={
              group.span
                ? "flex flex-col gap-2 md:col-span-2"
                : "flex flex-col gap-2"
            }
          >
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              {group.title}
            </h3>
            <div
              className={
                group.span
                  ? "grid divide-y divide-subtle rounded-[var(--radius-md)] border border-subtle bg-surface/60 md:grid-cols-2 md:divide-y-0"
                  : "flex flex-col divide-y divide-subtle rounded-[var(--radius-md)] border border-subtle bg-surface/60"
              }
            >
              {group.items.map((item) => (
                <div
                  key={item.desc}
                  className={
                    group.span
                      ? "flex items-center justify-between gap-3 border-subtle px-3 py-2 text-[12px] md:border-b md:odd:border-r md:last:border-b-0 md:[&:nth-last-child(2):nth-child(odd)]:border-b-0"
                      : "flex items-center justify-between gap-3 px-3 py-2 text-[12px]"
                  }
                >
                  <span className="min-w-0 text-secondary">{item.desc}</span>
                  <Kbd keys={item.keys} className="shrink-0" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" size="sm" onClick={onClose}>
          知道了
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

export function ReviewExitDialog({
  status,
  onCancel,
  onLeave,
}: {
  status: "saving" | "failed" | "pending" | null;
  onCancel: () => void;
  onLeave: () => void;
}) {
  return (
    <Dialog
      open={status !== null}
      onClose={onCancel}
      size="sm"
      title="退出审图"
      className="studio-dialog"
    >
      <DialogBody className="flex flex-col gap-2 text-[13px] leading-relaxed text-secondary">
        <p role="status" className="font-medium text-primary">
          {status === "saving"
            ? "正在保存审图进度…"
            : status === "pending"
              ? "保存仍未完成，可以返回继续等待，或直接退出审图。"
              : "部分更改未能保存，可以返回重试，或直接退出审图。"}
        </p>
        <p className="text-[12px] text-muted">
          立即退出可能导致尚未写入存储的标记丢失。
        </p>
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" size="sm" onClick={onCancel}>
          返回审图
        </Button>
        <Button variant="danger" size="sm" onClick={onLeave}>
          退出审图
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
