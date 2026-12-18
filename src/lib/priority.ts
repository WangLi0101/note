import type { TaskPriority } from "../types/note";

export interface TaskPriorityMeta {
  key: TaskPriority;
  label: string;
  shortLabel: string;
  rank: number;
  /** Icon / text accent color */
  colorClass: string;
  /** Soft pill background + text */
  pillClass: string;
  /** Subtle colored ring for incomplete checkbox */
  checkboxClass: string;
  /** Dot color for compact indicators */
  dotColor: string;
}

export const TASK_PRIORITY_MAP: Record<TaskPriority, TaskPriorityMeta> = {
  high: {
    key: "high",
    label: "高优先级",
    shortLabel: "高",
    rank: 3,
    colorClass: "text-[#DC2626] dark:text-[#F87171]",
    pillClass:
      "bg-[#FEE2E2] text-[#DC2626] border border-[#FECACA] dark:bg-[#F87171]/18 dark:text-[#FCA5A5] dark:border-[#F87171]/30",
    checkboxClass:
      "border-[#EF4444] bg-[#FEF2F2]/90 hover:border-[#DC2626] dark:border-[#F87171] dark:bg-[#F87171]/15",
    dotColor: "#EF4444",
  },
  medium: {
    key: "medium",
    label: "中优先级",
    shortLabel: "中",
    rank: 2,
    colorClass: "text-[#D97706] dark:text-[#FBBF24]",
    pillClass:
      "bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] dark:bg-[#FBBF24]/18 dark:text-[#FCD34D] dark:border-[#FBBF24]/30",
    checkboxClass:
      "border-[#F59E0B] bg-[#FFFBEB]/90 hover:border-[#D97706] dark:border-[#FBBF24] dark:bg-[#FBBF24]/15",
    dotColor: "#F59E0B",
  },
  low: {
    key: "low",
    label: "低优先级",
    shortLabel: "低",
    rank: 1,
    colorClass: "text-[#2563EB] dark:text-[#60A5FA]",
    pillClass:
      "bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE] dark:bg-[#60A5FA]/18 dark:text-[#93C5FD] dark:border-[#60A5FA]/30",
    checkboxClass:
      "border-[#3B82F6] bg-[#EFF6FF]/90 hover:border-[#2563EB] dark:border-[#60A5FA] dark:bg-[#60A5FA]/15",
    dotColor: "#3B82F6",
  },
  none: {
    key: "none",
    label: "无优先级",
    shortLabel: "无",
    rank: 0,
    colorClass: "text-[var(--text-muted)]",
    pillClass:
      "bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border-subtle)]",
    checkboxClass: "",
    dotColor: "#9CA3AF",
  },
};

export const TASK_PRIORITY_OPTIONS: TaskPriorityMeta[] = [
  TASK_PRIORITY_MAP.high,
  TASK_PRIORITY_MAP.medium,
  TASK_PRIORITY_MAP.low,
  TASK_PRIORITY_MAP.none,
];

export function getPriorityMeta(priority?: TaskPriority | null): TaskPriorityMeta {
  if (!priority) return TASK_PRIORITY_MAP.none;
  return TASK_PRIORITY_MAP[priority] ?? TASK_PRIORITY_MAP.none;
}
