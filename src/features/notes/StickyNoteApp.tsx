import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCheck,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Copy,
  Download,
  FileText,
  List,
  ListTodo,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pin,
  Plus,
  RefreshCw,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { FloatingPopover } from "../../components/FloatingPopover";
import { OpacitySlider } from "../../components/OpacitySlider";
import { useSaveQueue } from "../../hooks/useSaveQueue";
import { useThemeSettings } from "../../hooks/useThemeSettings";
import { getLocalToday, isMacOS } from "../../lib/date";
import { events, ipc, isTauriRuntime, parseIpcError } from "../../lib/ipc/client";
import {
  clampNoteOpacity,
  DEFAULT_NOTE_OPACITY,
  NOTE_COLORS,
  NOTE_OPACITY_PRESETS,
} from "../../lib/theme";
import type {
  NoteColor,
  NoteDetail,
  NoteKind,
  Task,
  TaskPriority,
  TaskStatus,
} from "../../types/note";
import { getPriorityMeta } from "../../lib/priority";
import { resolveTaskStatus } from "../../lib/status";
import { ChecklistEditor } from "../tasks/ChecklistEditor";
import { TextNoteEditor } from "./TextNoteEditor";

function deriveDisplayTitle(kind: NoteKind, name: string, body: string, tasks: Task[]): string {
  if (kind === "checklist") {
    if (name.trim()) return name.trim();
    const first = tasks[0];
    if (first && first.title.trim()) return first.title.trim();
    return "空白清单";
  }
  for (const line of body.split(/\r?\n/)) {
    if (line.trim()) return line.trim();
  }
  return "空白便签";
}

