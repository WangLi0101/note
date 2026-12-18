import { useEffect, useState } from "react";
import { BellRing, Clock, ExternalLink, FileText, X } from "lucide-react";
import { useThemeSettings } from "../../hooks/useThemeSettings";
import { formatReminderShort } from "../../lib/date";
import { events, ipc, isTauriRuntime, parseIpcError } from "../../lib/ipc/client";
import { NOTE_COLOR_MAP } from "../../lib/theme";
import type { ReminderAlertItem } from "../../types/note";

interface ReminderWindowAppProps {
  initialAlerts?: ReminderAlertItem[];
}

export function ReminderWindowApp({ initialAlerts }: ReminderWindowAppProps = {}) {
  useThemeSettings();
  const [alerts, setAlerts] = useState<ReminderAlertItem[]>(() => initialAlerts ?? []);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;

    ipc.getPendingReminders().then((items) => {
      setAlerts(items);
    });

    events.onReminderAlerts((items) => {
      setAlerts(items);
    }).then((fn) => {
      unlisten = fn;
    });

    return () => unlisten?.();
  }, []);

  const isSingle = alerts.length === 1;
  const singleAlert = isSingle ? alerts[0] : undefined;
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
    <div className="flex h-full w-full flex-col overflow-hidden rounded-[16px] border border-[var(--border-strong)]/70 bg-[var(--bg-elevated)] text-[var(--text-primary)] dark:border-white/15">
      {/* Draggable Header */}
      <div
        data-tauri-drag-region
        className="flex h-[42px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-3.5 select-none"
      >
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
            <BellRing className="h-3.5 w-3.5" />
          </div>
          <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            {headerTitle}
          </span>
        </div>

        <button
          type="button"
          aria-label="关闭提醒"
          onClick={() => void handleDismiss()}
          className="rounded-[8px] p-1 text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Fallback explanation if OS permission denied */}
      {alerts[0]?.fallbackReason && (
        <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--warning-bg)] px-3.5 py-1.5 text-[11.5px] text-[var(--warning-text)]">
          {alerts[0].fallbackReason}
        </div>
      )}

      {errorMsg && (
        <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--danger-bg)] px-3.5 py-1.5 text-[11.5px] text-[var(--danger-text)]">
          {errorMsg}
        </div>
      )}

      {/* Alerts List */}
      <div
        className={`thin-scrollbar flex-1 overflow-y-auto px-3 py-2.5 ${
          isSingle ? "flex flex-col" : "space-y-2"
        }`}
      >
        {alerts.map((item) => {
          const dot = NOTE_COLOR_MAP[item.noteColor]?.dot ?? "#F5C842";
          const remarkText = (item.taskRemark ?? "").trim();

          if (isSingle) {
            return (
              <div
                key={item.taskId}
                className="my-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-input)]/80 px-3.5 py-2.5"
              >
                <div className="text-[14.5px] font-semibold leading-[22px] text-[var(--text-primary)] whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                  {item.taskTitle}
                </div>
                {remarkText && (
                  <div className="mt-2 flex items-start gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-[13px] leading-[19px] text-[var(--text-secondary)]">
                    <FileText className="mt-[2.5px] h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                      {remarkText}
                    </span>
                  </div>
                )}
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="inline-flex min-w-0 max-w-[210px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-medium text-[var(--text-primary)]">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                      style={{ backgroundColor: dot }}
                    />
                    <span className="truncate">{item.noteTitle}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--text-secondary)] tabular-nums">
                    <Clock className="h-3 w-3 shrink-0" />
                    {formatReminderShort(item.remindAt)}
                  </span>
                </div>
              </div>
            );
          }

          return (
            <div
              key={item.taskId}
              className="flex items-start justify-between gap-2.5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-input)]/80 px-3 py-2.5"
            >
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold leading-[20px] text-[var(--text-primary)] whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                  {item.taskTitle}
                </div>
                {remarkText && (
                  <div className="mt-1.5 flex items-start gap-1.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-[12px] leading-[17.5px] text-[var(--text-secondary)]">
                    <FileText className="mt-[2px] h-3 w-3 shrink-0 text-[var(--text-secondary)]" />
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                      {remarkText}
                    </span>
                  </div>
                )}
                <div className="mt-1.5 flex items-center gap-2 text-[11.5px]">
                  <span className="inline-flex min-w-0 max-w-[140px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-medium text-[var(--text-primary)]">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                      style={{ backgroundColor: dot }}
                    />
                    <span className="truncate">{item.noteTitle}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--text-secondary)] tabular-nums">
                    <Clock className="h-3 w-3 shrink-0" />
                    {formatReminderShort(item.remindAt)}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => void handleLocate(item)}
                  className="flex items-center gap-1 rounded-[8px] bg-[var(--accent-primary)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent-on-primary)] transition hover:bg-[var(--accent-hover)]"
                >
                  <ExternalLink className="h-3 w-3" />
                  定位
                </button>
                <button
                  type="button"
                  aria-label="忽略此条提醒"
                  onClick={() => void handleDismiss(item.taskId)}
                  className="rounded-[8px] p-1 text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 px-3.5 py-2.5">
        {singleAlert ? (
          <>
            <span className="text-[11.5px] text-[var(--text-secondary)]">点击定位到对应清单</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDismiss()}
                className="rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
              >
                我知道了
              </button>
              <button
                type="button"
                onClick={() => void handleLocate(singleAlert)}
                className="flex items-center gap-1.5 rounded-[8px] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--accent-on-primary)] transition hover:bg-[var(--accent-hover)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                定位任务
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="text-[11.5px] font-medium text-[var(--text-secondary)] tabular-nums">
              共 {alerts.length} 条提醒
            </span>
            <button
              type="button"
              onClick={() => void handleDismiss()}
              className="rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
            >
              全部忽略
            </button>
          </>
        )}
      </div>
    </div>
  );
}
