export type NoteKind = "checklist" | "text";

export type NoteColor = "yellow" | "blue" | "green" | "pink" | "purple" | "gray";

export type NotePartition = "all" | "trash";

export type TaskFilter = "today" | "incomplete" | "overdue" | "completed";

export type RestoreMode = "undo" | "fromtrash";

export type ThemeMode = "light" | "dark" | "system";

export type AccentPreset =
  | "indigo"
  | "blue"
  | "emerald"
  | "amber"
  | "rose"
  | "violet"
  | "custom";

export interface Note {
  id: string;
  kind: NoteKind;
  name: string;
  body: string;
  color: NoteColor;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  revision: number;
}

export interface Task {
  id: string;
  noteId: string;
  title: string;
  position: number;
  createdAt: number;
  completedAt: number | null;
  dueDate: string | null;
  remindAt: number | null;
  notifiedAt: number | null;
  revision: number;
}

export interface WindowState {
  noteId: string;
  isOpen: boolean;
  pinned: boolean;
  collapsed: boolean;
  monitorKey: string | null;
  x: number | null;
  y: number | null;
  expandedWidth: number;
  expandedHeight: number;
  opacity: number;
  wasOpenBeforeDelete: boolean;
}

export interface ChecklistProgress {
  completed: number;
  total: number;
}

export interface NoteDetail {
  note: Note;
  tasks: Task[];
  windowState: WindowState;
  progress: ChecklistProgress;
  displayTitle: string;
}

export interface PreviewTask {
  id: string;
  title: string;
  completed: boolean;
  dueDate: string | null;
  revision: number;
}

export interface NoteSummary {
  id: string;
  kind: NoteKind;
  name: string;
  displayTitle: string;
  excerpt: string;
  previewTasks: PreviewTask[];
  color: NoteColor;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  revision: number;
  progress: ChecklistProgress;
  isOpen: boolean;
  pinned: boolean;
  collapsed: boolean;
}

export interface NoteListResult {
  items: NoteSummary[];
  total: number;
  activeCount: number;
  trashCount: number;
}

export interface TaskWithNote {
  task: Task;
  noteTitle: string;
  noteColor: NoteColor;
  noteIsOpen: boolean;
  isOverdue: boolean;
}

export interface TaskCounts {
  todayTotal: number;
  todayOverdue: number;
  todayDue: number;
  incomplete: number;
  overdue: number;
  completed: number;
}

export interface TaskListResult {
  items: TaskWithNote[];
  total: number;
  counts: TaskCounts;
  todayDate: string;
}

export interface AppSettings {
  themeMode: ThemeMode;
  accentColor: AccentPreset;
  customAccentHex: string;
  defaultNoteColor: NoteColor;
  defaultNoteOpacity: number;
}

export interface ReminderAlertItem {
  taskId: string;
  noteId: string;
  taskTitle: string;
  noteTitle: string;
  noteColor: NoteColor;
  remindAt: number;
  isMissed: boolean;
  fallbackReason: string | null;
}

export interface NoteChangedEvent {
  noteId: string;
  taskId: string | null;
  revision: number;
  action: string;
}

export interface ExportResult {
  status: "saved" | "cancelled";
  path: string | null;
}

export interface UndoToastPayload {
  noteId: string;
  title: string;
  revision: number;
  durationMs: number;
}

export interface IpcErrorPayload {
  code:
    | "VALIDATION_ERROR"
    | "NOT_FOUND"
    | "CONFLICT"
    | "FORBIDDEN"
    | "STORAGE_ERROR"
    | "EXPORT_ERROR";
  message: string;
  latest?: NoteDetail | null;
}

export interface NewTaskInput {
  id?: string;
  title: string;
  dueDate?: string | null;
  remindAt?: number | null;
}

export interface CreateNoteInput {
  id?: string;
  kind: NoteKind;
  name?: string;
  body?: string;
  color?: NoteColor;
  tasks?: NewTaskInput[];
  windowState?: WindowStatePatch;
}

export interface PatchNoteInput {
  noteId: string;
  expectedRevision: number;
  name?: string;
  body?: string;
  color?: NoteColor;
}

export interface PatchTaskInput {
  taskId: string;
  expectedRevision: number;
  title?: string;
  completed?: boolean;
  dueDate?: string | null;
  remindAt?: number | null;
}

export interface WindowStatePatch {
  isOpen?: boolean;
  pinned?: boolean;
  collapsed?: boolean;
  monitorKey?: string | null;
  x?: number;
  y?: number;
  expandedWidth?: number;
  expandedHeight?: number;
  opacity?: number;
}

export interface AddTasksResult {
  tasks: Task[];
  progress: ChecklistProgress;
  noteRevision: number;
}

export interface PatchTaskResult {
  task: Task;
  progress: ChecklistProgress;
  noteRevision: number;
}

export interface DeleteTaskResult {
  noteId: string;
  taskId: string;
  progress: ChecklistProgress;
  noteRevision: number;
}

export interface ReorderTasksResult {
  tasks: Task[];
  progress: ChecklistProgress;
  noteRevision: number;
}

export interface ReminderValidationResult {
  utcMs: number;
  warning: string | null;
}

export interface NotificationPermissionStatus {
  granted: boolean;
  state: string;
}
