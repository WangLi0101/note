import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckSquare,
  FileText,
  HardDrive,
  Palette,
  Plus,
  RefreshCw,
  Search,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { AppearancePopover } from "../../components/AppearancePopover";
import { UndoToastBanner } from "../../components/UndoToastBanner";
import { useThemeSettings } from "../../hooks/useThemeSettings";
import { formatShortcut, getLocalToday, isMacOS } from "../../lib/date";
import { events, ipc, isTauriRuntime, parseIpcError } from "../../lib/ipc/client";
import type {
  NoteColor,
  NoteListResult,
  NoteSummary,
  PreviewTask,
  TaskFilter,
  TaskListResult,
  TaskPriority,
  TaskStatus,
  TaskWithNote,
} from "../../types/note";
import { NotesGridView } from "../notes/NotesGridView";
import { TodoView } from "../tasks/TodoView";

type MainTab = "todo" | "all" | "trash";

interface ActiveToast {
  id: number;
  message: string;
  actionLabel?: string;
  actionIcon?: "undo" | "open";
  durationMs: number;
  onAction?: () => void;
}

export function MainApp() {
  const { settings, updateSettings } = useThemeSettings();

  const initialParams = new URLSearchParams(window.location.search);
  const initialTab = (initialParams.get("tab") as MainTab | null) ?? "todo";
  const initialFocusSearch = initialParams.get("focusSearch") === "1";

  const [tab, setTab] = useState<MainTab>(
    initialTab === "all" || initialTab === "trash" ? initialTab : "todo",
  );
  const [taskFilter, setTaskFilter] = useState<TaskFilter>("today");
  const [keyword, setKeyword] = useState("");

  const [taskResult, setTaskResult] = useState<TaskListResult | null>(null);
  const [notesResult, setNotesResult] = useState<NoteListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);

  const [showAppearance, setShowAppearance] = useState(false);
  const [toast, setToast] = useState<ActiveToast | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const mac = isMacOS();

  const fetchData = useCallback(async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    try {
      setReadError(null);
      const trimmed = keyword.trim();
      const [tasksRes, notesRes] = await Promise.all([
        ipc.listTasks({
          filter: taskFilter,
          keyword: trimmed || undefined,
        }),
        ipc.listNotes({
          partition: tab === "trash" ? "trash" : "all",
          keyword: trimmed || undefined,
        }),
      ]);
      setTaskResult(tasksRes);
      setNotesResult(notesRes);
    } catch (err) {
      setReadError(parseIpcError(err).message || "读取数据失败，请重试");
    } finally {
      setLoading(false);
    }
  }, [tab, taskFilter, keyword]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (initialFocusSearch) {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [initialFocusSearch]);

  // Subscribe to backend events (note-changed, date-changed, main-navigate, undo-toast)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const unlisteners: (() => void)[] = [];

    events.onNoteChanged(() => {
      void fetchData();
    }).then((u) => unlisteners.push(u));

    events.onDateChanged(() => {
      void fetchData();
    }).then((u) => unlisteners.push(u));

    events.onMainNavigate(({ tab: targetTab, focusSearch }) => {
      if (targetTab === "todo" || targetTab === "all" || targetTab === "trash") {
        setTab(targetTab);
      }
      if (focusSearch) {
        window.setTimeout(() => searchInputRef.current?.focus(), 50);
      }
    }).then((u) => unlisteners.push(u));

    events.onUndoToast((payload) => {
      setToast({
        id: Date.now(),
        message: `“${payload.title}”已移至回收站`,
        actionLabel: "撤销",
        actionIcon: "undo",
        durationMs: payload.durationMs || 5000,
        onAction: async () => {
          setToast(null);
          await ipc.restoreNote({ noteId: payload.noteId, mode: "undo" });
          await fetchData();
        },
      });
    }).then((u) => unlisteners.push(u));

    const onWindowFocus = () => {
      void fetchData();
    };
    window.addEventListener("focus", onWindowFocus);

    return () => {
      window.removeEventListener("focus", onWindowFocus);
      unlisteners.forEach((u) => u());
    };
  }, [fetchData]);

  const handleCreateNote = useCallback(
    async (kind: "checklist" | "text") => {
      if (!isTauriRuntime()) return;
      try {
        await ipc.openDraftNote({
          kind,
          color: settings.defaultNoteColor,
          opacity: settings.defaultNoteOpacity,
          defaultDueDate: kind === "checklist" ? getLocalToday() : null,
        });
      } catch (err) {
        setToast({
          id: Date.now(),
          message: parseIpcError(err).message,
          durationMs: 3500,
        });
      }
    },
    [settings.defaultNoteColor, settings.defaultNoteOpacity],
  );

  // In-app keyboard shortcuts (PRD F06)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = mac ? e.metaKey : e.ctrlKey;
      if (!mod) return;
      const lower = e.key.toLowerCase();

      if (lower === "n" && !e.shiftKey) {
        e.preventDefault();
        void handleCreateNote("checklist");
      } else if (lower === "n" && e.shiftKey) {
        e.preventDefault();
        void handleCreateNote("text");
      } else if (lower === "f" && e.shiftKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (lower === "w") {
        e.preventDefault();
        void ipc.closeCurrentWindow();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mac, handleCreateNote]);

  const handleToggleTask = async (item: TaskWithNote) => {
    try {
      await ipc.patchTask({
        taskId: item.task.id,
        expectedRevision: item.task.revision,
        completed: item.task.completedAt === null,
      });
      await fetchData();
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
      await fetchData();
    }
  };

  const handleUpdateSchedule = async (
    item: TaskWithNote,
    schedule: { dueDate: string | null; remindAt: number | null },
  ) => {
    try {
      await ipc.patchTask({
        taskId: item.task.id,
        expectedRevision: item.task.revision,
        dueDate: schedule.dueDate,
        remindAt: schedule.remindAt,
      });
      await fetchData();
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
      await fetchData();
    }
  };

  const handleOpenAddTask = async () => {
    if (!isTauriRuntime()) return;
    try {
      await ipc.openTaskEditor({
        mode: "create",
        noteId: null,
        taskId: null,
        isDraftNote: false,
        defaultDueDate: getLocalToday(),
      });
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
    }
  };

  const handleOpenEditTask = async (item: TaskWithNote) => {
    if (!isTauriRuntime()) return;
    try {
      await ipc.openTaskEditor({
        mode: "edit",
        noteId: item.task.noteId,
        taskId: item.task.id,
        isDraftNote: false,
      });
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
    }
  };

  const handleUpdatePriority = async (item: TaskWithNote, priority: TaskPriority) => {
    try {
      await ipc.patchTask({
        taskId: item.task.id,
        expectedRevision: item.task.revision,
        priority,
      });
      await fetchData();
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
      await fetchData();
    }
  };

  const handleUpdateStatus = async (item: TaskWithNote, status: TaskStatus) => {
    try {
      await ipc.patchTask({
        taskId: item.task.id,
        expectedRevision: item.task.revision,
        status,
      });
      await fetchData();
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
      await fetchData();
    }
  };

  const handleTogglePreviewTask = async (task: PreviewTask) => {
    try {
      await ipc.patchTask({
        taskId: task.id,
        expectedRevision: task.revision,
        completed: !task.completed,
      });
      await fetchData();
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
      await fetchData();
    }
  };

  const handleChangeColor = async (note: NoteSummary, color: NoteColor) => {
    try {
      await ipc.patchNote({
        noteId: note.id,
        expectedRevision: note.revision,
        color,
      });
      await fetchData();
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
      await fetchData();
    }
  };

  const handleExportNote = async (noteId: string) => {
    try {
      const res = await ipc.exportNote(noteId);
      if (res.status === "saved") {
        setToast({
          id: Date.now(),
          message: "已导出为文本文件",
          durationMs: 3000,
        });
      }
    } catch (err) {
      setToast({
        id: Date.now(),
        message: `导出失败：${parseIpcError(err).message}`,
        durationMs: 4000,
      });
    }
  };

  const handleTrashNote = async (note: NoteSummary) => {
    try {
      await ipc.trashNote({ noteId: note.id, expectedRevision: note.revision });
      await fetchData();
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 4000,
      });
    }
  };

  const handleRestoreNote = async (note: NoteSummary) => {
    try {
      await ipc.restoreNote({ noteId: note.id, mode: "fromtrash" });
      await fetchData();
      setToast({
        id: Date.now(),
        message: `已恢复“${note.displayTitle}”`,
        actionLabel: "打开",
        actionIcon: "open",
        durationMs: 5000,
        onAction: () => {
          setToast(null);
          void ipc.openNote({ noteId: note.id });
        },
      });
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
    }
  };

  const handlePurgeNote = async (note: NoteSummary) => {
    try {
      await ipc.purgeNote({ noteId: note.id, confirmed: true });
      await fetchData();
      setToast({
        id: Date.now(),
        message: "已永久删除",
        durationMs: 3000,
      });
    } catch (err) {
      setToast({
        id: Date.now(),
        message: parseIpcError(err).message,
        durationMs: 3500,
      });
    }
  };

  const searchPlaceholder =
    tab === "todo"
      ? "搜索任务、备注或所属清单..."
      : tab === "all"
        ? "搜索便签墙..."
        : "搜索回收站...";

  const todayBadge = taskResult?.counts.todayTotal ?? 0;
  const activeCount = notesResult?.activeCount ?? 0;
  const trashCount = notesResult?.trashCount ?? 0;

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Left Navigation Sidebar (220px fixed) */}
      <aside className="flex w-[220px] shrink-0 flex-col justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none">
        <div>
          {/* Brand Area (with macOS traffic light safe top drag region) */}
          <div
            data-tauri-drag-region
            className={`flex items-center gap-2.5 px-5 ${mac ? "h-[74px] pt-6" : "h-[64px]"}`}
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--accent-primary)] text-[var(--accent-on-primary)] shadow-sm">
              <StickyNote className="h-[18px] w-[18px]" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <div className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                轻签 Note
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">本地离线桌面便签</div>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav aria-label="主视图导航" className="mt-2 px-3">
            <div className="mb-1.5 px-2.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              视图
            </div>
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => setTab("todo")}
                className={`flex items-center justify-between rounded-[10px] px-3 py-2 text-[13.5px] transition ${
                  tab === "todo"
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <CheckSquare className="h-[17px] w-[17px]" strokeWidth={1.75} />
                  待办日程
                </span>
                {todayBadge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold tabular-nums ${
                      tab === "todo"
                        ? "bg-[var(--accent-primary)] text-[var(--accent-on-primary)]"
                        : "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                    }`}
                  >
                    {todayBadge}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTab("all")}
                className={`flex items-center justify-between rounded-[10px] px-3 py-2 text-[13.5px] transition ${
                  tab === "all"
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <StickyNote className="h-[17px] w-[17px]" strokeWidth={1.75} />
                  便签墙
                </span>
                <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                  {activeCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab("trash")}
                className={`flex items-center justify-between rounded-[10px] px-3 py-2 text-[13.5px] transition ${
                  tab === "trash"
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Trash2 className="h-[17px] w-[17px]" strokeWidth={1.75} />
                  回收站
                </span>
                {trashCount > 0 && (
                  <span className="rounded-full bg-[var(--danger-bg)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--danger-text)] tabular-nums">
                    {trashCount}
                  </span>
                )}
              </button>
            </div>
          </nav>
        </div>

        {/* Minimal Offline Privacy Indicator */}
        <div className="border-t border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-muted)] whitespace-nowrap">
            <HardDrive className="h-3.5 w-3.5 shrink-0" />
            <span>数据仅保存在本机</span>
          </div>
        </div>
      </aside>

      {/* Right Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Toolbar (64px) */}
        <header
          data-tauri-drag-region
          className="flex h-[64px] shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-6"
        >
          {/* Centered Search Bar */}
          <div className="relative flex-1 max-w-[420px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label="搜索"
              className="h-9 w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-input)] pl-9 pr-16 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)]"
            />
            {keyword ? (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => {
                  setKeyword("");
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-sans text-[10.5px] text-[var(--text-muted)]">
                {formatShortcut("search")}
              </kbd>
            )}
          </div>

          {/* Right Action Controls */}
          <div className="flex shrink-0 items-center gap-2">
            {/* Direct Dual Creation CTAs (Checklist + Text Note) */}
            <button
              type="button"
              title={`新建清单便签 (${formatShortcut("newChecklist")})`}
              onClick={() => void handleCreateNote("checklist")}
              className={`flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] font-medium transition ${
                tab === "todo"
                  ? "bg-[var(--accent-primary)] text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              <Plus className="h-4 w-4" strokeWidth={2.2} />
              <span>新建清单</span>
            </button>

            <button
              type="button"
              title={`新建文本便签 (${formatShortcut("newText")})`}
              onClick={() => void handleCreateNote("text")}
              className={`flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] font-medium transition ${
                tab === "all"
                  ? "bg-[var(--accent-primary)] text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              <FileText className="h-3.5 w-3.5" strokeWidth={2} />
              <span>文本便签</span>
            </button>

            {/* Appearance Popover Trigger */}
            <div className="relative">
              <button
                type="button"
                aria-label="外观设置"
                title="外观与主题色"
                onClick={() => setShowAppearance((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                <Palette className="h-4 w-4" />
              </button>
              {showAppearance && (
                <AppearancePopover
                  settings={settings}
                  onUpdate={(patch) => void updateSettings(patch)}
                  onClose={() => setShowAppearance(false)}
                />
              )}
            </div>
          </div>
        </header>

        {/* Read Failure Recovery Banner (PRD F02) */}
        {readError && (
          <div className="flex items-center justify-between border-b border-[var(--danger-bg)] bg-[var(--danger-bg)] px-6 py-2.5 text-[13px] text-[var(--danger-text)]">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4" />
              数据读取失败：{readError}（已保留原本地数据，不会覆盖）
            </span>
            <button
              type="button"
              onClick={() => void fetchData()}
              className="flex items-center gap-1 rounded-[8px] bg-[var(--danger-text)] px-3 py-1 text-[12px] font-medium text-white hover:opacity-90"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试
            </button>
          </div>
        )}

        {/* Scrollable Content Canvas */}
        <main className="thin-scrollbar relative flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-[1280px]">
            {tab === "todo" ? (
              <TodoView
                data={taskResult}
                filter={taskFilter}
                keyword={keyword}
                loading={loading}
                onFilterChange={setTaskFilter}
                onOpenAddTask={() => void handleOpenAddTask()}
                onOpenEditTask={(item) => void handleOpenEditTask(item)}
                onToggleTask={handleToggleTask}
                onUpdateSchedule={handleUpdateSchedule}
                onUpdatePriority={handleUpdatePriority}
                onUpdateStatus={handleUpdateStatus}
                onLocateTask={(noteId, taskId) => {
                  void ipc.openNote({ noteId, highlightTaskId: taskId });
                }}
                onCreateChecklist={() => void handleCreateNote("checklist")}
                onClearSearch={() => setKeyword("")}
                onSwitchToAllNotes={() => setTab("all")}
              />
            ) : (
              <NotesGridView
                partition={tab === "trash" ? "trash" : "all"}
                items={notesResult?.items ?? []}
                keyword={keyword}
                loading={loading}
                onOpenNote={(noteId) => void ipc.openNote({ noteId })}
                onTogglePreviewTask={handleTogglePreviewTask}
                onChangeColor={handleChangeColor}
                onMoveToPrimary={async (noteId) => {
                  await ipc.moveNoteToPrimaryScreen(noteId);
                  setToast({
                    id: Date.now(),
                    message: "已将便签移回主屏幕",
                    durationMs: 2500,
                  });
                }}
                onExportNote={handleExportNote}
                onTrashNote={handleTrashNote}
                onRestoreNote={handleRestoreNote}
                onPurgeNote={handlePurgeNote}
                onCreateNote={(kind) => void handleCreateNote(kind)}
                onClearSearch={() => setKeyword("")}
                onSwitchPartition={(target) => setTab(target)}
              />
            )}
          </div>
        </main>
      </div>

      {/* Bottom Centered Undo / Status Toast inside Main Window */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2">
          <UndoToastBanner
            key={toast.id}
            message={toast.message}
            actionLabel={toast.actionLabel}
            actionIcon={toast.actionIcon}
            durationMs={toast.durationMs}
            onAction={toast.onAction}
            onDismiss={() => setToast(null)}
          />
        </div>
      )}
    </div>
  );
}
