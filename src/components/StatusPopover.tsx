import { Check, CheckCircle2, Circle, PlayCircle } from "lucide-react";
import { TASK_STATUS_OPTIONS } from "../lib/status";
import type { TaskStatus } from "../types/note";
import { FloatingPopover } from "./FloatingPopover";

interface StatusPopoverProps {
  value: TaskStatus;
  onSelect: (status: TaskStatus) => Promise<void> | void;
  onClose: () => void;
  align?: "left" | "right";
}

function StatusIcon({ status, className }: { status: TaskStatus; className?: string }) {
  switch (status) {
    case "in_progress":
      return <PlayCircle className={className} />;
    case "completed":
      return <CheckCircle2 className={className} />;
    default:
      return <Circle className={className} />;
  }
}

export function StatusPopover({
  value,
  onSelect,
  onClose,
  align = "right",
}: StatusPopoverProps) {
  return (
    <FloatingPopover
      role="menu"
      ariaLabel="选择任务状态"
      width={152}
      align={align}
      onClose={onClose}
    >
      <div className="p-1.5 text-[var(--text-primary)]">
        <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
          任务状态
        </div>
        {TASK_STATUS_OPTIONS.map((opt) => {
          const active = value === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              onClick={() => {
                onClose();
                void onSelect(opt.key);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] transition ${
                active
                  ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]"
                  : "hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              <span className="flex items-center gap-2">
                <StatusIcon status={opt.key} className={`h-3.5 w-3.5 shrink-0 ${opt.colorClass}`} />
                <span>{opt.label}</span>
              </span>
              {active && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>
          );
        })}
      </div>
    </FloatingPopover>
  );
}
