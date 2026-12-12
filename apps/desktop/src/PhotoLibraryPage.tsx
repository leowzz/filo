import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  ChevronRight,
  CloudUpload,
  Flag,
  FolderOpen,
  Play,
  RefreshCw,
  Star,
  X,
} from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { getIpcErrorMessage, isDesktopAvailable } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import {
  pickPhotoDirectory,
  reviewApi,
  type Photo,
  type PhotoCatalog,
  type PhotoDirectory,
  type PhotoSession,
} from "./photoApi";
import { PhotoReview } from "./PhotoReview";
import { useReviewScan } from "./useReviewScan";
import { ReviewScanStatus } from "./ReviewScanStatus";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  EmptyState,
  Progress,
  SkeletonRows,
  cn,
} from "@/ui";

function OpenReviewDialog({
  open,
  onClose,
  onOpened,
}: {
  open: boolean;
  onClose: () => void;
  onOpened: (id: string) => Promise<void>;
}) {
  const [directory, setDirectory] = useState<PhotoDirectory | null>(null);
  const [rawOnly, setRawOnly] = useState(false);
  const [picking, setPicking] = useState(false);
  const scan = useReviewScan();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pick = async () => {
    setPicking(true);
    setError("");
    try {
      const value = await pickPhotoDirectory(false, "选择照片目录");
      if (value) {
        setDirectory(value);
      }
    } catch (err) {
      setError(getIpcErrorMessage(err));
    } finally {
      setPicking(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={busy ? () => void scan.cancel() : onClose}
      busy={(busy && !scan.canCancel) || picking}
      size="md"
      title="打开照片目录"
      description="选择本地照片目录进行快速初选，审图标记会自动保存在目录的 .filo 文件中。"
    >
      <DialogBody className="flex flex-col gap-4">
        {busy ? (
          <ReviewScanStatus scan={scan} />
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-secondary">
                照片目录
              </span>
              <button
                type="button"
                disabled={busy || picking}
                onClick={() => void pick()}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] border border-default bg-surface px-3 py-2 text-left text-[12.5px] transition-colors hover:border-strong hover:bg-hover disabled:pointer-events-none disabled:opacity-50",
                  directory ? "text-primary" : "text-muted",
                )}
              >
                <FolderOpen size={15} className="shrink-0 text-accent" />
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                  {picking
                    ? "正在选择目录…"
                    : (directory?.path ?? "点击选择包含照片的文件夹…")}
                </span>
              </button>
            </div>

            <Checkbox
              checked={rawOnly}
              disabled={picking}
              onCheckedChange={setRawOnly}
              label="仅查看 RAW 照片"
              description="忽略无 RAW 配对的 JPG 文件，专注底片筛选。"
            />

            {error ? (
              <p
                className="rounded-[var(--radius-sm)] border border-[var(--danger)]/30 bg-danger-soft px-3 py-2 text-[12px] text-danger"
                role="alert"
              >
                {error}
              </p>
            ) : null}
          </>
        )}
      </DialogBody>

      {!busy ? (
        <DialogFooter>
          <Button
            variant="secondary"
            size="sm"
            disabled={picking}
            onClick={onClose}
          >
            取消
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={picking || !directory}
            onClick={() => {
              if (!directory) return;
              setBusy(true);
              setError("");
              void scan
                .open({
                  name: "",
                  jpg: directory.locator,
                  raw: null,
                  directory: true,
                  raw_only: rawOnly,
                })
                .then(async (session) => {
                  if (session) await onOpened(session.id);
                })
                .catch((err) => setError(getIpcErrorMessage(err)))
                .finally(() => setBusy(false));
            }}
          >
            开始审图
          </Button>
        </DialogFooter>
      ) : null}
    </Dialog>
  );
}

type SessionStats = {
  total: number;
  pick: number;
  reject: number;
  rated: number;
  reviewed: number;
};

function computeSessionStats(
  session: PhotoSession,
  photoById: Map<string, Photo>,
): SessionStats {
  let pick = 0;
  let reject = 0;
  let rated = 0;
  let reviewed = 0;
  for (const id of session.photo_ids) {
    const photo = photoById.get(id);
    if (!photo) continue;
    if (photo.flag === "pick") pick += 1;
    else if (photo.flag === "reject") reject += 1;
    if (photo.rating >= 3) rated += 1;
    if (photo.flag !== "none" || photo.rating > 0) reviewed += 1;
  }
  return {
    total: session.photo_ids.length,
    pick,
    reject,
    rated,
    reviewed,
  };
}

