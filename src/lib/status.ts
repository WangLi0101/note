import type { TaskStatus } from "../types/note";

export interface TaskStatusMeta {
  key: TaskStatus;
  label: string;
  colorClass: string;
  pillClass: string;
  dotColor: string;
}

export const TASK_STATUS_MAP: Record<TaskStatus, TaskStatusMeta> = {
  todo: {
    key: "todo",
    label: "未完成",
    colorClass: "text-[var(--text-secondary)]",
    pillClass:
      "bg-[var(--bg-input)] text-[var(--text-secondary)] border border-[var(--border-subtle)]",
    dotColor: "#9CA3AF",
  },
  in_progress: {
    key: "in_progress",
    label: "进行中",
    colorClass: "text-[#0D9488] dark:text-[#2DD4BF]",
    pillClass:
      "bg-[#CCFBF1]/85 text-[#0F766E] border border-[#99F6E4] dark:bg-[#2DD4BF]/16 dark:text-[#5EEAD4] dark:border-[#2DD4BF]/30",
    dotColor: "#0D9488",
  },
  completed: {
    key: "completed",
    label: "已完成",
    colorClass: "text-[var(--success-text)]",
    pillClass:
      "bg-[var(--success-bg)] text-[var(--success-text)] border border-[var(--success-text)]/20",
    dotColor: "#10B981",
  },
};

export const TASK_STATUS_OPTIONS: TaskStatusMeta[] = [
  TASK_STATUS_MAP.todo,
  TASK_STATUS_MAP.in_progress,
  TASK_STATUS_MAP.completed,
];

export function resolveTaskStatus(
  status?: TaskStatus | null,
  completedAt?: number | null,
): TaskStatus {
  if (status === "todo" || status === "in_progress" || status === "completed") {
    return status;
  }
  return completedAt != null ? "completed" : "todo";
}

export function getStatusMeta(status?: TaskStatus | null): TaskStatusMeta {
  if (!status) return TASK_STATUS_MAP.todo;
  return TASK_STATUS_MAP[status] ?? TASK_STATUS_MAP.todo;
}
