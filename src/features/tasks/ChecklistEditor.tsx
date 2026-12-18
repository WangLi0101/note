import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDashed,
  FileText,
  Flag,
  MoreHorizontal,
  NotebookPen,
  PartyPopper,
  Pencil,
  PlayCircle,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AutoResizeTextarea } from "../../components/AutoResizeTextarea";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { DateAndReminderPopover } from "../../components/DateAndReminderPopover";
import { FloatingPopover } from "../../components/FloatingPopover";
import { PriorityPopover } from "../../components/PriorityPopover";
import { StatusPopover } from "../../components/StatusPopover";
import { formatDueDateLabel, formatReminderShort, getLocalToday } from "../../lib/date";
import { events, isTauriRuntime } from "../../lib/ipc/client";
import { getPriorityMeta, TASK_PRIORITY_OPTIONS } from "../../lib/priority";
import { getStatusMeta, resolveTaskStatus, TASK_STATUS_OPTIONS } from "../../lib/status";
import type { Task, TaskPriority, TaskStatus } from "../../types/note";

interface ChecklistEditorProps {
  name: string;
  tasks: Task[];
  isDraft: boolean;
  highlightTaskId: string | null;
  onNameChange: (name: string) => void;
  onNameBlur: () => void;
  onOpenAddTask: () => void;
  onOpenEditTask: (task: Task) => void;
  onUpdateTaskTitle: (task: Task, newTitle: string) => Promise<void>;
  onUpdateTaskPriority: (task: Task, priority: TaskPriority) => Promise<void>;
  onUpdateTaskStatus: (task: Task, status: TaskStatus) => Promise<void>;
  onToggleTask: (task: Task) => Promise<void>;
  onUpdateSchedule: (
    task: Task,
    schedule: { dueDate: string | null; remindAt: number | null },
  ) => Promise<void>;
  onReorderIncomplete: (orderedIds: string[]) => Promise<void>;
  onDeleteTask: (task: Task) => Promise<void>;
}

