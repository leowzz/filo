import { useEffect, useRef, useState } from "react";
import { Flag, FlagOff, Star, Undo2, X } from "lucide-react";
import type { PhotoFeedback as Feedback } from "./photoReviewController";
import { useAppSettings } from "./appSettings";
import { cn } from "@/ui";

/**
 * Restrained, pro-grade darkroom micro-feedback pill.
 * Replaces gamified confetti with an instant translucent HUD badge that
 * never obscures the center of the photograph.
 */
export function PhotoFeedback({ feedback }: { feedback: Feedback | null }) {
  const rawDuration = useAppSettings((state) => state.reviewAnimationDuration);
  const duration = Math.min(Math.max(rawDuration || 650, 420), 1200);
  const [visible, setVisible] = useState<Feedback | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(timer.current);
        setVisible(null);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    clearTimeout(timer.current);
    setVisible(feedback);
    if (!feedback) return;
    timer.current = setTimeout(() => setVisible(null), duration);
  }, [feedback, duration]);

  if (!visible) return null;

  const isPick = visible.kind === "flag" && visible.flag === "pick";
  const isReject = visible.kind === "flag" && visible.flag === "reject";
  const isClearFlag = visible.kind === "flag" && visible.flag === "none";
  const isUndo = visible.kind === "undo";
  const isRating = visible.kind === "up" || visible.kind === "down";

  const label = isUndo
    ? "已撤销"
    : isPick
      ? "留用"
      : isReject
        ? "排除"
        : isClearFlag
          ? "未标"
          : visible.rating > 0
            ? `${visible.rating} 星`
            : "清除星级";

  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center"
      aria-live="polite"
      aria-atomic="true"
    >
      <div
        key={visible.id}
        className={cn(
          "studio-feedback-pill inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12px] font-medium shadow-[0_8px_24px_rgba(0,0,0,0.48)] backdrop-blur-md",
          isPick &&
            "border-[var(--studio-pick)]/45 bg-[#0e1b14]/90 text-[var(--studio-pick)]",
          isReject &&
            "border-[var(--studio-reject)]/45 bg-[#1f1213]/90 text-[var(--studio-reject)]",
          isRating &&
            "border-[var(--studio-star)]/40 bg-[#1a170e]/90 text-[var(--studio-star)]",
          (isClearFlag || isUndo) &&
            "border-white/15 bg-[#14161a]/90 text-[var(--studio-text)]",
        )}
      >
        {isUndo ? (
          <Undo2 size={14} strokeWidth={2} aria-hidden="true" />
        ) : isPick ? (
          <Flag size={14} strokeWidth={2} fill="currentColor" aria-hidden="true" />
        ) : isReject ? (
          <X size={14} strokeWidth={2.2} aria-hidden="true" />
        ) : isClearFlag ? (
          <FlagOff size={14} strokeWidth={1.8} aria-hidden="true" />
        ) : (
          <span className="inline-flex items-center gap-0.5" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                size={13}
                strokeWidth={1.8}
                fill={star <= visible.rating ? "currentColor" : "none"}
                className={
                  star <= visible.rating
                    ? "text-[var(--studio-star)]"
                    : "text-white/25"
                }
              />
            ))}
          </span>
        )}
        <span className="tabular-nums tracking-wide">{label}</span>
      </div>
    </div>
  );
}
