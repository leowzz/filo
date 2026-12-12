import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, FolderOpen, RefreshCw } from "lucide-react";
import { getIpcErrorMessage } from "@/lib/ipc";
import { queryKeys } from "@/lib/queryKeys";
import { PhotoReview } from "./PhotoReview";
import { reviewApi, type PhotoCatalog } from "./photoApi";
import { useReviewScan } from "./useReviewScan";
import { ReviewScanStatus } from "./ReviewScanStatus";
import { Button, EmptyState } from "@/ui";

export function DirectoryPhotoReview({
  sessionId,
  onBack,
}: {
  sessionId: string;
  onBack: () => void;
}) {
  const client = useQueryClient();
  const scan = useReviewScan();
  const [reopening, setReopening] = useState(false);
  const [reloadError, setReloadError] = useState("");
  const [activeSessionId, setActiveSessionId] = useState(sessionId);

  useEffect(() => setActiveSessionId(sessionId), [sessionId]);

  const query = useQuery({
    queryKey: queryKeys.reviewCatalog(),
    queryFn: reviewApi.catalog,
    refetchOnWindowFocus: false,
  });

  const session = query.data?.sessions.find((s) => s.id === activeSessionId);

  const reload = async () => {
    if (!session?.directory || reopening) return;
    setReopening(true);
    setReloadError("");
    try {
      const reopened = await scan.open({
        name: session.name,
        jpg: session.directory,
        raw: null,
        directory: true,
        raw_only: session.position.raw_only,
      });
      if (!reopened) {
        onBack();
        return;
      }
      await client.invalidateQueries({ queryKey: queryKeys.reviewCatalog() });
      setActiveSessionId(reopened.id);
    } catch (err) {
      setReloadError(getIpcErrorMessage(err));
    } finally {
      setReopening(false);
    }
  };

  if (reopening) {
    return (
      <section className="flex h-full items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-[460px]">
          <ReviewScanStatus scan={scan} />
        </div>
      </section>
    );
  }

  if (reloadError) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas p-6">
        <EmptyState
          icon={<AlertCircle size={22} className="text-danger" />}
          title="目录重新读取失败"
          description={reloadError}
          action={
            <>
              <Button variant="secondary" size="sm" onClick={onBack}>
                <ArrowLeft size={14} />
                返回文件夹
              </Button>
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<RefreshCw size={14} />}
                onClick={() => void reload()}
              >
                重试读取目录
              </Button>
            </>
          }
        />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas p-6">
        <EmptyState
          icon={<FolderOpen size={22} />}
          title={
            query.isError
              ? "读取审图记录失败"
              : query.isPending || query.isFetching
                ? "正在读取审图进度…"
                : "未找到审图记录"
          }
          description={
            query.isError
              ? getIpcErrorMessage(query.error)
              : query.isPending || query.isFetching
                ? "正在载入目录元数据与照片列表。"
                : "请返回文件夹重新进入审图。"
          }
          action={
            <>
              <Button variant="secondary" size="sm" onClick={onBack}>
                返回文件夹
              </Button>
              {query.isError ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void query.refetch()}
                >
                  重试
                </Button>
              ) : null}
            </>
          }
        />
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--studio-canvas)]">
      <PhotoReview
        key={session.id}
        session={session}
        photos={
          query.data?.photos.filter((p) => session.photo_ids.includes(p.id)) ??
          []
        }
        onBack={onBack}
        onPositionSaved={() => {}}
        onReload={reload}
        onSaved={(photo) =>
          client.setQueryData<PhotoCatalog>(queryKeys.reviewCatalog(), (old) =>
            old
              ? {
                  ...old,
                  photos: old.photos.map((p) =>
                    p.id === photo.id ? photo : p,
                  ),
                }
              : old,
          )
        }
      />
    </div>
  );
}