export function ChecklistEditor({
  name,
  tasks,
  isDraft,
  highlightTaskId,
  onNameChange,
  onNameBlur,
  onOpenAddTask,
  onOpenEditTask,
  onUpdateTaskTitle,
  onUpdateTaskPriority,
  onUpdateTaskStatus,
  onToggleTask,
  onUpdateSchedule,
  onReorderIncomplete,
  onDeleteTask,
}: ChecklistEditorProps) {
  const [today, setToday] = useState<string>(() => getLocalToday());
  const [editingDrafts, setEditingDrafts] = useState<Record<string, string>>({});
  const [incompleteExpanded, setIncompleteExpanded] = useState(true);
  const [completedExpanded, setCompletedExpanded] = useState(false);
  const [expandedRemarkIds, setExpandedRemarkIds] = useState<Record<string, boolean>>({});
  const [openMenuTaskId, setOpenMenuTaskId] = useState<string | null>(null);
  const [openScheduleTaskId, setOpenScheduleTaskId] = useState<string | null>(null);
  const [openPriorityTaskId, setOpenPriorityTaskId] = useState<string | null>(null);
  const [openStatusTaskId, setOpenStatusTaskId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);

  const [dragState, setDragState] = useState<{
    taskId: string;
    fromIndex: number;
    targetSlot: number;
    deltaY: number;
  } | null>(null);

  const isComposingRef = useRef(false);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const taskRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const titleDebounceTimersRef = useRef<Record<string, number>>({});
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    events.onDateChanged((nextToday) => {
      if (!active) return;
      setToday(nextToday);
    }).then((u) => {
      if (active) {
        unlisten = u;
      } else {
        u();
      }
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const incompleteTasks = tasks
    .filter((t) => resolveTaskStatus(t.status, t.completedAt) !== "completed")
    .sort((a, b) => a.position - b.position);
  const inProgressCount = incompleteTasks.filter(
    (t) => resolveTaskStatus(t.status, t.completedAt) === "in_progress",
  ).length;
  const completedTasks = tasks
    .filter((t) => resolveTaskStatus(t.status, t.completedAt) === "completed")
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));

  useEffect(() => {
    if (isDraft) {
      window.setTimeout(() => addButtonRef.current?.focus(), 40);
    }
  }, [isDraft]);

  // Highlight & scroll to located task (if inside a collapsed group, expand it)
  useEffect(() => {
    if (!highlightTaskId) return;
    if (completedTasks.some((t) => t.id === highlightTaskId)) {
      setCompletedExpanded(true);
    } else if (incompleteTasks.some((t) => t.id === highlightTaskId)) {
      setIncompleteExpanded(true);
    }
    window.setTimeout(() => {
      const el = taskRowRefs.current[highlightTaskId];
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 60);
  }, [highlightTaskId, completedTasks, incompleteTasks]);

  useEffect(() => {
    const closeMenus = () => setOpenMenuTaskId(null);
    document.addEventListener("click", closeMenus);
    return () => document.removeEventListener("click", closeMenus);
  }, []);

  useEffect(() => {
    const timers = titleDebounceTimersRef.current;
    return () => {
      Object.values(timers).forEach((id) => window.clearTimeout(id));
      dragCleanupRef.current?.();
    };
  }, []);

  // Existing task editing (debounced + blur commit; empty restores original text per PRD 4.1.1)
  const handleTaskTitleInput = (task: Task, value: string) => {
    setEditingDrafts((prev) => ({ ...prev, [task.id]: value }));
    if (isComposingRef.current) return;

    const existingTimer = titleDebounceTimersRef.current[task.id];
    if (existingTimer) window.clearTimeout(existingTimer);

    if (value.trim().length > 0 && value.trim() !== task.title) {
      titleDebounceTimersRef.current[task.id] = window.setTimeout(() => {
        delete titleDebounceTimersRef.current[task.id];
        void onUpdateTaskTitle(task, value.trim());
      }, 500);
    }
  };

  const handleTaskTitleBlur = (task: Task) => {
    const existingTimer = titleDebounceTimersRef.current[task.id];
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      delete titleDebounceTimersRef.current[task.id];
    }
    const draft = editingDrafts[task.id];
    if (draft === undefined) return;

    const trimmed = draft.trim();
    setEditingDrafts((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });

    // Clearing existing task restores original text (PRD 4.1.1)
    if (!trimmed) return;
    if (trimmed !== task.title) {
      void onUpdateTaskTitle(task, trimmed);
    }
  };

  const handleTaskKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>, task: Task) => {
    if (e.key === "Enter" && !isComposingRef.current && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleTaskTitleBlur(task);
      e.currentTarget.blur();
    }
  };

  const moveIncompleteTask = async (taskId: string, delta: -1 | 1) => {
    const idx = incompleteTasks.findIndex((t) => t.id === taskId);
    if (idx < 0) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= incompleteTasks.length) return;
    const nextOrder = incompleteTasks.map((t) => t.id);
    const [moved] = nextOrder.splice(idx, 1);
    if (!moved) return;
    nextOrder.splice(targetIdx, 0, moved);
    await onReorderIncomplete(nextOrder);
  };

  const handleDragPointerDown = (
    e: ReactPointerEvent<HTMLSpanElement>,
    taskId: string,
    fromIndex: number,
  ) => {
    if (e.button !== 0 || incompleteTasks.length < 2) return;
    e.preventDefault();
    e.stopPropagation();

    dragCleanupRef.current?.();

    const startY = e.clientY;
    const ids = incompleteTasks.map((t) => t.id);
    let active = false;
    let latestSlot = fromIndex;

    const computeTargetSlot = (clientY: number): number => {
      let slot = ids.length;
      for (let i = 0; i < ids.length; i++) {
        if (i === fromIndex) continue;
        const id = ids[i];
        if (!id) continue;
        const el = taskRowRefs.current[id];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const mid = rect.top + rect.height / 2;
        if (clientY < mid) {
          slot = i;
          break;
        }
      }
      return slot;
    };

    const onPointerMove = (ev: PointerEvent) => {
      const deltaY = ev.clientY - startY;
      if (!active && Math.abs(deltaY) < 3) return;
      active = true;
      latestSlot = computeTargetSlot(ev.clientY);
      setDragState({
        taskId,
        fromIndex,
        targetSlot: latestSlot,
        deltaY,
      });
    };

    const finishDrag = () => {
      cleanup();
      setDragState(null);
      if (!active) return;

      const isNoOp = latestSlot === fromIndex || latestSlot === fromIndex + 1;
      if (isNoOp) return;

      const nextIds = [...ids];
      const [moved] = nextIds.splice(fromIndex, 1);
      if (!moved) return;
      const insertIdx = latestSlot > fromIndex ? latestSlot - 1 : latestSlot;
      nextIds.splice(insertIdx, 0, moved);
      void onReorderIncomplete(nextIds);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
      document.body.style.userSelect = "";
      dragCleanupRef.current = null;
    };

    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    dragCleanupRef.current = cleanup;
  };

  const toggleRemarkExpanded = (taskId: string) => {
    setExpandedRemarkIds((prev) => ({
      ...prev,
      [taskId]: !prev[taskId],
    }));
  };

  const renderRemarkToggle = (task: Task, isRemarkExpanded: boolean, isCompleted: boolean) => (
    <button
      type="button"
      aria-expanded={isRemarkExpanded}
      aria-label={isRemarkExpanded ? `收起备注：${task.title}` : `展开备注：${task.title}`}
      title={isRemarkExpanded ? "收起备注" : "展开查看备注"}
      onClick={(e) => {
        e.stopPropagation();
        toggleRemarkExpanded(task.id);
      }}
      className={`inline-flex h-[23px] items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium leading-none transition ${
        isRemarkExpanded
          ? "border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]"
          : isCompleted
            ? "border-[var(--note-card-border)] bg-[var(--note-surface)]/80 text-[var(--note-text-muted)] hover:bg-[var(--note-surface)] hover:text-[var(--note-text-secondary)]"
            : "border-[var(--note-card-border)] bg-[var(--note-surface)] text-[var(--note-text-secondary)] hover:border-[var(--note-text-muted)]/30 hover:bg-[var(--note-btn-hover)] hover:text-[var(--note-text)]"
      }`}
    >
      <FileText className="h-3 w-3 shrink-0 opacity-85" />
      <span>备注</span>
      <ChevronDown
        className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
          isRemarkExpanded ? "rotate-180" : ""
        }`}
      />
    </button>
  );

  const renderExpandedRemark = (task: Task, isCompleted: boolean) => (
    <div className={isCompleted ? "col-start-2 col-span-2 mt-2" : "col-start-3 col-span-2 mt-2"}>
      <button
        type="button"
        aria-label={`编辑详情备注：${task.title}`}
        title="点击在独立窗口中编辑详情"
        onClick={() => onOpenEditTask(task)}
        className={`w-full rounded-[10px] border border-[var(--note-card-border)] bg-[var(--note-surface)]/90 px-3 py-2.5 text-left transition hover:border-[var(--note-text-muted)]/30 hover:bg-[var(--note-surface)] ${
          isCompleted ? "opacity-90 hover:opacity-100" : ""
        }`}
      >
        <span
          className={`block w-full text-[14.5px] leading-[22px] whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
            isCompleted ? "text-[var(--note-text-secondary)]" : "text-[var(--note-text)]"
          }`}
        >
          {task.remark}
        </span>
      </button>
    </div>
  );

  const renderTaskRow = (task: Task, index: number, isCompleted: boolean) => {
    const taskStatus = resolveTaskStatus(task.status, task.completedAt);
    const isInProgress = !isCompleted && taskStatus === "in_progress";
    const statusMeta = getStatusMeta(taskStatus);
    const value = editingDrafts[task.id] ?? task.title;
    const hasRemark = (task.remark ?? "").trim().length > 0;
    const isRemarkExpanded = hasRemark && Boolean(expandedRemarkIds[task.id]);
    const priorityMeta = getPriorityMeta(task.priority);
    const hasPriority = Boolean(task.priority && task.priority !== "none");
    const isOverdue = !isCompleted && task.dueDate !== null && task.dueDate < today;
    const isHighlighted = highlightTaskId === task.id;
    const isDragging = !isCompleted && dragState?.taskId === task.id;
    const showDropLineBefore =
      !isCompleted &&
      dragState !== null &&
      dragState.targetSlot === index &&
      dragState.targetSlot !== dragState.fromIndex &&
      dragState.targetSlot !== dragState.fromIndex + 1;
    const showDropLineAfter =
      !isCompleted &&
      dragState !== null &&
      index === incompleteTasks.length - 1 &&
      dragState.targetSlot === incompleteTasks.length &&
      dragState.targetSlot !== dragState.fromIndex + 1;

    if (isCompleted) {
      const hasCompletedMeta = hasPriority || Boolean(task.dueDate) || hasRemark;
      return (
        <div
          key={task.id}
          ref={(el) => {
            taskRowRefs.current[task.id] = el;
          }}
          className={`group relative grid grid-cols-[20px_minmax(0,1fr)_auto] items-start gap-x-2.5 px-3.5 py-2.5 transition hover:bg-[var(--note-surface)] ${
            isHighlighted ? "task-highlight-pulse" : ""
          }`}
        >
          {/* Completed checkbox harmonized with theme accent */}
          <button
            type="button"
            role="checkbox"
            aria-checked
            aria-label={`取消完成：${task.title}`}
            title="点击恢复为未完成"
            onClick={() => void onToggleTask(task)}
            className="mt-[1px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-[var(--accent-primary)]/45 bg-[var(--accent-soft)] text-[var(--accent-primary)] transition hover:bg-[var(--accent-primary)] hover:text-[var(--accent-on-primary)]"
          >
            <Check className="h-3 w-3" strokeWidth={2.8} />
          </button>

          {/* Muted Strikethrough Auto-Wrapping Title */}
          <AutoResizeTextarea
            value={value}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              handleTaskTitleInput(task, e.currentTarget.value.replace(/\r?\n/g, " "));
            }}
            onChange={(e) => handleTaskTitleInput(task, e.target.value.replace(/\r?\n/g, " "))}
            onBlur={() => handleTaskTitleBlur(task)}
            onKeyDown={(e) => handleTaskKeyDown(e, task)}
            aria-label={`编辑任务：${task.title}`}
            className="inline-input min-w-0 w-full bg-transparent text-[15px] leading-[22px] text-[var(--note-text-muted)] line-through"
          />

          <div className="flex shrink-0 items-center gap-0.5 pt-[1px]">
            {/* Edit details in popup window */}
            <button
              type="button"
              aria-label={`编辑详情：${task.title}`}
              title="编辑详情"
              onClick={(e) => {
                e.stopPropagation();
                onOpenEditTask(task);
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-[var(--note-text-muted)] opacity-0 transition hover:bg-[var(--note-surface)] hover:text-[var(--note-text)] group-hover:opacity-100 focus:opacity-100"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>

            {/* Quick resume to In Progress */}
            <button
              type="button"
              aria-label={`设为进行中：${task.title}`}
              title="转为进行中"
              onClick={(e) => {
                e.stopPropagation();
                void onUpdateTaskStatus(task, "in_progress");
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-[var(--note-text-muted)] opacity-0 transition hover:bg-[#CCFBF1]/80 hover:text-[#0F766E] dark:hover:bg-[#2DD4BF]/18 dark:hover:text-[#5EEAD4] group-hover:opacity-100 focus:opacity-100"
            >
              <PlayCircle className="h-3.5 w-3.5" />
            </button>

            {/* Clean Delete button on hover for completed items */}
            <button
              type="button"
              aria-label={`删除此项：${task.title}`}
              title="删除此项"
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(task);
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-[var(--note-text-muted)] opacity-0 transition hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] group-hover:opacity-100 focus:opacity-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {hasCompletedMeta && (
            <div className="col-start-2 col-span-2 mt-1.5 flex flex-wrap items-center gap-1.5">
              {hasPriority && (
                <span className="inline-flex h-[23px] items-center gap-1 rounded-full border border-[var(--note-card-border)] bg-[var(--note-surface)]/80 px-2.5 text-[11.5px] font-medium leading-none text-[var(--note-text-muted)] opacity-85">
                  <Flag className={`h-2.5 w-2.5 fill-current ${priorityMeta.colorClass}`} />
                  <span>{priorityMeta.shortLabel}</span>
                </span>
              )}
              {task.dueDate && (
                <span className="inline-flex h-[23px] items-center rounded-full border border-[var(--note-card-border)] bg-[var(--note-surface)]/80 px-2.5 text-[11.5px] font-medium leading-none text-[var(--note-text-muted)] tabular-nums">
                  {formatDueDateLabel(task.dueDate, today)}
                </span>
              )}
              {hasRemark && renderRemarkToggle(task, isRemarkExpanded, true)}
            </div>
          )}

          {isRemarkExpanded && renderExpandedRemark(task, true)}
        </div>
      );
    }

    const hasReminder = task.remindAt !== null;
    const isPendingReminder = hasReminder && task.notifiedAt === null;
    const isNotifiedReminder = hasReminder && task.notifiedAt !== null;
    const dueLabel = task.dueDate ? formatDueDateLabel(task.dueDate, today) : "";
    const remindLabel = task.remindAt ? formatReminderShort(task.remindAt) : "";

    let pillText = "";
    if (isPendingReminder) {
      pillText = remindLabel.replace(/^今天\s*/, "今天 ");
    } else if (dueLabel) {
      pillText = isNotifiedReminder ? `${dueLabel} · 已提醒` : dueLabel;
    } else if (isNotifiedReminder) {
      pillText = "已提醒";
    }

    const hasSchedulePill = Boolean(pillText);
    const hasMetaRow = isInProgress || hasPriority || hasSchedulePill || hasRemark;
    const hasQuickPopoverOpen =
      openStatusTaskId === task.id ||
      openPriorityTaskId === task.id ||
      openScheduleTaskId === task.id;
    const popoverAlign = hasMetaRow ? "left" : "right";

    const statusControl = (
      <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
        {isInProgress ? (
          <>
            <button
              type="button"
              aria-label={`切换状态：${task.title}`}
              title="进行中（点击切换状态）"
              onClick={() => {
                setOpenMenuTaskId(null);
                setOpenScheduleTaskId(null);
                setOpenPriorityTaskId(null);
                setOpenStatusTaskId(openStatusTaskId === task.id ? null : task.id);
              }}
              className={`inline-flex h-[23px] items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold leading-none transition ${statusMeta.pillClass}`}
            >
              <PlayCircle className="h-3 w-3 shrink-0" />
              <span>进行中</span>
            </button>
            {openStatusTaskId === task.id && (
              <StatusPopover
                value={taskStatus}
                align={popoverAlign}
                onSelect={async (nextStatus) => {
                  await onUpdateTaskStatus(task, nextStatus);
                }}
                onClose={() => setOpenStatusTaskId(null)}
              />
            )}
          </>
        ) : (
          <button
            type="button"
            aria-label={`设为进行中：${task.title}`}
            title="开始进行中"
            onClick={() => void onUpdateTaskStatus(task, "in_progress")}
            className="flex h-[23px] w-[23px] items-center justify-center rounded-full text-[var(--note-text-muted)] opacity-0 transition hover:bg-[#CCFBF1]/80 hover:text-[#0F766E] dark:hover:bg-[#2DD4BF]/18 dark:hover:text-[#5EEAD4] group-hover:opacity-80 hover:!opacity-100 focus:opacity-100"
          >
            <PlayCircle className="h-3.5 w-3.5 shrink-0" />
          </button>
        )}
      </div>
    );

    const priorityControl = (
      <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label={`设置优先级：${task.title}`}
          title={hasPriority ? `${priorityMeta.label}（点击修改）` : "设置优先级"}
          onClick={() => {
            setOpenMenuTaskId(null);
            setOpenScheduleTaskId(null);
            setOpenStatusTaskId(null);
            setOpenPriorityTaskId(openPriorityTaskId === task.id ? null : task.id);
          }}
          className={`inline-flex items-center justify-center transition ${
            hasPriority
              ? `${priorityMeta.pillClass} h-[23px] gap-1 rounded-full px-2.5 text-[11.5px] font-semibold leading-none`
              : `h-[23px] w-[23px] rounded-full text-[var(--note-text-muted)] hover:bg-[var(--note-surface)] hover:text-[var(--note-text)] ${
                  openPriorityTaskId === task.id
                    ? "bg-[var(--note-surface)] text-[var(--note-text)] opacity-100"
                    : "opacity-0 group-hover:opacity-80 hover:!opacity-100 focus:opacity-100"
                }`
          }`}
        >
          <Flag className={`${hasPriority ? "h-2.5 w-2.5 fill-current" : "h-3.5 w-3.5"} shrink-0`} />
          {hasPriority && <span>{priorityMeta.shortLabel}</span>}
        </button>
        {openPriorityTaskId === task.id && (
          <PriorityPopover
            value={task.priority ?? "none"}
            align={popoverAlign}
            onSelect={async (p) => {
              await onUpdateTaskPriority(task, p);
            }}
            onClose={() => setOpenPriorityTaskId(null)}
          />
        )}
      </div>
    );

    const scheduleControl = (
      <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label={`设置日期与提醒：${task.title}`}
          title={
            isPendingReminder
              ? `提醒已开启：${remindLabel}（点击修改）`
              : task.dueDate
                ? `截止：${task.dueDate}（点击设置日期或提醒）`
                : "设置日期与提醒"
          }
          onClick={() => {
            setOpenMenuTaskId(null);
            setOpenPriorityTaskId(null);
            setOpenStatusTaskId(null);
            setOpenScheduleTaskId(openScheduleTaskId === task.id ? null : task.id);
          }}
          className={`inline-flex items-center justify-center transition tabular-nums ${
            isPendingReminder
              ? "h-[23px] gap-1 rounded-full bg-[#EA580C] px-2.5 text-[11.5px] font-semibold leading-none text-white shadow-xs hover:bg-[#C2410C] dark:bg-[#F59E0B] dark:text-[#18191F] dark:hover:bg-[#FBBF24]"
              : isOverdue
                ? "h-[23px] gap-1 rounded-full bg-[var(--danger-bg)] px-2.5 text-[11.5px] font-medium leading-none text-[var(--danger-text)]"
                : hasSchedulePill
                  ? "h-[23px] gap-1 rounded-full border border-[var(--note-card-border)] bg-[var(--note-surface)] px-2.5 text-[11.5px] font-medium leading-none text-[var(--note-text-secondary)] hover:bg-[var(--note-btn-hover)] hover:text-[var(--note-text)]"
                  : `h-[23px] w-[23px] rounded-full text-[var(--note-text-muted)] hover:bg-[var(--note-surface)] hover:text-[var(--note-text)] ${
                      openScheduleTaskId === task.id
                        ? "bg-[var(--note-surface)] text-[var(--note-text)] opacity-100"
                        : "opacity-0 group-hover:opacity-80 hover:!opacity-100 focus:opacity-100"
                    }`
          }`}
        >
          {isPendingReminder ? (
            <BellRing className="h-3 w-3 shrink-0 fill-current" />
          ) : isNotifiedReminder ? (
            <Bell className="h-3 w-3 shrink-0" />
          ) : (
            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
          )}
          {hasSchedulePill && <span>{pillText}</span>}
        </button>
        {openScheduleTaskId === task.id && (
          <DateAndReminderPopover
            dueDate={task.dueDate}
            remindAt={task.remindAt}
            allowReminder
            onSave={async (schedule) => {
              await onUpdateSchedule(task, schedule);
            }}
            onClose={() => setOpenScheduleTaskId(null)}
          />
        )}
      </div>
    );

    return (
      <div key={task.id} className="relative">
        {showDropLineBefore && (
          <div className="pointer-events-none absolute -top-[4px] left-2 right-2 z-40 h-[2.5px] rounded-full bg-[var(--accent-primary)] shadow-xs" />
        )}
        <div
          ref={(el) => {
            taskRowRefs.current[task.id] = el;
          }}
          style={
            isDragging
              ? {
                  transform: `translateY(${dragState.deltaY}px) scale(1.015)`,
                  zIndex: 30,
                  boxShadow: "var(--shadow-floating)",
                }
              : { boxShadow: "var(--note-card-shadow)" }
          }
          className={`group relative grid grid-cols-[16px_20px_minmax(0,1fr)_auto] items-start gap-x-2 rounded-[12px] border border-[var(--note-card-border)] bg-[var(--note-card-bg)] px-2.5 py-2.5 focus-within:border-[var(--accent-primary)]/45 focus-within:bg-[var(--note-card-hover)] ${
            isDragging
              ? "ring-2 ring-[var(--accent-primary)]/50 bg-[var(--note-card-hover)]"
              : "transition duration-150 hover:-translate-y-[0.5px] hover:bg-[var(--note-card-hover)] hover:shadow-[var(--note-card-shadow-hover)]"
          } ${isHighlighted ? "task-highlight-pulse" : ""}`}
        >
          {/* Pointer Drag Handle (works reliably across WKWebView/WebView2 & multi-line cards) */}
          <span
            role="button"
            tabIndex={-1}
            aria-label={`拖动排序：${task.title}`}
            title="按住上下拖动排序"
            onPointerDown={(e) => handleDragPointerDown(e, task.id, index)}
            className="ml-0.5 mt-[1.5px] flex h-5 w-4 shrink-0 touch-none select-none cursor-grab items-center justify-center rounded text-[var(--note-text-muted)] opacity-40 transition hover:bg-[var(--note-surface)] hover:text-[var(--note-text)] group-hover:opacity-90 active:cursor-grabbing"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className="h-4 w-4"
              fill="currentColor"
            >
              <circle cx="5.5" cy="4" r="1.2" />
              <circle cx="10.5" cy="4" r="1.2" />
              <circle cx="5.5" cy="8" r="1.2" />
              <circle cx="10.5" cy="8" r="1.2" />
              <circle cx="5.5" cy="12" r="1.2" />
              <circle cx="10.5" cy="12" r="1.2" />
            </svg>
          </span>

          {/* Sleek Circular Checkbox */}
          <button
            type="button"
            role="checkbox"
            aria-checked={false}
            aria-label={`完成：${task.title}`}
            title="点击标记为已完成"
            onClick={() => void onToggleTask(task)}
            className={`mt-[1.5px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 leading-none transition ${
              isInProgress
                ? "border-[#0D9488] bg-[#F0FDFA]/90 hover:border-[#0F766E] dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/16"
                : hasPriority
                  ? priorityMeta.checkboxClass
                  : "border-[var(--note-text-muted)]/60 bg-white/85 hover:border-[var(--note-tone-accent)] dark:border-white/30 dark:bg-black/25"
            }`}
          >
            {isInProgress && (
              <span className="block h-2 w-2 rounded-full bg-[#0D9488] dark:bg-[#2DD4BF]" />
            )}
          </button>

          {/* Auto-Wrapping Task Title (direct child of taskRowRefs card div) */}
          <AutoResizeTextarea
            value={value}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              handleTaskTitleInput(task, e.currentTarget.value.replace(/\r?\n/g, " "));
            }}
            onChange={(e) => handleTaskTitleInput(task, e.target.value.replace(/\r?\n/g, " "))}
            onBlur={() => handleTaskTitleBlur(task)}
            onKeyDown={(e) => handleTaskKeyDown(e, task)}
            aria-label={`编辑任务：${task.title}`}
            className="inline-input min-w-0 w-full bg-transparent text-[15.5px] leading-[23px] font-medium text-[var(--note-text)]"
          />

          {/* Top-Right Controls: hover quick triggers (when no meta row) + More Menu */}
          <div className="flex shrink-0 items-center gap-1 pt-[0.5px]">
            {!hasMetaRow && (
              <div
                className={`absolute right-9 top-[7px] z-10 flex items-center gap-0.5 rounded-[8px] border border-[var(--note-card-border)] bg-[var(--note-card-hover)]/95 px-1 py-0.5 shadow-xs backdrop-blur-xs transition ${
                  hasQuickPopoverOpen
                    ? "pointer-events-auto opacity-100"
                    : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
                }`}
              >
                {statusControl}
                {priorityControl}
                {scheduleControl}
              </div>
            )}

            {/* Row More Menu */}
            <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                aria-label={`更多任务操作：${task.title}`}
                onClick={() => {
                  setOpenScheduleTaskId(null);
                  setOpenPriorityTaskId(null);
                  setOpenStatusTaskId(null);
                  setOpenMenuTaskId(openMenuTaskId === task.id ? null : task.id);
                }}
                className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--note-text-muted)] opacity-50 transition hover:bg-[var(--note-surface)] hover:text-[var(--note-text)] group-hover:opacity-100 focus:opacity-100"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>

              {openMenuTaskId === task.id && (
                <FloatingPopover
                  role="menu"
                  ariaLabel={`任务操作：${task.title}`}
                  width={186}
                  onClose={() => setOpenMenuTaskId(null)}
                >
                  <div className="p-1.5 text-[var(--text-primary)]">
                    {/* Quick 3-State Status Row */}
                    <div className="px-1.5 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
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
                              void onUpdateTaskStatus(task, opt.key);
                            }}
                            className={`flex flex-col items-center justify-center gap-0.5 rounded-[7px] py-1 text-[11px] font-medium transition ${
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
                              void onUpdateTaskPriority(task, opt.key);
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
                        onOpenEditTask(task);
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
                    {index > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuTaskId(null);
                          void moveIncompleteTask(task.id, -1);
                        }}
                        className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                        上移
                      </button>
                    )}
                    {index < incompleteTasks.length - 1 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuTaskId(null);
                          void moveIncompleteTask(task.id, 1);
                        }}
                        className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                        下移
                      </button>
                    )}
                    <div className="my-1 border-t border-[var(--border-subtle)]" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuTaskId(null);
                        setDeleteTarget(task);
                      }}
                      className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除此项
                    </button>
                  </div>
                </FloatingPopover>
              )}
            </div>
          </div>

          {/* Row 2: Unified Metadata Pills + Remark Expand Toggle + Unset Quick Triggers */}
          {hasMetaRow && (
            <div className="col-start-3 col-span-2 mt-1.5 flex flex-wrap items-center gap-1.5">
              {isInProgress && statusControl}
              {hasPriority && priorityControl}
              {hasSchedulePill && scheduleControl}
              {hasRemark && renderRemarkToggle(task, isRemarkExpanded, false)}
              {(!isInProgress || !hasPriority || !hasSchedulePill) && (
                <div className="flex items-center gap-0.5">
                  {!isInProgress && statusControl}
                  {!hasPriority && priorityControl}
                  {!hasSchedulePill && scheduleControl}
                </div>
              )}
            </div>
          )}

          {/* Row 3: Expanded Remark Drawer (shown only after clicking expand) */}
          {isRemarkExpanded && renderExpandedRemark(task, false)}
        </div>
        {showDropLineAfter && (
          <div className="pointer-events-none absolute -bottom-[4px] left-2 right-2 z-40 h-[2.5px] rounded-full bg-[var(--accent-primary)] shadow-xs" />
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-1 flex-col px-3.5 pt-2.5 pb-3">
      {/* Checklist Title Module — Auto-wrapping header with icon */}
      <div className="mb-2 flex items-start gap-2 rounded-[10px] px-1.5 py-1 transition hover:bg-[var(--note-surface)] focus-within:bg-[var(--note-input-bg)] focus-within:shadow-[var(--note-card-shadow)]">
        <NotebookPen className="mt-[4px] h-4 w-4 shrink-0 text-[var(--note-tone-accent)] opacity-85" />
        <AutoResizeTextarea
          value={name}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            isComposingRef.current = false;
            onNameChange(e.currentTarget.value.replace(/\r?\n/g, " "));
          }}
          onChange={(e) => onNameChange(e.target.value.replace(/\r?\n/g, " "))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !isComposingRef.current && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          onBlur={onNameBlur}
          placeholder="清单名称（可选）"
          aria-label="清单名称"
          className="inline-input w-full bg-transparent text-[18px] font-bold tracking-[-0.02em] leading-[24px] text-[var(--note-text)] placeholder:font-semibold placeholder:text-[var(--note-text-muted)]/65"
        />
      </div>

      {/* Clean Top Add-Task Trigger (opens dedicated Task Editor popup window) */}
      <button
        ref={addButtonRef}
        type="button"
        onClick={onOpenAddTask}
        style={{ boxShadow: "var(--note-card-shadow)" }}
        className="group/add mb-2.5 flex w-full items-center justify-between gap-2 rounded-[12px] border border-[var(--note-input-border)] bg-[var(--note-input-bg)] px-3 py-2 text-left transition hover:border-[var(--accent-primary)]/50 hover:shadow-[var(--note-card-shadow-hover)]"
      >
        <span className="flex items-center gap-2">
          <span className="flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-on-primary)] shadow-2xs transition group-hover/add:scale-105">
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
          </span>
          <span className="text-[14.5px] font-medium text-[var(--note-text-secondary)] group-hover/add:text-[var(--note-text)]">
            添加待办
          </span>
        </span>
        <span className="rounded-[6px] bg-[var(--note-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--note-text-muted)]">
          打开表单
        </span>
      </button>

      {/* Empty Hint or Active Status Groups (In Progress + Incomplete) */}
      {tasks.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--note-divider)] px-4 py-6 text-center select-none">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--note-surface)] text-[var(--note-tone-accent)]">
            <Sparkles className="h-5 w-5" />
          </span>
          <div className="mt-2.5 text-[14px] font-semibold text-[var(--note-text-secondary)]">
            暂无待办任务
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--note-text-muted)]">
            点击上方“添加待办”在独立窗口中填写任务详情
          </p>
        </div>
      ) : incompleteTasks.length > 0 ? (
        <div className="rounded-[12px] border border-[var(--note-card-border)] bg-[var(--note-surface)]/75">
          <button
            type="button"
            aria-expanded={incompleteExpanded}
            onClick={() => setIncompleteExpanded((v) => !v)}
            className={`flex w-full items-center justify-between px-3.5 py-2.5 text-[14px] font-semibold text-[var(--note-text)] transition hover:bg-[var(--note-surface)] ${
              incompleteExpanded ? "rounded-t-[11px]" : "rounded-[11px]"
            }`}
          >
            <span className="flex items-center gap-2">
              <CircleDashed className="h-4 w-4 text-[var(--note-tone-accent)]" />
              <span>未完成</span>
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[12px] font-semibold text-[var(--accent-primary)] tabular-nums">
                {incompleteTasks.length}
              </span>
              {inProgressCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#CCFBF1]/85 px-2 py-0.5 text-[11px] font-semibold text-[#0F766E] tabular-nums dark:bg-[#2DD4BF]/18 dark:text-[#5EEAD4]">
                  <PlayCircle className="h-3 w-3" />
                  <span>{inProgressCount} 进行中</span>
                </span>
              )}
            </span>
            {incompleteExpanded ? (
              <ChevronDown className="h-4 w-4 text-[var(--note-text-muted)]" />
            ) : (
              <ChevronRight className="h-4 w-4 text-[var(--note-text-muted)]" />
            )}
          </button>

          {incompleteExpanded && (
            <div className="flex flex-col gap-2 border-t border-[var(--note-divider)] p-2">
              {incompleteTasks.map((task, idx) => renderTaskRow(task, idx, false))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-[12px] border border-[var(--accent-primary)]/20 bg-[var(--note-surface)]/75 px-4 py-5 text-center select-none">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)]">
            <PartyPopper className="h-5 w-5" />
          </span>
          <div className="mt-2.5 text-[14px] font-semibold text-[var(--accent-primary)]">
            全部待办已完成
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--note-text-muted)]">
            干得漂亮！可在上方继续添加新任务
          </p>
        </div>
      )}

      {/* Unified Collapsible Completed Accordion Card */}
      {completedTasks.length > 0 && (
        <div className="mt-2.5 overflow-hidden rounded-[12px] border border-[var(--note-card-border)] bg-[var(--note-surface)]/75">
          <button
            type="button"
            aria-expanded={completedExpanded}
            onClick={() => setCompletedExpanded((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-[14px] font-semibold text-[var(--note-text-secondary)] transition hover:bg-[var(--note-surface)] hover:text-[var(--note-text)]"
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>已完成</span>
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[12px] font-semibold text-[var(--accent-primary)] tabular-nums">
                {completedTasks.length}
              </span>
            </span>
            {completedExpanded ? (
              <ChevronDown className="h-4 w-4 text-[var(--note-text-muted)]" />
            ) : (
              <ChevronRight className="h-4 w-4 text-[var(--note-text-muted)]" />
            )}
          </button>
          {completedExpanded && (
            <div className="divide-y divide-[var(--note-divider)] border-t border-[var(--note-divider)] bg-[var(--note-surface)]/45">
              {completedTasks.map((task, idx) => renderTaskRow(task, idx, true))}
            </div>
          )}
        </div>
      )}

      {/* Single Task Delete Confirmation (PRD 4.1.1) */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title="删除这条待办？"
        description={`确定删除“${deleteTarget?.title ?? ""}”？该操作无法撤销，并将取消该项的待发提醒。`}
        confirmLabel="删除"
        cancelLabel="取消"
        danger
        defaultFocus="cancel"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          const t = deleteTarget;
          setDeleteTarget(null);
          if (t) {
            await onDeleteTask(t);
          }
        }}
      />
    </div>
  );
}
