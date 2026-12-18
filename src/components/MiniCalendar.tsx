import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatLocalDateYMD, getLocalToday } from "../lib/date";

interface MiniCalendarProps {
  value: string | null; // YYYY-MM-DD
  onSelect: (ymd: string) => void;
  minDate?: string; // YYYY-MM-DD
  compact?: boolean;
}

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function parseYmd(ymd: string | null): Date {
  if (ymd) {
    const parts = ymd.split("-").map(Number);
    if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
      return new Date(parts[0], parts[1] - 1, parts[2]);
    }
  }
  return new Date();
}

export function MiniCalendar({
  value,
  onSelect,
  minDate,
  compact = false,
}: MiniCalendarProps) {
  const initial = parseYmd(value);
  const [viewYear, setViewYear] = useState(initial.getFullYear());
  const [viewMonth, setViewMonth] = useState(initial.getMonth()); // 0-11

  const today = getLocalToday();

  const days = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    // Monday = 0, Sunday = 6
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

    const cells: { ymd: string; day: number; inMonth: boolean }[] = [];

    for (let i = startOffset - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const dt = new Date(viewYear, viewMonth - 1, d);
      cells.push({ ymd: formatLocalDateYMD(dt), day: d, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(viewYear, viewMonth, d);
      cells.push({ ymd: formatLocalDateYMD(dt), day: d, inMonth: true });
    }
    const totalCells = cells.length <= 35 ? 35 : 42;
    let nextDay = 1;
    while (cells.length < totalCells) {
      const dt = new Date(viewYear, viewMonth + 1, nextDay);
      cells.push({ ymd: formatLocalDateYMD(dt), day: nextDay, inMonth: false });
      nextDay += 1;
    }
    return cells;
  }, [viewYear, viewMonth]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    onSelect(today);
  };

  return (
    <div className="select-none">
      {/* Month Navigation Header */}
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">
          {viewYear}年{viewMonth + 1}月
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={goToday}
            className="rounded-[6px] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-soft)]"
          >
            今天
          </button>
          <button
            type="button"
            aria-label="上个月"
            onClick={goPrevMonth}
            className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="下个月"
            onClick={goNextMonth}
            className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Weekday Header */}
      <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-medium text-[var(--text-muted)]">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-0.5">
            {w}
          </span>
        ))}
      </div>

      {/* Days Grid */}
      <div className={`grid grid-cols-7 text-center ${compact ? "gap-y-0" : "gap-y-0.5"}`}>
        {days.map((cell) => {
          const isSelected = value === cell.ymd;
          const isToday = cell.ymd === today;
          const isDisabled = minDate !== undefined && cell.ymd < minDate;

          return (
            <button
              key={cell.ymd}
              type="button"
              disabled={isDisabled}
              onClick={() => onSelect(cell.ymd)}
              className={`relative mx-auto flex items-center justify-center rounded-[7px] text-[12px] tabular-nums transition ${
                compact ? "h-6 w-7" : "h-7 w-7"
              } ${
                isSelected
                  ? "bg-[var(--accent-primary)] font-semibold text-[var(--accent-on-primary)] shadow-2xs"
                  : isDisabled
                    ? "cursor-not-allowed text-[var(--text-muted)]/35"
                    : cell.inMonth
                      ? isToday
                        ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-on-primary)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                      : "text-[var(--text-muted)]/60 hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              {cell.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
