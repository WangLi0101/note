import { Check, Flag } from "lucide-react";
import { TASK_PRIORITY_OPTIONS } from "../lib/priority";
import type { TaskPriority } from "../types/note";
import { FloatingPopover } from "./FloatingPopover";

interface PriorityPopoverProps {
  value: TaskPriority;
  onSelect: (priority: TaskPriority) => Promise<void> | void;
  onClose: () => void;
  align?: "left" | "right";
}

export function PriorityPopover({
  value,
  onSelect,
  onClose,
  align = "right",
}: PriorityPopoverProps) {
  return (
    <FloatingPopover
      role="menu"
      ariaLabel="选择优先级"
      width={156}
      align={align}
      onClose={onClose}
    >
      <div className="p-1.5 text-[var(--text-primary)]">
        <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
          优先级
        </div>
        {TASK_PRIORITY_OPTIONS.map((opt) => {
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
                <Flag
                  className={`h-3.5 w-3.5 shrink-0 ${opt.colorClass} ${
                    opt.key !== "none" ? "fill-current" : ""
                  }`}
                />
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
