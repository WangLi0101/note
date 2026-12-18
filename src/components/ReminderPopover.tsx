import { useEffect, useState, type WheelEvent } from "react";
import {
  AlertCircle,
  Bell,
  BellOff,
  Calendar,
  ChevronDown,
  ChevronUp,
  X,
} from "lucide-react";
import { formatLocalDateYMD, getLocalToday, getLocalTomorrow } from "../lib/date";
import { ipc, isTauriRuntime, parseIpcError } from "../lib/ipc/client";
import { FloatingPopover } from "./FloatingPopover";
import { MiniCalendar } from "./MiniCalendar";

interface ReminderPopoverProps {
  value: number | null;
  onSave: (remindAtUtcMs: number | null) => Promise<void> | void;
  onClose: () => void;
  align?: "left" | "right";
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getInitialParts(value: number | null): { ymd: string; hour: number; minute: number } {
  const d = value ? new Date(value) : new Date(Date.now() + 30 * 60 * 1000);
  // Round default up to next 5-minute mark for a cleaner starting time when creating new reminder
  if (!value) {
    const rem = d.getMinutes() % 5;
    if (rem !== 0) {
      d.setMinutes(d.getMinutes() + (5 - rem), 0, 0);
    }
  }
  return {
    ymd: formatLocalDateYMD(d),
    hour: d.getHours(),
    minute: d.getMinutes(),
  };
}

function formatYmdFriendly(ymd: string): string {
  const today = getLocalToday();
  const tomorrow = getLocalTomorrow();
  if (ymd === today) return "今天";
  if (ymd === tomorrow) return "明天";
  const parts = ymd.split("-").map(Number);
  if (parts.length === 3) {
    return `${parts[1]}月${parts[2]}日`;
  }
  return ymd;
}

export function ReminderPopover({
  value,
  onSave,
  onClose,
}: ReminderPopoverProps) {
  const initial = getInitialParts(value);
  const [dateYmd, setDateYmd] = useState(initial.ymd);
  const [hour, setHour] = useState(initial.hour);
  const [minute, setMinute] = useState(initial.minute);
  const [showCalendar, setShowCalendar] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const today = getLocalToday();
  const tomorrow = getLocalTomorrow();

  useEffect(() => {
    if (!isTauriRuntime()) return;
    ipc
      .requestNotificationPermission()
      .then((perm) => {
        if (!perm.granted) {
          setNotice("系统通知未授权，到点时将改用应用内提醒，不影响保存。");
        }
      })
      .catch(() => {
        setNotice("系统通知不可用，到点时将改用应用内提醒，不影响保存。");
      });
  }, []);

  const commitDateTime = async (targetYmd: string, targetHour: number, targetMinute: number) => {
    setError(null);
    const localStr = `${targetYmd}T${pad2(targetHour)}:${pad2(targetMinute)}`;
    setSaving(true);
    try {
      let utcMs: number;
      if (isTauriRuntime()) {
        const validated = await ipc.validateReminderTime(localStr);
        utcMs = validated.utcMs;
        if (validated.warning) {
          setNotice(validated.warning);
        }
      } else {
        const parsed = new Date(localStr).getTime();
        if (Number.isNaN(parsed) || parsed <= Date.now()) {
          setError("请选择未来的提醒时间");
          setSaving(false);
          return;
        }
        utcMs = parsed;
      }

      await onSave(utcMs);
      onClose();
    } catch (err) {
      setError(parseIpcError(err).message);
    } finally {
      setSaving(false);
    }
  };

  // Quick presets save in one click for effortless UX!
  const applyQuickOffset = (minutesFromNow: number) => {
    const d = new Date(Date.now() + minutesFromNow * 60 * 1000);
    const ymd = formatLocalDateYMD(d);
    const h = d.getHours();
    const m = d.getMinutes();
    setDateYmd(ymd);
    setHour(h);
    setMinute(m);
    void commitDateTime(ymd, h, m);
  };

  const applyFixedTime = (addDays: number, targetHour: number) => {
    const d = new Date();
    d.setDate(d.getDate() + addDays);
    d.setHours(targetHour, 0, 0, 0);
    if (d.getTime() <= Date.now()) {
      d.setDate(d.getDate() + 1);
    }
    const ymd = formatLocalDateYMD(d);
    setDateYmd(ymd);
    setHour(targetHour);
    setMinute(0);
    void commitDateTime(ymd, targetHour, 0);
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

  return (
    <FloatingPopover onClose={onClose} ariaLabel="设置单次提醒" width={276}>
      <div className="p-3.5">
        {/* Header */}
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Bell className="h-4 w-4 text-[var(--warning-text)]" />
            <span>单次提醒</span>
          </div>
          <button
            type="button"
            aria-label="关闭提醒设置"
            onClick={onClose}
            className="rounded-[6px] p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* One-click Quick Presets */}
        <div className="mb-3 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => applyQuickOffset(30)}
            className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
          >
            30 分钟后
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => applyQuickOffset(60)}
            className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
          >
            1 小时后
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => applyFixedTime(0, 18)}
            className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
          >
            今天 18:00
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => applyFixedTime(1, 9)}
            className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
          >
            明天 09:00
          </button>
        </div>

