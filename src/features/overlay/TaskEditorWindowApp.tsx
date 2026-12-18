import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BellRing,
  CalendarDays,
  CheckCircle2,
  Circle,
  FileText,
  Flag,
  ListTodo,
  Loader2,
  PlayCircle,
  X,
} from "lucide-react";
import { MiniCalendar } from "../../components/MiniCalendar";
import { useThemeSettings } from "../../hooks/useThemeSettings";
import { formatLocalDateYMD, getLocalToday, getLocalTomorrow } from "../../lib/date";
import { events, ipc, isTauriRuntime, parseIpcError } from "../../lib/ipc/client";
import { TASK_PRIORITY_OPTIONS } from "../../lib/priority";
import { resolveTaskStatus, TASK_STATUS_OPTIONS } from "../../lib/status";
import { NOTE_COLOR_MAP } from "../../lib/theme";
import type {
  NoteSummary,
  Task,
  TaskEditorContext,
  TaskPriority,
  TaskStatus,
} from "../../types/note";

interface TaskEditorWindowAppProps {
  /** Optional override for tests / non-Tauri previews */
  initialContext?: TaskEditorContext | null;
  onSubmitted?: () => void;
  onClosed?: () => void;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getNextMondayYMD(): string {
  const d = new Date();
  const day = d.getDay();
  const diff = day === 0 ? 1 : 8 - day;
  d.setDate(d.getDate() + diff);
  return formatLocalDateYMD(d);
}

function getDefaultTimeParts(remindAt: number | null): {
  hour: number;
  minute: number;
  remindYmd: string;
} {
  const d = remindAt ? new Date(remindAt) : new Date(Date.now() + 15 * 60 * 1000);
  if (!remindAt) {
    const rem = d.getMinutes() % 5;
    if (rem !== 0) {
      d.setMinutes(d.getMinutes() + (5 - rem), 0, 0);
    }
  }
  return {
    hour: d.getHours(),
    minute: d.getMinutes(),
    remindYmd: formatLocalDateYMD(d),
  };
}

export function TaskEditorWindowApp({
  initialContext = null,
  onSubmitted,
  onClosed,
}: TaskEditorWindowAppProps = {}) {
  useThemeSettings();

  const today = getLocalToday();
  const tomorrow = getLocalTomorrow();
  const nextMonday = getNextMondayYMD();

  const [context, setContext] = useState<TaskEditorContext | null>(initialContext);
  const [loading, setLoading] = useState<boolean>(!initialContext && isTauriRuntime());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorTimerRef = useRef<number | null>(null);

  const showErrorMessage = useCallback((msg: string) => {
    setError(msg);
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
    }
    errorTimerRef.current = window.setTimeout(() => {
      setError(null);
      errorTimerRef.current = null;
    }, 3500);
  }, []);

  const clearErrorMessage = useCallback(() => {
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
    setError(null);
  }, []);

  useEffect(() => {
    return () => {
      if (errorTimerRef.current !== null) {
        window.clearTimeout(errorTimerRef.current);
      }
    };
  }, []);

