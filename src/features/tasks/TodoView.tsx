import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  ArrowUpRight,
  Bell,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  Circle,
  ClipboardList,
  FileText,
  Flag,
  MoreHorizontal,
  Pencil,
  PlayCircle,
  Plus,
  Sun,
} from "lucide-react";
import { DateAndReminderPopover } from "../../components/DateAndReminderPopover";
import { EmptyStateIcon } from "../../components/EmptyStateIcon";
import { FloatingPopover } from "../../components/FloatingPopover";
import { PriorityPopover } from "../../components/PriorityPopover";
import { StatusPopover } from "../../components/StatusPopover";
import { formatDueDateLabel, formatReminderShort } from "../../lib/date";
import { getPriorityMeta, TASK_PRIORITY_OPTIONS } from "../../lib/priority";
import { getStatusMeta, resolveTaskStatus, TASK_STATUS_OPTIONS } from "../../lib/status";
import { NOTE_COLOR_MAP } from "../../lib/theme";
import type {
  TaskFilter,
  TaskListResult,
  TaskPriority,
  TaskStatus,
  TaskWithNote,
} from "../../types/note";

interface TodoViewProps {
  data: TaskListResult | null;
  filter: TaskFilter;
  keyword: string;
  loading: boolean;
  onFilterChange: (filter: TaskFilter) => void;
  onOpenAddTask: () => void;
  onOpenEditTask: (item: TaskWithNote) => void;
  onToggleTask: (item: TaskWithNote) => Promise<void>;
  onUpdateSchedule: (
    item: TaskWithNote,
    schedule: { dueDate: string | null; remindAt: number | null },
  ) => Promise<void>;
  onUpdatePriority: (item: TaskWithNote, priority: TaskPriority) => Promise<void>;
  onUpdateStatus: (item: TaskWithNote, status: TaskStatus) => Promise<void>;
  onLocateTask: (noteId: string, taskId: string) => void;
  onCreateChecklist: () => void;
  onClearSearch: () => void;
  onSwitchToAllNotes: () => void;
}

