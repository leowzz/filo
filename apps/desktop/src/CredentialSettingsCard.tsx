import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Lock, LockKeyhole, ShieldAlert, Unlock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { isDesktopAvailable } from "@/lib/ipc";
import {
  Badge,
  Button,
  Checkbox,
  cn,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Skeleton,
  toast,
} from "@/ui";
import { errorMessage } from "./api";
import {
  credentialApi,
  credentialSettingsKey,
  requestCredentialAccess,
  type CredentialMode,
  type CredentialStatus,
} from "./credentialAccess";

const modes: { value: CredentialMode; title: string; description: string }[] = [
  {
    value: "plain",
    title: "保存凭据",
    description: "无需解锁；能读取本地凭据文件的人可以还原密码。",
  },
  {
    value: "master",
    title: "使用主密码保护",
    description: "加密保存，首次使用时解锁；忘记主密码后需重新输入连接凭据。",
  },
  {
    value: "memory",
    title: "不保存凭据",
    description: "仅本次运行使用；已保存的凭据将从本地文件移除。",
  },
];

const modeBadgeLabels: Record<CredentialMode, string> = {
  plain: "本地保存",
  master: "主密码加密",
  memory: "仅本次运行",
};

export function CredentialSettingsCard() {
  const client = useQueryClient();
  const desktopAvailable = isDesktopAvailable();
  const query = useQuery({
    queryKey: credentialSettingsKey,
    queryFn: desktopAvailable
      ? credentialApi.status
      : () =>
          Promise.resolve<CredentialStatus>({
            mode: "plain",
            locked: false,
            legacy_import_available: false,
          }),
  });
  const [resetting, setResetting] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function reset() {
    if (!confirmed || busy) return;
    setBusy(true);
    setError("");
    try {
      const status = await credentialApi.reset();
      client.setQueryData(credentialSettingsKey, status);
      setResetting(false);
      setNotice("已清除保存的凭据，连接配置仍然保留。");
      toast.info("已重置保存的连接凭据");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function importLegacy() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const count = await credentialApi.importLegacy();
      await client.invalidateQueries({ queryKey: credentialSettingsKey });
      setNotice(`已导入 ${count} 个连接的凭据，旧系统条目保留。`);
      toast.success(`已导入 ${count} 个连接的凭据`);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-3">
        <div className="flex items-center gap-2">
          <LockKeyhole size={15} strokeWidth={1.75} className="text-secondary" />
          <h2 className="text-[13px] font-semibold text-primary">连接凭据</h2>
        </div>
        {query.data ? (
          <Badge
            tone={query.data.mode === "master" ? "success" : "neutral"}
            dot
          >
            {modeBadgeLabels[query.data.mode]}
          </Badge>
        ) : null}
      </div>

      {query.isPending ? (
        <div className="flex flex-col gap-3 px-5 py-4">
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      ) : null}

      {query.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-5 py-4 text-[12px] text-danger"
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

      {query.data ? (
        <CredentialSettingsForm
          key={query.data.mode}
          status={query.data}
          desktopAvailable={desktopAvailable}
          onSaved={(status) => {
            client.setQueryData(credentialSettingsKey, status);
            setNotice("凭据保存方式已更新。");
            toast.success("凭据保存方式已更新");
          }}
        />
      ) : null}

      {(query.data?.legacy_import_available ||
        query.data?.mode === "master" ||
        query.isError) ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-subtle px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {query.data?.legacy_import_available ? (
              <Button
                variant="secondary"
                size="sm"
                loading={busy}
                leadingIcon={<KeyRound size={13} strokeWidth={1.75} />}
                onClick={() => void importLegacy()}
              >
                导入旧系统凭据
              </Button>
            ) : null}
            {query.data?.mode === "master" || query.isError ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                leadingIcon={<ShieldAlert size={13} strokeWidth={1.75} />}
                onClick={() => {
                  setConfirmed(false);
                  setError("");
                  setResetting(true);
                }}
              >
                重置已保存的凭据
              </Button>
            ) : null}
          </div>
          {query.data?.legacy_import_available ? (
            <span className="text-[11px] text-muted">
              导入可能需要系统授权，导入后按当前方式保存。
            </span>
          ) : null}
        </div>
      ) : null}

      {(!resetting && error) || notice ? (
        <div className="flex flex-col gap-2 px-5 pb-4">
          {!resetting && error ? (
            <p
              role="alert"
              className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              {error}
            </p>
          ) : null}
          {notice ? (
            <p
              role="status"
              className="rounded-[var(--radius-sm)] border border-[var(--success)]/25 bg-success-soft px-3 py-2 text-[12px] text-success"
            >
              {notice}
            </p>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={resetting}
        onClose={() => setResetting(false)}
        title="重置已保存的凭据"
        size="sm"
        busy={busy}
      >
        <DialogBody className="flex flex-col gap-4">
          <p className="text-[13px] leading-relaxed text-secondary">
            清除本地保存的密码和密钥，并恢复普通保存方式。连接配置和远程文件不受影响。此操作无法撤销。
          </p>
          <Checkbox
            checked={confirmed}
            disabled={busy}
            onCheckedChange={setConfirmed}
            label="确认清除所有已保存的连接凭据"
          />
          {error ? (
            <p
              role="alert"
              className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => setResetting(false)}
          >
            取消
          </Button>
          <Button
            variant="danger"
            loading={busy}
            disabled={!confirmed}
            onClick={() => void reset()}
          >
            清除凭据
          </Button>
        </DialogFooter>
      </Dialog>
    </section>
  );
}

function CredentialSettingsForm({
  status,
  desktopAvailable,
  onSaved,
}: {
  status: CredentialStatus;
  desktopAvailable: boolean;
  onSaved: (status: CredentialStatus) => void;
}) {
  const [mode, setMode] = useState(status.mode);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [current, setCurrent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const changing =
    mode !== status.mode || (mode === "master" && password.length > 0);
  const valid =
    changing &&
    (mode !== "master" || ([...password].length >= 8 && password === repeat)) &&
    (status.mode !== "master" || current.length > 0);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = await credentialApi.configure(mode, password, current);
      setPassword("");
      setRepeat("");
      setCurrent("");
      onSaved(saved);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <div className="flex flex-col gap-4 px-5 py-4">
        <fieldset disabled={busy} className="m-0 border-0 p-0">
          <legend className="mb-2 text-[12px] font-medium text-secondary">
            凭据保存方式
          </legend>
          <div className="flex flex-col gap-2">
            {modes.map((option) => {
              const selected = mode === option.value;
              return (
                <label
                  key={option.value}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-[var(--radius-md)] border px-3.5 py-2.5 transition-colors duration-[var(--duration-fast)]",
                    selected
                      ? "border-[var(--accent)] bg-accent-soft/45"
                      : "border-default bg-surface hover:border-strong hover:bg-hover",
                    busy && "pointer-events-none opacity-55",
                  )}
                >
                  <input
                    type="radio"
                    name="credential-mode"
                    value={option.value}
                    checked={selected}
                    onChange={() => {
                      setMode(option.value);
                      setError("");
                    }}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-[13px] font-medium text-primary">
                      {option.title}
                    </span>
                    <span className="text-[12px] leading-snug text-secondary">
                      {option.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {status.mode === "master" ? (
          <div className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-subtle bg-subtle/50 px-3.5 py-2.5 text-[12px]">
            <div className="flex items-center gap-2 text-secondary">
              {status.locked ? (
                <Lock size={14} className="text-warning" />
              ) : (
                <Unlock size={14} className="text-success" />
              )}
              <span>
                {status.locked ? "主密码尚未解锁" : "已解锁，仅本次运行有效"}
              </span>
            </div>
            {status.locked ? (
              <Button
                variant="secondary"
                size="xs"
                onClick={() =>
                  void requestCredentialAccess().catch((failure) =>
                    setError(errorMessage(failure)),
                  )
                }
              >
                立即解锁
              </Button>
            ) : null}
          </div>
        ) : null}

        {(status.mode === "master" || mode === "master") ? (
          <fieldset
            disabled={busy}
            className="m-0 flex flex-col gap-3 border-0 p-0"
          >
            {status.mode === "master" ? (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="cred-current-master"
                  className="text-[12px] font-medium text-primary"
                >
                  当前主密码（更改设置时需要）
                </label>
                <Input
                  id="cred-current-master"
                  type="password"
                  autoComplete="current-password"
                  value={current}
                  onChange={(event) => setCurrent(event.target.value)}
                />
              </div>
            ) : null}

            {mode === "master" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="cred-new-master"
                    className="text-[12px] font-medium text-primary"
                  >
                    {status.mode === "master" ? "新主密码" : "主密码"}
                    （至少 8 个字符）
                  </label>
                  <Input
                    id="cred-new-master"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="cred-repeat-master"
                    className="text-[12px] font-medium text-primary"
                  >
                    确认主密码
                  </label>
                  <Input
                    id="cred-repeat-master"
                    type="password"
                    autoComplete="new-password"
                    error={Boolean(repeat && password !== repeat)}
                    value={repeat}
                    onChange={(event) => setRepeat(event.target.value)}
                  />
                </div>
              </div>
            ) : null}

            {mode === "master" && repeat && password !== repeat ? (
              <p role="alert" className="text-[12px] text-danger">
                两次输入的主密码不一致。
              </p>
            ) : null}
          </fieldset>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
          >
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-end border-t border-subtle bg-canvas/50 px-5 py-3">
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={busy}
          disabled={!valid || !desktopAvailable}
        >
          保存凭据设置
        </Button>
      </div>
    </form>
  );
}
