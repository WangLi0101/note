import { useEffect, useState } from "react";
import { RotateCcw, ExternalLink, X } from "lucide-react";

interface UndoToastBannerProps {
  message: string;
  actionLabel?: string;
  actionIcon?: "undo" | "open";
  durationMs?: number;
  onAction?: () => void;
  onDismiss: () => void;
}

export function UndoToastBanner({
  message,
  actionLabel,
  actionIcon = "undo",
  durationMs = 5000,
  onAction,
  onDismiss,
}: UndoToastBannerProps) {
  const [progress, setProgress] = useState(100);

  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - started;
      const pct = Math.max(0, 100 - (elapsed / durationMs) * 100);
      setProgress(pct);
      if (elapsed >= durationMs) {
        window.clearInterval(timer);
        onDismiss();
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [durationMs, onDismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="relative flex items-center gap-3 overflow-hidden rounded-[12px] border border-[var(--toast-border)] bg-[var(--toast-bg)] px-4 py-2.5 text-[13px] text-[var(--toast-text)] shadow-[var(--shadow-floating)]"
    >
      <span className="truncate max-w-[220px]">{message}</span>

      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="flex shrink-0 items-center gap-1 rounded-[8px] bg-[var(--accent-primary)] px-2.5 py-1 text-[12px] font-medium text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
        >
          {actionIcon === "undo" ? (
            <RotateCcw className="h-3.5 w-3.5" />
          ) : (
            <ExternalLink className="h-3.5 w-3.5" />
          )}
          {actionLabel}
        </button>
      )}

      <button
        type="button"
        aria-label="关闭提示"
        onClick={onDismiss}
        className="ml-1 rounded p-0.5 text-white/60 hover:bg-white/10 hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>

      {/* 5-second countdown bar */}
      <div
        className="absolute bottom-0 left-0 h-[2.5px] bg-[var(--accent-primary)] transition-[width] duration-75 ease-linear"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
