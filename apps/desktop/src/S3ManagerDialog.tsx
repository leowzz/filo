import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  Database,
  History,
  Link2,
  Plus,
  Shield,
  Tag,
  Trash2,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { formatBytes } from "@/lib/format";
import { queryKeys } from "@/lib/queryKeys";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  EmptyState,
  IconButton,
  Input,
  Select,
  SkeletonRows,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@/ui";
import { errorMessage } from "./api";
import {
  browsingApi,
  type ObjectVersion,
  type Properties,
  type S3Action,
  type VersionPage,
} from "./browsingApi";
import type { Locator, Volume } from "./types";

type Tab = "bucket" | "versions" | "share" | "metadata" | "tags" | "acl";

function Pairs({
  value,
  onChange,
  disabled = false,
}: {
  value: [string, string][];
  onChange: (value: [string, string][]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      {value.map(([key, text], index) => (
        <div key={index} className="flex items-center gap-2">
          <Input
            size="sm"
            mono
            disabled={disabled}
            aria-label={`名称 ${index + 1}`}
            placeholder="键名"
            value={key}
            onChange={(e) =>
              onChange(
                value.map((pair, i) =>
                  i === index ? [e.target.value, pair[1]] : pair,
                ),
              )
            }
          />
          <Input
            size="sm"
            mono
            disabled={disabled}
            aria-label={`值 ${index + 1}`}
            placeholder="值"
            value={text}
            onChange={(e) =>
              onChange(
                value.map((pair, i) =>
                  i === index ? [pair[0], e.target.value] : pair,
                ),
              )
            }
          />
          <IconButton
            size="sm"
            variant="danger"
            disabled={disabled}
            aria-label={`移除第 ${index + 1} 项`}
            tooltip="移除"
            onClick={() => onChange(value.filter((_, i) => i !== index))}
          >
            <Trash2 size={14} strokeWidth={1.75} />
          </IconButton>
        </div>
      ))}
      <div>
        <Button
          size="xs"
          variant="secondary"
          disabled={disabled}
          leadingIcon={<Plus size={12} strokeWidth={2} />}
          onClick={() => onChange([...value, ["", ""]])}
        >
          添加一项
        </Button>
      </div>
    </div>
  );
}

function pairsObject(pairs: [string, string][]): Record<string, string> {
  if (
    pairs.some(([k]) => !k.trim()) ||
    new Set(pairs.map(([k]) => k)).size !== pairs.length
  ) {
    throw new Error("名称不能为空或重复");
  }
  return Object.fromEntries(pairs);
}

function PropertyEditor({
  properties,
  onSave,
  busy,
  readOnly,
}: {
  properties: Properties;
  onSave: (action: S3Action) => void;
  busy: boolean;
  readOnly: boolean;
}) {
  const [pairs, setPairs] = useState<[string, string][]>(
    Object.entries(properties.metadata),
  );
  const [type, setType] = useState(properties.content_type);
  const [error, setError] = useState("");
  const disabled = busy || readOnly;

  return (
    <form
      className="flex flex-col gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          onSave({
            action: "set_metadata",
            etag: properties.etag,
            content_type: type,
            metadata: pairsObject(pairs),
          });
          setError("");
        } catch (err) {
          setError(errorMessage(err));
        }
      }}
    >
      <fieldset disabled={disabled} className="m-0 flex flex-col gap-3.5 border-0 p-0">
        <div className="flex flex-col gap-1.5">
          <label className="text-[12px] font-medium text-primary">
            内容类型（Content-Type）
          </label>
          <Input
            mono
            value={type}
            onChange={(e) => setType(e.target.value)}
            required
          />
          <p className="text-[11px] text-muted">
            修改自定义 Metadata 会保存对象的新副本；启用版本控制时会产生新版本。最大支持 5 GiB 对象。
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-primary">
            自定义 Metadata
          </span>
          <Pairs value={pairs} onChange={setPairs} disabled={disabled} />
        </div>

        <div className="flex justify-end pt-1">
          <Button type="submit" variant="primary" loading={busy} disabled={readOnly}>
            保存 Metadata
          </Button>
        </div>
      </fieldset>
      {error ? (
        <p
          role="alert"
          className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
        >
          {error}
        </p>
      ) : null}
    </form>
  );
}

