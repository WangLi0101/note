import { useEffect, useState, type WheelEvent } from "react";
import {
  AlertCircle,
  BellRing,
  CalendarDays,
  ChevronLeft,
  Minus,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { formatLocalDateYMD, getLocalToday, getLocalTomorrow } from "../lib/date";
import { ipc, isTauriRuntime, parseIpcError } from "../lib/ipc/client";
import { FloatingPopover } from "./FloatingPopover";
import { MiniCalendar } from "./MiniCalendar";

interface DateAndReminderPopoverProps {
  dueDate: string | null;
  remindAt: number | null;
  allowReminder?: boolean;
  onSave: (schedule: {
    dueDate: string | null;
    remindAt: number | null;
  }) => Promise<void> | void;
  onClose: () => void;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getNextMondayYMD(): string {
  const d = new Date();
  const day = d.getDay();
  const diff = day === 0 ? 1 : 8 - day;
  d.setDate(d.getDate() + diff);
  return formatLocalDateYMD(d);
}

function getDefaultTimeParts(remindAt: number | null): {
  hour: number;
  minute: number;
  remindYmd: string;
} {
  const d = remindAt ? new Date(remindAt) : new Date(Date.now() + 15 * 60 * 1000);
  if (!remindAt) {
    const rem = d.getMinutes() % 5;
    if (rem !== 0) {
      d.setMinutes(d.getMinutes() + (5 - rem), 0, 0);
    }
  }
  return {
    hour: d.getHours(),
    minute: d.getMinutes(),
    remindYmd: formatLocalDateYMD(d),
  };
}

export function DateAndReminderPopover({
  dueDate,
  remindAt,
  allowReminder = true,
  onSave,
  onClose,
}: DateAndReminderPopoverProps) {
  const today = getLocalToday();
  const tomorrow = getLocalTomorrow();
  const nextMonday = getNextMondayYMD();

  const initialTime = getDefaultTimeParts(remindAt);

  const [selectedDate, setSelectedDate] = useState<string | null>(
    dueDate ?? (remindAt ? initialTime.remindYmd : null),
  );
  const [reminderEnabled, setReminderEnabled] = useState<boolean>(
    allowReminder && remindAt !== null,
  );
  const [hour, setHour] = useState<number>(initialTime.hour);
  const [minute, setMinute] = useState<number>(initialTime.minute);
  const [calendarMode, setCalendarMode] = useState<boolean>(false);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!reminderEnabled || !isTauriRuntime()) return;
    void ipc.requestNotificationPermission().catch(() => {});
  }, [reminderEnabled]);

  const validateAndCommit = async (
    targetDate: string | null,
    enableReminder: boolean,
    targetHour: number,
    targetMinute: number,
  ) => {
    setError(null);
    setSaving(true);
    try {
      let finalRemindAt: number | null = null;
      let finalDueDate = targetDate;

      if (allowReminder && enableReminder) {
        const effectiveDate = targetDate ?? today;
        finalDueDate = targetDate ?? effectiveDate;
        const localStr = `${effectiveDate}T${pad2(targetHour)}:${pad2(targetMinute)}`;

        if (isTauriRuntime()) {
          const validated = await ipc.validateReminderTime(localStr);
          finalRemindAt = validated.utcMs;
        } else {
          const parsed = new Date(localStr).getTime();
          if (Number.isNaN(parsed) || parsed <= Date.now()) {
            setError("提醒时间需晚于当前时间");
            setSaving(false);
            return;
          }
          finalRemindAt = parsed;
        }
      }

      await onSave({
        dueDate: finalDueDate,
        remindAt: finalRemindAt,
      });
      onClose();
    } catch (err) {
      setError(parseIpcError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleReminder = () => {
    setError(null);
    const next = !reminderEnabled;
    setReminderEnabled(next);
    if (next && !selectedDate) {
      setSelectedDate(today);
    }
  };

  const applyQuickReminder = (minutesFromNow: number) => {
    const d = new Date(Date.now() + minutesFromNow * 60 * 1000);
    const ymd = formatLocalDateYMD(d);
    const h = d.getHours();
    const m = d.getMinutes();
    setSelectedDate(ymd);
    setReminderEnabled(true);
    setHour(h);
    setMinute(m);
    void validateAndCommit(ymd, true, h, m);
  };

  const stepHour = (delta: number) => {
    setError(null);
    setHour((h) => (h + delta + 24) % 24);
  };

  const stepMinute = (delta: number) => {
    setError(null);
    setMinute((m) => (m + delta + 60) % 60);
  };

  const handleHourWheel = (e: WheelEvent) => {
    e.preventDefault();
    stepHour(e.deltaY > 0 ? 1 : -1);
  };

  const handleMinuteWheel = (e: WheelEvent) => {
    e.preventDefault();
    stepMinute(e.deltaY > 0 ? 5 : -5);
  };

  const isCustomDate =
    selectedDate !== null &&
    selectedDate !== today &&
    selectedDate !== tomorrow &&
    selectedDate !== nextMonday;

  return (
    <FloatingPopover onClose={onClose} ariaLabel="日期与提醒" width={276}>
      {calendarMode ? (
        /* Zero-scroll Calendar Sub-view */
        <div className="p-3">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCalendarMode(false)}
              className="-ml-1 flex items-center gap-0.5 rounded-[7px] px-1.5 py-0.5 text-[12.5px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>选择日期</span>
            </button>
            <button
              type="button"
              aria-label="关闭"
              onClick={onClose}
              className="rounded-[6px] p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <MiniCalendar
            compact
            value={selectedDate}
            onSelect={(ymd) => {
              setError(null);
              setSelectedDate(ymd);
              setCalendarMode(false);
            }}
          />
        </div>
      ) : (
        /* Zero-scroll Compact Unified Date + Reminder View */
        <div className="p-3">
          {/* Header */}
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[var(--text-primary)]">
              {allowReminder ? "日期与提醒" : "截止日期"}
            </span>
            <button
              type="button"
              aria-label="关闭"
              onClick={onClose}
              className="rounded-[6px] p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Single-Row Compact Date Pills */}
          <div className="mb-2 grid grid-cols-4 gap-1">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSelectedDate(today);
              }}
              className={`rounded-[8px] border py-1.5 text-[12px] font-medium transition ${
                selectedDate === today
                  ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              今天
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSelectedDate(tomorrow);
              }}
              className={`rounded-[8px] border py-1.5 text-[12px] font-medium transition ${
                selectedDate === tomorrow
                  ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              明天
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSelectedDate(nextMonday);
              }}
              className={`rounded-[8px] border py-1.5 text-[12px] font-medium transition ${
                selectedDate === nextMonday
                  ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              下周一
            </button>
            <button
              type="button"
              onClick={() => setCalendarMode(true)}
              className={`flex items-center justify-center gap-1 rounded-[8px] border py-1.5 text-[12px] font-medium tabular-nums transition ${
                isCustomDate
                  ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <CalendarDays className="h-3 w-3 shrink-0" />
              <span>{isCustomDate && selectedDate ? selectedDate.slice(5) : "日历"}</span>
            </button>
          </div>

          {/* Unified Compact Reminder Box */}
          {allowReminder && (
            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-input)]/70 p-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={handleToggleReminder}
                  className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]"
                >
                  <BellRing
                    className={`h-3.5 w-3.5 transition ${
                      reminderEnabled
                        ? "fill-[#EA580C] text-[#EA580C] dark:fill-[#F59E0B] dark:text-[#F59E0B]"
                        : "text-[var(--text-muted)]"
                    }`}
                  />
                  <span>到点提醒</span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={reminderEnabled}
                  aria-label="开启到点提醒"
                  onClick={handleToggleReminder}
                  className={`relative h-[18px] w-8 rounded-full transition-colors ${
                    reminderEnabled
                      ? "bg-[#EA580C] dark:bg-[#F59E0B]"
                      : "bg-[var(--border-strong)]"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                      reminderEnabled ? "translate-x-3.5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {reminderEnabled ? (
                <div className="mt-2">
                  {/* Compact Single-Row Horizontal Time Stepper (Wheel + Click + Type) */}
                  <div className="flex items-center justify-center gap-1.5 rounded-[8px] bg-[var(--bg-surface)] px-2 py-1.5">
                    <div
                      onWheel={handleHourWheel}
                      title="滚轮或 +/- 调整小时"
                      className="flex items-center gap-0.5"
                    >
                      <button
                        type="button"
                        aria-label="减少一小时"
                        onClick={() => stepHour(-1)}
                        className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="小时"
                        value={pad2(hour)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, "").slice(-2);
                          const num = Number(digits);
                          if (!Number.isNaN(num) && num >= 0 && num <= 23) {
                            setError(null);
                            setHour(num);
                          }
                        }}
                        className="inline-input w-8 rounded-[5px] bg-transparent text-center text-[17px] font-bold text-[var(--text-primary)] tabular-nums focus:bg-[var(--accent-soft)] focus:text-[var(--accent-primary)]"
                      />
                      <button
                        type="button"
                        aria-label="增加一小时"
                        onClick={() => stepHour(1)}
                        className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>

                    <span className="text-[16px] font-bold text-[var(--text-muted)]">:</span>

                    <div
                      onWheel={handleMinuteWheel}
                      title="滚轮或 +/- 调整分钟"
                      className="flex items-center gap-0.5"
                    >
                      <button
                        type="button"
                        aria-label="减少五分钟"
                        onClick={() => stepMinute(-5)}
                        className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="分钟"
                        value={pad2(minute)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, "").slice(-2);
                          const num = Number(digits);
                          if (!Number.isNaN(num) && num >= 0 && num <= 59) {
                            setError(null);
                            setMinute(num);
                          }
                        }}
                        className="inline-input w-8 rounded-[5px] bg-transparent text-center text-[17px] font-bold text-[var(--text-primary)] tabular-nums focus:bg-[var(--accent-soft)] focus:text-[var(--accent-primary)]"
                      />
                      <button
                        type="button"
                        aria-label="增加五分钟"
                        onClick={() => stepMinute(5)}
                        className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Quick Minute Chips */}
                  <div className="mt-1.5 grid grid-cols-4 gap-1">
                    {[0, 15, 30, 45].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setError(null);
                          setMinute(m);
                        }}
                        className={`rounded-[6px] py-0.5 text-[11.5px] font-medium tabular-nums transition ${
                          minute === m
                            ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                        }`}
                      >
                        :{pad2(m)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                /* One-click Quick Reminders when Toggle is OFF */
                <div className="mt-1.5 grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => applyQuickReminder(5)}
                    className="rounded-[7px] bg-[var(--bg-surface)] py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
                  >
                    5分钟后
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => applyQuickReminder(30)}
                    className="rounded-[7px] bg-[var(--bg-surface)] py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
                  >
                    30分钟后
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => applyQuickReminder(60)}
                    className="rounded-[7px] bg-[var(--bg-surface)] py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
                  >
                    1小时后
                  </button>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="mt-2 flex items-center gap-1.5 rounded-[7px] bg-[var(--danger-bg)] px-2 py-1 text-[11.5px] text-[var(--danger-text)]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Footer */}
          <div className="mt-2.5 flex items-center justify-between gap-2">
            {dueDate || remindAt ? (
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  await onSave({ dueDate: null, remindAt: null });
                  onClose();
                }}
                className="flex items-center gap-1 rounded-[7px] px-2 py-1 text-[12px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清除
              </button>
            ) : (
              <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                {selectedDate
                  ? `${selectedDate.slice(5)}${reminderEnabled ? ` ${pad2(hour)}:${pad2(minute)}` : ""}`
                  : "未设时间"}
              </span>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void validateAndCommit(selectedDate, reminderEnabled, hour, minute)
              }
              className="rounded-[8px] bg-[var(--accent-primary)] px-3.5 py-1 text-[12.5px] font-medium text-[var(--accent-on-primary)] transition hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {saving ? "保存中..." : "确定"}
            </button>
          </div>
        </div>
      )}
    </FloatingPopover>
  );
}
