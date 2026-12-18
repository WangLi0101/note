import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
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
  CircleDashed,
  GripVertical,
  MoreHorizontal,
  NotebookPen,
  PartyPopper,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AutoResizeTextarea } from "../../components/AutoResizeTextarea";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { DateAndReminderPopover } from "../../components/DateAndReminderPopover";
import { FloatingPopover } from "../../components/FloatingPopover";
import { formatDueDateLabel, formatReminderShort, getLocalToday } from "../../lib/date";
import { events, isTauriRuntime } from "../../lib/ipc/client";
import type { NewTaskInput, Task } from "../../types/note";

interface ChecklistEditorProps {
  name: string;
  tasks: Task[];
  isDraft: boolean;
  defaultDueDate: string | null;
  highlightTaskId: string | null;
  onNameChange: (name: string) => void;
  onNameBlur: () => void;
  onAddTasks: (tasks: NewTaskInput[], insertAfterTaskId?: string | null) => Promise<void>;
  onUpdateTaskTitle: (task: Task, newTitle: string) => Promise<void>;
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
  defaultDueDate,
  highlightTaskId,
  onNameChange,
  onNameBlur,
  onAddTasks,
  onUpdateTaskTitle,
  onToggleTask,
  onUpdateSchedule,
  onReorderIncomplete,
  onDeleteTask,
}: ChecklistEditorProps) {
  const [today, setToday] = useState<string>(() => getLocalToday());
  const [newTaskText, setNewTaskText] = useState("");
  const [newTaskDue, setNewTaskDue] = useState<string | null>(
    () => defaultDueDate ?? getLocalToday(),
  );
  const [newTaskRemindAt, setNewTaskRemindAt] = useState<number | null>(null);
  const [showNewTaskSchedule, setShowNewTaskSchedule] = useState(false);

  const [editingDrafts, setEditingDrafts] = useState<Record<string, string>>({});
  const [incompleteExpanded, setIncompleteExpanded] = useState(true);
  const [completedExpanded, setCompletedExpanded] = useState(false);
  const [openMenuTaskId, setOpenMenuTaskId] = useState<string | null>(null);
  const [openScheduleTaskId, setOpenScheduleTaskId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);

  const [dragState, setDragState] = useState<{
    taskId: string;
    fromIndex: number;
    targetSlot: number;
    deltaY: number;
  } | null>(null);
  const [insertAfterId, setInsertAfterId] = useState<string | null>(null);
  const [inlineInsertText, setInlineInsertText] = useState("");

  const isComposingRef = useRef(false);
  const newTaskInputRef = useRef<HTMLTextAreaElement>(null);
  const inlineInsertInputRef = useRef<HTMLTextAreaElement>(null);
  const taskRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const titleDebounceTimersRef = useRef<Record<string, number>>({});
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const todayRef = useRef(today);
  todayRef.current = today;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    events.onDateChanged((nextToday) => {
      if (!active) return;
      const prevToday = todayRef.current;
      setToday(nextToday);
      setNewTaskDue((prevDue) => (prevDue === prevToday ? nextToday : prevDue));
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
    .filter((t) => t.completedAt === null)
    .sort((a, b) => a.position - b.position);
  const completedTasks = tasks
    .filter((t) => t.completedAt !== null)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));

  // Focus first task input on new draft (PRD 4.1.1 & UI Spec 5.4A)
  useEffect(() => {
    if (isDraft) {
      window.setTimeout(() => newTaskInputRef.current?.focus(), 40);
    }
  }, [isDraft]);

  // Highlight & scroll to located task (if inside completed group, expand it)
  useEffect(() => {
    if (!highlightTaskId) return;
    const isCompletedTarget = completedTasks.some((t) => t.id === highlightTaskId);
    if (isCompletedTarget) {
      setCompletedExpanded(true);
    }
    window.setTimeout(() => {
      const el = taskRowRefs.current[highlightTaskId];
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 60);
  }, [highlightTaskId, completedTasks]);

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

  // Commit top new-task input
  const commitNewTask = async (keepFocus: boolean) => {
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    const due = newTaskDue;
    const remind = newTaskRemindAt;
    const nextDefaultDue = getLocalToday();
    setNewTaskText("");
    setNewTaskDue(nextDefaultDue);
    setNewTaskRemindAt(null);
    try {
      await onAddTasks([
        {
          title: trimmed,
          dueDate: due,
          ...(remind !== null ? { remindAt: remind } : {}),
        },
      ]);
      if (keepFocus) {
        window.setTimeout(() => newTaskInputRef.current?.focus(), 10);
      }
      setIncompleteExpanded(true);
    } catch {
      // Restore draft text on failure so user never loses input
      setNewTaskText(trimmed);
      setNewTaskDue(due);
      setNewTaskRemindAt(remind);
    }
  };

  const handleNewTaskKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !isComposingRef.current && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void commitNewTask(true);
    }
  };

  // Multi-line paste in empty row splits into multiple tasks in order (PRD 4.1.1)
  const handleNewTaskPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (newTaskText.trim().length > 0) return;
    const raw = e.clipboardData.getData("text/plain");
    if (!raw || (!raw.includes("\n") && !raw.includes("\r"))) return;

    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length <= 1) return;

    e.preventDefault();
    const due = newTaskDue;
    setNewTaskDue(getLocalToday());
    setNewTaskRemindAt(null);
    void onAddTasks(
      lines.map((title) => ({
        title,
        dueDate: due,
      })),
    ).then(() => {
      setIncompleteExpanded(true);
      window.setTimeout(() => newTaskInputRef.current?.focus(), 20);
    });
  };

  // Commit inline row inserted after an existing task
  const commitInlineInsert = async (keepAdding: boolean) => {
    const afterId = insertAfterId;
    const trimmed = inlineInsertText.trim();
    if (!trimmed) {
      if (!keepAdding) setInsertAfterId(null);
      return;
    }
    setInlineInsertText("");
    const newId = crypto.randomUUID ? crypto.randomUUID() : `t-${Date.now()}`;
    await onAddTasks([{ id: newId, title: trimmed, dueDate: getLocalToday() }], afterId);
    if (keepAdding) {
      setInsertAfterId(newId);
      window.setTimeout(() => inlineInsertInputRef.current?.focus(), 20);
    } else {
      setInsertAfterId(null);
    }
  };

  const handleInlineInsertPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (inlineInsertText.trim().length > 0) return;
    const raw = e.clipboardData.getData("text/plain");
    if (!raw || (!raw.includes("\n") && !raw.includes("\r"))) return;
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length <= 1) return;

    e.preventDefault();
    const afterId = insertAfterId;
    setInsertAfterId(null);
    setInlineInsertText("");
    const defaultDue = getLocalToday();
    void onAddTasks(
      lines.map((title) => ({ title, dueDate: defaultDue })),
      afterId,
    );
  };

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
      setInsertAfterId(task.id);
      setInlineInsertText("");
      window.setTimeout(() => inlineInsertInputRef.current?.focus(), 20);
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

  const renderTaskRow = (task: Task, index: number, isCompleted: boolean) => {
    const value = editingDrafts[task.id] ?? task.title;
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
      return (
        <div
          key={task.id}
          ref={(el) => {
            taskRowRefs.current[task.id] = el;
          }}
          className={`group relative flex items-start gap-2.5 px-3.5 py-2.5 transition hover:bg-[var(--note-surface)] ${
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
            className="mt-[2px] flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border border-[var(--accent-primary)]/45 bg-[var(--accent-soft)] text-[var(--accent-primary)] transition hover:bg-[var(--accent-primary)] hover:text-[var(--accent-on-primary)]"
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
            className="inline-input min-w-0 flex-1 bg-transparent text-[15px] leading-[22px] text-[var(--note-text-muted)] line-through"
          />

          {/* Show due date only if previously set */}
          {task.dueDate && (
            <span className="mt-[1px] shrink-0 rounded-full bg-[var(--note-surface)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--note-text-muted)] tabular-nums">
              {formatDueDateLabel(task.dueDate, today)}
            </span>
          )}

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
      );
    }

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
          className={`group relative flex items-start gap-2 rounded-[12px] border border-[var(--note-card-border)] bg-[var(--note-card-bg)] px-2.5 py-2 focus-within:border-[var(--accent-primary)]/45 focus-within:bg-[var(--note-card-hover)] ${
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
            className="-ml-1 mt-[1px] flex h-5 w-4 shrink-0 touch-none select-none cursor-grab items-center justify-center rounded text-[var(--note-text-muted)] opacity-35 transition hover:bg-[var(--note-surface)] hover:text-[var(--note-text)] group-hover:opacity-90 active:cursor-grabbing"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </span>

          {/* Sleek Circular Checkbox */}
          <button
            type="button"
            role="checkbox"
            aria-checked={false}
            aria-label={`完成：${task.title}`}
            onClick={() => void onToggleTask(task)}
            className="mt-[2px] flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--note-text-muted)]/60 bg-white/85 transition hover:border-[var(--note-tone-accent)] dark:border-white/30 dark:bg-black/25"
          />

          {/* Auto-Wrapping Task Title */}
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
            className="inline-input min-w-0 flex-1 bg-transparent text-[15px] leading-[22px] text-[var(--note-text)]"
          />

          {/* Unified Date & Reminder Pill (aligned to first line) */}
          <div className="relative shrink-0 pt-[1px]">
            {(() => {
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

              return (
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
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenMenuTaskId(null);
                    setOpenScheduleTaskId(openScheduleTaskId === task.id ? null : task.id);
                  }}
                  className={`flex items-center gap-1 rounded-full transition tabular-nums ${
                    isPendingReminder
                      ? "bg-[#EA580C] px-2.5 py-0.5 text-[11.5px] font-semibold text-white shadow-xs hover:bg-[#C2410C] dark:bg-[#F59E0B] dark:text-[#18191F] dark:hover:bg-[#FBBF24]"
                      : isOverdue
                        ? "bg-[var(--danger-bg)] px-2 py-0.5 text-[12px] font-medium text-[var(--danger-text)]"
                        : pillText
                          ? "border border-[var(--note-card-border)] bg-[var(--note-surface)] px-2 py-0.5 text-[12px] font-medium text-[var(--note-text-secondary)] hover:bg-[var(--note-btn-hover)] hover:text-[var(--note-text)]"
                          : "rounded-[7px] p-1 text-[var(--note-text-muted)] opacity-55 hover:bg-[var(--note-surface)] hover:text-[var(--note-text)] group-hover:opacity-100"
                  }`}
                >
                  {isPendingReminder ? (
                    <BellRing className="h-3 w-3 shrink-0 fill-current" />
                  ) : isNotifiedReminder ? (
                    <Bell className="h-3 w-3 shrink-0" />
                  ) : (
                    <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {pillText && <span>{pillText}</span>}
                </button>
              );
            })()}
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

          {/* Row More Menu */}
          <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              aria-label={`更多任务操作：${task.title}`}
              onClick={() => {
                setOpenScheduleTaskId(null);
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
                width={156}
                onClose={() => setOpenMenuTaskId(null)}
              >
                <div className="p-1 text-[var(--text-primary)]">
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
        {showDropLineAfter && (
          <div className="pointer-events-none absolute -bottom-[4px] left-2 right-2 z-40 h-[2.5px] rounded-full bg-[var(--accent-primary)] shadow-xs" />
        )}

        {/* Inline Insert Row below the pressed-Enter task */}
        {insertAfterId === task.id && (
          <div className="my-1.5 flex items-start gap-2 rounded-[10px] border border-[var(--note-surface-border)] bg-[var(--note-surface-focus)] px-3 py-2 shadow-2xs ring-2 ring-[var(--accent-soft)]">
            <Plus className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
            <AutoResizeTextarea
              ref={inlineInsertInputRef}
              value={inlineInsertText}
              placeholder="输入新待办，回车继续..."
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
              }}
              onChange={(e) => setInlineInsertText(e.target.value.replace(/\r?\n/g, " "))}
              onPaste={handleInlineInsertPaste}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !isComposingRef.current && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void commitInlineInsert(true);
                } else if (e.key === "Escape") {
                  setInsertAfterId(null);
                  setInlineInsertText("");
                }
              }}
              onBlur={() => void commitInlineInsert(false)}
              className="inline-input min-w-0 flex-1 bg-transparent text-[15px] leading-[22px] text-[var(--note-text)] placeholder:text-[var(--note-text-muted)]"
            />
          </div>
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

      {/* Top Add-Task Composer (always reachable below title) */}
      <div
        style={{ boxShadow: "var(--note-card-shadow)" }}
        className="group/add mb-2.5 flex items-start gap-2 rounded-[12px] border border-[var(--note-input-border)] bg-[var(--note-input-bg)] px-2.5 py-2 transition focus-within:border-[var(--accent-primary)] focus-within:shadow-[var(--note-card-shadow-hover)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)] hover:border-[var(--note-tone-accent)]/45"
      >
        <span className="mt-[1px] flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-on-primary)] shadow-2xs transition group-focus-within/add:scale-105">
          <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
        </span>
        <AutoResizeTextarea
          ref={newTaskInputRef}
          value={newTaskText}
          placeholder="添加待办..."
          aria-label="添加待办"
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false;
          }}
          onChange={(e) => setNewTaskText(e.target.value.replace(/\r?\n/g, " "))}
          onKeyDown={handleNewTaskKeyDown}
          onPaste={handleNewTaskPaste}
          onBlur={() => {
            if (!showNewTaskSchedule) {
              void commitNewTask(false);
            }
          }}
          className="inline-input min-w-0 flex-1 bg-transparent text-[15px] leading-[22px] text-[var(--note-text)] placeholder:text-[var(--note-text-muted)]/80"
        />

        {newTaskText.trim().length > 0 && (
          <span className="hidden shrink-0 rounded-[5px] bg-[var(--note-surface)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--note-text-muted)] sm:inline">
            ↵ 回车
          </span>
        )}

        {/* Always-Discoverable Date & Reminder Trigger for New Task */}
        <div className="relative shrink-0 pt-[1px]">
          <button
            type="button"
            aria-label="新任务日期与提醒"
            title="设置截止日期与到点提醒"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              setShowNewTaskSchedule((v) => !v);
            }}
            className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium transition tabular-nums ${
              newTaskRemindAt
                ? "bg-[#EA580C] font-semibold text-white shadow-xs dark:bg-[#F59E0B] dark:text-[#18191F]"
                : newTaskDue
                  ? "border border-[var(--note-tone-accent)]/30 bg-[var(--note-surface)] text-[var(--note-tone-accent)]"
                  : "bg-[var(--note-surface)] text-[var(--note-text-secondary)] hover:bg-[var(--note-btn-hover)] hover:text-[var(--note-text)]"
            }`}
          >
            {newTaskRemindAt ? (
              <>
                <BellRing className="h-3 w-3 shrink-0 fill-current" />
                <span>{formatReminderShort(newTaskRemindAt)}</span>
              </>
            ) : (
              <>
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                <span>{newTaskDue ? formatDueDateLabel(newTaskDue, today) : "时间"}</span>
              </>
            )}
          </button>
          {showNewTaskSchedule && (
            <DateAndReminderPopover
              dueDate={newTaskDue}
              remindAt={newTaskRemindAt}
              onSave={({ dueDate, remindAt }) => {
                setNewTaskDue(dueDate);
                setNewTaskRemindAt(remindAt);
                if (newTaskText.trim().length > 0) {
                  window.setTimeout(() => newTaskInputRef.current?.focus(), 0);
                }
              }}
              onClose={() => setShowNewTaskSchedule(false)}
            />
          )}
        </div>
      </div>

      {/* Empty Hint or Incomplete Group Container */}
      {tasks.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--note-divider)] px-4 py-6 text-center select-none">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--note-surface)] text-[var(--note-tone-accent)]">
            <Sparkles className="h-5 w-5" />
          </span>
          <div className="mt-2.5 text-[14px] font-semibold text-[var(--note-text-secondary)]">
            暂无待办任务
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--note-text-muted)]">
            在上方输入待办，回车即可连续录入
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
            </span>
            {incompleteExpanded ? (
              <ChevronDown className="h-4 w-4 text-[var(--note-text-muted)]" />
            ) : (
              <ChevronRight className="h-4 w-4 text-[var(--note-text-muted)]" />
            )}
          </button>

          {incompleteExpanded && (
            <div className="flex flex-col gap-1.5 border-t border-[var(--note-divider)] p-2">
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