  const [sourceNoteTitle, setSourceNoteTitle] = useState<string>("");
  const [sourceNoteDot, setSourceNoteDot] = useState<string>("#F5C842");
  const [checklists, setChecklists] = useState<NoteSummary[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<string>("__new__");
  const [newChecklistName, setNewChecklistName] = useState("");
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const [title, setTitle] = useState("");
  const [remark, setRemark] = useState("");
  const [status, setStatus] = useState<TaskStatus>("todo");
  const [priority, setPriority] = useState<TaskPriority>("none");
  const [dueDate, setDueDate] = useState<string | null>(today);
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const initialTime = getDefaultTimeParts(null);
  const [hour, setHour] = useState(initialTime.hour);
  const [minute, setMinute] = useState(initialTime.minute);
  const [showCalendar, setShowCalendar] = useState(false);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const isComposingRef = useRef(false);

  const closeWindow = useCallback(async () => {
    onClosed?.();
    if (isTauriRuntime()) {
      await ipc.closeTaskEditor();
    }
  }, [onClosed]);

  const hydrateFromContext = useCallback(
    async (ctx: TaskEditorContext) => {
      setContext(ctx);
      clearErrorMessage();
      setShowCalendar(false);

      if (ctx.mode === "edit" && ctx.noteId && ctx.taskId) {
        setLoading(true);
        try {
          if (isTauriRuntime()) {
            const detail = await ipc.getNote(ctx.noteId);
            const target = detail.tasks.find((t) => t.id === ctx.taskId);
            if (!target) {
              showErrorMessage("未找到该待办任务，可能已被删除");
              setEditingTask(null);
              return;
            }
            setEditingTask(target);
            setSourceNoteTitle(detail.displayTitle);
            setSourceNoteDot(NOTE_COLOR_MAP[detail.note.color]?.dot ?? "#F5C842");
            setTitle(target.title);
            setRemark(target.remark ?? "");
            const resolvedStatus = resolveTaskStatus(target.status, target.completedAt);
            setStatus(resolvedStatus);
            setPriority(target.priority ?? "none");
            const hasActivePendingReminder =
              resolvedStatus !== "completed" &&
              target.remindAt !== null &&
              target.notifiedAt === null &&
              target.remindAt > Date.now();
            const tp = getDefaultTimeParts(hasActivePendingReminder ? target.remindAt : null);
            setDueDate(target.dueDate ?? (hasActivePendingReminder ? tp.remindYmd : null));
            setReminderEnabled(hasActivePendingReminder);
            setHour(tp.hour);
            setMinute(tp.minute);
          }
        } catch (err) {
          showErrorMessage(parseIpcError(err).message);
        } finally {
          setLoading(false);
          window.setTimeout(() => {
            titleInputRef.current?.focus();
            titleInputRef.current?.select();
          }, 40);
        }
        return;
      }

      // Create mode
      setEditingTask(null);
      setTitle("");
      setRemark("");
      setStatus("todo");
      setPriority("none");
      setDueDate(ctx.defaultDueDate !== undefined ? ctx.defaultDueDate : today);
      setReminderEnabled(false);
      const nextTime = getDefaultTimeParts(null);
      setHour(nextTime.hour);
      setMinute(nextTime.minute);
      setNewChecklistName("");

      try {
        if (ctx.noteId) {
          setSelectedNoteId(ctx.noteId);
          if (ctx.isDraftNote) {
            setSourceNoteTitle(ctx.draftMeta?.name.trim() || "新建清单");
            setSourceNoteDot(
              NOTE_COLOR_MAP[ctx.draftMeta?.color ?? "yellow"]?.dot ?? "#F5C842",
            );
          } else if (isTauriRuntime()) {
            try {
              const detail = await ipc.getNote(ctx.noteId);
              setSourceNoteTitle(detail.displayTitle);
              setSourceNoteDot(NOTE_COLOR_MAP[detail.note.color]?.dot ?? "#F5C842");
            } catch {
              setSourceNoteTitle("");
            }
          }
        } else {
          setSourceNoteTitle("");
          if (isTauriRuntime()) {
            setLoading(true);
            try {
              const notes = await ipc.listNotes({ partition: "all", limit: 200 });
              const activeChecklists = notes.items.filter((n) => n.kind === "checklist");
              setChecklists(activeChecklists);
              setSelectedNoteId(activeChecklists[0]?.id ?? "__new__");
            } catch {
              setChecklists([]);
              setSelectedNoteId("__new__");
            }
          } else {
            setSelectedNoteId("__new__");
          }
        }
      } finally {
        setLoading(false);
      }

      window.setTimeout(() => titleInputRef.current?.focus(), 40);
    },
    [today, clearErrorMessage, showErrorMessage],
  );

  useEffect(() => {
    if (initialContext) {
      void hydrateFromContext(initialContext);
      return;
    }
    if (!isTauriRuntime()) return;

    let active = true;
    let unlisten: (() => void) | null = null;

    ipc
      .getTaskEditorContext()
      .then((ctx) => {
        if (!active) return;
        if (ctx) {
          void hydrateFromContext(ctx);
        } else {
          void hydrateFromContext({
            mode: "create",
            noteId: null,
            taskId: null,
            defaultDueDate: getLocalToday(),
          });
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    events
      .onTaskEditorContext((ctx) => {
        if (active) {
          void hydrateFromContext(ctx);
        }
      })
      .then((u) => {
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
  }, [initialContext, hydrateFromContext]);

  useEffect(() => {
    if (!reminderEnabled || !isTauriRuntime()) return;
    void ipc.requestNotificationPermission().catch(() => {});
  }, [reminderEnabled]);

  const handleSubmit = useCallback(async () => {
    if (saving) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      showErrorMessage("请输入待办内容");
      titleInputRef.current?.focus();
      return;
    }

    clearErrorMessage();
    setSaving(true);
    try {
      const trimmedRemark = remark.trim();
      let finalDueDate = dueDate;
      let finalRemindAt: number | null | undefined = null;

      if (status !== "completed" && reminderEnabled) {
        const effectiveDate = dueDate ?? today;
        finalDueDate = effectiveDate;
        const localStr = `${effectiveDate}T${pad2(hour)}:${pad2(minute)}`;

        if (isTauriRuntime()) {
          const validated = await ipc.validateReminderTime(localStr);
          finalRemindAt = validated.utcMs;
        } else {
          const parsed = new Date(localStr).getTime();
          if (Number.isNaN(parsed) || parsed <= Date.now()) {
            showErrorMessage("提醒时间需晚于当前时间");
            setSaving(false);
            return;
          }
          finalRemindAt = parsed;
        }
      } else if (
        context?.mode === "edit" &&
        editingTask &&
        editingTask.notifiedAt !== null &&
        status !== "completed"
      ) {
        // Preserve already-notified reminder record unless user sets a new reminder or completes the task
        finalRemindAt = undefined;
      }

      const activeCtx = context ?? {
        mode: "create" as const,
        noteId: null,
        taskId: null,
      };

      if (isTauriRuntime()) {
        if (activeCtx.mode === "edit" && activeCtx.taskId && editingTask) {
          const buildPatch = (expectedRevision: number) => ({
            taskId: activeCtx.taskId!,
            expectedRevision,
            title: trimmedTitle,
            remark: trimmedRemark,
            priority,
            status,
            dueDate: finalDueDate,
            ...(finalRemindAt !== undefined ? { remindAt: finalRemindAt } : {}),
          });
          try {
            await ipc.patchTask(buildPatch(editingTask.revision));
          } catch (err) {
            const parsed = parseIpcError(err);
            const latestTask = parsed.latest?.tasks.find((t) => t.id === activeCtx.taskId);
            if (parsed.code === "CONFLICT" && latestTask) {
              await ipc.patchTask(buildPatch(latestTask.revision));
            } else {
              throw err;
            }
          }
        } else {
          const newTask = {
            title: trimmedTitle,
            ...(trimmedRemark ? { remark: trimmedRemark } : {}),
            ...(priority !== "none" ? { priority } : {}),
            ...(status !== "todo" ? { status } : {}),
            dueDate: finalDueDate,
            ...(finalRemindAt != null ? { remindAt: finalRemindAt } : {}),
          };

          if (activeCtx.noteId && activeCtx.isDraftNote) {
            const meta = activeCtx.draftMeta;
            await ipc.createNote({
              id: activeCtx.noteId,
              kind: "checklist",
              name: meta?.name ?? "",
              color: meta?.color ?? "yellow",
              tasks: [newTask],
              windowState: {
                isOpen: true,
                pinned: meta?.pinned ?? false,
                collapsed: meta?.collapsed ?? false,
                opacity: meta?.opacity ?? 1,
              },
            });
          } else if (activeCtx.noteId || (selectedNoteId && selectedNoteId !== "__new__")) {
            const targetNoteId = activeCtx.noteId ?? selectedNoteId;
            const latest = await ipc.getNote(targetNoteId);
            await ipc.addTasks({
              noteId: targetNoteId,
              expectedNoteRevision: latest.note.revision,
              tasks: [newTask],
            });
          } else {
            const settings = await ipc.getSettings().catch(() => null);
            await ipc.createNote({
              kind: "checklist",
              name: newChecklistName.trim(),
              color: settings?.defaultNoteColor ?? "yellow",
              tasks: [newTask],
              windowState: {
                isOpen: false,
                opacity: settings?.defaultNoteOpacity ?? 1,
              },
            });
          }
        }
      }

      onSubmitted?.();
      await closeWindow();
    } catch (err) {
      showErrorMessage(parseIpcError(err).message);
    } finally {
      setSaving(false);
    }
  }, [
    saving,
    title,
    remark,
    dueDate,
    status,
    reminderEnabled,
    today,
    hour,
    minute,
    context,
    editingTask,
    priority,
    selectedNoteId,
    newChecklistName,
    onSubmitted,
    closeWindow,
    clearErrorMessage,
    showErrorMessage,
  ]);

  // Global keyboard shortcuts: Esc closes, Cmd/Ctrl+Enter submits
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (showCalendar) {
          setShowCalendar(false);
        } else {
          void closeWindow();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        void handleSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCalendar, closeWindow, handleSubmit]);

  const applyQuickReminder = (minutesFromNow: number) => {
    const d = new Date(Date.now() + minutesFromNow * 60 * 1000);
    clearErrorMessage();
    setDueDate(formatLocalDateYMD(d));
    setReminderEnabled(true);
    setHour(d.getHours());
    setMinute(d.getMinutes());
  };

  const isEdit = context?.mode === "edit";
  const showChecklistPicker = !isEdit && !context?.noteId;
  const isCustomDate =
    dueDate !== null && dueDate !== today && dueDate !== tomorrow && dueDate !== nextMonday;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[var(--shadow-floating)] dark:border-white/15">
      {/* Floating Top-Center Message Toast (always visible regardless of scroll) */}
      {error && (
        <div className="pointer-events-none fixed inset-x-4 top-[54px] z-50 flex justify-center">
          <div
            role="alert"
            className="pointer-events-auto flex max-w-full items-center gap-2 rounded-[10px] border border-[var(--danger-text)]/25 bg-[var(--bg-elevated)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--danger-text)] shadow-[var(--shadow-floating)] dark:border-[var(--danger-text)]/35"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{error}</span>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={clearErrorMessage}
              className="ml-0.5 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* Draggable Header */}
      <header
        data-tauri-drag-region
        className="flex h-[48px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 select-none"
      >
        <div data-tauri-drag-region className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
            <ListTodo className="h-3.5 w-3.5" />
          </span>
          <h1 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
            {isEdit ? "编辑待办" : "添加待办"}
          </h1>
          {sourceNoteTitle && (
            <span className="inline-flex max-w-[170px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11.5px] text-[var(--text-secondary)]">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: sourceNoteDot }}
              />
              <span className="truncate">{sourceNoteTitle}</span>
            </span>
          )}
        </div>

        <button
          type="button"
          aria-label="关闭窗口"
          title="关闭 (Esc)"
          onClick={() => void closeWindow()}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* Scrollable Form Body */}
      <div className="thin-scrollbar flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-[13px] text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在加载...</span>
          </div>
        ) : (
          <>
            {/* Task Title */}
            <div>
              <label
                htmlFor="task-editor-title"
                className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
              >
                待办内容
              </label>
              <input
                id="task-editor-title"
                ref={titleInputRef}
                type="text"
                value={title}
                placeholder="准备做什么？"
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isComposingRef.current = false;
                  setTitle(e.currentTarget.value);
                }}
                onChange={(e) => {
                  clearErrorMessage();
                  setTitle(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !isComposingRef.current &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void handleSubmit();
                  }
                }}
                className="h-10 w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[15px] font-medium text-[var(--text-primary)] placeholder:font-normal placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)]"
              />
            </div>

            {/* Remark */}
            <div>
              <label
                htmlFor="task-editor-remark"
                className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]"
              >
                <FileText className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>备注（可选）</span>
              </label>
              <textarea
                id="task-editor-remark"
                rows={5}
                value={remark}
                placeholder="补充背景说明、执行步骤或链接..."
                onChange={(e) => setRemark(e.target.value)}
                className="thin-scrollbar min-h-[120px] w-full resize-y rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5 text-[13.5px] leading-[20px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)]"
              />
            </div>

