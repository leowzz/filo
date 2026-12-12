import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Lock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ipcInvoke } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
} from "@/ui";
import { api, errorMessage } from "./api";
import {
  credentialApi,
  credentialSettingsKey,
  finishCredentialAccess,
  useCredentialPrompt,
} from "./credentialAccess";

export function CredentialDialogs() {
  const request = useCredentialPrompt((state) => state.request);
  if (!request) return null;
  return request.kind === "unlock" ? (
    <UnlockDialog key={request.key} />
  ) : (
    <ConnectionCredentialsDialog
      key={request.key}
      reference={request.reference}
    />
  );
}

function UnlockDialog() {
  const client = useQueryClient();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError("");
    try {
      const status = await credentialApi.unlock(password);
      setPassword("");
      client.setQueryData(credentialSettingsKey, status);
      finishCredentialAccess(true);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={() => finishCredentialAccess(false)}
      title="解锁连接凭据"
      description="输入主密码后，本次运行期间无需再次解锁。"
      size="sm"
      busy={busy}
    >
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => void submit(event)}
      >
        <DialogBody className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="unlock-master-password"
              className="text-[12px] font-medium text-primary"
            >
              主密码
            </label>
            <Input
              id="unlock-master-password"
              type="password"
              autoComplete="current-password"
              data-autofocus
              required
              disabled={busy}
              prefix={<Lock size={14} strokeWidth={1.75} />}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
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
            onClick={() => finishCredentialAccess(false)}
          >
            取消
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={!password}
          >
            解锁
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

function ConnectionCredentialsDialog({ reference }: { reference: string }) {
  const query = useQuery({
    queryKey: queryKeys.connections(),
    queryFn: api.connections,
  });
  const connection = query.data?.find(
    (item) => item.credential_ref === reference,
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [domain, setDomain] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [method, setMethod] = useState("password");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const s3 = connection?.provider === "s3";
  const protocol = connection?.config.protocol;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!connection || busy) return;
    setBusy(true);
    setError("");
    try {
      await ipcInvoke("provide_connection_credentials", {
        reference,
        s3: s3
          ? {
              access_key_id: username,
              secret_access_key: password,
              session_token: token || null,
            }
          : null,
        remote: s3
          ? null
          : {
              username,
              password: method === "password" ? password : "",
              domain,
              private_key: method === "private_key" ? privateKey : "",
              passphrase: method === "private_key" ? passphrase : "",
            },
      });
      finishCredentialAccess(true);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={() => finishCredentialAccess(false)}
      title={connection ? `连接 ${connection.name}` : "输入连接凭据"}
      description={
        connection
          ? "请重新输入此连接的凭据。旧系统凭据可在设置中导入。"
          : undefined
      }
      size="sm"
      busy={busy}
    >
      {connection ? (
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => void submit(event)}
        >
          <DialogBody className="flex flex-col gap-3.5">
            <fieldset
              disabled={busy}
              className="m-0 flex flex-col gap-3 border-0 p-0"
            >
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="cred-conn-user"
                  className="text-[12px] font-medium text-primary"
                >
                  {s3 ? "Access Key" : "用户名"}
                </label>
                <Input
                  id="cred-conn-user"
                  value={username}
                  autoComplete="username"
                  data-autofocus
                  required
                  prefix={<KeyRound size={14} strokeWidth={1.75} />}
                  onChange={(event) => setUsername(event.target.value)}
                />
              </div>

              {protocol === "sftp" ? (
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="cred-conn-method"
                    className="text-[12px] font-medium text-primary"
                  >
                    认证方式
                  </label>
                  <Select
                    id="cred-conn-method"
                    value={method}
                    onChange={(event) => setMethod(event.target.value)}
                    options={[
                      { value: "password", label: "密码" },
                      { value: "private_key", label: "SSH 私钥" },
                    ]}
                  />
                </div>
              ) : null}

              {method === "password" ? (
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="cred-conn-pass"
                    className="text-[12px] font-medium text-primary"
                  >
                    {s3 ? "Secret Key" : "密码"}
                  </label>
                  <Input
                    id="cred-conn-pass"
                    type="password"
                    value={password}
                    autoComplete="current-password"
                    required={s3}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="cred-conn-key"
                      className="text-[12px] font-medium text-primary"
                    >
                      SSH 私钥
                    </label>
                    <textarea
                      id="cred-conn-key"
                      rows={5}
                      spellCheck={false}
                      required
                      value={privateKey}
                      onChange={(event) => setPrivateKey(event.target.value)}
                      placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                      className="w-full rounded-[var(--radius-sm)] border border-default bg-surface px-2.5 py-2 font-mono text-[12px] text-primary placeholder:text-muted transition-colors hover:border-strong focus-visible:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:bg-subtle disabled:opacity-55"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="cred-conn-passphrase"
                      className="text-[12px] font-medium text-primary"
                    >
                      私钥口令（可选）
                    </label>
                    <Input
                      id="cred-conn-passphrase"
                      type="password"
                      value={passphrase}
                      onChange={(event) => setPassphrase(event.target.value)}
                    />
                  </div>
                </>
              )}

              {s3 ? (
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="cred-conn-token"
                    className="text-[12px] font-medium text-primary"
                  >
                    Session Token（可选）
                  </label>
                  <Input
                    id="cred-conn-token"
                    type="password"
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                  />
                </div>
              ) : null}

              {protocol === "smb" ? (
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="cred-conn-domain"
                    className="text-[12px] font-medium text-primary"
                  >
                    域（可选）
                  </label>
                  <Input
                    id="cred-conn-domain"
                    value={domain}
                    onChange={(event) => setDomain(event.target.value)}
                  />
                </div>
              ) : null}
            </fieldset>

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
              onClick={() => finishCredentialAccess(false)}
            >
              取消
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              连接
            </Button>
          </DialogFooter>
        </form>
      ) : (
        <>
          <DialogBody className="flex flex-col gap-3">
            <p
              role={query.isError ? "alert" : "status"}
              className={
                query.isError
                  ? "rounded-[var(--radius-sm)] border border-[var(--danger)]/25 bg-danger-soft px-3 py-2 text-[12px] text-danger"
                  : "text-[13px] text-secondary"
              }
            >
              {query.isError
                ? errorMessage(query.error)
                : query.isPending
                  ? "正在读取连接…"
                  : "未找到此连接，请刷新后重试。"}
            </p>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => finishCredentialAccess(false)}
            >
              关闭
            </Button>
            {query.isError ? (
              <Button variant="primary" onClick={() => void query.refetch()}>
                重试
              </Button>
            ) : null}
          </DialogFooter>
        </>
      )}
    </Dialog>
  );
}