export function PhotoLibraryPage() {
  const client = useQueryClient();
  const desktopAvailable = isDesktopAvailable();
  const query = useQuery({
    queryKey: queryKeys.reviewCatalog(),
    queryFn: reviewApi.catalog,
    refetchOnWindowFocus: false,
  });

  const [selected, setSelected] = useState<string | null>(() =>
    sessionStorage.getItem("filo.review-session"),
  );
  const [review, setReview] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [openingReview, setOpeningReview] = useState(false);
  const resumeScan = useReviewScan();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const session = query.data?.sessions.find((s) => s.id === selected);
  const directoryReview = Boolean(session?.directory);

  const photoById = useMemo(() => {
    const map = new Map<string, Photo>();
    for (const photo of query.data?.photos ?? []) {
      map.set(photo.id, photo);
    }
    return map;
  }, [query.data?.photos]);

  const sessionPhotos = useMemo(() => {
    if (!session) return [];
    const list: Photo[] = [];
    for (const id of session.photo_ids) {
      const photo = photoById.get(id);
      if (photo) list.push(photo);
    }
    return list;
  }, [session, photoById]);

  const orderedSessions = useMemo(
    () => (query.data?.sessions ?? []).slice().reverse(),
    [query.data?.sessions],
  );

  useEffect(() => {
    if (selected) sessionStorage.setItem("filo.review-session", selected);
    else sessionStorage.removeItem("filo.review-session");
  }, [selected]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const refresh = useCallback(async () => {
    await client.invalidateQueries({ queryKey: queryKeys.reviewCatalog() });
  }, [client]);

  const sync = useCallback(
    async (id: string, explicit = false) => {
      setSyncing(true);
      try {
        await reviewApi.sync(id);
      } catch (err) {
        if (explicit) setError(getIpcErrorMessage(err));
      } finally {
        await refresh();
        setSyncing(false);
      }
    },
    [refresh],
  );

  const scheduleSync = useCallback(() => {
    clearTimeout(timer.current);
    if (directoryReview) {
      void refresh();
      return;
    }
    if (selected) timer.current = setTimeout(() => void sync(selected), 1000);
  }, [selected, sync, directoryReview, refresh]);

  const saved = useCallback(
    (photo: Photo) => {
      client.setQueryData<PhotoCatalog>(queryKeys.reviewCatalog(), (old) =>
        old
          ? {
              ...old,
              photos: old.photos.map((p) => (p.id === photo.id ? photo : p)),
              sessions: old.sessions.map((s) =>
                s.photo_ids.includes(photo.id)
                  ? { ...s, revision: s.revision + 1 }
                  : s,
              ),
            }
          : old,
      );
      scheduleSync();
    },
    [client, scheduleSync],
  );

  const startReview = async (target = session) => {
    if (!target || syncing || openingReview) return;
    setSelected(target.id);
    setOpeningReview(true);
    setError("");
    try {
      if (target.directory) {
        const reopened = await resumeScan.open({
          name: target.name,
          jpg: target.directory,
          raw: null,
          directory: true,
          raw_only: target.position.raw_only,
        });
        if (!reopened) {
          setReview(false);
          return;
        }
        await refresh();
        setSelected(reopened.id);
      }
      setReview(true);
    } catch (err) {
      setReview(false);
      setError(getIpcErrorMessage(err));
    } finally {
      setOpeningReview(false);
    }
  };

  if (openingReview) {
    return (
      <section className="flex h-full items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-[460px]">
          <ReviewScanStatus scan={resumeScan} />
        </div>
      </section>
    );
  }

  if (review && session) {
    return (
      <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--studio-canvas)]">
        <PhotoReview
          key={session.id}
          session={session}
          photos={sessionPhotos}
          onSaved={saved}
          onPositionSaved={scheduleSync}
          onReload={session.directory ? () => startReview(session) : undefined}
          onBack={() => {
            setReview(false);
            void refresh();
          }}
        />
      </div>
    );
  }

  return (
    <section className="flex h-full flex-col overflow-y-auto bg-canvas">
      <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5 px-6 py-6">
        {/* Page Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-4">
          <div className="flex flex-col gap-1">
            <h1 className="flex items-center gap-2 text-[17px] font-semibold tracking-tight text-primary">
              <Camera size={18} strokeWidth={1.8} className="text-accent" />
              <span>摄影库 · 审图工作区</span>
            </h1>
            <p className="text-[12.5px] text-secondary">
              管理照片目录与暗房初选进度，一键继续筛选或导出高星级 RAW 底片。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={query.isFetching}
              leadingIcon={<RefreshCw size={14} />}
              onClick={() => void query.refetch()}
            >
              刷新
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!desktopAvailable}
              leadingIcon={<FolderOpen size={14} />}
              onClick={() => setOpen(true)}
            >
              打开照片目录
            </Button>
          </div>
        </header>

        {error ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--danger)]/35 bg-danger-soft px-3.5 py-2.5 text-[12.5px] text-danger"
          >
            <span>{error}</span>
            <Button variant="ghost" size="xs" onClick={() => setError("")}>
              关闭
            </Button>
          </div>
        ) : null}

        {/* Content */}
        {query.isPending ? (
          <div className="rounded-[var(--radius-md)] border border-default bg-surface p-4">
            <SkeletonRows rows={4} />
          </div>
        ) : query.isError ? (
          <div className="rounded-[var(--radius-md)] border border-default bg-surface">
            <EmptyState
              icon={<Camera size={22} className="text-danger" />}
              title="无法加载审图记录"
              description={getIpcErrorMessage(query.error)}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void query.refetch()}
                >
                  重试加载
                </Button>
              }
            />
          </div>
        ) : orderedSessions.length > 0 ? (
          <div className="flex flex-col gap-2.5">
            {orderedSessions.map((item) => {
              const stats = computeSessionStats(item, photoById);
              const progressPct =
                stats.total > 0
                  ? Math.round((stats.reviewed / stats.total) * 100)
                  : 0;
              const syncTone = item.directory
                ? "neutral"
                : item.sync_error
                  ? "danger"
                  : item.revision > item.synced_revision
                    ? "warning"
                    : "success";
              const syncLabel = item.directory
                ? "目录 .filo"
                : item.sync_error
                  ? "NAS 同步失败"
                  : item.revision > item.synced_revision
                    ? "NAS 待同步"
                    : "NAS 已同步";

              return (
                <article
                  key={item.id}
                  className="group flex flex-col gap-3 rounded-[var(--radius-md)] border border-default bg-surface px-4 py-3.5 transition-[border-color,box-shadow] hover:border-strong hover:shadow-[var(--shadow-sm)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-subtle bg-subtle text-accent">
                        <Camera size={18} strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="truncate text-[14px] font-semibold text-primary">
                            {item.name}
                          </h2>
                          <Badge tone={syncTone} size="xs" dot>
                            {syncLabel}
                          </Badge>
                          {item.card_name ? (
                            <Badge tone="neutral" size="xs">
                              {item.card_name}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
                          {item.directory?.logical_path ? (
                            <span className="truncate font-mono">
                              {item.directory.logical_path}
                            </span>
                          ) : null}
                          {item.created_at ? (
                            <span>· {formatDateTime(item.created_at)}</span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {!item.directory ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={syncing}
                          leadingIcon={<CloudUpload size={13} />}
                          onClick={() => void sync(item.id, true)}
                        >
                          同步
                        </Button>
                      ) : null}
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={syncing || openingReview}
                        leadingIcon={<Play size={13} />}
                        trailingIcon={<ChevronRight size={14} />}
                        onClick={() => void startReview(item)}
                      >
                        继续审图
                      </Button>
                    </div>
                  </div>

                  {/* Stats & Progress Row */}
                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-subtle pt-2.5">
                    <div className="flex flex-wrap items-center gap-3 text-[12px] tabular-nums">
                      <span className="font-medium text-primary">
                        共 {stats.total} 张
                      </span>
                      <span className="inline-flex items-center gap-1 text-success">
                        <Flag size={11} fill="currentColor" />
                        留用 {stats.pick}
                      </span>
                      <span className="inline-flex items-center gap-1 text-danger">
                        <X size={12} />
                        排除 {stats.reject}
                      </span>
                      <span className="inline-flex items-center gap-1 text-warning">
                        <Star size={11} fill="currentColor" />
                        ≥3星 {stats.rated}
                      </span>
                    </div>

                    <div className="flex w-full max-w-[240px] items-center gap-2.5">
                      <Progress
                        size="sm"
                        value={stats.reviewed}
                        max={Math.max(1, stats.total)}
                        tone={progressPct === 100 ? "success" : "accent"}
                      />
                      <span className="shrink-0 font-mono text-[11px] text-muted tabular-nums">
                        已审 {progressPct}%
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-[var(--radius-md)] border border-default bg-surface">
            <EmptyState
              icon={<Camera size={24} />}
              title="打开照片目录，开始暗房初选"
              description="支持 RAW + JPG 配对浏览、AF 对焦点检视、1–5 星评级与留用/排除标记，一键导出精选 RAW。"
              action={
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!desktopAvailable}
                  leadingIcon={<FolderOpen size={14} />}
                  onClick={() => setOpen(true)}
                >
                  打开照片目录
                </Button>
              }
            />
          </div>
        )}
      </div>

      <OpenReviewDialog
        open={open}
        onClose={() => setOpen(false)}
        onOpened={async (id) => {
          await refresh();
          setOpen(false);
          setSelected(id);
          setReview(true);
          void client.invalidateQueries({ queryKey: queryKeys.volumes() });
        }}
      />
    </section>
  );
}
