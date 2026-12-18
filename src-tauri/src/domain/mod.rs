use chrono::{Local, NaiveDate, TimeZone};
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const DEFAULT_WINDOW_WIDTH: f64 = 320.0;
pub const DEFAULT_WINDOW_HEIGHT: f64 = 280.0;
pub const MIN_WINDOW_WIDTH: f64 = 220.0;
pub const MIN_WINDOW_HEIGHT: f64 = 160.0;
pub const COLLAPSED_WINDOW_HEIGHT: f64 = 40.0;
pub const WINDOW_STAGGER_PX: f64 = 24.0;
pub const DEFAULT_WINDOW_OPACITY: f64 = 1.0;
pub const MIN_WINDOW_OPACITY: f64 = 0.2;
pub const MAX_WINDOW_OPACITY: f64 = 1.0;

pub fn clamp_window_opacity(opacity: f64) -> f64 {
    if opacity.is_finite() {
        opacity.clamp(MIN_WINDOW_OPACITY, MAX_WINDOW_OPACITY)
    } else {
        DEFAULT_WINDOW_OPACITY
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NoteKind {
    Checklist,
    Text,
}

impl NoteKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            NoteKind::Checklist => "checklist",
            NoteKind::Text => "text",
        }
    }

    pub fn from_db(s: &str) -> Result<Self, AppError> {
        match s {
            "checklist" => Ok(NoteKind::Checklist),
            "text" => Ok(NoteKind::Text),
            _ => Err(AppError::Validation(format!("Invalid note kind: {s}"))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NoteColor {
    Yellow,
    Blue,
    Green,
    Pink,
    Purple,
    Gray,
}

impl NoteColor {
    pub fn as_str(&self) -> &'static str {
        match self {
            NoteColor::Yellow => "yellow",
            NoteColor::Blue => "blue",
            NoteColor::Green => "green",
            NoteColor::Pink => "pink",
            NoteColor::Purple => "purple",
            NoteColor::Gray => "gray",
        }
    }

    pub fn from_db(s: &str) -> Result<Self, AppError> {
        match s {
            "yellow" => Ok(NoteColor::Yellow),
            "blue" => Ok(NoteColor::Blue),
            "green" => Ok(NoteColor::Green),
            "pink" => Ok(NoteColor::Pink),
            "purple" => Ok(NoteColor::Purple),
            "gray" => Ok(NoteColor::Gray),
            _ => Err(AppError::Validation(format!("Invalid note color: {s}"))),
        }
    }
}

impl Default for NoteColor {
    fn default() -> Self {
        NoteColor::Yellow
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TaskPriority {
    #[default]
    None,
    Low,
    Medium,
    High,
}

impl TaskPriority {
    pub fn as_str(&self) -> &'static str {
        match self {
            TaskPriority::None => "none",
            TaskPriority::Low => "low",
            TaskPriority::Medium => "medium",
            TaskPriority::High => "high",
        }
    }

    pub fn from_db(s: &str) -> Result<Self, AppError> {
        match s {
            "none" => Ok(TaskPriority::None),
            "low" => Ok(TaskPriority::Low),
            "medium" => Ok(TaskPriority::Medium),
            "high" => Ok(TaskPriority::High),
            _ => Err(AppError::Validation(format!("Invalid task priority: {s}"))),
        }
    }

    pub fn export_tag(&self) -> Option<&'static str> {
        match self {
            TaskPriority::None => Option::None,
            TaskPriority::Low => Some("低"),
            TaskPriority::Medium => Some("中"),
            TaskPriority::High => Some("高"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    #[default]
    Todo,
    InProgress,
    Completed,
}

impl TaskStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            TaskStatus::Todo => "todo",
            TaskStatus::InProgress => "in_progress",
            TaskStatus::Completed => "completed",
        }
    }

    pub fn from_db(s: &str) -> Result<Self, AppError> {
        match s {
            "todo" => Ok(TaskStatus::Todo),
            "in_progress" => Ok(TaskStatus::InProgress),
            "completed" => Ok(TaskStatus::Completed),
            _ => Err(AppError::Validation(format!("Invalid task status: {s}"))),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub kind: NoteKind,
    pub name: String,
    pub body: String,
    pub color: NoteColor,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub revision: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub note_id: String,
    pub title: String,
    pub remark: String,
    pub priority: TaskPriority,
    pub status: TaskStatus,
    pub position: i64,
    pub created_at: i64,
    pub completed_at: Option<i64>,
    pub due_date: Option<String>,
    pub remind_at: Option<i64>,
    pub notified_at: Option<i64>,
    pub revision: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowState {
    pub note_id: String,
    pub is_open: bool,
    pub pinned: bool,
    pub collapsed: bool,
    pub monitor_key: Option<String>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub expanded_width: f64,
    pub expanded_height: f64,
    pub opacity: f64,
    pub was_open_before_delete: bool,
}

impl WindowState {
    pub fn default_for(note_id: String) -> Self {
        Self {
            note_id,
            is_open: true,
            pinned: false,
            collapsed: false,
            monitor_key: None,
            x: None,
            y: None,
            expanded_width: DEFAULT_WINDOW_WIDTH,
            expanded_height: DEFAULT_WINDOW_HEIGHT,
            opacity: DEFAULT_WINDOW_OPACITY,
            was_open_before_delete: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistProgress {
    pub completed: usize,
    pub in_progress: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDetail {
    pub note: Note,
    pub tasks: Vec<Task>,
    pub window_state: WindowState,
    pub progress: ChecklistProgress,
    pub display_title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewTask {
    pub id: String,
    pub title: String,
    pub remark: String,
    pub priority: TaskPriority,
    pub status: TaskStatus,
    pub completed: bool,
    pub due_date: Option<String>,
    pub revision: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: String,
    pub kind: NoteKind,
    pub name: String,
    pub display_title: String,
    pub excerpt: String,
    pub preview_tasks: Vec<PreviewTask>,
    pub color: NoteColor,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub revision: i64,
    pub progress: ChecklistProgress,
    pub is_open: bool,
    pub pinned: bool,
    pub collapsed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteListResult {
    pub items: Vec<NoteSummary>,
    pub total: usize,
    pub active_count: usize,
    pub trash_count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NotePartition {
    All,
    Trash,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskFilter {
    Today,
    InProgress,
    Incomplete,
    Overdue,
    Completed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskWithNote {
    pub task: Task,
    pub note_title: String,
    pub note_color: NoteColor,
    pub note_is_open: bool,
    pub is_overdue: bool,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskCounts {
    pub today_total: usize,
    pub today_overdue: usize,
    pub today_due: usize,
    pub in_progress: usize,
    pub incomplete: usize,
    pub overdue: usize,
    pub completed: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskListResult {
    pub items: Vec<TaskWithNote>,
    pub total: usize,
    pub counts: TaskCounts,
    pub today_date: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RestoreMode {
    Undo,
    FromTrash,
}

fn default_note_opacity() -> f64 {
    DEFAULT_WINDOW_OPACITY
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme_mode: String,          // "light" | "dark" | "system"
    pub accent_color: String,        // "indigo" | "blue" | "emerald" | "amber" | "rose" | "violet" | "custom"
    pub custom_accent_hex: String,   // e.g. "#6366F1"
    pub default_note_color: NoteColor,
    #[serde(default = "default_note_opacity")]
    pub default_note_opacity: f64,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme_mode: "system".to_string(),
            accent_color: "rose".to_string(),
            custom_accent_hex: "#6366F1".to_string(),
            default_note_color: NoteColor::Yellow,
            default_note_opacity: DEFAULT_WINDOW_OPACITY,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderAlertItem {
    pub task_id: String,
    pub note_id: String,
    pub task_title: String,
    #[serde(default)]
    pub task_remark: String,
    pub note_title: String,
    pub note_color: NoteColor,
    pub remind_at: i64,
    pub is_missed: bool,
    pub fallback_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteChangedEvent {
    pub note_id: String,
    pub task_id: Option<String>,
    pub revision: i64,
    pub action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub status: String, // "saved" | "cancelled"
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoToastPayload {
    pub note_id: String,
    pub title: String,
    pub revision: i64,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftNoteMeta {
    pub name: String,
    pub color: NoteColor,
    pub pinned: bool,
    pub collapsed: bool,
    pub opacity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskEditorContext {
    pub mode: String, // "create" | "edit"
    pub note_id: Option<String>,
    pub task_id: Option<String>,
    #[serde(default)]
    pub is_draft_note: bool,
    pub default_due_date: Option<String>,
    pub draft_meta: Option<DraftNoteMeta>,
}

#[derive(Debug, Error)]
pub enum AppError {
    #[error("VALIDATION_ERROR: {0}")]
    Validation(String),
    #[error("NOT_FOUND: {0}")]
    NotFound(String),
    #[error("CONFLICT: {message}")]
    Conflict {
        message: String,
        latest: Option<Box<NoteDetail>>,
    },
    #[error("FORBIDDEN: {0}")]
    Forbidden(String),
    #[error("STORAGE_ERROR: {0}")]
    Storage(String),
    #[error("EXPORT_ERROR: {0}")]
    Export(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IpcErrorPayload {
    pub code: String,
    pub message: String,
    pub latest: Option<NoteDetail>,
}

impl AppError {
    pub fn to_payload(&self) -> IpcErrorPayload {
        match self {
            AppError::Validation(m) => IpcErrorPayload {
                code: "VALIDATION_ERROR".into(),
                message: m.clone(),
                latest: None,
            },
            AppError::NotFound(m) => IpcErrorPayload {
                code: "NOT_FOUND".into(),
                message: m.clone(),
                latest: None,
            },
            AppError::Conflict { message, latest } => IpcErrorPayload {
                code: "CONFLICT".into(),
                message: message.clone(),
                latest: latest.as_ref().map(|b| (**b).clone()),
            },
            AppError::Forbidden(m) => IpcErrorPayload {
                code: "FORBIDDEN".into(),
                message: m.clone(),
                latest: None,
            },
            AppError::Storage(m) => IpcErrorPayload {
                code: "STORAGE_ERROR".into(),
                message: m.clone(),
                latest: None,
            },
            AppError::Export(m) => IpcErrorPayload {
                code: "EXPORT_ERROR".into(),
                message: m.clone(),
                latest: None,
            },
        }
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        AppError::Storage(format!("Database error: {err}"))
    }
}

/// Returns current local date formatted as YYYY-MM-DD.
pub fn local_today_string() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

/// Returns current UTC timestamp in milliseconds.
pub fn now_utc_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Validates YYYY-MM-DD date string.
pub fn validate_due_date(date_str: &str) -> Result<String, AppError> {
    let trimmed = date_str.trim();
    NaiveDate::parse_from_str(trimmed, "%Y-%m-%d")
        .map_err(|_| AppError::Validation(format!("Invalid due date format: {trimmed}")))?;
    Ok(trimmed.to_string())
}

/// Validates a local date-time (YYYY-MM-DD HH:MM) and converts to UTC ms.
/// Detects non-existent DST gap times and ambiguous DST fold times.
pub fn parse_local_reminder_to_utc_ms(local_datetime: &str) -> Result<(i64, Option<String>), AppError> {
    let trimmed = local_datetime.trim();
    let naive = chrono::NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M")
        .or_else(|_| chrono::NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M"))
        .map_err(|_| AppError::Validation("提醒时间格式无效，请重新选择".to_string()))?;

    match Local.from_local_datetime(&naive) {
        chrono::LocalResult::Single(dt) => Ok((dt.timestamp_millis(), None)),
        chrono::LocalResult::Ambiguous(earliest, _latest) => {
            let offset_str = earliest.offset().to_string();
            Ok((
                earliest.timestamp_millis(),
                Some(format!("夏令时重复时间，已采用时区偏移 {offset_str}")),
            ))
        }
        chrono::LocalResult::None => Err(AppError::Validation(
            "所选本地时间因夏令时调整不存在，请重新选择".to_string(),
        )),
    }
}

/// Compute display title per PRD rules:
/// - Checklist: trimmed name -> first task title -> "空白清单"
/// - Text: first non-empty line -> "空白便签"
pub fn compute_display_title(kind: NoteKind, name: &str, body: &str, tasks: &[Task]) -> String {
    match kind {
        NoteKind::Checklist => {
            let trimmed_name = name.trim();
            if !trimmed_name.is_empty() {
                return trimmed_name.to_string();
            }
            if let Some(first) = tasks.first() {
                let t = first.title.trim();
                if !t.is_empty() {
                    return t.to_string();
                }
            }
            "空白清单".to_string()
        }
        NoteKind::Text => {
            for line in body.lines() {
                let t = line.trim();
                if !t.is_empty() {
                    return t.to_string();
                }
            }
            "空白便签".to_string()
        }
    }
}

/// Extract text note excerpt: subsequent non-empty lines after the first non-empty line, up to 2 lines.
pub fn compute_text_excerpt(body: &str) -> String {
    let mut non_empty = body.lines().map(|l| l.trim()).filter(|l| !l.is_empty());
    let _first = non_empty.next();
    non_empty.take(2).collect::<Vec<_>>().join("\n")
}

/// Compute checklist progress from tasks.
pub fn compute_progress(tasks: &[Task]) -> ChecklistProgress {
    let total = tasks.len();
    let completed = tasks.iter().filter(|t| t.status == TaskStatus::Completed).count();
    let in_progress = tasks.iter().filter(|t| t.status == TaskStatus::InProgress).count();
    ChecklistProgress {
        completed,
        in_progress,
        total,
    }
}

/// Format note content for UTF-8 `.txt` export per PRD F06.
pub fn format_note_for_export(detail: &NoteDetail) -> String {
    match detail.note.kind {
        NoteKind::Text => detail.note.body.clone(),
        NoteKind::Checklist => {
            let mut lines = Vec::new();
            let title = detail.note.name.trim();
            if !title.is_empty() {
                lines.push(title.to_string());
                lines.push(String::new());
            }
            // Incomplete first in position order, then completed in completed_at desc
            let mut incomplete: Vec<&Task> = detail
                .tasks
                .iter()
                .filter(|t| t.completed_at.is_none())
                .collect();
            incomplete.sort_by_key(|t| t.position);

            let mut completed: Vec<&Task> = detail
                .tasks
                .iter()
                .filter(|t| t.completed_at.is_some())
                .collect();
            completed.sort_by(|a, b| b.completed_at.cmp(&a.completed_at).then(b.id.cmp(&a.id)));

            for task in incomplete.into_iter().chain(completed.into_iter()) {
                let marker = match task.status {
                    TaskStatus::Completed => "[x]",
                    TaskStatus::InProgress => "[-]",
                    TaskStatus::Todo => "[ ]",
                };
                let priority_prefix = match task.priority.export_tag() {
                    Some(tag) => format!("[{tag}] "),
                    None => String::new(),
                };
                if let Some(ref due) = task.due_date {
                    lines.push(format!("{marker} {priority_prefix}{} (截止: {due})", task.title));
                } else {
                    lines.push(format!("{marker} {priority_prefix}{}", task.title));
                }
                let trimmed_remark = task.remark.trim();
                if !trimmed_remark.is_empty() {
                    let mut remark_lines = trimmed_remark.lines();
                    if let Some(first_line) = remark_lines.next() {
                        lines.push(format!("    备注: {first_line}"));
                        for extra_line in remark_lines {
                            lines.push(format!("    {extra_line}"));
                        }
                    }
                }
            }
            lines.join("\n")
        }
    }
}

/// Sanitize default export filename: first 30 chars of title, replace illegal chars & Windows reserved names.
pub fn sanitize_export_filename(display_title: &str) -> String {
    let trimmed = display_title.trim();
    let base = if trimmed.is_empty() { "空白便签" } else { trimmed };

    let mut sanitized: String = base
        .chars()
        .take(30)
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();

    sanitized = sanitized.trim().trim_end_matches('.').to_string();
    if sanitized.is_empty() {
        sanitized = "空白便签".to_string();
    }

    let upper = sanitized.to_ascii_uppercase();
    let reserved = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if reserved.contains(&upper.as_str()) {
        sanitized.push('_');
    }

    format!("{sanitized}.txt")
}
