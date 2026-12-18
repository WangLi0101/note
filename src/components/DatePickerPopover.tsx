import { CalendarDays, Sun, Sunrise, X } from "lucide-react";
import { formatLocalDateYMD, getLocalToday, getLocalTomorrow } from "../lib/date";
import { FloatingPopover } from "./FloatingPopover";
import { MiniCalendar } from "./MiniCalendar";

interface DatePickerPopoverProps {
  value: string | null;
  onSelect: (dueDate: string | null) => void;
  onClose: () => void;
  align?: "left" | "right";
}

function getNextMondayYMD(): string {
  const d = new Date();
  const day = d.getDay(); // 0=Sun, 1=Mon
  const diff = day === 0 ? 1 : 8 - day;
  d.setDate(d.getDate() + diff);
  return formatLocalDateYMD(d);
}

export function DatePickerPopover({
  value,
  onSelect,
  onClose,
}: DatePickerPopoverProps) {
  const today = getLocalToday();
  const tomorrow = getLocalTomorrow();
  const nextMonday = getNextMondayYMD();

  const pick = (ymd: string | null) => {
    onSelect(ymd);
    onClose();
  };

  return (
    <FloatingPopover onClose={onClose} ariaLabel="选择截止日期" width={256}>
      <div className="p-3">
        {/* Quick Date Pills */}
        <div className="mb-2.5 grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => pick(today)}
            className={`flex flex-col items-center gap-0.5 rounded-[9px] border py-1.5 text-[12px] font-medium transition ${
              value === today
                ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
            <span>今天</span>
          </button>

          <button
            type="button"
            onClick={() => pick(tomorrow)}
            className={`flex flex-col items-center gap-0.5 rounded-[9px] border py-1.5 text-[12px] font-medium transition ${
              value === tomorrow
                ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            }`}
          >
            <Sunrise className="h-3.5 w-3.5" />
            <span>明天</span>
          </button>

          <button
            type="button"
            onClick={() => pick(nextMonday)}
            className={`flex flex-col items-center gap-0.5 rounded-[9px] border py-1.5 text-[12px] font-medium transition ${
              value === nextMonday
                ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            <span>下周一</span>
          </button>
        </div>

        {/* Custom Inline Calendar */}
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-input)]/60 p-2">
          <MiniCalendar value={value} onSelect={(ymd) => pick(ymd)} />
        </div>

        {value && (
          <button
            type="button"
            onClick={() => pick(null)}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-[8px] py-1.5 text-[12.5px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
          >
            <X className="h-3.5 w-3.5" />
            清除截止日期
          </button>
        )}
      </div>
    </FloatingPopover>
  );
}
