import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  AddTasksResult,
  AppSettings,
  CreateNoteInput,
  DeleteTaskResult,
  ExportResult,
  IpcErrorPayload,
  NewTaskInput,
  NoteChangedEvent,
  NoteColor,
  NoteDetail,
  NoteKind,
  NoteListResult,
  NotePartition,
  NotificationPermissionStatus,
  PatchNoteInput,
  PatchTaskInput,
  PatchTaskResult,
  ReminderAlertItem,
  ReminderValidationResult,
  ReorderTasksResult,
  RestoreMode,
  TaskEditorContext,
  TaskFilter,
  TaskListResult,
  UndoToastPayload,
  WindowState,
  WindowStatePatch,
} from "../../types/note";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function parseIpcError(err: unknown): IpcErrorPayload {
  if (err && typeof err === "object" && "code" in err && "message" in err) {
    return err as IpcErrorPayload;
  }
  return {
    code: "STORAGE_ERROR",
    message: err instanceof Error ? err.message : String(err),
  };
}

export const ipc = {
  getSettings: () => invoke<AppSettings>("get_settings"),

  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>("update_settings", { settings }),

  listTasks: (params: {
    filter: TaskFilter;
    keyword?: string;
    limit?: number;
    offset?: number;
  }) => invoke<TaskListResult>("list_tasks", params),

  listNotes: (params: {
    partition: NotePartition;
    keyword?: string;
    limit?: number;
    offset?: number;
  }) => invoke<NoteListResult>("list_notes", params),

  getNote: (noteId: string) => invoke<NoteDetail>("get_note", { noteId }),

  createNote: (input: CreateNoteInput) =>
    invoke<NoteDetail>("create_note", { input }),

  patchNote: (input: PatchNoteInput) =>
    invoke<NoteDetail>("patch_note", { input }),

  addTasks: (params: {
    noteId: string;
    expectedNoteRevision: number;
    insertAfterTaskId?: string | null;
    tasks: NewTaskInput[];
  }) => invoke<AddTasksResult>("add_tasks", params),

  patchTask: (input: PatchTaskInput) =>
    invoke<PatchTaskResult>("patch_task", { input }),

  reorderTasks: (params: {
    noteId: string;
    expectedNoteRevision: number;
    orderedIncompleteIds: string[];
  }) => invoke<ReorderTasksResult>("reorder_tasks", params),

  deleteTask: (params: {
    taskId: string;
    expectedTaskRevision: number;
    confirmed: boolean;
  }) => invoke<DeleteTaskResult>("delete_task", params),

  trashNote: (params: { noteId: string; expectedRevision?: number | null }) =>
    invoke<NoteDetail>("trash_note", params),

  restoreNote: (params: { noteId: string; mode: RestoreMode }) =>
    invoke<NoteDetail>("restore_note", params),

  purgeNote: (params: { noteId: string; confirmed: boolean }) =>
    invoke<string>("purge_note", params),

  openNote: (params: { noteId: string; highlightTaskId?: string | null }) =>
    invoke<string>("open_note", params),

  openDraftNote: (params: {
    kind: NoteKind;
    color?: NoteColor | null;
    opacity?: number | null;
    defaultDueDate?: string | null;
  }) => invoke<string>("open_draft_note", params),

  openMainWindow: (params?: { tab?: string | null; focusSearch?: boolean }) =>
    invoke<void>("open_main_window_cmd", {
      tab: params?.tab ?? null,
      focusSearch: params?.focusSearch ?? false,
    }),

  closeNoteWindow: (params: { noteId: string; persisted: boolean }) =>
    invoke<void>("close_note_window", params),

  setWindowState: (params: {
    noteId: string;
    patch: WindowStatePatch;
    persisted?: boolean;
  }) => invoke<WindowState>("set_window_state", params),

  moveNoteToPrimaryScreen: (noteId: string) =>
    invoke<WindowState>("move_note_to_primary_screen_cmd", { noteId }),

  exportNote: (noteId: string) =>
    invoke<ExportResult>("export_note", { noteId }),

  validateReminderTime: (localDatetime: string) =>
    invoke<ReminderValidationResult>("validate_reminder_time", {
      localDatetime,
    }),

  requestNotificationPermission: () =>
    invoke<NotificationPermissionStatus>("request_notification_permission"),

  getPendingReminders: () =>
    invoke<ReminderAlertItem[]>("get_pending_reminders"),

  dismissReminderAlerts: (taskId?: string | null) =>
    invoke<void>("dismiss_reminder_alerts", { taskId: taskId ?? null }),

  locateTaskFromReminder: (params: { noteId: string; taskId: string }) =>
    invoke<void>("locate_task_from_reminder", params),

  getPendingUndoToast: () =>
    invoke<UndoToastPayload | null>("get_pending_undo_toast"),

  dismissUndoToast: () => invoke<void>("dismiss_undo_toast"),

  openTaskEditor: (context: TaskEditorContext) =>
    invoke<void>("open_task_editor", { context }),

  getTaskEditorContext: () =>
    invoke<TaskEditorContext | null>("get_task_editor_context"),

  closeTaskEditor: () => invoke<void>("close_task_editor"),

  ackWindowFlush: (params: { noteId: string; ok: boolean }) =>
    invoke<void>("ack_window_flush", params),

  quitApp: () => invoke<void>("quit_app"),

  setSimulateWriteError: (enabled: boolean) =>
    invoke<boolean>("set_simulate_write_error", { enabled }),

  startDraggingCurrentWindow: async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().startDragging();
  },

  closeCurrentWindow: async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().close();
  },
};

export const events = {
  onNoteChanged: (cb: (e: NoteChangedEvent) => void): Promise<UnlistenFn> =>
    listen<NoteChangedEvent>("note-changed", (ev) => cb(ev.payload)),

  onSettingsChanged: (cb: (s: AppSettings) => void): Promise<UnlistenFn> =>
    listen<AppSettings>("settings-changed", (ev) => cb(ev.payload)),

  onDateChanged: (cb: (today: string) => void): Promise<UnlistenFn> =>
    listen<string>("date-changed", (ev) => cb(ev.payload)),

  onMainNavigate: (
    cb: (payload: { tab?: string | null; focusSearch?: boolean }) => void,
  ): Promise<UnlistenFn> =>
    listen<{ tab?: string | null; focusSearch?: boolean }>(
      "main-navigate",
      (ev) => cb(ev.payload),
    ),

  onFocusTask: (
    cb: (payload: { taskId: string }) => void,
  ): Promise<UnlistenFn> =>
    listen<{ taskId: string }>("focus-task", (ev) => cb(ev.payload)),

  onUndoToast: (cb: (payload: UndoToastPayload) => void): Promise<UnlistenFn> =>
    listen<UndoToastPayload>("undo-toast", (ev) => cb(ev.payload)),

  onReminderAlerts: (
    cb: (items: ReminderAlertItem[]) => void,
  ): Promise<UnlistenFn> =>
    listen<ReminderAlertItem[]>("reminder-alerts", (ev) => cb(ev.payload)),

  onNoteCloseRequested: (cb: () => void): Promise<UnlistenFn> =>
    listen("note-close-requested", () => cb()),

  onFlushDraftRequested: (cb: () => void): Promise<UnlistenFn> =>
    listen("flush-draft-requested", () => cb()),

  onWindowExpanded: (cb: () => void): Promise<UnlistenFn> =>
    listen("window-expanded", () => cb()),

  onTaskEditorContext: (
    cb: (context: TaskEditorContext) => void,
  ): Promise<UnlistenFn> =>
    listen<TaskEditorContext>("task-editor-context", (ev) => cb(ev.payload)),
};