            {/* Status & Priority */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
                  状态
                </div>
                <div
                  role="radiogroup"
                  aria-label="任务状态"
                  className="grid grid-cols-3 gap-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1"
                >
                  {TASK_STATUS_OPTIONS.map((opt) => {
                    const active = status === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setStatus(opt.key);
                          if (opt.key === "completed") {
                            setReminderEnabled(false);
                          }
                        }}
                        className={`flex items-center justify-center gap-1 rounded-[7px] py-1.5 text-[12px] font-medium transition ${
                          active
                            ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs ring-1 ring-[var(--accent-primary)]/40"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.key === "in_progress" ? (
                          <PlayCircle className={`h-3.5 w-3.5 shrink-0 ${opt.colorClass}`} />
                        ) : opt.key === "completed" ? (
                          <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${opt.colorClass}`} />
                        ) : (
                          <Circle className={`h-3.5 w-3.5 shrink-0 ${opt.colorClass}`} />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
                  优先级
                </div>
                <div
                  role="radiogroup"
                  aria-label="任务优先级"
                  className="grid grid-cols-4 gap-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1"
                >
                  {TASK_PRIORITY_OPTIONS.map((opt) => {
                    const active = priority === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        title={opt.label}
                        onClick={() => setPriority(opt.key)}
                        className={`flex items-center justify-center gap-1 rounded-[7px] py-1.5 text-[12px] font-medium transition ${
                          active
                            ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs ring-1 ring-[var(--accent-primary)]/40"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Flag
                          className={`h-3 w-3 shrink-0 ${opt.colorClass} ${
                            opt.key !== "none" ? "fill-current" : ""
                          }`}
                        />
                        <span>{opt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Checklist Picker (when opened from Main Window TodoView) */}
            {showChecklistPicker && (
              <div>
                <label
                  htmlFor="task-editor-checklist"
                  className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                >
                  添加到清单
                </label>
                <div className="flex flex-col gap-2">
                  <select
                    id="task-editor-checklist"
                    value={selectedNoteId}
                    onChange={(e) => setSelectedNoteId(e.target.value)}
                    className="h-9 w-full rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 text-[13px] text-[var(--text-primary)]"
                  >
                    {checklists.map((note) => (
                      <option key={note.id} value={note.id}>
                        {note.displayTitle}
                      </option>
                    ))}
                    <option value="__new__">+ 新建清单</option>
                  </select>

                  {selectedNoteId === "__new__" && (
                    <input
                      type="text"
                      value={newChecklistName}
                      onChange={(e) => setNewChecklistName(e.target.value)}
                      placeholder="新清单名称（可选，留空自动使用任务标题）"
                      aria-label="新清单名称"
                      className="h-9 w-full rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  )}
                </div>
              </div>
            )}

            {/* Due Date & Reminder Section */}
            <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-input)]/70 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  截止日期与提醒
                </span>
                {dueDate && (
                  <span className="text-[11.5px] font-medium text-[var(--text-muted)] tabular-nums">
                    {dueDate}
                  </span>
                )}
              </div>

              {/* Date Preset Pills */}
              <div className="grid grid-cols-5 gap-1">
                {[
                  { key: today, label: "今天" },
                  { key: tomorrow, label: "明天" },
                  { key: nextMonday, label: "下周一" },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => {
                      clearErrorMessage();
                      setDueDate(opt.key);
                      setShowCalendar(false);
                    }}
                    className={`rounded-[8px] border py-1.5 text-[12px] font-medium transition ${
                      dueDate === opt.key
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowCalendar((v) => !v)}
                  className={`flex items-center justify-center gap-1 rounded-[8px] border py-1.5 text-[12px] font-medium tabular-nums transition ${
                    showCalendar || isCustomDate
                      ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                  }`}
                >
                  <CalendarDays className="h-3 w-3 shrink-0" />
                  <span>{isCustomDate && dueDate ? dueDate.slice(5) : "日历"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearErrorMessage();
                    setDueDate(null);
                    setReminderEnabled(false);
                    setShowCalendar(false);
                  }}
                  className={`rounded-[8px] border py-1.5 text-[12px] font-medium transition ${
                    dueDate === null
                      ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  无日期
                </button>
              </div>

              {/* Inline Mini Calendar */}
              {showCalendar && (
                <div className="mt-2.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                  <MiniCalendar
                    compact
                    value={dueDate}
                    onSelect={(ymd) => {
                      clearErrorMessage();
                      setDueDate(ymd);
                      setShowCalendar(false);
                    }}
                  />
                </div>
              )}

              {/* Reminder Toggle & Time Picker */}
              <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2.5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={status === "completed"}
                    onClick={() => {
                      clearErrorMessage();
                      const next = !reminderEnabled;
                      setReminderEnabled(next);
                      if (next && !dueDate) setDueDate(today);
                    }}
                    className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)] disabled:opacity-50"
                  >
                    <BellRing
                      className={`h-3.5 w-3.5 transition ${
                        reminderEnabled
                          ? "fill-[#EA580C] text-[#EA580C] dark:fill-[#F59E0B] dark:text-[#F59E0B]"
                          : "text-[var(--text-muted)]"
                      }`}
                    />
                    <span>到点提醒</span>
                    {status === "completed" ? (
                      <span className="text-[11px] font-normal text-[var(--text-muted)]">
                        （已完成不提醒）
                      </span>
                    ) : (
                      reminderEnabled && (
                        <span className="rounded-full bg-[#EA580C]/12 px-2 py-0.5 text-[11px] font-medium text-[#EA580C] tabular-nums dark:bg-[#F59E0B]/18 dark:text-[#FBBF24]">
                          {(dueDate ?? today) === today
                            ? "今天"
                            : (dueDate ?? today) === tomorrow
                              ? "明天"
                              : (dueDate ?? today).slice(5)}{" "}
                          {pad2(hour)}:{pad2(minute)}
                        </span>
                      )
                    )}
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={reminderEnabled}
                    aria-label="开启到点提醒"
                    disabled={status === "completed"}
                    onClick={() => {
                      clearErrorMessage();
                      const next = !reminderEnabled;
                      setReminderEnabled(next);
                      if (next && !dueDate) setDueDate(today);
                    }}
                    className={`relative h-[18px] w-8 rounded-full transition-colors disabled:opacity-40 ${
                      reminderEnabled
                        ? "bg-[#EA580C] dark:bg-[#F59E0B]"
                        : "bg-[var(--border-strong)]"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                        reminderEnabled ? "translate-x-3.5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                {status !== "completed" &&
                  (reminderEnabled ? (
                    <div className="mt-2.5 flex flex-col gap-2">
                      {/* Clear Hour & Minute Selectors */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] text-[var(--text-secondary)]">
                          提醒时间
                        </span>
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label="提醒小时"
                            value={hour}
                            onChange={(e) => {
                              clearErrorMessage();
                              setHour(Number(e.target.value));
                            }}
                            className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[13px] font-semibold text-[var(--text-primary)] tabular-nums focus:border-[var(--accent-primary)]"
                          >
                            {Array.from({ length: 24 }, (_, h) => (
                              <option key={h} value={h}>
                                {pad2(h)} 时
                              </option>
                            ))}
                          </select>
                          <span className="text-[13px] font-bold text-[var(--text-muted)]">:</span>
                          <select
                            aria-label="提醒分钟"
                            value={minute}
                            onChange={(e) => {
                              clearErrorMessage();
                              setMinute(Number(e.target.value));
                            }}
                            className="h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[13px] font-semibold text-[var(--text-primary)] tabular-nums focus:border-[var(--accent-primary)]"
                          >
                            {Array.from({ length: 60 }, (_, m) => (
                              <option key={m} value={m}>
                                {pad2(m)} 分
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Quick Relative Presets */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="shrink-0 text-[12px] text-[var(--text-secondary)]">
                          快捷设置
                        </span>
                        <div className="grid flex-1 grid-cols-4 gap-1">
                          {[
                            { mins: 5, label: "5分钟后" },
                            { mins: 15, label: "15分钟后" },
                            { mins: 30, label: "30分钟后" },
                            { mins: 60, label: "1小时后" },
                          ].map((preset) => (
                            <button
                              key={preset.mins}
                              type="button"
                              onClick={() => applyQuickReminder(preset.mins)}
                              className="rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent-primary)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyQuickReminder(5)}
                        className="rounded-[7px] bg-[var(--bg-surface)] py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
                      >
                        5分钟后提醒
                      </button>
                      <button
                        type="button"
                        onClick={() => applyQuickReminder(30)}
                        className="rounded-[7px] bg-[var(--bg-surface)] py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
                      >
                        30分钟后提醒
                      </button>
                      <button
                        type="button"
                        onClick={() => applyQuickReminder(60)}
                        className="rounded-[7px] bg-[var(--bg-surface)] py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
                      >
                        1小时后提醒
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Footer Actions */}
      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-3">
        <span className="text-[11.5px] text-[var(--text-muted)]">
          ⌘/Ctrl+↵ 提交 · Esc 关闭
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void closeWindow()}
            className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void handleSubmit()}
            className="flex items-center gap-1.5 rounded-[9px] bg-[var(--accent-primary)] px-4 py-1.5 text-[13px] font-medium text-[var(--accent-on-primary)] transition hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{isEdit ? "保存修改" : "添加待办"}</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