function TagsEditor({
  tags,
  onSave,
  busy,
  readOnly,
}: {
  tags: Record<string, string>;
  onSave: (action: S3Action) => void;
  busy: boolean;
  readOnly: boolean;
}) {
  const [pairs, setPairs] = useState<[string, string][]>(Object.entries(tags));
  const [error, setError] = useState("");
  const disabled = busy || readOnly;

  return (
    <form
      className="flex flex-col gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          onSave({ action: "set_tags", tags: pairsObject(pairs) });
          setError("");
        } catch (err) {
          setError(errorMessage(err));
        }
      }}
    >
      <fieldset disabled={disabled} className="m-0 flex flex-col gap-3.5 border-0 p-0">
        <p className="text-[12px] text-secondary">
          最多 10 个标签；保存会替换当前对象的完整标签集合。
        </p>
        <Pairs value={pairs} onChange={setPairs} disabled={disabled} />
        <div className="flex justify-end pt-1">
          <Button type="submit" variant="primary" loading={busy} disabled={readOnly}>
            保存标签
          </Button>
        </div>
      </fieldset>
      {error ? (
        <p
          role="alert"
          className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
        >
          {error}
        </p>
      ) : null}
    </form>
  );
}

const tabMeta: Record<Tab, { label: string; icon: typeof Database }> = {
  bucket: { label: "Bucket", icon: Database },
  versions: { label: "历史版本", icon: History },
  share: { label: "分享链接", icon: Link2 },
  metadata: { label: "Metadata", icon: Wrench },
  tags: { label: "标签", icon: Tag },
  acl: { label: "访问权限", icon: Shield },
};

