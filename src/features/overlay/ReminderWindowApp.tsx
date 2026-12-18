import { useEffect, useRef, useState } from "react";
import { BellRing, ExternalLink, X } from "lucide-react";
import { useThemeSettings } from "../../hooks/useThemeSettings";
import { formatReminderShort } from "../../lib/date";
import { events, ipc, isTauriRuntime, parseIpcError } from "../../lib/ipc/client";
import { NOTE_COLOR_MAP } from "../../lib/theme";
import type { ReminderAlertItem } from "../../types/note";

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [880, 1174.66]; // A5 -> D6 soft chime
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.12);
      gain.gain.setValueAtTime(0.001, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.38);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.4);
    });
  } catch {
    // ignore audio errors
  }
}

export function ReminderWindowApp() {
  useThemeSettings();
  const [alerts, setAlerts] = useState<ReminderAlertItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const chimedCountRef = useRef(0);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;

    ipc.getPendingReminders().then((items) => {
      setAlerts(items);
      if (items.length > 0 && chimedCountRef.current === 0) {
        chimedCountRef.current = items.length;
        playGentleChime();
      }
    });

    events.onReminderAlerts((items) => {
      setAlerts(items);
      if (items.length > 0) {
        chimedCountRef.current = items.length;
        playGentleChime();
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => unlisten?.();
  }, []);

  const isMissedBatch = alerts.length > 1 || alerts.some((a) => a.isMissed);
  const headerTitle =
    alerts.length > 1 && isMissedBatch
      ? `有 ${alerts.length} 条错过的提醒`
      : alerts[0]?.isMissed
        ? "错过的待办提醒"
        : "待办提醒";

  const handleLocate = async (item: ReminderAlertItem) => {
    setErrorMsg(null);
    try {
      await ipc.locateTaskFromReminder({
        noteId: item.noteId,
        taskId: item.taskId,
      });
      setAlerts((prev) => prev.filter((a) => a.taskId !== item.taskId));
    } catch (err) {
      setErrorMsg(parseIpcError(err).message);
    }
  };

  const handleDismiss = async (taskId?: string) => {
    await ipc.dismissReminderAlerts(taskId ?? null);
    if (taskId) {
      setAlerts((prev) => prev.filter((a) => a.taskId !== taskId));
    } else {
      setAlerts([]);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[var(--shadow-floating)] dark:border-white/15">
      {/* Accent left strip + draggable header */}
      <div
        data-tauri-drag-region
        className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5 select-none"
      >
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-[#EA580C] text-white">
            <BellRing className="h-3.5 w-3.5 fill-current" />
          </div>
          <span className="text-[13.5px] font-semibold">{headerTitle}</span>
        </div>

        <button
          type="button"
          aria-label="关闭提醒"
          onClick={() => void handleDismiss()}
          className="rounded-[7px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Fallback explanation if OS permission denied */}
      {alerts[0]?.fallbackReason && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--warning-bg)] px-4 py-1.5 text-[11.5px] text-[var(--warning-text)]">
          {alerts[0].fallbackReason}
        </div>
      )}

      {errorMsg && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--danger-bg)] px-4 py-1.5 text-[11.5px] text-[var(--danger-text)]">
          {errorMsg}
        </div>
      )}

      {/* Alerts List */}
      <div className="thin-scrollbar flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto px-4">
        {alerts.map((item) => {
          const dot = NOTE_COLOR_MAP[item.noteColor]?.dot ?? "#F5C842";
          return (
            <div key={item.taskId} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 border-l-2 border-[var(--accent-primary)] pl-2.5">
                <div className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                  {item.taskTitle}
                </div>
                <div className="mt-1 flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1 truncate">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: dot }}
                    />
                    <span className="truncate">{item.noteTitle}</span>
                  </span>
                  <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
                    {formatReminderShort(item.remindAt)}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleLocate(item)}
                  className="flex items-center gap-1 rounded-[8px] bg-[var(--accent-primary)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
                >
                  <ExternalLink className="h-3 w-3" />
                  定位任务
                </button>
                {alerts.length > 1 && (
                  <button
                    type="button"
                    aria-label="忽略此条提醒"
                    onClick={() => void handleDismiss(item.taskId)}
                    className="rounded-[8px] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end border-t border-[var(--border-subtle)] px-4 py-2">
        <button
          type="button"
          onClick={() => void handleDismiss()}
          className="rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
        >
          我知道了
        </button>
      </div>
    </div>
  );
}
