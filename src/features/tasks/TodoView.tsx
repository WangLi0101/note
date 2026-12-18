import { useState } from "react";
import {
  AlertTriangle,
  Bell,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  Plus,
  SearchX,
  Sun,
} from "lucide-react";
import { DateAndReminderPopover } from "../../components/DateAndReminderPopover";
import { formatDueDateLabel, formatReminderShort } from "../../lib/date";
import { NOTE_COLOR_MAP } from "../../lib/theme";
import type { TaskFilter, TaskListResult, TaskWithNote } from "../../types/note";

interface TodoViewProps {
  data: TaskListResult | null;
  filter: TaskFilter;
  keyword: string;
  loading: boolean;
  onFilterChange: (filter: TaskFilter) => void;
  onToggleTask: (item: TaskWithNote) => Promise<void>;
  onUpdateSchedule: (
    item: TaskWithNote,
    schedule: { dueDate: string | null; remindAt: number | null },
  ) => Promise<void>;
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
  onToggleTask,
  onUpdateSchedule,
  onLocateTask,
  onCreateChecklist,
  onClearSearch,
  onSwitchToAllNotes,
}: TodoViewProps) {
  const [busyTaskIds, setBusyTaskIds] = useState<Set<string>>(new Set());
  const [openScheduleTaskId, setOpenScheduleTaskId] = useState<string | null>(null);

  const counts = data?.counts ?? {
    todayTotal: 0,
    todayOverdue: 0,
    todayDue: 0,
    incomplete: 0,
    overdue: 0,
    completed: 0,
  };
  const today = data?.todayDate ?? "";
  const items = data?.items ?? [];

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
      key: "incomplete",
      label: "未完成",
      subtitle: `共 ${counts.incomplete} 项`,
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
    const isCompleted = task.completedAt !== null;
    const isBusy = busyTaskIds.has(task.id);
    const colorDot = NOTE_COLOR_MAP[item.noteColor]?.dot ?? "#F5C842";

    return (
      <div
        key={task.id}
        className="group flex min-h-[46px] items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-2 last:border-b-0 hover:bg-[var(--bg-surface-hover)]/60"
      >
        {/* Checkbox */}
        <button
          type="button"
          role="checkbox"
          aria-checked={isCompleted}
          aria-label={isCompleted ? `取消完成：${task.title}` : `完成任务：${task.title}`}
          disabled={isBusy}
          onClick={() => handleToggle(item)}
          className={`flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition ${
            isCompleted
              ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-primary)]"
              : "border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]"
          } disabled:opacity-50`}
        >
          {isCompleted && <Check className="h-3 w-3" strokeWidth={3} />}
        </button>

        {/* Task Title */}
        <button
          type="button"
          onClick={() => onLocateTask(task.noteId, task.id)}
          className={`min-w-0 flex-1 text-left text-[15px] leading-[22px] break-words [overflow-wrap:anywhere] ${
            isCompleted
              ? "text-[var(--text-muted)] line-through"
              : "text-[var(--text-primary)]"
          }`}
        >
          {task.title}
        </button>

        {/* Right Capsules */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Unified Date & Reminder Pill */}
          <div className="relative">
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

              return (
                <button
                  type="button"
                  aria-label={`设置日期与提醒：${task.title}`}
                  onClick={() =>
                    setOpenScheduleTaskId(openScheduleTaskId === task.id ? null : task.id)
                  }
                  className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] tabular-nums transition ${
                    isPendingReminder
                      ? "bg-[#EA580C] font-semibold text-white shadow-xs hover:bg-[#C2410C] dark:bg-[#F59E0B] dark:text-[#18191F] dark:hover:bg-[#FBBF24]"
                      : item.isOverdue
                        ? "bg-[var(--danger-bg)] font-medium text-[var(--danger-text)]"
                        : pillText
                          ? "bg-[var(--bg-input)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                          : "opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)]"
                  }`}
                >
                  {isPendingReminder ? (
                    <BellRing className="h-3 w-3 shrink-0 fill-current" />
                  ) : isNotifiedReminder ? (
                    <Bell className="h-3 w-3 shrink-0" />
                  ) : (
                    <CalendarClock className="h-3 w-3 shrink-0" />
                  )}
                  <span>{pillText || "日期/提醒"}</span>
                </button>
              );
            })()}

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
        </div>
      </div>
    );
  };

  const overdueItems = items.filter((i) => i.isOverdue);
  const todayDueItems = items.filter((i) => !i.isOverdue);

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
          {counts.todayOverdue > 0 && (
            <span className="rounded-full bg-[var(--danger-bg)] px-2.5 py-0.5 font-medium text-[var(--danger-text)]">
              已逾期 {counts.todayOverdue}
            </span>
          )}
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-medium text-[var(--accent-primary)]">
            今日到期 {counts.todayDue}
          </span>
        </div>
      </div>

      {/* Horizontal Filter / Stat Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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

      {/* Task Lists */}
      {loading && !data ? (
        <div className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-[13px] text-[var(--text-muted)]">
          正在加载待办任务...
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-14 text-center">
          {keyword.trim() ? (
            <>
              <SearchX className="h-11 w-11 text-[var(--text-muted)]" strokeWidth={1.4} />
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
          ) : filter === "today" ? (
            <>
              <Sun className="h-11 w-11 text-[var(--accent-primary)] opacity-80" strokeWidth={1.4} />
              <div className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
                今天没有到期任务
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                你可以查看全部未完成事项，或直接新建一份今日清单便签
              </p>
              <div className="mt-4 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onFilterChange("incomplete")}
                  className="rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                >
                  查看全部未完成
                </button>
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
          ) : (
            <>
              <CheckCircle2 className="h-11 w-11 text-[var(--text-muted)]" strokeWidth={1.4} />
              <div className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
                {filter === "overdue"
                  ? "没有已逾期任务"
                  : filter === "completed"
                    ? "还没有已完成任务"
                    : "暂无未完成任务"}
              </div>
              <button
                type="button"
                onClick={() => onCreateChecklist()}
                className="mt-4 flex items-center gap-1.5 rounded-[10px] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
              >
                <Plus className="h-4 w-4" />
                新建清单
              </button>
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
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                {filter === "incomplete"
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