export function S3ManagerDialog({
  volume,
  locator,
  object,
  onClose,
}: {
  volume: Volume;
  locator: Locator;
  object: boolean;
  onClose: () => void;
}) {
  const tabs: Tab[] = object
    ? ["versions", "share", "metadata", "tags", "acl"]
    : volume.root.type === "s3" && !volume.root.prefix && !locator.logical_path
      ? ["bucket", "versions"]
      : ["versions"];

  const [tab, setTab] = useState<Tab>(tabs[0]);
  const [confirmation, setConfirmation] = useState("");
  const [bucketName, setBucketName] = useState("");
  const [acl, setAcl] = useState("private");
  const [expires, setExpires] = useState(3600);
  const [share, setShare] = useState("");
  const [message, setMessage] = useState("");
  const [cursor, setCursor] = useState<{
    key: string | null;
    version: string | null;
  }>({ key: null, version: null });
  const [history, setHistory] = useState<(typeof cursor)[]>([]);
  const [pendingVersion, setPendingVersion] = useState<{
    version: ObjectVersion;
    remove: boolean;
  } | null>(null);
  const [versionConfirm, setVersionConfirm] = useState("");
  const client = useQueryClient();

  // Fix: Do NOT fire a redundant HEAD `properties` request when on the `"share"` tab.
  const needsRemoteQuery = tab !== "share";

  const query = useQuery({
    queryKey: queryKeys.s3Object(
      volume.id,
      locator.logical_path,
      tab,
      cursor.key,
      cursor.version,
    ),
    enabled: needsRemoteQuery,
    queryFn: () =>
      browsingApi.s3<unknown>(
        locator,
        tab === "versions"
          ? {
              action: "versions",
              exact: object,
              key_marker: cursor.key,
              version_marker: cursor.version,
            }
          : {
              action:
                tab === "bucket"
                  ? "bucket_status"
                  : tab === "metadata"
                    ? "properties"
                    : tab === "tags"
                      ? "tags"
                      : "acl",
            },
      ),
    retry: false,
  });

  const mutation = useMutation({
    mutationFn: ({
      action,
      target = locator,
    }: {
      action: S3Action;
      target?: Locator;
    }) => browsingApi.s3<{ url?: string }>(target, action),
    onSuccess: async (result, request) => {
      if (request.action.action === "share") {
        setShare(result.url ?? "");
        toast.success("已生成临时下载链接");
        return;
      }
      const nextMessage =
        request.action.action === "create_bucket"
          ? `Bucket「${request.action.name}」已创建，可在添加存储位置中连接。`
          : request.action.action === "delete_bucket"
            ? "Bucket 已删除，此连接可从侧栏移除。"
            : "操作完成";
      setMessage(nextMessage);
      toast.success(nextMessage);
      setPendingVersion(null);
      setConfirmation("");
      await client.invalidateQueries({ queryKey: queryKeys.s3Root() });
      await client.invalidateQueries({
        queryKey: queryKeys.entriesVolume(volume.id),
      });
    },
  });

  const run = (action: S3Action) => {
    setMessage("");
    mutation.mutate({ action });
  };

  const bucket = volume.root.type === "s3" ? volume.root.bucket : "";
  const versionPage = query.data as VersionPage | undefined;

  const copyShareUrl = async () => {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(share);
      toast.success("已复制分享链接");
    } catch {
      toast.error("无法复制到剪贴板");
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={
        object
          ? `对象管理 · ${locator.logical_path.split("/").at(-1)}`
          : "S3 存储管理"
      }
      description={bucket ? `s3://${bucket}${locator.logical_path ? `/${locator.logical_path}` : ""}` : undefined}
      size="lg"
      busy={mutation.isPending}
    >
      <Tabs
        value={tab}
        onValueChange={(next) => {
          setTab(next as Tab);
          mutation.reset();
          setMessage("");
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="shrink-0 border-b border-subtle px-5 pt-2">
          <TabsList className="border-b-0">
            {tabs.map((t) => {
              const Icon = tabMeta[t].icon;
              return (
                <TabsTrigger
                  key={t}
                  value={t}
                  icon={<Icon size={13} strokeWidth={1.75} />}
                >
                  {tabMeta[t].label}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>

        <DialogBody className="flex flex-col gap-3.5">
          {volume.read_only ? (
            <p className="rounded-[var(--radius-sm)] border border-[var(--warning)]/25 bg-warning-soft px-3 py-2 text-[12px] text-warning">
              此连接为只读模式；可查看信息并生成临时分享链接，写入操作已禁用。
            </p>
          ) : null}

          {needsRemoteQuery && query.isPending ? (
            <SkeletonRows rows={4} />
          ) : null}

          {needsRemoteQuery && query.isError ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              <span>{errorMessage(query.error)}</span>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => void query.refetch()}
              >
                重试
              </Button>
            </div>
          ) : null}

          {mutation.isError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              {errorMessage(mutation.error)}
            </p>
          ) : null}

          {message ? (
            <p
              role="status"
              className="rounded-[var(--radius-sm)] border border-[var(--success)]/25 bg-success-soft px-3 py-2 text-[12px] text-success"
            >
              {message}
            </p>
          ) : null}

          {/* Bucket tab */}
          <TabsContent value="bucket" className="flex flex-col gap-4">
            {query.isSuccess ? (
              <fieldset
                disabled={mutation.isPending || volume.read_only}
                className="m-0 flex flex-col gap-4 border-0 p-0"
              >
                <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-default bg-subtle/35 px-4 py-3">
                  <div>
                    <div className="font-mono text-[13px] font-semibold text-primary">
                      {bucket}
                    </div>
                    <div className="mt-0.5 text-[12px] text-secondary">
                      版本控制状态
                    </div>
                  </div>
                  <Badge
                    tone={
                      (query.data as { versioning: string }).versioning ===
                      "Enabled"
                        ? "success"
                        : "neutral"
                    }
                    dot
                  >
                    {(
                      {
                        Enabled: "已启用",
                        Suspended: "已暂停",
                        Disabled: "未启用",
                      } as Record<string, string>
                    )[(query.data as { versioning: string }).versioning] ??
                      "未知"}
                  </Badge>
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-primary">
                    输入当前 Bucket 名称（{bucket}）以确认敏感操作
                  </label>
                  <Input
                    mono
                    placeholder={bucket}
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                  />
                  <p className="text-[11px] text-muted">
                    暂停版本控制不会删除已有版本。删除 Bucket
                    无法撤销，且必须先清空所有对象、版本与删除标记。
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      variant="secondary"
                      disabled={confirmation !== bucket}
                      onClick={() =>
                        run({
                          action: "set_versioning",
                          enabled: true,
                          confirmation,
                        })
                      }
                    >
                      启用版本控制
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={confirmation !== bucket}
                      onClick={() =>
                        run({
                          action: "set_versioning",
                          enabled: false,
                          confirmation,
                        })
                      }
                    >
                      暂停版本控制
                    </Button>
                    <Button
                      variant="danger"
                      disabled={confirmation !== bucket}
                      onClick={() =>
                        run({ action: "delete_bucket", confirmation })
                      }
                    >
                      删除空 Bucket
                    </Button>
                  </div>
                </div>

                <div className="border-t border-subtle pt-4">
                  <div className="flex flex-col gap-2">
                    <label className="text-[12px] font-medium text-primary">
                      创建新 Bucket
                    </label>
                    <div className="flex items-center gap-2">
                      <Input
                        mono
                        placeholder="输入新 Bucket 名称"
                        value={bucketName}
                        onChange={(e) => setBucketName(e.target.value)}
                      />
                      <Button
                        variant="primary"
                        disabled={!bucketName.trim()}
                        loading={mutation.isPending}
                        onClick={() =>
                          run({ action: "create_bucket", name: bucketName })
                        }
                      >
                        创建 Bucket
                      </Button>
                    </div>
                  </div>
                </div>
              </fieldset>
            ) : null}
          </TabsContent>

          {/* Versions tab */}
          <TabsContent value="versions" className="flex flex-col gap-3">
            {query.isSuccess && versionPage ? (
              <>
                <p className="text-[12px] leading-relaxed text-secondary">
                  包含历史内容与删除标记。恢复会生成新的当前版本；永久删除某个版本无法撤销，删除当前删除标记可能使旧内容重新可见。
                </p>

                {versionPage.versions.filter(
                  (v) => !object || v.key === locator.logical_path,
                ).length === 0 ? (
                  <EmptyState
                    compact
                    icon={<History size={18} strokeWidth={1.6} />}
                    title="没有历史版本或删除标记"
                  />
                ) : (
                  <div className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface divide-y divide-subtle">
                    {versionPage.versions
                      .filter((v) => !object || v.key === locator.logical_path)
                      .map((v) => (
                        <article
                          key={v.key + v.version_id}
                          className="flex flex-col gap-2 px-3.5 py-3 hover:bg-hover"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="truncate font-mono text-[12px] font-medium text-primary">
                                {v.key}
                              </span>
                              {v.latest ? (
                                <Badge size="xs" tone="accent">
                                  当前
                                </Badge>
                              ) : null}
                              {v.delete_marker ? (
                                <Badge size="xs" tone="danger">
                                  删除标记
                                </Badge>
                              ) : null}
                            </div>
                            <span className="shrink-0 font-mono text-[11px] text-muted tabular-nums">
                              {v.modified}
                              {!v.delete_marker
                                ? ` · ${formatBytes(v.size)}`
                                : ""}
                            </span>
                          </div>
                          <code className="truncate font-mono text-[11px] text-muted">
                            {v.version_id}
                          </code>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <Button
                              size="xs"
                              variant="secondary"
                              disabled={
                                volume.read_only ||
                                v.delete_marker ||
                                mutation.isPending
                              }
                              onClick={() => {
                                setPendingVersion({
                                  version: v,
                                  remove: false,
                                });
                                setVersionConfirm("");
                              }}
                            >
                              恢复为当前版本
                            </Button>
                            <Button
                              size="xs"
                              variant="secondary"
                              disabled={volume.read_only || mutation.isPending}
                              onClick={() => {
                                setPendingVersion({ version: v, remove: true });
                                setVersionConfirm("");
                              }}
                            >
                              永久删除版本
                            </Button>
                            {!v.delete_marker ? (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={mutation.isPending}
                                onClick={() =>
                                  mutation.mutate({
                                    target: { ...locator, logical_path: v.key },
                                    action: {
                                      action: "share",
                                      expires: 3600,
                                      version: v.version_id,
                                    },
                                  })
                                }
                              >
                                此版本分享链接
                              </Button>
                            ) : null}
                          </div>
                        </article>
                      ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-[12px] text-muted">
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={!history.length || query.isFetching}
                    onClick={() => {
                      const prev = history.at(-1);
                      if (prev) setCursor(prev);
                      setHistory(history.slice(0, -1));
                    }}
                  >
                    上一页
                  </Button>
                  <span className="tabular-nums">第 {history.length + 1} 页</span>
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={!versionPage.next_key || query.isFetching}
                    onClick={() => {
                      setHistory([...history, cursor]);
                      setCursor({
                        key: versionPage.next_key,
                        version: versionPage.next_version,
                      });
                    }}
                  >
                    下一页
                  </Button>
                </div>

                {pendingVersion ? (
                  <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--warning)]/30 bg-warning-soft/50 p-3.5">
                    <p className="text-[12px] text-primary">
                      {pendingVersion.remove ? "永久删除" : "恢复"}{" "}
                      <code className="font-mono font-semibold">
                        {pendingVersion.version.key}
                      </code>{" "}
                      的所选版本？请输入完整对象名称确认。
                    </p>
                    <Input
                      size="sm"
                      mono
                      aria-label="确认对象名称"
                      placeholder={pendingVersion.version.key}
                      value={versionConfirm}
                      onChange={(e) => setVersionConfirm(e.target.value)}
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => setPendingVersion(null)}
                      >
                        取消
                      </Button>
                      <Button
                        size="xs"
                        variant={pendingVersion.remove ? "danger" : "primary"}
                        loading={mutation.isPending}
                        disabled={versionConfirm !== pendingVersion.version.key}
                        onClick={() =>
                          mutation.mutate({
                            target: {
                              ...locator,
                              logical_path: pendingVersion.version.key,
                            },
                            action: {
                              action: pendingVersion.remove
                                ? "delete_version"
                                : "restore_version",
                              version: pendingVersion.version.version_id,
                              confirmation: versionConfirm,
                            },
                          })
                        }
                      >
                        确认{pendingVersion.remove ? "永久删除" : "恢复"}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}
          </TabsContent>

          {/* Share tab (no redundant HEAD query!) */}
          <TabsContent value="share" className="flex flex-col gap-3.5">
            <p className="text-[12px] leading-relaxed text-secondary">
              任何获得链接的人都可在到期前直接下载此文件，无需账号。若使用临时凭据，凭据提前失效时链接也会同步失效。
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex min-w-[180px] flex-1 flex-col gap-1.5">
                <label
                  htmlFor="s3-share-expires"
                  className="text-[12px] font-medium text-primary"
                >
                  链接有效期
                </label>
                <Select
                  id="s3-share-expires"
                  value={String(expires)}
                  onChange={(e) => setExpires(Number(e.target.value))}
                  options={[
                    { value: "900", label: "15 分钟" },
                    { value: "3600", label: "1 小时" },
                    { value: "86400", label: "1 天" },
                    { value: "604800", label: "7 天" },
                  ]}
                />
              </div>
              <Button
                variant="primary"
                size="md"
                loading={mutation.isPending}
                leadingIcon={<Link2 size={14} strokeWidth={1.75} />}
                onClick={() => run({ action: "share", expires, version: null })}
              >
                生成下载链接
              </Button>
            </div>
          </TabsContent>

          {share ? (
            <div className="flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-default bg-subtle/35 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-primary">
                  临时下载链接
                </span>
                <Button
                  size="xs"
                  variant="secondary"
                  leadingIcon={<Copy size={12} strokeWidth={1.75} />}
                  onClick={() => void copyShareUrl()}
                >
                  复制链接
                </Button>
              </div>
              <textarea
                readOnly
                rows={3}
                value={share}
                onFocus={(e) => e.target.select()}
                className="w-full resize-none rounded-[var(--radius-sm)] border border-default bg-surface px-2.5 py-2 font-mono text-[11px] leading-relaxed text-primary focus-visible:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
              />
            </div>
          ) : null}

          {/* Metadata tab */}
          <TabsContent value="metadata">
            {query.isSuccess ? (
              <PropertyEditor
                key={query.dataUpdatedAt}
                properties={query.data as Properties}
                readOnly={volume.read_only}
                busy={mutation.isPending}
                onSave={run}
              />
            ) : null}
          </TabsContent>

          {/* Tags tab */}
          <TabsContent value="tags">
            {query.isSuccess ? (
              <TagsEditor
                key={query.dataUpdatedAt}
                tags={query.data as Record<string, string>}
                readOnly={volume.read_only}
                busy={mutation.isPending}
                onSave={run}
              />
            ) : null}
          </TabsContent>

          {/* ACL tab */}
          <TabsContent value="acl" className="flex flex-col gap-3.5">
            {query.isSuccess ? (
              <>
                <pre className="m-0 max-h-44 overflow-auto rounded-[var(--radius-sm)] border border-subtle bg-subtle/50 p-3 font-mono text-[11px] leading-relaxed text-secondary">
                  {JSON.stringify(query.data, null, 2)}
                </pre>
                <fieldset
                  disabled={volume.read_only || mutation.isPending}
                  className="m-0 flex flex-col gap-3 border-0 p-0"
                >
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="s3-acl-select"
                      className="text-[12px] font-medium text-primary"
                    >
                      替换对象 ACL
                    </label>
                    <Select
                      id="s3-acl-select"
                      value={acl}
                      onChange={(e) => setAcl(e.target.value)}
                      options={[
                        { value: "private", label: "仅所有者（private）" },
                        {
                          value: "public-read",
                          label: "公开读取（任何人）",
                        },
                        {
                          value: "authenticated-read",
                          label: "所有已认证的 AWS 用户可读",
                        },
                        {
                          value: "bucket-owner-full-control",
                          label: "Bucket 所有者完全控制",
                        },
                      ]}
                    />
                  </div>
                  <p className="rounded-[var(--radius-sm)] border border-[var(--warning)]/25 bg-warning-soft px-3 py-2 text-[12px] leading-relaxed text-warning">
                    保存会替换现有 ACL 授权。公开读取可让任何人访问；实际权限仍受
                    Bucket 策略约束。禁用 ACL 的服务会拒绝此操作。
                  </p>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="s3-acl-confirm"
                      className="text-[12px] font-medium text-primary"
                    >
                      输入完整对象名称（{locator.logical_path}）确认
                    </label>
                    <Input
                      id="s3-acl-confirm"
                      mono
                      placeholder={locator.logical_path}
                      value={confirmation}
                      onChange={(e) => setConfirmation(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      variant="primary"
                      loading={mutation.isPending}
                      disabled={confirmation !== locator.logical_path}
                      onClick={() =>
                        run({ action: "set_acl", acl, confirmation })
                      }
                    >
                      保存权限
                    </Button>
                  </div>
                </fieldset>
              </>
            ) : null}
          </TabsContent>
        </DialogBody>

        <DialogFooter>
          <Button
            variant="secondary"
            disabled={mutation.isPending}
            onClick={onClose}
          >
            关闭
          </Button>
        </DialogFooter>
      </Tabs>
    </Dialog>
  );
}