export function TodoView({
  data,
  filter,
  keyword,
  loading,
  onFilterChange,
  onOpenAddTask,
  onOpenEditTask,
  onToggleTask,
  onUpdateSchedule,
  onUpdatePriority,
  onUpdateStatus,
  onLocateTask,
  onCreateChecklist,
  onClearSearch,
  onSwitchToAllNotes,
}: TodoViewProps) {
  const [busyTaskIds, setBusyTaskIds] = useState<Set<string>>(new Set());
  const [openScheduleTaskId, setOpenScheduleTaskId] = useState<string | null>(null);
  const [openPriorityTaskId, setOpenPriorityTaskId] = useState<string | null>(null);
  const [openStatusTaskId, setOpenStatusTaskId] = useState<string | null>(null);
  const [openMenuTaskId, setOpenMenuTaskId] = useState<string | null>(null);
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | "all">("all");
  const [sortBy, setSortBy] = useState<"date" | "priority">("date");

  const counts = data?.counts ?? {
    todayTotal: 0,
    todayOverdue: 0,
    todayDue: 0,
    inProgress: 0,
    incomplete: 0,
    overdue: 0,
    completed: 0,
  };
  const today = data?.todayDate ?? "";
  const rawItems = data?.items ?? [];

  const filteredItems =
    priorityFilter === "all"
      ? rawItems
      : rawItems.filter((i) => (i.task.priority ?? "none") === priorityFilter);

  const items =
    sortBy === "priority" && filter !== "completed"
      ? [...filteredItems].sort((a, b) => {
          const rankDiff =
            getPriorityMeta(b.task.priority).rank - getPriorityMeta(a.task.priority).rank;
          if (rankDiff !== 0) return rankDiff;
          if (a.task.dueDate && b.task.dueDate) {
            const cmp = a.task.dueDate.localeCompare(b.task.dueDate);
            if (cmp !== 0) return cmp;
          } else if (a.task.dueDate) {
            return -1;
          } else if (b.task.dueDate) {
            return 1;
          }
          return a.task.createdAt - b.task.createdAt;
        })
      : filteredItems;

  const handleToggle = async (item: TaskWithNote) => {
    if (busyTaskIds.has(item.task.id)) return;
    setBusyTaskIds((prev) => new Set(prev).add(item.task.id));
    try {
      await onToggleTask(item);
    } finally {
      setBusyTaskIds((prev) => {
        const next = new Set(prev);
        next.delete(item.task.id);
        return next;
      });
    }
  };

  const filterCards: {
    key: TaskFilter;
    label: string;
    subtitle: string;
    icon: typeof Sun;
    iconBg: string;
    iconColor: string;
    highlightDanger?: boolean;
  }[] = [
    {
      key: "today",
      label: "今天",
      subtitle: `${counts.todayTotal} 项待处理`,
      icon: Sun,
      iconBg: "var(--accent-soft)",
      iconColor: "var(--accent-primary)",
    },
    {
      key: "in_progress",
      label: "进行中",
      subtitle: counts.inProgress > 0 ? `${counts.inProgress} 项推进中` : "暂无进行中",
      icon: PlayCircle,
      iconBg: "rgba(13, 148, 136, 0.13)",
      iconColor: "#0D9488",
    },
    {
      key: "incomplete",
      label: "未完成",
      subtitle:
        counts.inProgress > 0
          ? `共 ${counts.incomplete} 项 · ${counts.inProgress} 进行中`
          : `共 ${counts.incomplete} 项`,
      icon: ClipboardList,
      iconBg: "var(--info-bg)",
      iconColor: "var(--info-text)",
    },
    {
      key: "overdue",
      label: "已逾期",
      subtitle: counts.overdue > 0 ? `${counts.overdue} 项需关注` : "暂无逾期",
      icon: AlertTriangle,
      iconBg: "var(--danger-bg)",
      iconColor: "var(--danger-text)",
      highlightDanger: counts.overdue > 0,
    },
    {
      key: "completed",
      label: "已完成",
      subtitle: `共 ${counts.completed} 项`,
      icon: CheckCircle2,
      iconBg: "var(--success-bg)",
      iconColor: "var(--success-text)",
    },
  ];

  const renderTaskRow = (item: TaskWithNote) => {
    const { task } = item;
    const taskStatus = resolveTaskStatus(task.status, task.completedAt);
    const statusMeta = getStatusMeta(taskStatus);
    const isCompleted = taskStatus === "completed";
    const isInProgress = taskStatus === "in_progress";
    const isBusy = busyTaskIds.has(task.id);
    const colorDot = NOTE_COLOR_MAP[item.noteColor]?.dot ?? "#F5C842";
    const priorityMeta = getPriorityMeta(task.priority);
    const hasPriority = task.priority && task.priority !== "none";
    const hasRemark = (task.remark ?? "").trim().length > 0;

    return (
      <div
        key={task.id}
        className="group flex min-h-[46px] items-start gap-3 border-b border-[var(--border-subtle)] px-4 py-2.5 last:border-b-0 hover:bg-[var(--bg-surface-hover)]/60"
      >
        {/* Checkbox */}
        <button
          type="button"
          role="checkbox"
          aria-checked={isCompleted}
          aria-label={isCompleted ? `取消完成：${task.title}` : `完成任务：${task.title}`}
          disabled={isBusy}
          onClick={() => handleToggle(item)}
          className={`mt-[2px] flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition ${
            isCompleted
              ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-primary)]"
              : isInProgress
                ? "border-[#0D9488] bg-[#F0FDFA]/90 hover:border-[#0F766E] dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/16"
                : hasPriority
                  ? priorityMeta.checkboxClass
                  : "border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]"
          } disabled:opacity-50`}
        >
          {isCompleted ? (
            <Check className="h-3 w-3" strokeWidth={3} />
          ) : isInProgress ? (
            <span className="h-2 w-2 rounded-full bg-[#0D9488] dark:bg-[#2DD4BF]" />
          ) : null}
        </button>

        {/* Task Title + Remark Preview */}
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onLocateTask(task.noteId, task.id)}
            className={`w-full text-left text-[15px] leading-[22px] break-words [overflow-wrap:anywhere] ${
              isCompleted
                ? "text-[var(--text-muted)] line-through"
                : "text-[var(--text-primary)]"
            }`}
          >
            {task.title}
          </button>

          {hasRemark && (
            <button
              type="button"
              aria-label={`编辑详情：${task.title}`}
              title="点击在独立窗口中编辑详情"
              onClick={() => onOpenEditTask(item)}
              className="mt-1 flex max-w-full items-start gap-1.5 rounded-[6px] px-1.5 py-0.5 -ml-1.5 text-left text-[12.5px] leading-[18px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
            >
              <FileText className="mt-[2.5px] h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {task.remark}
              </span>
            </button>
          )}
        </div>

        {/* Right Capsules + Permanent More Menu */}
        <div className="flex shrink-0 items-center gap-1.5 pt-[1px]">
          {/* Status Pill (shown only when In Progress or Completed; switchable anytime via More menu) */}
          {(isInProgress || isCompleted) && (
            <div className="relative">
              <button
                type="button"
                aria-label={`切换状态：${task.title}`}
                title={`当前状态：${statusMeta.label}（点击切换）`}
                onClick={() => {
                  setOpenMenuTaskId(null);
                  setOpenScheduleTaskId(null);
                  setOpenPriorityTaskId(null);
                  setOpenStatusTaskId(openStatusTaskId === task.id ? null : task.id);
                }}
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium transition ${
                  isInProgress
                    ? statusMeta.pillClass
                    : "border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                {isInProgress ? (
                  <PlayCircle className="h-3 w-3 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-[var(--success-text)]" />
                )}
                <span>{statusMeta.label}</span>
              </button>
              {openStatusTaskId === task.id && (
                <StatusPopover
                  value={taskStatus}
                  onSelect={async (nextStatus) => {
                    await onUpdateStatus(item, nextStatus);
                  }}
                  onClose={() => setOpenStatusTaskId(null)}
                />
              )}
            </div>
          )}

          {/* Priority Pill (shown when set; settable anytime via More menu) */}
          {hasPriority && (
            <div className="relative">
              <button
                type="button"
                aria-label={`设置优先级：${task.title}`}
                title={`${priorityMeta.label}（点击修改）`}
                onClick={() => {
                  setOpenMenuTaskId(null);
                  setOpenScheduleTaskId(null);
                  setOpenStatusTaskId(null);
                  setOpenPriorityTaskId(openPriorityTaskId === task.id ? null : task.id);
                }}
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium transition ${priorityMeta.pillClass}`}
              >
                <Flag className="h-3 w-3 shrink-0 fill-current" />
                <span>{priorityMeta.shortLabel}</span>
              </button>
              {openPriorityTaskId === task.id && (
                <PriorityPopover
                  value={task.priority ?? "none"}
                  onSelect={async (priority) => {
                    await onUpdatePriority(item, priority);
                  }}
                  onClose={() => setOpenPriorityTaskId(null)}
                />
              )}
            </div>
          )}

          {/* Unified Date & Reminder Pill (shown when set; settable anytime via More menu) */}
          {(() => {
            const hasReminder = !isCompleted && task.remindAt !== null;
            const isPendingReminder = hasReminder && task.notifiedAt === null;
            const isNotifiedReminder = hasReminder && task.notifiedAt !== null;
            const dueLabel = task.dueDate ? formatDueDateLabel(task.dueDate, today) : "";
            const remindLabel = task.remindAt ? formatReminderShort(task.remindAt) : "";

            let pillText = "";
            if (isPendingReminder) {
              pillText = remindLabel;
            } else if (dueLabel) {
              pillText = isNotifiedReminder ? `${dueLabel} · 已提醒` : dueLabel;
            } else if (isNotifiedReminder) {
              pillText = "已提醒";
            }

            if (!pillText) return null;

            return (
              <div className="relative">
                <button
                  type="button"
                  aria-label={`设置日期与提醒：${task.title}`}
                  onClick={() => {
                    setOpenMenuTaskId(null);
                    setOpenPriorityTaskId(null);
                    setOpenStatusTaskId(null);
                    setOpenScheduleTaskId(openScheduleTaskId === task.id ? null : task.id);
                  }}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] tabular-nums transition ${
                    isPendingReminder
                      ? "bg-[#EA580C] font-semibold text-white shadow-xs hover:bg-[#C2410C] dark:bg-[#F59E0B] dark:text-[#18191F] dark:hover:bg-[#FBBF24]"
                      : item.isOverdue
                        ? "bg-[var(--danger-bg)] font-medium text-[var(--danger-text)]"
                        : "bg-[var(--bg-input)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                  }`}
                >
                  {isPendingReminder ? (
                    <BellRing className="h-3 w-3 shrink-0 fill-current" />
                  ) : isNotifiedReminder ? (
                    <Bell className="h-3 w-3 shrink-0" />
                  ) : (
                    <CalendarClock className="h-3 w-3 shrink-0" />
                  )}
                  <span>{pillText}</span>
                </button>

                {openScheduleTaskId === task.id && (
                  <DateAndReminderPopover
                    dueDate={task.dueDate}
                    remindAt={task.remindAt}
                    allowReminder={!isCompleted}
                    onSave={async (schedule) => {
                      await onUpdateSchedule(item, schedule);
                    }}
                    onClose={() => setOpenScheduleTaskId(null)}
                  />
                )}
              </div>
            );
          })()}

          {/* Source Checklist Pill */}
          <button
            type="button"
            onClick={() => onLocateTask(task.noteId, task.id)}
            title={`定位到清单：${item.noteTitle}`}
            className="flex max-w-[140px] items-center gap-1.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: colorDot }}
            />
            <span className="truncate">{item.noteTitle}</span>
          </button>

          {/* Permanent More Actions Dropdown */}
          <div className="relative shrink-0">
            <button
              type="button"
              aria-label={`更多任务操作：${task.title}`}
              title="更多操作"
              onClick={() => {
                setOpenScheduleTaskId(null);
                setOpenPriorityTaskId(null);
                setOpenStatusTaskId(null);
                setOpenMenuTaskId(openMenuTaskId === task.id ? null : task.id);
              }}
              className={`flex h-6 w-6 items-center justify-center rounded-[7px] transition ${
                openMenuTaskId === task.id
                  ? "bg-[var(--bg-surface-hover)] text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {openMenuTaskId === task.id && (
              <FloatingPopover
                role="menu"
                ariaLabel={`更多任务操作：${task.title}`}
                align="right"
                width={204}
                onClose={() => setOpenMenuTaskId(null)}
              >
                <div className="p-1 text-[var(--text-primary)]">
                  {/* Quick 3-State Status Row */}
                  <div className="px-1.5 pt-1 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    状态
                  </div>
                  <div className="mb-1.5 grid grid-cols-3 gap-1 px-1">
                    {TASK_STATUS_OPTIONS.map((opt) => {
                      const active = taskStatus === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => {
                            setOpenMenuTaskId(null);
                            void onUpdateStatus(item, opt.key);
                          }}
                          className={`flex items-center justify-center gap-1 rounded-[7px] py-1 text-[11px] font-medium transition ${
                            active
                              ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/40"
                              : "hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                          }`}
                        >
                          {opt.key === "in_progress" ? (
                            <PlayCircle className={`h-3 w-3 ${opt.colorClass}`} />
                          ) : opt.key === "completed" ? (
                            <CheckCircle2 className={`h-3 w-3 ${opt.colorClass}`} />
                          ) : (
                            <Circle className={`h-3 w-3 ${opt.colorClass}`} />
                          )}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Quick 4-level Priority Row */}
                  <div className="px-1.5 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    优先级
                  </div>
                  <div className="mb-1.5 grid grid-cols-4 gap-1 px-1">
                    {TASK_PRIORITY_OPTIONS.map((opt) => {
                      const active = (task.priority ?? "none") === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          title={opt.label}
                          onClick={() => {
                            setOpenMenuTaskId(null);
                            void onUpdatePriority(item, opt.key);
                          }}
                          className={`flex flex-col items-center justify-center gap-0.5 rounded-[7px] py-1 text-[11px] font-medium transition ${
                            active
                              ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/40"
                              : "hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                          }`}
                        >
                          <Flag
                            className={`h-3 w-3 ${opt.colorClass} ${
                              opt.key !== "none" ? "fill-current" : ""
                            }`}
                          />
                          <span>{opt.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="my-1 border-t border-[var(--border-subtle)]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuTaskId(null);
                      onOpenEditTask(item);
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    编辑详情
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuTaskId(null);
                      setOpenScheduleTaskId(task.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    日期与提醒
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuTaskId(null);
                      onLocateTask(task.noteId, task.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    定位到所属清单
                  </button>
                </div>
              </FloatingPopover>
            )}

            {!task.dueDate &&
              (isCompleted || task.remindAt === null) &&
              openScheduleTaskId === task.id && (
                <DateAndReminderPopover
                  dueDate={task.dueDate}
                  remindAt={task.remindAt}
                  allowReminder={!isCompleted}
                  onSave={async (schedule) => {
                    await onUpdateSchedule(item, schedule);
                  }}
                  onClose={() => setOpenScheduleTaskId(null)}
                />
              )}
          </div>
        </div>
      </div>
    );
  };

  const overdueItems = items.filter((i) => i.isOverdue);
  const todayDueItems = items.filter((i) => !i.isOverdue);

  const emptyStateConfig: Record<
    TaskFilter,
    {
      title: string;
      description: string;
      secondaryAction?: { label: string; target: TaskFilter };
    }
  > = {
    today: {
      title: "今天没有到期任务",
      description: "你可以查看全部未完成事项，或直接新建一份今日清单便签",
      secondaryAction: { label: "查看全部未完成", target: "incomplete" },
    },
    in_progress: {
      title: "暂无进行中的任务",
      description: "点击任务的状态按钮将其标记为进行中，专注推进当前事项",
      secondaryAction:
        counts.incomplete > 0
          ? { label: `查看全部未完成 (${counts.incomplete})`, target: "incomplete" }
          : undefined,
    },
    incomplete: {
      title: "暂无未完成任务",
      description: "所有待办都已处理完毕，随时可以新建清单记录下一段计划",
      secondaryAction:
        counts.completed > 0
          ? { label: `查看已完成 (${counts.completed})`, target: "completed" }
          : undefined,
    },
    overdue: {
      title: "没有已逾期任务",
      description: "节奏保持得很好，目前所有任务都在计划内稳步推进",
      secondaryAction:
        counts.incomplete > 0
          ? { label: `查看全部未完成 (${counts.incomplete})`, target: "incomplete" }
          : undefined,
    },
    completed: {
      title: "还没有已完成任务",
      description: "完成待办事项后，你的每一次推进都会汇总记录在这里",
      secondaryAction:
        counts.incomplete > 0
          ? { label: `去处理未完成 (${counts.incomplete})`, target: "incomplete" }
          : undefined,
    },
  };
  const currentEmpty = emptyStateConfig[filter];

  return (
    <div className="flex flex-col gap-5">
      {/* Page Header */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold leading-[30px] text-[var(--text-primary)]">
            待办日程
          </h1>
          <p className="mt-0.5 text-[13px] leading-[19px] text-[var(--text-secondary)]">
            跨清单汇总任务，按到期时间推进每日行动
          </p>
        </div>
        <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)] tabular-nums">
          {counts.inProgress > 0 && (
            <span className="rounded-full bg-[#CCFBF1]/85 px-2.5 py-0.5 font-medium text-[#0F766E] dark:bg-[#2DD4BF]/18 dark:text-[#5EEAD4]">
              进行中 {counts.inProgress}
            </span>
          )}
          {counts.todayOverdue > 0 && (
            <span className="rounded-full bg-[var(--danger-bg)] px-2.5 py-0.5 font-medium text-[var(--danger-text)]">
              已逾期 {counts.todayOverdue}
            </span>
          )}
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-medium text-[var(--accent-primary)]">
            今日到期 {counts.todayDue}
          </span>
          <button
            type="button"
            onClick={onOpenAddTask}
            className="ml-1 flex items-center gap-1.5 rounded-[9px] bg-[var(--accent-primary)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--accent-on-primary)] transition hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.3} />
            <span>添加待办</span>
          </button>
        </div>
      </div>

      {/* Horizontal Filter / Stat Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {filterCards.map((card) => {
          const Icon = card.icon;
          const active = filter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => onFilterChange(card.key)}
              className={`flex items-center gap-3 rounded-[12px] border p-3.5 text-left transition ${
                active
                  ? "border-[var(--accent-primary)] bg-[var(--bg-surface)] shadow-[var(--shadow-card-hover)] ring-1 ring-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)]"
              }`}
            >
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
                style={{ backgroundColor: card.iconBg, color: card.iconColor }}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                  {card.label}
                </div>
                <div
                  className={`mt-0.5 text-[12px] tabular-nums ${
                    card.highlightDanger
                      ? "font-medium text-[var(--danger-text)]"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  {card.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Priority Filter & Sort Bar */}
      {(rawItems.length > 0 || priorityFilter !== "all") && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="按优先级筛选"
            className="flex flex-wrap items-center gap-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-[12px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={priorityFilter === "all"}
              onClick={() => setPriorityFilter("all")}
              className={`rounded-[7px] px-2.5 py-1 font-medium transition ${
                priorityFilter === "all"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              全部优先级
            </button>
            {TASK_PRIORITY_OPTIONS.map((opt) => {
              const count = rawItems.filter(
                (i) => (i.task.priority ?? "none") === opt.key,
              ).length;
              const active = priorityFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPriorityFilter(opt.key)}
                  className={`flex items-center gap-1 rounded-[7px] px-2.5 py-1 font-medium tabular-nums transition ${
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Flag
                    className={`h-3 w-3 shrink-0 ${opt.colorClass} ${
                      opt.key !== "none" ? "fill-current" : ""
                    }`}
                  />
                  <span>{opt.shortLabel}</span>
                  {count > 0 && <span className="text-[11px] opacity-75">{count}</span>}
                </button>
              );
            })}
          </div>

          {filter !== "completed" && (
            <button
              type="button"
              onClick={() => setSortBy((s) => (s === "date" ? "priority" : "date"))}
              className="flex items-center gap-1.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              <span>{sortBy === "priority" ? "按优先级排序" : "按到期日期排序"}</span>
            </button>
          )}
        </div>
      )}

      {/* Task Lists */}
      {loading && !data ? (
        <div className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-[13px] text-[var(--text-muted)]">
          正在加载待办任务...
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-14 text-center">
          {priorityFilter !== "all" && rawItems.length > 0 ? (
            <>
              <EmptyStateIcon variant="search" />
              <div className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
                该优先级下暂无任务
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                当前列表中没有“{getPriorityMeta(priorityFilter).label}”的待办项
              </p>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => setPriorityFilter("all")}
                  className="rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                >
                  显示全部优先级
                </button>
              </div>
            </>
          ) : keyword.trim() ? (
            <>
              <EmptyStateIcon variant="search" />
              <div className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
                未找到匹配的任务
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                当前筛选下没有包含“{keyword.trim()}”的任务或清单
              </p>
              <div className="mt-4 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                >
                  清空搜索
                </button>
                <button
                  type="button"
                  onClick={onSwitchToAllNotes}
                  className="rounded-[10px] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
                >
                  在便签墙中查看
                </button>
              </div>
            </>
          ) : (
            <>
              <EmptyStateIcon variant={filter} />
              <div className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
                {currentEmpty.title}
              </div>
              <p className="mt-1 max-w-[340px] text-[13px] leading-[19px] text-[var(--text-secondary)]">
                {currentEmpty.description}
              </p>
              <div className="mt-4 flex items-center gap-2.5">
                {currentEmpty.secondaryAction && (
                  <button
                    type="button"
                    onClick={() => onFilterChange(currentEmpty.secondaryAction!.target)}
                    className="rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                  >
                    {currentEmpty.secondaryAction.label}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onCreateChecklist()}
                  className="flex items-center gap-1.5 rounded-[10px] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
                >
                  <Plus className="h-4 w-4" />
                  新建清单
                </button>
              </div>
            </>
          )}
        </div>
      ) : filter === "today" ? (
        <div className="flex flex-col gap-4">
          {overdueItems.length > 0 && (
            <section className="overflow-visible rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <header className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--danger-text)]" />
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    已逾期
                  </h2>
                  <span className="rounded-full bg-[var(--danger-bg)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--danger-text)] tabular-nums">
                    {overdueItems.length}
                  </span>
                </div>
              </header>
              <div>{overdueItems.map(renderTaskRow)}</div>
            </section>
          )}

          {todayDueItems.length > 0 && (
            <section className="overflow-visible rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <header className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent-primary)]" />
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    今天到期
                  </h2>
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--accent-primary)] tabular-nums">
                    {todayDueItems.length}
                  </span>
                </div>
              </header>
              <div>{todayDueItems.map(renderTaskRow)}</div>
            </section>
          )}
        </div>
      ) : (
        <section className="overflow-visible rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <header className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
            <div className="flex items-center gap-2">
              {filter === "in_progress" && (
                <span className="h-2.5 w-2.5 rounded-full bg-[#0D9488] dark:bg-[#2DD4BF]" />
              )}
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                {filter === "in_progress"
                  ? "进行中任务"
                  : filter === "incomplete"
                    ? "全部未完成"
                    : filter === "overdue"
                      ? "已逾期任务"
                      : "已完成任务"}
              </h2>
              <span className="rounded-full bg-[var(--bg-input)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                {items.length}
              </span>
            </div>
          </header>
          <div>{items.map(renderTaskRow)}</div>
        </section>
      )}
    </div>
  );
}
