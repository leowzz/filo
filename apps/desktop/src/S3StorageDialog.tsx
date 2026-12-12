import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { queryKeys } from "@/lib/queryKeys";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
  cn,
} from "@/ui";
import { api, errorMessage } from "./api";
import { RequiredMark } from "./components";
import {
  cloudEndpoint,
  cloudRegions,
  endpointMode,
  s3Providers,
  validEndpoint,
  type EndpointMode,
} from "./s3Providers";
import { useBrowser } from "./store";
import type { Connection, S3Input, S3Provider, Volume } from "./types";

export function S3StorageDialog({
  provider = "generic",
  volume,
  onClose,
  onSaved,
}: {
  provider?: S3Provider;
  volume?: Volume;
  onClose: () => void;
  onSaved: (volume: Omit<Volume, "capabilities">) => void;
}) {
  const connections = useQuery({
    queryKey: queryKeys.connections(),
    queryFn: api.connections,
    enabled: Boolean(volume),
  });
  const connection = connections.data?.find(
    (c) => c.id === volume?.connection_id,
  );

  if (volume && !connection) {
    return (
      <Dialog open onClose={onClose} title="编辑 S3 连接" size="sm">
        <DialogBody className="flex flex-col gap-3">
          <p
            role={connections.isError ? "alert" : "status"}
            className={
              connections.isError
                ? "rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
                : "text-[13px] text-secondary"
            }
          >
            {connections.isError
              ? errorMessage(connections.error)
              : "正在读取连接…"}
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            关闭
          </Button>
          {connections.isError ? (
            <Button variant="primary" onClick={() => void connections.refetch()}>
              重试
            </Button>
          ) : null}
        </DialogFooter>
      </Dialog>
    );
  }

  return (
    <S3Form
      provider={connection?.config.provider ?? provider}
      volume={volume}
      connection={connection}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

export function S3Form({
  provider,
  volume,
  connection,
  embedded = false,
  externalBusy = false,
  onBusyChange,
  onClose,
  onSaved,
}: {
  provider: S3Provider;
  volume?: Volume;
  connection?: Connection;
  embedded?: boolean;
  externalBusy?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onClose: () => void;
  onSaved: (volume: Omit<Volume, "capabilities">) => void;
}) {
  const client = useQueryClient();
  const preset = s3Providers[provider];
  const cloud = provider === "tos" || provider === "oss";
  const regions = cloud ? cloudRegions[provider] : [];
  const [addressMode, setAddressMode] = useState<EndpointMode>(
    endpointMode(provider, connection?.config),
  );
  const [customRegion, setCustomRegion] = useState(
    !!connection && !regions.some(([id]) => id === connection.config.region),
  );
  const [name, setName] = useState(volume?.name ?? "");
  const [endpoint, setEndpoint] = useState(
    connection?.config.endpoint ??
      (provider === "rustfs" ? "http://127.0.0.1:9000" : ""),
  );
  const [region, setRegion] = useState(
    connection?.config.region ?? preset.region,
  );
  const [bucket, setBucket] = useState(
    volume?.root.type === "s3" ? volume.root.bucket : "",
  );
  const [prefix, setPrefix] = useState(
    volume?.root.type === "s3" ? volume.root.prefix : "",
  );
  const [pathStyle, setPathStyle] = useState(
    connection?.config.force_path_style ?? !cloud,
  );
  const [readOnly, setReadOnly] = useState(volume?.read_only ?? false);
  const [replaceCredentials, setReplaceCredentials] = useState(!volume);
  const [accessKey, setAccessKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [token, setToken] = useState("");
  const [tested, setTested] = useState(false);

  const effectiveEndpoint =
    cloud && addressMode !== "custom"
      ? cloudEndpoint(provider, region, addressMode === "internal")
      : endpoint.trim();
  const endpointValid =
    (!effectiveEndpoint && provider === "generic") ||
    validEndpoint(effectiveEndpoint);

  const input: S3Input = {
    name: name.trim(),
    config: {
      provider,
      endpoint: effectiveEndpoint || null,
      region: region.trim(),
      force_path_style: pathStyle,
    },
    bucket: bucket.trim(),
    prefix,
    read_only: readOnly,
    credentials: replaceCredentials
      ? {
          access_key_id: accessKey,
          secret_access_key: secretKey,
          session_token: token || null,
        }
      : null,
  };

  const test = useMutation({
    mutationFn: () => api.testS3(volume?.id ?? null, input),
    onMutate: () => setTested(false),
    onSuccess: () => setTested(true),
  });

  const save = useMutation({
    mutationFn: () => api.saveS3(volume?.id ?? null, input),
    onSuccess: async (saved) => {
      if (volume) {
        await client.cancelQueries({
          queryKey: queryKeys.entriesVolume(volume.id),
        });
        useBrowser.getState().resetVolumeRoot(volume.id);
        client.removeQueries({ queryKey: queryKeys.entriesVolume(volume.id) });
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.volumes() }),
        client.invalidateQueries({ queryKey: queryKeys.connections() }),
      ]);
      onSaved(saved);
    },
  });

  const pending = save.isPending || test.isPending;
  const busy = pending || externalBusy;

  useEffect(() => {
    onBusyChange?.(pending);
  }, [pending, onBusyChange]);

  const valid = Boolean(
    name.trim() &&
      region.trim() &&
      endpointValid &&
      bucket.trim() &&
      (!replaceCredentials || (accessKey && secretKey)),
  );

  const isGeneratedEndpoint = cloud && addressMode !== "custom";

  const formFields = (
    <div className="flex flex-col gap-3.5">
      <fieldset
        disabled={busy}
        className="m-0 flex flex-col gap-3.5 border-0 p-0"
      >
        <div className="flex flex-col gap-1.5">
          <label className="text-[12px] font-medium text-primary">
            连接名称
            <RequiredMark />
          </label>
          <Input
            data-autofocus={!embedded ? "true" : undefined}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`例如：${provider === "rustfs" ? "本机 RustFS" : "项目文件"}`}
            required
            maxLength={100}
          />
        </div>

        {cloud ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-primary">
                  地域
                  <RequiredMark />
                </label>
                <Select
                  value={customRegion ? "custom" : region}
                  onChange={(e) => {
                    setCustomRegion(e.target.value === "custom");
                    if (e.target.value !== "custom") {
                      setRegion(e.target.value);
                    }
                  }}
                  options={[
                    ...regions.map(([id, label]) => ({
                      value: id,
                      label: `${label} · ${id}`,
                    })),
                    { value: "custom", label: "其他地域（手动填写）" },
                  ]}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-primary">
                  访问方式
                </label>
                <Select
                  value={addressMode}
                  onChange={(e) =>
                    setAddressMode(e.target.value as EndpointMode)
                  }
                  options={[
                    { value: "public", label: "公网访问" },
                    { value: "internal", label: "内网访问" },
                    { value: "custom", label: "自定义访问地址" },
                  ]}
                />
              </div>
            </div>

            {customRegion ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-primary">
                  地域 ID
                  <RequiredMark />
                </label>
                <Input
                  mono
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  required
                />
              </div>
            ) : null}

            {addressMode === "internal" ? (
              <p className="text-[11px] text-muted">
                需要处于该地域可访问存储服务的内网环境。
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[12px] font-medium text-primary">
              访问地址（Endpoint）
              {provider === "generic" ? "（可选）" : <RequiredMark />}
            </label>
            {isGeneratedEndpoint ? (
              <Badge size="xs" tone="accent">
                自动生成
              </Badge>
            ) : null}
          </div>
          <Input
            mono
            value={effectiveEndpoint}
            readOnly={isGeneratedEndpoint}
            error={Boolean(effectiveEndpoint && !endpointValid)}
            prefix={<Link2 size={14} strokeWidth={1.75} />}
            containerClassName={isGeneratedEndpoint ? "bg-subtle/60" : undefined}
            onChange={(e) => setEndpoint(e.target.value)}
            placeholder={
              provider === "generic"
                ? "留空使用 AWS S3"
                : "https://s3.example.com"
            }
            required={provider !== "generic"}
          />
          {!isGeneratedEndpoint ? (
            <p className="text-[11px] text-muted">
              {provider === "rustfs"
                ? "填写 S3 API 地址，默认端口 9000；不是控制台的 9001 端口。"
                : "填写完整 HTTP(S) 服务地址，不含 Bucket、路径或访问密钥。"}
            </p>
          ) : null}
          {effectiveEndpoint && !endpointValid ? (
            <p className="text-[12px] text-danger">
              请填写完整的 HTTP(S) 地址，仅包含主机和端口。
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {provider === "generic" ? (
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] font-medium text-primary">
                地域（Region）
                <RequiredMark />
              </label>
              <Input
                mono
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                required
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] font-medium text-primary">
              存储桶（Bucket）
              <RequiredMark />
            </label>
            <Input
              mono
              value={bucket}
              onChange={(e) => setBucket(e.target.value)}
              placeholder="已有存储桶的名称"
              required
            />
          </div>

          <div
            className={cn(
              "flex flex-col gap-1.5",
              provider === "generic" && "sm:col-span-2",
            )}
          >
            <label className="text-[12px] font-medium text-primary">
              目录前缀（Prefix，可选）
            </label>
            <Input
              mono
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="例如 backups/photos"
            />
          </div>
        </div>

        {volume ? (
          <Checkbox
            checked={replaceCredentials}
            onCheckedChange={setReplaceCredentials}
            label="更换访问凭据"
          />
        ) : null}

        {replaceCredentials ? (
          <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-subtle bg-subtle/35 p-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-primary">
                  Access Key ID
                  <RequiredMark />
                </label>
                <Input
                  mono
                  autoComplete="off"
                  value={accessKey}
                  onChange={(e) => setAccessKey(e.target.value)}
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-primary">
                  {provider === "oss" ? "AccessKey Secret" : "Secret Access Key"}
                  <RequiredMark />
                </label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] font-medium text-primary">
                {provider === "oss"
                  ? "Security Token（STS，可选）"
                  : "Session Token（临时凭据，可选）"}
              </label>
              <Input
                type="password"
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </div>
          </div>
        ) : null}

        {(provider === "generic" || provider === "rustfs") ? (
          <details
            open={
              provider === "rustfs" && (region !== preset.region || !pathStyle)
                ? true
                : undefined
            }
            className="group rounded-[var(--radius-md)] border border-subtle bg-subtle/25 px-3.5 py-2.5"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between text-[12px] font-medium text-secondary select-none hover:text-primary">
              <span>高级设置</span>
              <ChevronDown
                size={14}
                className="transition-transform group-open:rotate-180"
              />
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              {provider === "rustfs" ? (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-primary">
                    地域（Region）
                    <RequiredMark />
                  </label>
                  <Input
                    mono
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    required
                  />
                  <p className="text-[11px] text-muted">
                    默认 us-east-1，仅在服务端使用其他地域时修改。
                  </p>
                </div>
              ) : null}
              <Checkbox
                checked={pathStyle}
                onCheckedChange={setPathStyle}
                label="使用路径式访问（Path Style）"
                description="RustFS / MinIO 通常启用；AWS S3 通常使用虚拟主机式访问。"
              />
            </div>
          </details>
        ) : null}

        <div className="flex flex-col gap-1">
          <Checkbox
            checked={readOnly}
            onCheckedChange={setReadOnly}
            label="只读访问"
            description="凭据按设置中的保存方式处理。保存前会验证所选 Bucket / Prefix 访问权限。"
          />
        </div>
      </fieldset>

      {(save.isError || test.isError) ? (
        <p
          role="alert"
          className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
        >
          {errorMessage(save.error ?? test.error)}
        </p>
      ) : null}

      {tested ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--success)]/25 bg-success-soft px-3 py-2 text-[12px] text-success"
        >
          <CheckCircle2 size={15} strokeWidth={1.8} className="shrink-0" />
          <span>连接成功，可以访问所选 Bucket / Prefix。</span>
        </div>
      ) : null}
    </div>
  );

  const actions = (
    <>
      <Button variant="secondary" disabled={busy} onClick={onClose}>
        {embedded ? "返回选择" : "取消"}
      </Button>
      <Button
        variant="secondary"
        loading={test.isPending}
        disabled={!valid || busy}
        onClick={() => test.mutate()}
      >
        测试连接
      </Button>
      <Button
        type="submit"
        variant="primary"
        loading={save.isPending}
        disabled={!valid || busy}
      >
        保存连接
      </Button>
    </>
  );

  const handleFormChange = () => {
    setTested(false);
    test.reset();
    save.reset();
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (valid && !busy) save.mutate();
  };

  if (embedded) {
    return (
      <form
        className="flex flex-col gap-4"
        onChange={handleFormChange}
        onSubmit={handleFormSubmit}
      >
        {formFields}
        <div className="flex items-center justify-end gap-2 border-t border-subtle pt-3">
          {actions}
        </div>
      </form>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${volume ? "编辑" : "添加"} ${preset.name}`}
      size="lg"
      busy={busy}
    >
      <form
        className="flex min-h-0 flex-1 flex-col"
        onChange={handleFormChange}
        onSubmit={handleFormSubmit}
      >
        <DialogBody>{formFields}</DialogBody>
        <DialogFooter>{actions}</DialogFooter>
      </form>
    </Dialog>
  );
}