        {/* Custom Date & Time Card */}
        <div className="rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-input)]/70 p-2.5">
          {/* Date Toggle Bar */}
          <div className="mb-2 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setDateYmd(today);
                  setShowCalendar(false);
                }}
                className={`rounded-[7px] px-2 py-1 text-[12px] font-medium transition ${
                  dateYmd === today
                    ? "bg-[var(--accent-primary)] text-[var(--accent-on-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                }`}
              >
                今天
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setDateYmd(tomorrow);
                  setShowCalendar(false);
                }}
                className={`rounded-[7px] px-2 py-1 text-[12px] font-medium transition ${
                  dateYmd === tomorrow
                    ? "bg-[var(--accent-primary)] text-[var(--accent-on-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                }`}
              >
                明天
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowCalendar((v) => !v)}
              className={`flex items-center gap-1 rounded-[7px] border px-2 py-1 text-[12px] font-medium tabular-nums transition ${
                showCalendar || (dateYmd !== today && dateYmd !== tomorrow)
                  ? "border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Calendar className="h-3 w-3" />
              <span>{dateYmd.slice(5)}</span>
            </button>
          </div>

          {/* Expandable Inline Mini Calendar (Never overflows window!) */}
          {showCalendar && (
            <div className="mb-2.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
              <MiniCalendar
                value={dateYmd}
                minDate={today}
                onSelect={(ymd) => {
                  setError(null);
                  setDateYmd(ymd);
                  setShowCalendar(false);
                }}
              />
            </div>
          )}

          {/* Smooth Wheel / Stepper / Editable Time Selector */}
          <div className="flex items-center justify-center gap-2 rounded-[9px] bg-[var(--bg-surface)] px-3 py-2">
            {/* Hour Control */}
            <div
              onWheel={handleHourWheel}
              title="滚轮或上下按钮调整小时"
              className="flex flex-col items-center"
            >
              <button
                type="button"
                aria-label="增加一小时"
                onClick={() => stepHour(1)}
                className="flex h-5 w-11 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                <ChevronUp className="h-3.5 w-3.5" />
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
                className="inline-input w-11 rounded-[6px] bg-transparent py-0.5 text-center text-[20px] font-bold text-[var(--text-primary)] tabular-nums focus:bg-[var(--accent-soft)] focus:text-[var(--accent-primary)]"
              />
              <button
                type="button"
                aria-label="减少一小时"
                onClick={() => stepHour(-1)}
                className="flex h-5 w-11 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>

            <span className="pb-0.5 text-[20px] font-bold text-[var(--text-muted)]">:</span>

            {/* Minute Control */}
            <div
              onWheel={handleMinuteWheel}
              title="滚轮或上下按钮调整分钟"
              className="flex flex-col items-center"
            >
              <button
                type="button"
                aria-label="增加五分钟"
                onClick={() => stepMinute(5)}
                className="flex h-5 w-11 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                <ChevronUp className="h-3.5 w-3.5" />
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
                className="inline-input w-11 rounded-[6px] bg-transparent py-0.5 text-center text-[20px] font-bold text-[var(--text-primary)] tabular-nums focus:bg-[var(--accent-soft)] focus:text-[var(--accent-primary)]"
              />
              <button
                type="button"
                aria-label="减少五分钟"
                onClick={() => stepMinute(-5)}
                className="flex h-5 w-11 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Quick Minute Pills */}
          <div className="mt-2 grid grid-cols-4 gap-1">
            {[0, 15, 30, 45].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setError(null);
                  setMinute(m);
                }}
                className={`rounded-[6px] py-1 text-[11.5px] font-medium tabular-nums transition ${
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

        {error && (
          <div className="mt-2 flex items-start gap-1.5 rounded-[8px] bg-[var(--danger-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--danger-text)]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mt-2 rounded-[8px] bg-[var(--warning-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--warning-text)]">
            {notice}
          </div>
        )}

        {/* Footer */}
        <div className="mt-3 flex items-center justify-between gap-2">
          {value ? (
            <button
              type="button"
              onClick={async () => {
                await onSave(null);
                onClose();
              }}
              className="flex items-center gap-1 rounded-[8px] px-2 py-1 text-[12px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
            >
              <BellOff className="h-3.5 w-3.5" />
              取消提醒
            </button>
          ) : (
            <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
              {formatYmdFriendly(dateYmd)} {pad2(hour)}:{pad2(minute)}
            </span>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => void commitDateTime(dateYmd, hour, minute)}
            className="rounded-[9px] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--accent-on-primary)] transition hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {saving ? "保存中..." : "确定"}
          </button>
        </div>
      </div>
    </FloatingPopover>
  );
}
