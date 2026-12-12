import { FileWarning, LoaderCircle } from "lucide-react";
import { Button } from "@/ui";

export function PreviewStatus({
  message,
  error = false,
  onRetry,
}: {
  message: string;
  error?: boolean;
  onRetry?: () => void;
}) {
  return (
    <div
      role={error ? "alert" : "status"}
      className="flex min-h-[160px] flex-col items-center justify-center gap-2.5 px-6 py-10 text-center text-secondary"
    >
      {error ? (
        <FileWarning
          size={26}
          strokeWidth={1.5}
          aria-hidden="true"
          className="text-danger"
        />
      ) : (
        <LoaderCircle
          size={22}
          strokeWidth={1.75}
          aria-hidden="true"
          className="animate-spin text-accent"
        />
      )}
      <p className="max-w-[380px] text-[13px] leading-relaxed text-secondary">
        {message}
      </p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          重试
        </Button>
      ) : null}
    </div>
  );
}
