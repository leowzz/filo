import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { queryKeys } from "@/lib/queryKeys";
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
  Switch,
} from "@/ui";
import { api, errorMessage } from "./api";
import { RequiredMark } from "./components";
import { useBrowser } from "./store";
import { isRemoteProtocol, remoteProtocols } from "./StorageProvider";
import type {
  Connection,
  RemoteAuthMethod,
  RemoteInput,
  RemoteProtocol,
  SftpHostKeyInspection,
  SftpPrivateKey,
  Volume,
} from "./types";

type RemoteVolume = Volume & {
  root: { type: "remote"; path: string };
};
type SftpPrivateKeySource = "default" | "file" | "paste";
type SftpPrivateKeyOperation = "default" | "picker" | null;
type RemoteAction = "test" | "save";

function asRemoteVolume(volume: Volume | undefined): RemoteVolume | undefined {
  if (!volume || volume.root.type !== "remote") return undefined;
  return volume as RemoteVolume;
}

function endpointKey(host: string, port: number) {
  return `${host}\u0000${port}`;
}

function endpointLabel(host: string, port: number) {
  const displayHost =
    host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${displayHost}:${port}`;
}

export function RemoteStorageDialog({
  protocol = "ftp",
  volume,
  onClose,
  onSaved,
}: {
  protocol?: RemoteProtocol;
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
    (item) => item.id === volume?.connection_id,
  );
  const configuredProtocol = connection?.config.protocol;
  const selectedProtocol =
    configuredProtocol && isRemoteProtocol(configuredProtocol)
      ? configuredProtocol
      : protocol;

  if (volume && connections.isPending) {
    return (
      <Dialog open onClose={onClose} title="编辑远程连接" size="sm">
        <DialogBody>
          <p role="status" className="text-[13px] text-secondary">
            正在读取连接…
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
        </DialogFooter>
      </Dialog>
    );
  }

  if (volume && connections.isError) {
    return (
      <Dialog open onClose={onClose} title="编辑远程连接" size="sm">
        <DialogBody>
          <p
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
          >
            {errorMessage(connections.error)}
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            关闭
          </Button>
          <Button variant="primary" onClick={() => void connections.refetch()}>
            重试
          </Button>
        </DialogFooter>
      </Dialog>
    );
  }

  if (volume && !connection) {
    return (
      <Dialog open onClose={onClose} title="编辑远程连接" size="sm">
        <DialogBody>
          <p
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
          >
            找不到该远程连接配置，请刷新存储空间列表后重试。
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            关闭
          </Button>
        </DialogFooter>
      </Dialog>
    );
  }

  return (
    <RemoteForm
      protocol={selectedProtocol}
      volume={asRemoteVolume(volume)}
      connection={connection}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

export function RemoteForm({
  protocol,
  volume,
  connection,
  embedded = false,
  externalBusy = false,
  onBusyChange,
  onClose,
  onSaved,
}: {
  protocol: RemoteProtocol;
  volume?: RemoteVolume;
  connection?: Connection;
  embedded?: boolean;
  externalBusy?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onClose: () => void;
  onSaved: (volume: Omit<Volume, "capabilities">) => void;
}) {
  const client = useQueryClient();
  const isFtp = protocol === "ftp" || protocol === "ftps";
  const preset = remoteProtocols[protocol === "ftps" ? "ftp" : protocol];
  // Keep the existing wire format so saved encrypted FTP connections retain TLS.
  const [sslEnabled, setSslEnabled] = useState(protocol === "ftps");
  const [name, setName] = useState(volume?.name ?? "");
  const [host, setHost] = useState(connection?.config.host ?? "");
  const [port, setPort] = useState(
    String(connection?.config.port ?? preset.defaultPort),
  );
  const [path, setPath] = useState(volume?.root.path ?? "");
  const [share, setShare] = useState(connection?.config.share ?? "");
  const initialHost = (connection?.config.host ?? "").trim();
  const initialPort = connection?.config.port ?? preset.defaultPort;
  const initialEndpointKey = endpointKey(initialHost, initialPort);
  const [hostKeyPin, setHostKeyPin] = useState(
    protocol === "sftp" ? (connection?.config.known_hosts ?? "") : "",
  );
  const [trustedEndpointKey, setTrustedEndpointKey] = useState<string | null>(
    protocol === "sftp" && connection?.config.known_hosts?.trim()
      ? initialEndpointKey
      : null,
  );
  const [hostKeyInspection, setHostKeyInspection] =
    useState<SftpHostKeyInspection | null>(null);
  const [hostKeyInspectionEndpoint, setHostKeyInspectionEndpoint] = useState<
    string | null
  >(null);
  const [hostKeyError, setHostKeyError] = useState("");
  const [hostKeyInspectionPending, setHostKeyInspectionPending] =
    useState(false);
  const [pendingSftpAction, setPendingSftpAction] =
    useState<RemoteAction | null>(null);
  const [readOnly, setReadOnly] = useState(volume?.read_only ?? false);
  const [replaceCredentials, setReplaceCredentials] = useState(!volume);
  const [authMethod, setAuthMethod] = useState<RemoteAuthMethod>("password");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [privateKeySource, setPrivateKeySource] =
    useState<SftpPrivateKeySource>("default");
  const [privateKeyPath, setPrivateKeyPath] = useState("");
  const [privateKeyOperation, setPrivateKeyOperation] =
    useState<SftpPrivateKeyOperation>(null);
  const [privateKeyError, setPrivateKeyError] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [domain, setDomain] = useState("");
  const [tested, setTested] = useState(false);
  const privateKeyRequest = useRef(0);
  const hostKeyRequest = useRef(0);
  const endpointKeyRef = useRef(initialEndpointKey);
  const hostKeyCheckRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);

  const activePrivateKey =
    protocol === "sftp" && replaceCredentials && authMethod === "private_key";
  const privateKeyLoading = privateKeyOperation !== null;

  const portNumber = Number(port);
  const hostValue = host.trim();
  const hostColonCount = (hostValue.match(/:/g) ?? []).length;
  const hostValid =
    hostValue.length > 0 &&
    !/[\s/?#]/.test(hostValue) &&
    !hostValue.includes("\\") &&
    hostColonCount !== 1;
  const portValid =
    /^\d+$/.test(port) &&
    Number.isInteger(portNumber) &&
    portNumber >= 1 &&
    portNumber <= 65535;
  const shareValue = share.trim();
  const shareValid =
    protocol !== "smb" || (shareValue.length > 0 && !/[\\/:]/.test(shareValue));
  const currentEndpointKey = endpointKey(hostValue, portNumber);
  endpointKeyRef.current = currentEndpointKey;
  const knownHostsValue =
    protocol === "sftp" && trustedEndpointKey === currentEndpointKey
      ? hostKeyPin
      : "";
  const usernameValue = username.trim();
  const credentialsValid =
    !replaceCredentials ||
    (usernameValue.length > 0 &&
      (protocol === "sftp" && authMethod === "private_key"
        ? privateKey.trim().length > 0
        : password.length > 0));
  const valid = Boolean(
    name.trim().length > 0 &&
      Array.from(name.trim()).length <= 100 &&
      !Array.from(name).some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      ) &&
      hostValid &&
      portValid &&
      shareValid &&
      credentialsValid,
  );

  const input: RemoteInput = {
    name: name.trim(),
    protocol: isFtp ? (sslEnabled ? "ftps" : "ftp") : protocol,
    host: hostValue,
    port: portNumber,
    path: path.trim(),
    share: shareValue,
    known_hosts: knownHostsValue,
    read_only: readOnly,
    credentials: replaceCredentials
      ? {
          username: usernameValue,
          password:
            protocol === "sftp" && authMethod === "private_key" ? "" : password,
          private_key:
            protocol === "sftp" && authMethod === "private_key"
              ? privateKey
              : "",
          passphrase:
            protocol === "sftp" && authMethod === "private_key"
              ? passphrase
              : "",
          domain: domain.trim(),
        }
      : null,
  };

  const test = useMutation({
    mutationFn: (request: RemoteInput) =>
      api.testRemote(volume?.id ?? null, request),
    onMutate: () => setTested(false),
    onSuccess: () => setTested(true),
  });

  const save = useMutation({
    mutationFn: (request: RemoteInput) =>
      api.saveRemote(volume?.id ?? null, request),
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
  const hostKeyConfirmation =
    pendingSftpAction !== null && hostKeyInspection?.status === "unknown";
  const busy = pending || externalBusy || hostKeyInspectionPending;
  const actionsBusy = busy || privateKeyLoading || hostKeyConfirmation;
  const workflowBusy =
    pending || hostKeyInspectionPending || hostKeyConfirmation;

  function clearHostKeyWorkflow() {
    hostKeyRequest.current += 1;
    setHostKeyInspectionPending(false);
    setHostKeyInspection(null);
    setHostKeyInspectionEndpoint(null);
    setHostKeyError("");
    setPendingSftpAction(null);
  }

  function invalidateHostKeyTrust() {
    clearHostKeyWorkflow();
    setHostKeyPin("");
    setTrustedEndpointKey(null);
  }

  function runRemoteAction(action: RemoteAction, request: RemoteInput) {
    if (!mounted.current) return;
    if (action === "test") test.mutate(request);
    else save.mutate(request);
  }

  function cancelHostKeyAction() {
    clearHostKeyWorkflow();
  }

  function trustAndContinue() {
    if (
      protocol !== "sftp" ||
      pendingSftpAction === null ||
      hostKeyInspection?.status !== "unknown" ||
      hostKeyInspectionEndpoint !== currentEndpointKey ||
      !hostKeyInspection.known_hosts ||
      !valid ||
      busy ||
      privateKeyLoading
    ) {
      return;
    }

    const action = pendingSftpAction;
    const exactPin = hostKeyInspection.known_hosts;
    const actionInput = { ...input, known_hosts: exactPin };
    const actionEndpointKey = currentEndpointKey;
    if (endpointKeyRef.current !== actionEndpointKey) {
      invalidateHostKeyTrust();
      return;
    }

    setHostKeyPin(exactPin);
    setTrustedEndpointKey(actionEndpointKey);
    clearHostKeyWorkflow();
    runRemoteAction(action, actionInput);
  }

  async function inspectBeforeAction(action: RemoteAction) {
    if (!valid || actionsBusy) return;
    resetConnectionStatus();
    if (protocol !== "sftp") {
      runRemoteAction(action, input);
      return;
    }

    const actionEndpointKey = currentEndpointKey;
    const requestId = ++hostKeyRequest.current;
    const requestInput = input;
    setHostKeyInspection(null);
    setHostKeyInspectionEndpoint(actionEndpointKey);
    setHostKeyError("");
    setPendingSftpAction(action);
    setHostKeyInspectionPending(true);

    try {
      const result = await api.inspectSftpHostKey(
        requestInput.host,
        requestInput.port,
        requestInput.known_hosts,
      );
      if (!mounted.current || requestId !== hostKeyRequest.current) return;
      if (endpointKeyRef.current !== actionEndpointKey) {
        invalidateHostKeyTrust();
        return;
      }

      if (result.status === "trusted") {
        const exactPin = result.known_hosts;
        setHostKeyPin(exactPin);
        setTrustedEndpointKey(actionEndpointKey);
        setHostKeyInspection(null);
        setPendingSftpAction(null);
        setHostKeyInspectionPending(false);
        runRemoteAction(action, { ...requestInput, known_hosts: exactPin });
        return;
      }

      setHostKeyInspection(result);
      setHostKeyInspectionEndpoint(actionEndpointKey);
      setHostKeyInspectionPending(false);
      if (result.status === "unknown") {
        setHostKeyPin("");
        setTrustedEndpointKey(null);
      } else {
        setPendingSftpAction(null);
      }
    } catch (error) {
      if (!mounted.current || requestId !== hostKeyRequest.current) return;
      if (endpointKeyRef.current !== actionEndpointKey) {
        invalidateHostKeyTrust();
        return;
      }
      setHostKeyInspectionPending(false);
      setHostKeyInspection(null);
      setHostKeyError(`无法检查 SFTP 主机密钥：${errorMessage(error)}`);
    } finally {
      if (mounted.current && requestId === hostKeyRequest.current) {
        setHostKeyInspectionPending(false);
      }
    }
  }

  function resetConnectionStatus() {
    setTested(false);
    test.reset();
    save.reset();
  }

  function cancelPrivateKeyRequest() {
    privateKeyRequest.current += 1;
    setPrivateKeyOperation(null);
  }

  function applyPrivateKeyResult(
    result: SftpPrivateKey,
    source: Exclude<SftpPrivateKeySource, "paste">,
  ) {
    setPrivateKeySource(source);
    setPrivateKeyPath(result.path);
    setPrivateKey(result.private_key);
    setPrivateKeyError("");
    resetConnectionStatus();
  }

  async function loadDefaultPrivateKey() {
    const requestId = ++privateKeyRequest.current;
    resetConnectionStatus();
    setPrivateKeySource("default");
    setPrivateKeyPath("");
    setPrivateKey("");
    setPrivateKeyError("");
    setPrivateKeyOperation("default");
    try {
      const result = await api.loadDefaultSftpPrivateKey();
      if (requestId !== privateKeyRequest.current) return;
      if (!result || result.private_key.trim().length === 0) {
        setPrivateKeyError("未找到默认 SSH 私钥，请选择私钥文件或粘贴私钥。");
        return;
      }
      applyPrivateKeyResult(result, "default");
    } catch (error) {
      if (requestId !== privateKeyRequest.current) return;
      setPrivateKeyError(
        `无法读取默认私钥：${errorMessage(error)} 请重试，或选择私钥文件/粘贴私钥。`,
      );
    } finally {
      if (requestId === privateKeyRequest.current) setPrivateKeyOperation(null);
    }
  }

  async function choosePrivateKeyFile() {
    const requestId = ++privateKeyRequest.current;
    resetConnectionStatus();
    setPrivateKeyError("");
    setPrivateKeyOperation("picker");
    try {
      const result = await api.pickSftpPrivateKey();
      if (requestId !== privateKeyRequest.current) return;
      if (!result) return;
      if (result.private_key.trim().length === 0) {
        setPrivateKeyError(
          "所选文件没有读取到私钥内容，请选择其他文件或直接粘贴私钥。",
        );
        return;
      }
      applyPrivateKeyResult(result, "file");
    } catch (error) {
      if (requestId !== privateKeyRequest.current) return;
      setPrivateKeyError(`读取私钥文件失败：${errorMessage(error)}`);
    } finally {
      if (requestId === privateKeyRequest.current) setPrivateKeyOperation(null);
    }
  }

  function switchToPaste() {
    cancelPrivateKeyRequest();
    resetConnectionStatus();
    setPrivateKeySource("paste");
    setPrivateKeyPath("");
    setPrivateKeyError("");
    setPrivateKey("");
  }

  useEffect(() => {
    if (!activePrivateKey) {
      cancelPrivateKeyRequest();
      setPrivateKeySource("default");
      setPrivateKeyPath("");
      setPrivateKeyError("");
      setPrivateKey("");
      return;
    }
    void loadDefaultPrivateKey();
  }, [activePrivateKey]);

  useEffect(() => {
    return () => {
      privateKeyRequest.current += 1;
    };
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      hostKeyRequest.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!hostKeyConfirmation) return;
    const frame = requestAnimationFrame(() => {
      const element = hostKeyCheckRef.current;
      if (!element) return;
      element.scrollIntoView({ block: "nearest" });
      element
        .querySelector<HTMLButtonElement>('[data-sftp-host-key-action="trust"]')
        ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [hostKeyConfirmation]);

  useEffect(() => {
    onBusyChange?.(workflowBusy);
    return () => onBusyChange?.(false);
  }, [onBusyChange, workflowBusy]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!actionsBusy) void inspectBeforeAction("save");
  }

  function close() {
    clearHostKeyWorkflow();
    cancelPrivateKeyRequest();
    onClose();
  }

  const pathHelp =
    protocol === "smb"
      ? "共享名称下的目录，留空从共享根目录开始。"
      : protocol === "sftp"
        ? "服务器上的目录路径，例如 /home/user/files。"
        : "FTP 服务器上的目录路径，留空从服务器根目录开始。";
  const pathPlaceholder = protocol === "smb" ? "例如 documents/projects" : "/";

  const formFields = (
    <div className="flex flex-col gap-3.5">
      <fieldset
        disabled={busy || hostKeyConfirmation}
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
            onChange={(event) => setName(event.target.value)}
            placeholder={`例如：${protocol === "smb" ? "家庭 NAS" : `${preset.name} 服务器`}`}
            required
            maxLength={100}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_120px]">
          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] font-medium text-primary">
              服务器地址
              <RequiredMark />
            </label>
            <Input
              mono
              value={host}
              error={host.length > 0 && !hostValid}
              onChange={(event) => {
                if (event.target.value !== host) invalidateHostKeyTrust();
                setHost(event.target.value);
              }}
              placeholder="例如 192.168.1.20 或 files.example.com"
              autoComplete="url"
              required
            />
            <span className="text-[11px] text-muted">
              仅填写主机名或 IP，不要包含协议前缀、路径或端口。
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] font-medium text-primary">
              端口
              <RequiredMark />
            </label>
            <Input
              mono
              type="number"
              min={1}
              max={65535}
              step={1}
              inputMode="numeric"
              value={port}
              error={port.length > 0 && !portValid}
              onChange={(event) => {
                if (event.target.value !== port) invalidateHostKeyTrust();
                setPort(event.target.value);
              }}
              required
            />
            <span className="text-[11px] text-muted">
              默认 {preset.defaultPort}
            </span>
          </div>
        </div>

        {!hostValid && host.length > 0 ? (
          <p className="text-[12px] text-danger">
            请仅填写服务器地址；端口填写在右侧，IPv6 地址可直接填写（例如 ::1）。
          </p>
        ) : null}
        {!portValid && port.length > 0 ? (
          <p className="text-[12px] text-danger">端口须为 1 到 65535 的整数。</p>
        ) : null}

        {isFtp ? (
          <div className="rounded-[var(--radius-md)] border border-subtle bg-subtle/30 px-3.5 py-2.5">
            <Switch
              size="sm"
              checked={sslEnabled}
              onCheckedChange={(checked) => {
                setSslEnabled(checked);
                resetConnectionStatus();
              }}
              label="启用 SSL / TLS"
              description="使用显式 TLS 加密传输，并验证服务器证书。"
            />
          </div>
        ) : null}

        {protocol === "smb" ? (
          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] font-medium text-primary">
              SMB 共享名称
              <RequiredMark />
            </label>
            <Input
              mono
              value={share}
              error={share.length > 0 && !shareValid}
              onChange={(event) => setShare(event.target.value)}
              placeholder="例如 public"
              required
            />
            <span className="text-[11px] text-muted">
              填写服务器发布的共享名称，不要填写 smb:// 地址。
            </span>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label className="text-[12px] font-medium text-primary">
            {protocol === "smb" ? "共享内目录" : "远程目录"}
          </label>
          <Input
            mono
            value={path}
            onChange={(event) => setPath(event.target.value)}
            placeholder={pathPlaceholder}
          />
          <span className="text-[11px] text-muted">{pathHelp}</span>
        </div>

        {volume ? (
          <Checkbox
            checked={replaceCredentials}
            onCheckedChange={(next) => {
              if (!next) {
                cancelPrivateKeyRequest();
                setPrivateKeySource("default");
                setPrivateKeyPath("");
                setPrivateKeyError("");
                setPrivateKey("");
              }
              setReplaceCredentials(next);
            }}
            label="更换登录凭据"
          />
        ) : null}

        {replaceCredentials ? (
          <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-subtle bg-subtle/35 p-3.5">
            <div className="flex items-center justify-between text-[12px] font-semibold text-secondary">
              <span>登录凭据</span>
              <KeyRound size={14} strokeWidth={1.75} aria-hidden="true" />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-primary">
                  用户名
                  <RequiredMark />
                </label>
                <Input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  required
                />
              </div>

              {protocol === "sftp" ? (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-primary">
                    认证方式
                  </label>
                  <Select
                    value={authMethod}
                    onChange={(event) => {
                      const next = event.target.value as RemoteAuthMethod;
                      setAuthMethod(next);
                      if (next === "private_key") {
                        setPassword("");
                        setPrivateKeySource("default");
                        setPrivateKeyPath("");
                        setPrivateKeyError("");
                        setPrivateKey("");
                      } else {
                        cancelPrivateKeyRequest();
                        setPrivateKey("");
                        setPrivateKeySource("default");
                        setPrivateKeyPath("");
                        setPrivateKeyError("");
                        setPassphrase("");
                      }
                    }}
                    options={[
                      { value: "password", label: "密码" },
                      { value: "private_key", label: "SSH 私钥" },
                    ]}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-primary">
                    密码
                    <RequiredMark />
                  </label>
                  <Input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    required
                  />
                </div>
              )}
            </div>

            {protocol === "sftp" && authMethod === "password" ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-primary">
                  密码
                  <RequiredMark />
                </label>
                <Input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                />
              </div>
            ) : null}

            {protocol === "sftp" && authMethod === "private_key" ? (
              <>
                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-medium text-primary">
                    SSH 私钥
                    <RequiredMark />
                  </span>
                  <div className="flex flex-col gap-2 rounded-[var(--radius-sm)] border border-default bg-surface p-3">
                    {privateKeyLoading ? (
                      <div
                        aria-live="polite"
                        className="flex items-center gap-2 text-[12px] text-secondary"
                      >
                        <Loader2 size={14} className="animate-spin" />
                        <span>正在读取私钥…</span>
                      </div>
                    ) : null}

                    {!privateKeyLoading &&
                    privateKeySource === "default" &&
                    privateKeyPath ? (
                      <div className="text-[12px] text-secondary">
                        已加载默认私钥文件：
                        <code className="ml-1 rounded bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-primary">
                          {privateKeyPath}
                        </code>
                      </div>
                    ) : null}

                    {!privateKeyLoading &&
                    privateKeySource === "default" &&
                    !privateKeyPath &&
                    !privateKeyError ? (
                      <div className="text-[12px] text-muted">
                        未找到默认 SSH 私钥，请选择私钥文件或粘贴私钥。
                      </div>
                    ) : null}

                    {!privateKeyLoading && privateKeySource === "file" ? (
                      <div className="text-[12px] text-secondary">
                        已选择私钥文件：
                        <code className="ml-1 rounded bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-primary">
                          {privateKeyPath}
                        </code>
                      </div>
                    ) : null}

                    {!privateKeyLoading && privateKeySource === "paste" ? (
                      <div className="text-[12px] text-secondary">
                        请粘贴私钥内容。
                      </div>
                    ) : null}

                    {privateKeyError ? (
                      <p role="alert" className="text-[12px] text-danger">
                        {privateKeyError}
                      </p>
                    ) : null}

                    <div
                      role="group"
                      aria-label="私钥来源"
                      className="flex flex-wrap items-center gap-2"
                    >
                      {(privateKeySource !== "default" ||
                        (!privateKeyPath && !privateKeyLoading)) ? (
                        <Button
                          size="xs"
                          variant="secondary"
                          data-private-key-source="default"
                          disabled={privateKeyOperation === "default"}
                          onClick={() => void loadDefaultPrivateKey()}
                        >
                          使用默认私钥
                        </Button>
                      ) : null}
                      <Button
                        size="xs"
                        variant="secondary"
                        data-private-key-source="file"
                        disabled={privateKeyOperation === "picker"}
                        onClick={() => void choosePrivateKeyFile()}
                      >
                        选择私钥文件
                      </Button>
                      {privateKeySource !== "paste" ? (
                        <Button
                          size="xs"
                          variant="secondary"
                          data-private-key-source="paste"
                          onClick={switchToPaste}
                        >
                          粘贴私钥
                        </Button>
                      ) : null}
                    </div>

                    {privateKeySource === "paste" ? (
                      <textarea
                        autoFocus
                        value={privateKey}
                        onChange={(event) => setPrivateKey(event.target.value)}
                        placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                        rows={5}
                        spellCheck={false}
                        required
                        aria-label="SSH 私钥内容"
                        className="mt-1 w-full rounded-[var(--radius-sm)] border border-default bg-canvas px-2.5 py-2 font-mono text-[12px] text-primary placeholder:text-muted focus-visible:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
                      />
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] font-medium text-primary">
                    私钥口令（可选）
                  </label>
                  <Input
                    type="password"
                    value={passphrase}
                    onChange={(event) => setPassphrase(event.target.value)}
                    autoComplete="new-password"
                  />
                </div>
              </>
            ) : null}

            {protocol === "smb" ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] font-medium text-primary">
                  域（可选）
                </label>
                <Input
                  value={domain}
                  onChange={(event) => setDomain(event.target.value)}
                  placeholder="例如 WORKGROUP"
                  autoComplete="organization"
                />
                <span className="text-[11px] text-muted">
                  仅在服务器要求 Windows 域登录时填写。
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        <Checkbox
          checked={readOnly}
          onCheckedChange={setReadOnly}
          label="只读访问"
          description="登录凭据按设置中的保存方式处理。编辑连接时可保留本次运行中可用的凭据。"
        />
      </fieldset>

      {/* SFTP Host Key Inspection workflow */}
      {hostKeyInspectionPending && pendingSftpAction !== null ? (
        <div
          data-sftp-host-key-state="inspecting"
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-default bg-subtle/50 px-3.5 py-2.5 text-[12px] text-primary"
        >
          <div className="flex items-center gap-2">
            <Loader2 size={14} className="animate-spin text-accent" />
            <span>正在验证服务器身份…</span>
          </div>
          <Button
            size="xs"
            variant="secondary"
            data-sftp-host-key-action="cancel"
            onClick={cancelHostKeyAction}
          >
            取消
          </Button>
        </div>
      ) : null}

      {hostKeyInspection?.status === "unknown" &&
      pendingSftpAction !== null ? (
        <div
          ref={hostKeyCheckRef}
          data-sftp-host-key-state="unknown"
          role="alert"
          className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--warning)]/35 bg-warning-soft/50 p-3.5"
        >
          <div className="flex items-center gap-2 text-[13px] font-semibold text-warning">
            <AlertTriangle size={15} strokeWidth={1.8} />
            <span>首次连接，需要确认服务器身份</span>
          </div>
          <p className="text-[12px] leading-relaxed text-secondary">
            请确认以下主机密钥指纹来自你要连接的服务器。确认信任后才会继续
            {pendingSftpAction === "test" ? "测试连接" : "保存连接"}。
          </p>
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-[var(--radius-sm)] border border-subtle bg-surface px-3 py-2 text-[12px]">
            <dt className="text-muted">服务器</dt>
            <dd className="m-0 truncate font-mono text-primary">
              {endpointLabel(hostValue, portNumber)}
            </dd>
            <dt className="text-muted">SHA256 指纹</dt>
            <dd className="m-0 break-all font-mono text-[11px] text-primary">
              {hostKeyInspection.fingerprint}
            </dd>
            <dt className="text-muted">算法</dt>
            <dd className="m-0 font-mono text-secondary">
              {hostKeyInspection.algorithm}
            </dd>
          </dl>
          <div className="flex items-center justify-end gap-2 pt-0.5">
            <Button
              size="sm"
              variant="secondary"
              data-sftp-host-key-action="cancel"
              onClick={cancelHostKeyAction}
            >
              取消
            </Button>
            <Button
              size="sm"
              variant="primary"
              data-sftp-host-key-action="trust"
              onClick={trustAndContinue}
            >
              信任并继续
            </Button>
          </div>
        </div>
      ) : null}

      {hostKeyInspection?.status === "changed" ? (
        <div
          data-sftp-host-key-state="changed"
          role="alert"
          className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--danger)]/35 bg-danger-soft/70 p-3.5"
        >
          <div className="flex items-center gap-2 text-[13px] font-semibold text-danger">
            <ShieldAlert size={15} strokeWidth={1.8} />
            <span>服务器主机密钥已变化，已阻止连接</span>
          </div>
          <p className="text-[12px] leading-relaxed text-secondary">
            当前服务器提供的主机密钥与已保存的信任信息不一致。请核实服务器地址、端口和配置后再重试。
          </p>
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-[var(--radius-sm)] border border-subtle bg-surface px-3 py-2 text-[12px]">
            <dt className="text-muted">服务器</dt>
            <dd className="m-0 truncate font-mono text-primary">
              {endpointLabel(hostValue, portNumber)}
            </dd>
            <dt className="text-muted">当前 SHA256</dt>
            <dd className="m-0 break-all font-mono text-[11px] text-danger">
              {hostKeyInspection.fingerprint}
            </dd>
            <dt className="text-muted">算法</dt>
            <dd className="m-0 font-mono text-secondary">
              {hostKeyInspection.algorithm}
            </dd>
          </dl>
        </div>
      ) : null}

      {hostKeyError && pendingSftpAction !== null ? (
        <div
          data-sftp-host-key-state="error"
          role="alert"
          className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--danger)]/25 bg-danger-soft px-3.5 py-3 text-[12px] text-danger"
        >
          <strong className="font-semibold">无法检查服务器身份</strong>
          <p className="m-0">{hostKeyError}</p>
          <div className="flex items-center justify-end gap-2">
            <Button
              size="xs"
              variant="secondary"
              data-sftp-host-key-action="cancel"
              disabled={actionsBusy}
              onClick={cancelHostKeyAction}
            >
              取消
            </Button>
            <Button
              size="xs"
              variant="secondary"
              data-sftp-host-key-action="retry"
              disabled={actionsBusy}
              onClick={() => void inspectBeforeAction(pendingSftpAction)}
            >
              重试检查
            </Button>
          </div>
        </div>
      ) : null}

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
          <span>连接成功，可以访问所选远程目录。</span>
        </div>
      ) : null}
    </div>
  );

  const actions = (
    <>
      <Button variant="secondary" disabled={busy} onClick={close}>
        {embedded ? "返回选择" : "取消"}
      </Button>
      <Button
        variant="secondary"
        loading={test.isPending}
        disabled={!valid || actionsBusy}
        onClick={() => void inspectBeforeAction("test")}
      >
        测试连接
      </Button>
      <Button
        type="submit"
        variant="primary"
        loading={save.isPending}
        disabled={!valid || actionsBusy}
      >
        保存连接
      </Button>
    </>
  );

  const handleFormChange = () => {
    resetConnectionStatus();
    if (hostKeyInspection || hostKeyError) clearHostKeyWorkflow();
  };

  if (embedded) {
    return (
      <form
        className="flex flex-col gap-4"
        onChange={handleFormChange}
        onSubmit={submit}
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
      onClose={close}
      title={`${volume ? "编辑" : "添加"} ${preset.name} 连接`}
      size="lg"
      busy={busy}
    >
      <form
        className="flex min-h-0 flex-1 flex-col"
        onChange={handleFormChange}
        onSubmit={submit}
      >
        <DialogBody>{formFields}</DialogBody>
        <DialogFooter>{actions}</DialogFooter>
      </form>
    </Dialog>
  );
}