export function StickyNoteApp() {
  useThemeSettings();

  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const noteId = params.get("id") ?? "draft-local";
  const initialDraft = params.get("draft") === "1";
  const initialKind: NoteKind = params.get("kind") === "text" ? "text" : "checklist";
  const initialColor: NoteColor =
    (params.get("color") as NoteColor | null) ?? "yellow";
  const rawOpacityParam = params.get("opacity");
  const parsedOpacity = rawOpacityParam !== null ? Number(rawOpacityParam) : NaN;
  const initialOpacity = Number.isFinite(parsedOpacity)
    ? clampNoteOpacity(parsedOpacity)
    : DEFAULT_NOTE_OPACITY;
  const defaultDueDate = params.get("dueDate");
  const initialHighlight = params.get("highlightTask");

  const [persisted, setPersisted] = useState(!initialDraft);
  const [kind, setKind] = useState<NoteKind>(initialKind);
  const [color, setColor] = useState<NoteColor>(initialColor);
  const [opacity, setOpacity] = useState<number>(initialOpacity);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [revision, setRevision] = useState(0);
  const [pinned, setPinned] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [bodyScrolled, setBodyScrolled] = useState(false);
  const [highlightTaskId, setHighlightTaskId] = useState<string | null>(initialHighlight);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);

  const [showNewMenu, setShowNewMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const persistedRef = useRef(persisted);
  persistedRef.current = persisted;
  const revisionRef = useRef(revision);
  revisionRef.current = revision;
  const colorRef = useRef(color);
  colorRef.current = color;
  const opacityRef = useRef(opacity);
  opacityRef.current = opacity;
  const opacitySaveTimerRef = useRef<number | null>(null);
  const opacityPendingRef = useRef(false);
  const opacitySeqRef = useRef(0);
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  const kindRef = useRef(kind);
  kindRef.current = kind;
  const nameRef = useRef(name);
  nameRef.current = name;
  const bodyRef = useRef(body);
  bodyRef.current = body;

  const mac = isMacOS();

  const applyNoteDetail = useCallback((detail: NoteDetail, preserveDraftText = false) => {
    setPersisted(true);
    setKind(detail.note.kind);
    setColor(detail.note.color);
    if (!preserveDraftText) {
      setName(detail.note.name);
      setBody(detail.note.body);
    }
    setTasks(detail.tasks);
    setRevision(detail.note.revision);
    setPinned(detail.windowState.pinned);
    setCollapsed(detail.windowState.collapsed);
    if (!opacityPendingRef.current) {
      const nextOpacity = clampNoteOpacity(detail.windowState.opacity ?? DEFAULT_NOTE_OPACITY);
      setOpacity(nextOpacity);
      opacityRef.current = nextOpacity;
    }
  }, []);

  // Serialized debounced/throttled save queue for checklist name & text body
  const saveQueue = useSaveQueue<{ name?: string; body?: string }>({
    debounceMs: 500,
    maxIntervalMs: 2000,
    onSave: async (payload) => {
      if (!isTauriRuntime()) return;

      if (!persistedRef.current) {
        const nextName = payload.name ?? nameRef.current;
        const nextBody = payload.body ?? bodyRef.current;
        // Do not persist completely blank new draft (PRD 4.1.1 & 4.3)
        if (kindRef.current === "checklist" && !nextName.trim()) {
          return;
        }
        if (kindRef.current === "text" && !nextBody.trim()) {
          return;
        }
        const created = await ipc.createNote({
          id: noteId,
          kind: kindRef.current,
          name: nextName,
          body: nextBody,
          color: colorRef.current,
          windowState: {
            isOpen: true,
            pinned: pinnedRef.current,
            collapsed: collapsedRef.current,
            opacity: opacityRef.current,
          },
        });
        persistedRef.current = true;
        revisionRef.current = created.note.revision;
        setPersisted(true);
        setRevision(created.note.revision);
        return;
      }

      try {
        const updated = await ipc.patchNote({
          noteId,
          expectedRevision: revisionRef.current,
          name: payload.name,
          body: payload.body,
        });
        revisionRef.current = updated.note.revision;
        setRevision(updated.note.revision);
      } catch (err) {
        const parsed = parseIpcError(err);
        if (parsed.code === "CONFLICT" && parsed.latest) {
          // Retry automatically on non-conflicting parent revision bump (e.g., task checked in main window)
          revisionRef.current = parsed.latest.note.revision;
          setRevision(parsed.latest.note.revision);
          const retried = await ipc.patchNote({
            noteId,
            expectedRevision: parsed.latest.note.revision,
            name: payload.name,
            body: payload.body,
          });
          revisionRef.current = retried.note.revision;
          setRevision(retried.note.revision);
          return;
        }
        throw err;
      }
    },
  });

  // Load persisted note snapshot on mount
  const loadNote = useCallback(async () => {
    if (!persistedRef.current || !isTauriRuntime()) return;
    try {
      const detail = await ipc.getNote(noteId);
      applyNoteDetail(detail, false);
    } catch {
      // ignore if deleted
    }
  }, [noteId, applyNoteDetail]);

  useEffect(() => {
    void loadNote();
  }, [loadNote]);

  // Subscribe to cross-window events
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const unlisteners: (() => void)[] = [];

    events.onNoteChanged(async (ev) => {
      if (ev.noteId !== noteId) return;
      if (ev.action === "trashed" || ev.action === "purged") return;
      if (!persistedRef.current && ev.action !== "created") return;
      try {
        const detail = await ipc.getNote(noteId);
        // Preserve active unsaved local draft text if user is mid-typing
        applyNoteDetail(detail, saveQueue.hasUnsavedChanges);
      } catch {
        // ignore
      }
    }).then((u) => unlisteners.push(u));

    events.onFocusTask(({ taskId }) => {
      setHighlightTaskId(taskId);
      window.setTimeout(() => setHighlightTaskId(null), 2200);
    }).then((u) => unlisteners.push(u));

    events.onWindowExpanded(() => {
      setCollapsed(false);
    }).then((u) => unlisteners.push(u));

    events.onFlushDraftRequested(async () => {
      const ok = await saveQueue.flushNow();
      await ipc.ackWindowFlush({ noteId, ok });
    }).then((u) => unlisteners.push(u));

    events.onNoteCloseRequested(() => {
      void handleRequestClose();
    }).then((u) => unlisteners.push(u));

    const onWindowFocus = () => {
      if (persistedRef.current && !saveQueue.hasUnsavedChanges) {
        void loadNote();
      }
    };
    window.addEventListener("focus", onWindowFocus);

    return () => {
      window.removeEventListener("focus", onWindowFocus);
      unlisteners.forEach((u) => u());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId, applyNoteDetail, loadNote, saveQueue.hasUnsavedChanges]);

  // Close menus on outside click
  useEffect(() => {
    const closeAll = () => {
      setShowNewMenu(false);
      setShowMoreMenu(false);
    };
    document.addEventListener("click", closeAll);
    return () => document.removeEventListener("click", closeAll);
  }, []);

  const handleRequestClose = useCallback(async () => {
    const ok = await saveQueue.flushNow();
    if (!ok) {
      // PRD F02: do NOT silently close when save failed; ask user to confirm discarding unsaved changes
      setDiscardDialogOpen(true);
      return;
    }
    if (isTauriRuntime()) {
      await ipc.closeNoteWindow({ noteId, persisted: persistedRef.current });
    }
  }, [noteId, saveQueue]);

  // Keyboard shortcuts (PRD F06)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = mac ? e.metaKey : e.ctrlKey;
      if (!mod) return;
      const lower = e.key.toLowerCase();

      if (lower === "n" && !e.shiftKey) {
        e.preventDefault();
        void ipc.openDraftNote({ kind: "checklist", defaultDueDate: getLocalToday() });
      } else if (lower === "n" && e.shiftKey) {
        e.preventDefault();
        void ipc.openDraftNote({ kind: "text" });
      } else if (lower === "f" && e.shiftKey) {
        e.preventDefault();
        void ipc.openMainWindow({ focusSearch: true });
      } else if (lower === "w") {
        e.preventDefault();
        void handleRequestClose();
      } else if (lower === "s") {
        e.preventDefault();
        void saveQueue.flushNow();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mac, handleRequestClose, saveQueue]);

  // Open dedicated Task Editor popup window for creating or editing a task
  const handleOpenAddTask = async () => {
    if (!isTauriRuntime()) return;
    if (persistedRef.current && saveQueue.hasUnsavedChanges) {
      await saveQueue.flushNow();
    }
    try {
      await ipc.openTaskEditor({
        mode: "create",
        noteId,
        taskId: null,
        isDraftNote: !persistedRef.current,
        defaultDueDate: defaultDueDate ?? getLocalToday(),
        draftMeta: !persistedRef.current
          ? {
              name: nameRef.current,
              color: colorRef.current,
              pinned: pinnedRef.current,
              collapsed: collapsedRef.current,
              opacity: opacityRef.current,
            }
          : null,
      });
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  const handleOpenEditTask = async (task: Task) => {
    if (!isTauriRuntime()) return;
    try {
      await ipc.openTaskEditor({
        mode: "edit",
        noteId,
        taskId: task.id,
        isDraftNote: false,
      });
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  const handleUpdateTaskTitle = async (task: Task, newTitle: string) => {
    if (!isTauriRuntime()) return;
    try {
      const res = await ipc.patchTask({
        taskId: task.id,
        expectedRevision: task.revision,
        title: newTitle,
      });
      revisionRef.current = res.noteRevision;
      setRevision(res.noteRevision);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
      saveQueue.markClean();
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  const handleUpdateTaskPriority = async (task: Task, priority: TaskPriority) => {
    if (!isTauriRuntime()) return;
    try {
      const res = await ipc.patchTask({
        taskId: task.id,
        expectedRevision: task.revision,
        priority,
      });
      revisionRef.current = res.noteRevision;
      setRevision(res.noteRevision);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
      saveQueue.markClean();
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  const handleUpdateTaskStatus = async (task: Task, status: TaskStatus) => {
    if (!isTauriRuntime()) return;
    try {
      const res = await ipc.patchTask({
        taskId: task.id,
        expectedRevision: task.revision,
        status,
      });
      revisionRef.current = res.noteRevision;
      setRevision(res.noteRevision);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
      saveQueue.markClean();
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  const handleToggleTask = async (task: Task) => {
    if (!isTauriRuntime()) return;
    try {
      const res = await ipc.patchTask({
        taskId: task.id,
        expectedRevision: task.revision,
        completed: task.completedAt === null,
      });
      revisionRef.current = res.noteRevision;
      setRevision(res.noteRevision);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
      saveQueue.markClean();
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  const handleUpdateSchedule = async (
    task: Task,
    schedule: { dueDate: string | null; remindAt: number | null },
  ) => {
    if (!isTauriRuntime()) return;
    try {
      const res = await ipc.patchTask({
        taskId: task.id,
        expectedRevision: task.revision,
        dueDate: schedule.dueDate,
        remindAt: schedule.remindAt,
      });
      revisionRef.current = res.noteRevision;
      setRevision(res.noteRevision);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
      saveQueue.markClean();
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  const handleReorderIncomplete = async (orderedIds: string[]) => {
    if (!isTauriRuntime()) return;
    try {
      const res = await ipc.reorderTasks({
        noteId,
        expectedNoteRevision: revisionRef.current,
        orderedIncompleteIds: orderedIds,
      });
      revisionRef.current = res.noteRevision;
      setRevision(res.noteRevision);
      setTasks(res.tasks);
      saveQueue.markClean();
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  const handleDeleteTask = async (task: Task) => {
    if (!isTauriRuntime()) return;
    try {
      const res = await ipc.deleteTask({
        taskId: task.id,
        expectedTaskRevision: task.revision,
        confirmed: true,
      });
      revisionRef.current = res.noteRevision;
      setRevision(res.noteRevision);
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      saveQueue.markClean();
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  // Window actions (color, pin, collapse, export, trash)
  const handleChangeColor = async (nextColor: NoteColor) => {
    setColor(nextColor);
    colorRef.current = nextColor;
    if (!persistedRef.current || !isTauriRuntime()) return;
    try {
      const updated = await ipc.patchNote({
        noteId,
        expectedRevision: revisionRef.current,
        color: nextColor,
      });
      revisionRef.current = updated.note.revision;
      setRevision(updated.note.revision);
    } catch {
      // ignore
    }
  };

  const handleTogglePin = async () => {
    const nextPinned = !pinned;
    setPinned(nextPinned);
    if (!isTauriRuntime()) return;
    await ipc.setWindowState({
      noteId,
      patch: { pinned: nextPinned },
      persisted: persistedRef.current,
    });
  };

  const handleToggleCollapse = async () => {
    const nextCollapsed = !collapsed;
    setCollapsed(nextCollapsed);
    if (!isTauriRuntime()) return;
    await ipc.setWindowState({
      noteId,
      patch: { collapsed: nextCollapsed },
      persisted: persistedRef.current,
    });
  };

  useEffect(() => {
    return () => {
      if (opacitySaveTimerRef.current !== null) {
        window.clearTimeout(opacitySaveTimerRef.current);
      }
    };
  }, []);

  const persistOpacity = useCallback(
    async (targetOpacity: number) => {
      if (opacitySaveTimerRef.current !== null) {
        window.clearTimeout(opacitySaveTimerRef.current);
        opacitySaveTimerRef.current = null;
      }
      if (!isTauriRuntime()) {
        opacityPendingRef.current = false;
        return;
      }
      const seq = ++opacitySeqRef.current;
      opacityPendingRef.current = true;
      try {
        await ipc.setWindowState({
          noteId,
          patch: { opacity: targetOpacity },
          persisted: persistedRef.current,
        });
      } catch {
        // keep optimistic local opacity
      } finally {
        if (seq === opacitySeqRef.current) {
          opacityPendingRef.current = false;
        }
      }
    },
    [noteId],
  );

  const handleOpacityChange = useCallback(
    (nextOpacity: number) => {
      const normalized = clampNoteOpacity(nextOpacity);
      setOpacity(normalized);
      opacityRef.current = normalized;
      opacityPendingRef.current = true;
      if (opacitySaveTimerRef.current !== null) {
        window.clearTimeout(opacitySaveTimerRef.current);
      }
      opacitySaveTimerRef.current = window.setTimeout(() => {
        opacitySaveTimerRef.current = null;
        void persistOpacity(opacityRef.current);
      }, 150);
    },
    [persistOpacity],
  );

  const handleOpacityCommit = useCallback(
    (finalOpacity: number) => {
      const normalized = clampNoteOpacity(finalOpacity);
      setOpacity(normalized);
      opacityRef.current = normalized;
      void persistOpacity(normalized);
    },
    [persistOpacity],
  );

  const handleExport = async () => {
    const ok = await saveQueue.flushNow();
    if (!ok || !persistedRef.current) return;
    try {
      await ipc.exportNote(noteId);
    } catch (err) {
      saveQueue.setExternalError(`导出失败：${parseIpcError(err).message}`);
    }
  };

  const handleTrash = async () => {
    const ok = await saveQueue.flushNow();
    if (!ok) return;
    if (!persistedRef.current) {
      await ipc.closeNoteWindow({ noteId, persisted: false });
      return;
    }
    try {
      await ipc.trashNote({ noteId, expectedRevision: revisionRef.current });
    } catch (err) {
      saveQueue.setExternalError(parseIpcError(err).message);
    }
  };

  const handleCopyFullText = async () => {
    const fullText =
      kind === "text"
        ? body
        : [
            name.trim(),
            ...tasks.flatMap((t) => {
              const status = resolveTaskStatus(t.status, t.completedAt);
              const marker =
                status === "completed" ? "[x]" : status === "in_progress" ? "[-]" : "[ ]";
              const pPrefix =
                t.priority && t.priority !== "none"
                  ? `[${getPriorityMeta(t.priority).shortLabel}] `
                  : "";
              const mainLine = `${marker} ${pPrefix}${t.title}${t.dueDate ? ` (${t.dueDate})` : ""}`;
              const trimmedRemark = (t.remark ?? "").trim();
              if (!trimmedRemark) return [mainLine];
              const remarkLines = trimmedRemark.split(/\r?\n/);
              return [
                mainLine,
                `    备注: ${remarkLines[0]}`,
                ...remarkLines.slice(1).map((line) => `    ${line}`),
              ];
            }),
          ]
            .filter(Boolean)
            .join("\n");
    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedFeedback(true);
      window.setTimeout(() => setCopiedFeedback(false), 2000);
    } catch {
      // ignore
    }
  };

  const completedCount = tasks.filter(
    (t) => resolveTaskStatus(t.status, t.completedAt) === "completed",
  ).length;
  const inProgressCount = tasks.filter(
    (t) => resolveTaskStatus(t.status, t.completedAt) === "in_progress",
  ).length;
  const totalCount = tasks.length;
  const allCompleted = kind === "checklist" && totalCount > 0 && completedCount === totalCount;
  const displayTitle = deriveDisplayTitle(kind, name, body, tasks);
  const progressText =
    kind === "checklist"
      ? totalCount === 0
        ? "空清单"
        : allCompleted
          ? "✓ 全部完成"
          : inProgressCount > 0
            ? `${inProgressCount} 进行中 · ${completedCount}/${totalCount}`
            : `${completedCount}/${totalCount}`
      : "";

  const headerTitle =
    kind === "checklist" && totalCount > 0
      ? `${displayTitle} · ${completedCount}/${totalCount}`
      : displayTitle;

  const progressPct =
    kind === "checklist" && totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <>
      <div
        data-color={color}
        style={{
          background: "var(--note-window-bg)",
          boxShadow: "var(--note-inner-highlight)",
          opacity,
        }}
        className="group/window flex h-full w-full flex-col overflow-hidden rounded-[16px] border border-[var(--note-border)] text-[var(--note-text)]"
      >
      {/* Top Bar (40px, sleek translucent band, borderless modern icon controls) */}
      <header
        data-tauri-drag-region
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          void handleToggleCollapse();
        }}
        className="flex h-[40px] shrink-0 items-center justify-between gap-2 border-b border-[var(--note-divider)] bg-[var(--note-topbar)] px-2.5 backdrop-blur-md select-none"
      >
        {/* Left: New Note Split Trigger */}
        <div
          className="relative flex items-center rounded-full bg-[var(--note-surface)] p-0.5 transition hover:bg-[var(--note-pill-bg)]"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label={kind === "checklist" ? "新建清单便签" : "新建文本便签"}
            title={kind === "checklist" ? "新建清单便签" : "新建文本便签"}
            onClick={() =>
              void ipc.openDraftNote({
                kind,
                defaultDueDate: kind === "checklist" ? getLocalToday() : null,
              })
            }
            className="flex h-[24px] w-[24px] items-center justify-center rounded-full text-[var(--note-text)] transition hover:bg-[var(--note-card-bg)]"
          >
            <Plus className="h-[14px] w-[14px]" strokeWidth={2.2} />
          </button>
          <button
            type="button"
            aria-label="选择新建类型"
            title="新建清单或文本便签"
            onClick={() => {
              setShowMoreMenu(false);
              setShowNewMenu((v) => !v);
            }}
            className="flex h-[24px] w-[18px] items-center justify-center rounded-full text-[var(--note-text-secondary)] transition hover:bg-[var(--note-card-bg)] hover:text-[var(--note-text)]"
          >
            <ChevronDown className="h-3 w-3" />
          </button>

          {showNewMenu && (
            <FloatingPopover
              role="menu"
              ariaLabel="选择新建便签类型"
              align="left"
              width={160}
              onClose={() => setShowNewMenu(false)}
            >
              <div className="p-1 text-[var(--text-primary)]">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowNewMenu(false);
                    void ipc.openDraftNote({ kind: "checklist", defaultDueDate: getLocalToday() });
                  }}
                  className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                >
                  <CheckSquare className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  新建清单便签
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowNewMenu(false);
                    void ipc.openDraftNote({ kind: "text" });
                  }}
                  className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  新建文本便签
                </button>
              </div>
            </FloatingPopover>
          )}
        </div>

        {/* Center: Draggable Title / Collapsed or Scrolled Progress */}
        <div
          data-tauri-drag-region
          title="双击折叠或展开窗口"
          className="min-w-0 flex-1 truncate px-1 text-center text-[13px] font-medium text-[var(--note-text-secondary)] tabular-nums"
        >
          {collapsed || bodyScrolled ? (
            headerTitle
          ) : (
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-full bg-[var(--note-surface)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--note-text-secondary)]">
              {kind === "checklist" ? (
                <ListTodo className="h-3 w-3 text-[var(--note-tone-accent)]" />
              ) : (
                <StickyNote className="h-3 w-3 text-[var(--note-tone-accent)]" />
              )}
              <span>{kind === "checklist" ? "清单便签" : "文本便签"}</span>
            </span>
          )}
        </div>

        {/* Right: Pin, More, Close */}
        <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            aria-label={pinned ? "已置顶，点击取消" : "窗口置顶"}
            aria-pressed={pinned}
            title={pinned ? "已置顶，点击取消" : "窗口置顶"}
            onClick={() => void handleTogglePin()}
            className={`flex h-[26px] w-[26px] items-center justify-center rounded-full transition ${
              pinned
                ? "bg-[var(--note-pill-bg)] text-[var(--note-tone-accent)] shadow-xs ring-1 ring-[var(--note-tone-accent)]/30"
                : "text-[var(--note-text-secondary)] hover:bg-[var(--note-pill-bg)] hover:text-[var(--note-text)]"
            }`}
          >
            <Pin className={`h-3.5 w-3.5 transition-transform ${pinned ? "rotate-45 fill-current" : ""}`} />
          </button>

          <div className="relative">
            <button
              type="button"
              aria-label="更多操作"
              title="更多操作"
              onClick={() => {
                setShowNewMenu(false);
                setShowMoreMenu((v) => !v);
              }}
              className="flex h-[26px] w-[26px] items-center justify-center rounded-full text-[var(--note-text-secondary)] transition hover:bg-[var(--note-pill-bg)] hover:text-[var(--note-text)]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {showMoreMenu && (
              <FloatingPopover
                role="menu"
                ariaLabel="便签更多操作"
                align="right"
                width={216}
                onClose={() => setShowMoreMenu(false)}
              >
                <div className="p-2 text-[var(--text-primary)]">
                  {/* 6-Color Palette Row */}
                  <div className="mb-1.5 flex items-center justify-between px-1 py-1">
                    {NOTE_COLORS.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        aria-label={`颜色：${c.label}`}
                        title={c.label}
                        onClick={() => {
                          setShowMoreMenu(false);
                          void handleChangeColor(c.key);
                        }}
                        style={{ backgroundColor: c.dot }}
                        className={`flex h-5 w-5 items-center justify-center rounded-full border border-black/15 transition hover:scale-110 ${
                          color === c.key
                            ? "ring-2 ring-[var(--accent-primary)] ring-offset-1 ring-offset-[var(--bg-elevated)]"
                            : ""
                        }`}
                      >
                        {color === c.key && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
                      </button>
                    ))}
                  </div>

                  <div className="my-1 border-t border-[var(--border-subtle)]" />

                  <div className="px-1 py-1.5">
                    <OpacitySlider
                      value={opacity}
                      label="窗口透明度"
                      ariaLabel="调整便签窗口透明度"
                      presets={NOTE_OPACITY_PRESETS}
                      onChange={handleOpacityChange}
                      onCommit={handleOpacityCommit}
                    />
                  </div>

                  <div className="my-1 border-t border-[var(--border-subtle)]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void handleToggleCollapse();
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                  >
                    {collapsed ? (
                      <Maximize2 className="h-3.5 w-3.5" />
                    ) : (
                      <Minimize2 className="h-3.5 w-3.5" />
                    )}
                    {collapsed ? "展开窗口" : "折叠窗口"}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void ipc.openMainWindow({ tab: "all" });
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                  >
                    <List className="h-3.5 w-3.5" />
                    打开便签墙
                  </button>

                  {persisted && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowMoreMenu(false);
                        void handleExport();
                      }}
                      className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      导出为文本 (.txt)
                    </button>
                  )}

                  <div className="my-1 border-t border-[var(--border-subtle)]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void handleTrash();
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    移至回收站
                  </button>
                </div>
              </FloatingPopover>
            )}
          </div>

          <button
            type="button"
            aria-label="关闭，仍可在列表中找到"
            title="关闭，仍可在列表中找到"
            onClick={() => void handleRequestClose()}
            className="flex h-[26px] w-[26px] items-center justify-center rounded-full text-[var(--note-text-secondary)] transition hover:bg-[var(--note-pill-bg)] hover:text-[var(--note-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Hairline progress ribbon along header bottom */}
      {!collapsed && kind === "checklist" && totalCount > 0 && (
        <div className="h-[2.5px] w-full shrink-0 overflow-hidden bg-[var(--note-divider)]">
          <div
            className="h-full transition-all duration-300 ease-out"
            style={{
              width: `${progressPct}%`,
              backgroundColor: allCompleted ? "var(--accent-primary)" : "var(--note-tone-accent)",
            }}
          />
        </div>
      )}

      {/* Body Area (hidden when collapsed) */}
      {!collapsed && (
        <>
          <div
            onScroll={(e) => setBodyScrolled(e.currentTarget.scrollTop > 12)}
            className="thin-scrollbar flex flex-1 flex-col overflow-y-auto"
          >
            {kind === "checklist" ? (
              <ChecklistEditor
                name={name}
                tasks={tasks}
                isDraft={!persisted}
                highlightTaskId={highlightTaskId}
                onNameChange={(val) => {
                  setName(val);
                  saveQueue.schedule({ name: val });
                }}
                onNameBlur={() => void saveQueue.flushNow()}
                onOpenAddTask={() => void handleOpenAddTask()}
                onOpenEditTask={(task) => void handleOpenEditTask(task)}
                onUpdateTaskTitle={handleUpdateTaskTitle}
                onUpdateTaskPriority={handleUpdateTaskPriority}
                onUpdateTaskStatus={handleUpdateTaskStatus}
                onToggleTask={handleToggleTask}
                onUpdateSchedule={handleUpdateSchedule}
                onReorderIncomplete={handleReorderIncomplete}
                onDeleteTask={handleDeleteTask}
              />
            ) : (
              <TextNoteEditor
                body={body}
                isDraft={!persisted}
                onChange={(val) => {
                  setBody(val);
                  saveQueue.schedule({ body: val });
                }}
                onBlur={() => void saveQueue.flushNow()}
              />
            )}
          </div>

          {/* Bottom Status / Save Error Bar (PRD F02 & UI Spec 5.5) */}
          {saveQueue.status === "error" ? (
            <footer
              role="alert"
              className="flex h-[36px] shrink-0 items-center justify-between gap-2 border-t border-[var(--danger-bg)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)]"
            >
              <span className="flex min-w-0 items-center gap-1.5 truncate font-medium">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate" title={saveQueue.errorMessage ?? "保存失败"}>
                  保存失败
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyFullText()}
                  className="flex items-center gap-1 rounded-[6px] bg-white/80 px-2 py-0.5 text-[11.5px] font-medium text-[var(--danger-text)] hover:bg-white dark:bg-black/25"
                >
                  <Copy className="h-3 w-3" />
                  {copiedFeedback ? "已复制" : "复制全文"}
                </button>
                <button
                  type="button"
                  onClick={() => void saveQueue.retry()}
                  className="flex items-center gap-1 rounded-[6px] bg-[var(--danger-text)] px-2 py-0.5 text-[11.5px] font-medium text-white hover:opacity-90"
                >
                  <RefreshCw className="h-3 w-3" />
                  重试
                </button>
              </div>
            </footer>
          ) : (
            <footer className="flex h-[34px] shrink-0 items-center justify-between border-t border-[var(--note-divider)] bg-[var(--note-footer-bg)] px-3.5 text-[12px] text-[var(--note-text-muted)] select-none">
              <span className="flex items-center gap-1.5">
                {saveQueue.status === "saving" && (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin text-[var(--warning-text)]" />
                    <span>保存中...</span>
                  </>
                )}
                {saveQueue.status === "saved" && (
                  <>
                    <CheckCircle2 className="h-3 w-3 text-[var(--success-text)]" />
                    <span>已保存</span>
                  </>
                )}
              </span>
              {progressText && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold tabular-nums ${
                    allCompleted
                      ? "border-[var(--accent-primary)]/25 bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                      : totalCount > 0
                        ? "border-[var(--accent-primary)]/20 bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                        : "border-[var(--note-card-border)] bg-[var(--note-card-bg)] text-[var(--note-text-muted)]"
                  }`}
                >
                  {allCompleted ? (
                    <CheckCheck className="h-3 w-3" />
                  ) : (
                    <ListTodo className="h-3 w-3" />
                  )}
                  <span>{allCompleted ? "全部完成" : progressText}</span>
                </span>
              )}
            </footer>
          )}
        </>
      )}

      </div>

      {/* Discard Unsaved Changes Confirmation when closing after write failure (PRD F02) */}
      <ConfirmDialog
        open={discardDialogOpen}
        title="保存失败，确认放弃未保存的修改？"
        description="当前修改尚未写入本地磁盘。您可以先点击取消并复制全文或重试保存；若选择放弃关闭，将保留上次成功保存的版本。"
        confirmLabel="放弃并关闭"
        cancelLabel="留在此页"
        danger
        defaultFocus="cancel"
        onCancel={() => setDiscardDialogOpen(false)}
        onConfirm={async () => {
          setDiscardDialogOpen(false);
          if (isTauriRuntime()) {
            await ipc.closeNoteWindow({ noteId, persisted: persistedRef.current });
          }
        }}
      />
    </>
  );
}
