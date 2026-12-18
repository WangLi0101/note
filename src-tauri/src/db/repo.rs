use crate::domain::{
    clamp_window_opacity, compute_display_title, compute_progress, compute_text_excerpt,
    validate_due_date, AppError, AppSettings, ChecklistProgress, Note, NoteColor, NoteDetail,
    NoteKind, NoteListResult, NotePartition, NoteSummary, PreviewTask, ReminderAlertItem,
    RestoreMode, Task, TaskCounts, TaskFilter, TaskListResult, TaskPriority, TaskStatus,
    TaskWithNote, WindowState, DEFAULT_WINDOW_HEIGHT, DEFAULT_WINDOW_OPACITY, DEFAULT_WINDOW_WIDTH,
};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Deserializer, Serialize};
use uuid::Uuid;

/// Distinguishes omitted JSON field (`None`) from explicit JSON `null` (`Some(None)`).
fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewTaskInput {
    pub id: Option<String>,
    pub title: String,
    pub remark: Option<String>,
    pub priority: Option<TaskPriority>,
    pub status: Option<TaskStatus>,
    pub due_date: Option<String>,
    pub remind_at: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNoteInput {
    pub id: Option<String>,
    pub kind: NoteKind,
    pub name: Option<String>,
    pub body: Option<String>,
    pub color: Option<NoteColor>,
    pub tasks: Option<Vec<NewTaskInput>>,
    pub window_state: Option<WindowStatePatch>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchNoteInput {
    pub note_id: String,
    pub expected_revision: i64,
    pub name: Option<String>,
    pub body: Option<String>,
    pub color: Option<NoteColor>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchTaskInput {
    pub task_id: String,
    pub expected_revision: i64,
    pub title: Option<String>,
    pub remark: Option<String>,
    pub priority: Option<TaskPriority>,
    pub status: Option<TaskStatus>,
    pub completed: Option<bool>,
    /// Omitted -> None (unchanged); JSON null -> Some(None) (clear); JSON "YYYY-MM-DD" -> Some(Some(...))
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub due_date: Option<Option<String>>,
    /// Omitted -> None (unchanged); JSON null -> Some(None) (clear); JSON number -> Some(Some(...))
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub remind_at: Option<Option<i64>>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowStatePatch {
    pub is_open: Option<bool>,
    pub pinned: Option<bool>,
    pub collapsed: Option<bool>,
    pub monitor_key: Option<Option<String>>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub expanded_width: Option<f64>,
    pub expanded_height: Option<f64>,
    pub opacity: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddTasksResult {
    pub tasks: Vec<Task>,
    pub progress: ChecklistProgress,
    pub note_revision: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchTaskResult {
    pub task: Task,
    pub progress: ChecklistProgress,
    pub note_revision: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteTaskResult {
    pub note_id: String,
    pub task_id: String,
    pub progress: ChecklistProgress,
    pub note_revision: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderTasksResult {
    pub tasks: Vec<Task>,
    pub progress: ChecklistProgress,
    pub note_revision: i64,
}

fn row_to_note(row: &Row) -> rusqlite::Result<Note> {
    let kind_str: String = row.get("kind")?;
    let color_str: String = row.get("color")?;
    Ok(Note {
        id: row.get("id")?,
        kind: NoteKind::from_db(&kind_str).unwrap_or(NoteKind::Checklist),
        name: row.get("name")?,
        body: row.get("body")?,
        color: NoteColor::from_db(&color_str).unwrap_or(NoteColor::Yellow),
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
        deleted_at: row.get("deleted_at")?,
        revision: row.get("revision")?,
    })
}

fn row_to_task(row: &Row) -> rusqlite::Result<Task> {
    let priority_str: String = row.get("priority")?;
    let status_str: String = row.get("status")?;
    let completed_at: Option<i64> = row.get("completed_at")?;
    let status = TaskStatus::from_db(&status_str).unwrap_or(if completed_at.is_some() {
        TaskStatus::Completed
    } else {
        TaskStatus::Todo
    });
    Ok(Task {
        id: row.get("id")?,
        note_id: row.get("note_id")?,
        title: row.get("title")?,
        remark: row.get("remark")?,
        priority: TaskPriority::from_db(&priority_str).unwrap_or(TaskPriority::None),
        status,
        position: row.get("position")?,
        created_at: row.get("created_at")?,
        completed_at,
        due_date: row.get("due_date")?,
        remind_at: row.get("remind_at")?,
        notified_at: row.get("notified_at")?,
        revision: row.get("revision")?,
    })
}

fn row_to_window_state(row: &Row) -> rusqlite::Result<WindowState> {
    let is_open: i64 = row.get("is_open")?;
    let pinned: i64 = row.get("pinned")?;
    let collapsed: i64 = row.get("collapsed")?;
    let was_open: i64 = row.get("was_open_before_delete")?;
    let opacity: f64 = row.get("opacity")?;
    Ok(WindowState {
        note_id: row.get("note_id")?,
        is_open: is_open != 0,
        pinned: pinned != 0,
        collapsed: collapsed != 0,
        monitor_key: row.get("monitor_key")?,
        x: row.get("x")?,
        y: row.get("y")?,
        expanded_width: row.get("expanded_width")?,
        expanded_height: row.get("expanded_height")?,
        opacity: clamp_window_opacity(opacity),
        was_open_before_delete: was_open != 0,
    })
}

pub fn get_meta(conn: &Connection, key: &str) -> Result<Option<String>, AppError> {
    let val = conn
        .query_row(
            "SELECT value FROM app_meta WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()?;
    Ok(val)
}

pub fn set_meta(conn: &Connection, key: &str, value: &str) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO app_meta (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn get_settings(conn: &Connection) -> Result<AppSettings, AppError> {
    let mut settings: AppSettings = match get_meta(conn, "app_settings")? {
        Some(json) => serde_json::from_str(&json).unwrap_or_default(),
        None => AppSettings::default(),
    };
    settings.default_note_opacity = clamp_window_opacity(settings.default_note_opacity);
    Ok(settings)
}

pub fn save_settings(conn: &Connection, settings: &AppSettings) -> Result<AppSettings, AppError> {
    let mut normalized = settings.clone();
    normalized.default_note_opacity = clamp_window_opacity(normalized.default_note_opacity);
    let json = serde_json::to_string(&normalized)
        .map_err(|e| AppError::Validation(format!("Invalid settings: {e}")))?;
    set_meta(conn, "app_settings", &json)?;
    Ok(normalized)
}

pub fn is_initialized(conn: &Connection) -> Result<bool, AppError> {
    Ok(get_meta(conn, "initialized")?.as_deref() == Some("1"))
}

pub fn mark_initialized(conn: &Connection) -> Result<(), AppError> {
    set_meta(conn, "initialized", "1")
}

fn load_tasks_for_note(conn: &Connection, note_id: &str) -> Result<Vec<Task>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, note_id, title, remark, priority, status, position, created_at, completed_at, due_date, remind_at, notified_at, revision
         FROM tasks
         WHERE note_id = ?1
         ORDER BY
           CASE WHEN completed_at IS NULL THEN 0 ELSE 1 END ASC,
           CASE WHEN completed_at IS NULL THEN position ELSE 0 END ASC,
           CASE WHEN completed_at IS NOT NULL THEN completed_at ELSE 0 END DESC,
           id ASC",
    )?;
    let tasks = stmt
        .query_map(params![note_id], row_to_task)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(tasks)
}

fn load_window_state(conn: &Connection, note_id: &str) -> Result<WindowState, AppError> {
    let ws = conn
        .query_row(
            "SELECT note_id, is_open, pinned, collapsed, monitor_key, x, y, expanded_width, expanded_height, opacity, was_open_before_delete
             FROM window_state WHERE note_id = ?1",
            params![note_id],
            row_to_window_state,
        )
        .optional()?;
    Ok(ws.unwrap_or_else(|| WindowState::default_for(note_id.to_string())))
}

pub fn get_note(conn: &Connection, note_id: &str) -> Result<NoteDetail, AppError> {
    let note = conn
        .query_row(
            "SELECT id, kind, name, body, color, created_at, updated_at, deleted_at, revision
             FROM notes WHERE id = ?1",
            params![note_id],
            row_to_note,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Note {note_id} not found")))?;

    let tasks = load_tasks_for_note(conn, &note.id)?;
    let window_state = load_window_state(conn, &note.id)?;
    let progress = compute_progress(&tasks);
    let display_title = compute_display_title(note.kind, &note.name, &note.body, &tasks);

    Ok(NoteDetail {
        note,
        tasks,
        window_state,
        progress,
        display_title,
    })
}

pub fn create_note(
    conn: &mut Connection,
    input: CreateNoteInput,
    now_ms: i64,
) -> Result<NoteDetail, AppError> {
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let name = input.name.unwrap_or_default();
    let body = input.body.unwrap_or_default();
    let color = input.color.unwrap_or_default();

    let mut clean_tasks: Vec<(
        String,
        String,
        String,
        TaskPriority,
        TaskStatus,
        Option<String>,
        Option<i64>,
    )> = Vec::new();
    if let Some(tasks) = input.tasks {
        for t in tasks {
            let trimmed = t.title.trim();
            if trimmed.is_empty() {
                continue;
            }
            let due = match t.due_date {
                Some(ref d) if !d.trim().is_empty() => Some(validate_due_date(d)?),
                _ => None,
            };
            let tid = t
                .id
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| Uuid::new_v4().to_string());
            let remark = t.remark.map(|r| r.trim().to_string()).unwrap_or_default();
            let priority = t.priority.unwrap_or(TaskPriority::None);
            let status = t.status.unwrap_or(TaskStatus::Todo);
            let remind_at = if status == TaskStatus::Completed {
                None
            } else {
                t.remind_at
            };
            clean_tasks.push((tid, trimmed.to_string(), remark, priority, status, due, remind_at));
        }
    }

    // PRD rule: brand-new completely empty draft must not be persisted
    match input.kind {
        NoteKind::Checklist => {
            if name.trim().is_empty() && clean_tasks.is_empty() {
                return Err(AppError::Validation(
                    "空白清单草稿在无名称且无任务时不落库".to_string(),
                ));
            }
        }
        NoteKind::Text => {
            if body.trim().is_empty() {
                return Err(AppError::Validation(
                    "空白文本草稿在无内容时不落库".to_string(),
                ));
            }
        }
    }

    let ws = input.window_state.unwrap_or_default();
    let tx = conn.transaction()?;

    tx.execute(
        "INSERT INTO notes (id, kind, name, body, color, created_at, updated_at, deleted_at, revision)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, 1)",
        params![id, input.kind.as_str(), name, body, color.as_str(), now_ms, now_ms],
    )?;

    for (idx, (tid, title, remark, priority, status, due, remind_at)) in clean_tasks.into_iter().enumerate() {
        let pos = ((idx + 1) * 1000) as i64;
        let completed_at = if status == TaskStatus::Completed {
            Some(now_ms + idx as i64)
        } else {
            None
        };
        tx.execute(
            "INSERT INTO tasks (id, note_id, title, remark, priority, status, position, created_at, completed_at, due_date, remind_at, notified_at, revision)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, 1)",
            params![tid, id, title, remark, priority.as_str(), status.as_str(), pos, now_ms + idx as i64, completed_at, due, remind_at],
        )?;
    }

    tx.execute(
        "INSERT INTO window_state (note_id, is_open, pinned, collapsed, monitor_key, x, y, expanded_width, expanded_height, opacity, was_open_before_delete)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0)",
        params![
            id,
            if ws.is_open.unwrap_or(true) { 1 } else { 0 },
            if ws.pinned.unwrap_or(false) { 1 } else { 0 },
            if ws.collapsed.unwrap_or(false) { 1 } else { 0 },
            ws.monitor_key.flatten(),
            ws.x,
            ws.y,
            ws.expanded_width.unwrap_or(DEFAULT_WINDOW_WIDTH),
            ws.expanded_height.unwrap_or(DEFAULT_WINDOW_HEIGHT),
            clamp_window_opacity(ws.opacity.unwrap_or(DEFAULT_WINDOW_OPACITY)),
        ],
    )?;

    tx.commit()?;
    get_note(conn, &id)
}

pub fn patch_note(
    conn: &mut Connection,
    input: PatchNoteInput,
    now_ms: i64,
) -> Result<NoteDetail, AppError> {
    let current = get_note(conn, &input.note_id)?;
    if current.note.deleted_at.is_some() {
        return Err(AppError::Conflict {
            message: "便签已在回收站中，无法保存修改".to_string(),
            latest: Some(Box::new(current)),
        });
    }
    if current.note.revision != input.expected_revision {
        return Err(AppError::Conflict {
            message: "便签版本已变更".to_string(),
            latest: Some(Box::new(current)),
        });
    }

    let content_changed = (input.name.is_some() && input.name.as_deref() != Some(current.note.name.as_str()))
        || (input.body.is_some() && input.body.as_deref() != Some(current.note.body.as_str()));

    let new_name = input.name.unwrap_or(current.note.name);
    let new_body = input.body.unwrap_or(current.note.body);
    let new_color = input.color.unwrap_or(current.note.color);
    let new_updated_at = if content_changed {
        now_ms
    } else {
        current.note.updated_at
    };
    let new_revision = current.note.revision + 1;

    let tx = conn.transaction()?;
    let affected = tx.execute(
        "UPDATE notes SET name = ?1, body = ?2, color = ?3, updated_at = ?4, revision = ?5
         WHERE id = ?6 AND revision = ?7 AND deleted_at IS NULL",
        params![
            new_name,
            new_body,
            new_color.as_str(),
            new_updated_at,
            new_revision,
            input.note_id,
            input.expected_revision
        ],
    )?;
    if affected == 0 {
        drop(tx);
        let latest = get_note(conn, &input.note_id).ok();
        return Err(AppError::Conflict {
            message: "便签版本冲突".to_string(),
            latest: latest.map(Box::new),
        });
    }
    tx.commit()?;
    get_note(conn, &input.note_id)
}

pub fn add_tasks(
    conn: &mut Connection,
    note_id: &str,
    expected_note_revision: i64,
    insert_after_task_id: Option<&str>,
    tasks_input: Vec<NewTaskInput>,
    now_ms: i64,
) -> Result<AddTasksResult, AppError> {
    let current = get_note(conn, note_id)?;
    if current.note.kind != NoteKind::Checklist {
        return Err(AppError::Validation("仅待办清单支持添加任务".to_string()));
    }
    if current.note.deleted_at.is_some() {
        return Err(AppError::Conflict {
            message: "清单已在回收站中".to_string(),
            latest: Some(Box::new(current)),
        });
    }
    if current.note.revision != expected_note_revision {
        return Err(AppError::Conflict {
            message: "清单版本冲突".to_string(),
            latest: Some(Box::new(current)),
        });
    }

    let mut clean: Vec<(
        String,
        String,
        String,
        TaskPriority,
        TaskStatus,
        Option<String>,
        Option<i64>,
    )> = Vec::new();
    for t in tasks_input {
        let trimmed = t.title.trim();
        if trimmed.is_empty() {
            continue;
        }
        let due = match t.due_date {
            Some(ref d) if !d.trim().is_empty() => Some(validate_due_date(d)?),
            _ => None,
        };
        let tid = t
            .id
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let remark = t.remark.map(|r| r.trim().to_string()).unwrap_or_default();
        let priority = t.priority.unwrap_or(TaskPriority::None);
        let status = t.status.unwrap_or(TaskStatus::Todo);
        let remind_at = if status == TaskStatus::Completed {
            None
        } else {
            t.remind_at
        };
        clean.push((tid, trimmed.to_string(), remark, priority, status, due, remind_at));
    }

    if clean.is_empty() {
        return Err(AppError::Validation("任务内容不能为空".to_string()));
    }

    let tx = conn.transaction()?;

    // Collect all existing tasks ordered by position to compute insertion slots cleanly
    let mut existing_all: Vec<(String, i64)> = {
        let mut stmt = tx.prepare(
            "SELECT id, position FROM tasks WHERE note_id = ?1 ORDER BY position ASC, id ASC",
        )?;
        let rows = stmt
            .query_map(params![note_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    let insert_idx = if let Some(after_id) = insert_after_task_id {
        existing_all
            .iter()
            .position(|(id, _)| id == after_id)
            .map(|i| i + 1)
            .unwrap_or(existing_all.len())
    } else {
        existing_all.len()
    };

    let mut new_ids: Vec<String> = Vec::with_capacity(clean.len());
    for (offset, (tid, title, remark, priority, status, due, remind_at)) in clean.into_iter().enumerate() {
        let completed_at = if status == TaskStatus::Completed {
            Some(now_ms + offset as i64)
        } else {
            None
        };
        // Temporary position, renormalized below
        tx.execute(
            "INSERT INTO tasks (id, note_id, title, remark, priority, status, position, created_at, completed_at, due_date, remind_at, notified_at, revision)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, 1)",
            params![tid, note_id, title, remark, priority.as_str(), status.as_str(), 0i64, now_ms + offset as i64, completed_at, due, remind_at],
        )?;
        existing_all.insert(insert_idx + offset, (tid.clone(), 0));
        new_ids.push(tid);
    }

    // Renormalize positions spaced by 1000 so order is preserved strictly
    for (idx, (tid, _)) in existing_all.iter().enumerate() {
        let pos = ((idx + 1) * 1000) as i64;
        tx.execute(
            "UPDATE tasks SET position = ?1 WHERE id = ?2",
            params![pos, tid],
        )?;
    }

    let new_revision = expected_note_revision + 1;
    let affected = tx.execute(
        "UPDATE notes SET updated_at = ?1, revision = ?2 WHERE id = ?3 AND revision = ?4 AND deleted_at IS NULL",
        params![now_ms, new_revision, note_id, expected_note_revision],
    )?;
    if affected == 0 {
        drop(tx);
        let latest = get_note(conn, note_id).ok();
        return Err(AppError::Conflict {
            message: "清单版本冲突".to_string(),
            latest: latest.map(Box::new),
        });
    }

    tx.commit()?;
    let updated = get_note(conn, note_id)?;
    let inserted_tasks: Vec<Task> = new_ids
        .iter()
        .filter_map(|nid| updated.tasks.iter().find(|t| &t.id == nid).cloned())
        .collect();

    Ok(AddTasksResult {
        tasks: inserted_tasks,
        progress: updated.progress,
        note_revision: updated.note.revision,
    })
}

pub fn patch_task(
    conn: &mut Connection,
    input: PatchTaskInput,
    now_ms: i64,
) -> Result<PatchTaskResult, AppError> {
    let current_task = conn
        .query_row(
            "SELECT id, note_id, title, remark, priority, status, position, created_at, completed_at, due_date, remind_at, notified_at, revision
             FROM tasks WHERE id = ?1",
            params![input.task_id],
            row_to_task,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Task {} not found", input.task_id)))?;

    let parent = get_note(conn, &current_task.note_id)?;
    if parent.note.deleted_at.is_some() {
        return Err(AppError::Conflict {
            message: "所属清单已在回收站中".to_string(),
            latest: Some(Box::new(parent)),
        });
    }

    if current_task.revision != input.expected_revision {
        return Err(AppError::Conflict {
            message: "任务版本冲突".to_string(),
            latest: Some(Box::new(parent)),
        });
    }

    let new_title = match input.title {
        Some(ref t) => {
            let trimmed = t.trim();
            if trimmed.is_empty() {
                return Err(AppError::Validation("任务内容不能为空".to_string()));
            }
            trimmed.to_string()
        }
        None => current_task.title.clone(),
    };

    let new_remark = match input.remark {
        Some(ref r) => r.trim().to_string(),
        None => current_task.remark.clone(),
    };

    let new_priority = input.priority.unwrap_or(current_task.priority);

    let new_due_date = match input.due_date {
        Some(Some(ref d)) if !d.trim().is_empty() => Some(validate_due_date(d)?),
        Some(_) => None,
        None => current_task.due_date.clone(),
    };

    let mut new_status = current_task.status;
    let mut new_completed_at = current_task.completed_at;
    let mut new_remind_at = current_task.remind_at;
    let mut new_notified_at = current_task.notified_at;

    if let Some(target_status) = input.status {
        new_status = target_status;
        match target_status {
            TaskStatus::Completed => {
                if new_completed_at.is_none() {
                    new_completed_at = Some(now_ms);
                }
                // PRD: completing cancels pending reminder
                new_remind_at = None;
                new_notified_at = None;
            }
            TaskStatus::Todo | TaskStatus::InProgress => {
                new_completed_at = None;
            }
        }
    } else if let Some(target_completed) = input.completed {
        if target_completed {
            new_status = TaskStatus::Completed;
            if new_completed_at.is_none() {
                new_completed_at = Some(now_ms);
            }
            // PRD: completing cancels pending reminder
            new_remind_at = None;
            new_notified_at = None;
        } else {
            // PRD: uncompleting clears completed_at, keeps due_date & original position, does not restore reminder
            new_status = TaskStatus::Todo;
            new_completed_at = None;
        }
    }

    if let Some(remind_patch) = input.remind_at {
        if new_completed_at.is_some() && remind_patch.is_some() {
            return Err(AppError::Validation("已完成的任务不能设置提醒".to_string()));
        }
        if remind_patch != new_remind_at {
            new_remind_at = remind_patch;
            // Reset notified_at whenever reminder is modified or cleared
            new_notified_at = None;
        }
    }

    let new_task_rev = current_task.revision + 1;
    let new_note_rev = parent.note.revision + 1;

    let tx = conn.transaction()?;
    let affected = tx.execute(
        "UPDATE tasks
         SET title = ?1, remark = ?2, priority = ?3, status = ?4, completed_at = ?5, due_date = ?6, remind_at = ?7, notified_at = ?8, revision = ?9
         WHERE id = ?10 AND revision = ?11",
        params![
            new_title,
            new_remark,
            new_priority.as_str(),
            new_status.as_str(),
            new_completed_at,
            new_due_date,
            new_remind_at,
            new_notified_at,
            new_task_rev,
            input.task_id,
            input.expected_revision
        ],
    )?;
    if affected == 0 {
        drop(tx);
        let latest = get_note(conn, &current_task.note_id).ok();
        return Err(AppError::Conflict {
            message: "任务版本冲突".to_string(),
            latest: latest.map(Box::new),
        });
    }

    tx.execute(
        "UPDATE notes SET updated_at = ?1, revision = ?2 WHERE id = ?3",
        params![now_ms, new_note_rev, current_task.note_id],
    )?;

    tx.commit()?;

    let updated = get_note(conn, &current_task.note_id)?;
    let task = updated
        .tasks
        .into_iter()
        .find(|t| t.id == input.task_id)
        .ok_or_else(|| AppError::NotFound("Task disappeared after update".into()))?;

    Ok(PatchTaskResult {
        task,
        progress: updated.progress,
        note_revision: updated.note.revision,
    })
}

/// Reorder incomplete tasks using their existing position slots so completed tasks keep their original positions!
pub fn reorder_tasks(
    conn: &mut Connection,
    note_id: &str,
    expected_note_revision: i64,
    ordered_incomplete_ids: Vec<String>,
    now_ms: i64,
) -> Result<ReorderTasksResult, AppError> {
    let current = get_note(conn, note_id)?;
    if current.note.deleted_at.is_some() {
        return Err(AppError::Conflict {
            message: "清单已在回收站中".to_string(),
            latest: Some(Box::new(current)),
        });
    }
    if current.note.revision != expected_note_revision {
        return Err(AppError::Conflict {
            message: "清单版本冲突".to_string(),
            latest: Some(Box::new(current)),
        });
    }

    let mut incomplete_tasks: Vec<&Task> = current
        .tasks
        .iter()
        .filter(|t| t.completed_at.is_none())
        .collect();
    incomplete_tasks.sort_by_key(|t| t.position);

    if incomplete_tasks.len() != ordered_incomplete_ids.len() {
        return Err(AppError::Validation(
            "排序任务数量与当前未完成任务不一致".to_string(),
        ));
    }

    let existing_slots: Vec<i64> = incomplete_tasks.iter().map(|t| t.position).collect();
    for id in &ordered_incomplete_ids {
        if !incomplete_tasks.iter().any(|t| &t.id == id) {
            return Err(AppError::Validation(format!("无效的任务 ID: {id}")));
        }
    }

    let tx = conn.transaction()?;
    for (tid, slot) in ordered_incomplete_ids.iter().zip(existing_slots.iter()) {
        tx.execute(
            "UPDATE tasks SET position = ?1, revision = revision + 1 WHERE id = ?2 AND note_id = ?3",
            params![slot, tid, note_id],
        )?;
    }

    let new_note_rev = expected_note_revision + 1;
    let affected = tx.execute(
        "UPDATE notes SET updated_at = ?1, revision = ?2 WHERE id = ?3 AND revision = ?4 AND deleted_at IS NULL",
        params![now_ms, new_note_rev, note_id, expected_note_revision],
    )?;
    if affected == 0 {
        drop(tx);
        let latest = get_note(conn, note_id).ok();
        return Err(AppError::Conflict {
            message: "清单版本冲突".to_string(),
            latest: latest.map(Box::new),
        });
    }

    tx.commit()?;
    let updated = get_note(conn, note_id)?;
    Ok(ReorderTasksResult {
        tasks: updated.tasks,
        progress: updated.progress,
        note_revision: updated.note.revision,
    })
}

pub fn delete_task(
    conn: &mut Connection,
    task_id: &str,
    expected_task_revision: i64,
    confirmed: bool,
    now_ms: i64,
) -> Result<DeleteTaskResult, AppError> {
    if !confirmed {
        return Err(AppError::Validation("删除单项任务需要确认".to_string()));
    }

    let current_task = conn
        .query_row(
            "SELECT id, note_id, title, remark, priority, status, position, created_at, completed_at, due_date, remind_at, notified_at, revision
             FROM tasks WHERE id = ?1",
            params![task_id],
            row_to_task,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Task {task_id} not found")))?;

    let parent = get_note(conn, &current_task.note_id)?;
    if parent.note.deleted_at.is_some() {
        return Err(AppError::Conflict {
            message: "所属清单已在回收站中".to_string(),
            latest: Some(Box::new(parent)),
        });
    }
    if current_task.revision != expected_task_revision {
        return Err(AppError::Conflict {
            message: "任务版本冲突".to_string(),
            latest: Some(Box::new(parent)),
        });
    }

    let tx = conn.transaction()?;
    let deleted = tx.execute(
        "DELETE FROM tasks WHERE id = ?1 AND revision = ?2",
        params![task_id, expected_task_revision],
    )?;
    if deleted == 0 {
        drop(tx);
        let latest = get_note(conn, &current_task.note_id).ok();
        return Err(AppError::Conflict {
            message: "任务版本冲突".to_string(),
            latest: latest.map(Box::new),
        });
    }

    let new_rev = parent.note.revision + 1;
    tx.execute(
        "UPDATE notes SET updated_at = ?1, revision = ?2 WHERE id = ?3",
        params![now_ms, new_rev, current_task.note_id],
    )?;
    tx.commit()?;

    let updated = get_note(conn, &current_task.note_id)?;
    Ok(DeleteTaskResult {
        note_id: current_task.note_id,
        task_id: task_id.to_string(),
        progress: updated.progress,
        note_revision: updated.note.revision,
    })
}

pub fn trash_note(
    conn: &mut Connection,
    note_id: &str,
    expected_revision: Option<i64>,
    now_ms: i64,
) -> Result<NoteDetail, AppError> {
    let current = get_note(conn, note_id)?;
    if current.note.deleted_at.is_some() {
        return Ok(current);
    }
    if let Some(exp) = expected_revision {
        if current.note.revision != exp {
            return Err(AppError::Conflict {
                message: "便签版本冲突".to_string(),
                latest: Some(Box::new(current)),
            });
        }
    }

    let tx = conn.transaction()?;
    let new_rev = current.note.revision + 1;
    tx.execute(
        "UPDATE notes SET deleted_at = ?1, revision = ?2 WHERE id = ?3",
        params![now_ms, new_rev, note_id],
    )?;
    // Cancel all pending reminders for tasks in this checklist
    tx.execute(
        "UPDATE tasks SET remind_at = NULL, notified_at = NULL WHERE note_id = ?1",
        params![note_id],
    )?;
    // Record open state before delete and mark closed
    tx.execute(
        "UPDATE window_state SET was_open_before_delete = is_open, is_open = 0 WHERE note_id = ?1",
        params![note_id],
    )?;
    tx.commit()?;

    get_note(conn, note_id)
}

pub fn restore_note(
    conn: &mut Connection,
    note_id: &str,
    mode: RestoreMode,
) -> Result<NoteDetail, AppError> {
    let current = get_note(conn, note_id)?;
    if current.note.deleted_at.is_none() {
        return Ok(current);
    }

    let tx = conn.transaction()?;
    let new_rev = current.note.revision + 1;
    // PRD: preserve original updated_at; clear deleted_at; reminders are NOT restored
    tx.execute(
        "UPDATE notes SET deleted_at = NULL, revision = ?1 WHERE id = ?2",
        params![new_rev, note_id],
    )?;

    let should_open = match mode {
        RestoreMode::Undo => current.window_state.was_open_before_delete,
        RestoreMode::FromTrash => false,
    };

    tx.execute(
        "UPDATE window_state SET is_open = ?1, was_open_before_delete = 0 WHERE note_id = ?2",
        params![if should_open { 1 } else { 0 }, note_id],
    )?;
    tx.commit()?;

    get_note(conn, note_id)
}

pub fn purge_note(
    conn: &mut Connection,
    note_id: &str,
    confirmed: bool,
) -> Result<String, AppError> {
    if !confirmed {
        return Err(AppError::Validation("永久删除必须经过用户确认".to_string()));
    }
    let current = get_note(conn, note_id)?;
    if current.note.deleted_at.is_none() {
        return Err(AppError::Validation("仅回收站中的便签可永久删除".to_string()));
    }
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM notes WHERE id = ?1", params![note_id])?;
    tx.commit()?;
    Ok(note_id.to_string())
}

pub fn set_window_state(
    conn: &mut Connection,
    note_id: &str,
    patch: WindowStatePatch,
) -> Result<WindowState, AppError> {
    // Ensure note exists
    let exists: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM notes WHERE id = ?1)",
            params![note_id],
            |r| r.get(0),
        )?;
    if !exists {
        return Err(AppError::NotFound(format!("Note {note_id} not found")));
    }

    let current = load_window_state(conn, note_id)?;
    let next = WindowState {
        note_id: note_id.to_string(),
        is_open: patch.is_open.unwrap_or(current.is_open),
        pinned: patch.pinned.unwrap_or(current.pinned),
        collapsed: patch.collapsed.unwrap_or(current.collapsed),
        monitor_key: match patch.monitor_key {
            Some(v) => v,
            None => current.monitor_key,
        },
        x: patch.x.or(current.x),
        y: patch.y.or(current.y),
        expanded_width: patch
            .expanded_width
            .unwrap_or(current.expanded_width)
            .max(220.0),
        expanded_height: patch
            .expanded_height
            .unwrap_or(current.expanded_height)
            .max(160.0),
        opacity: patch
            .opacity
            .map(clamp_window_opacity)
            .unwrap_or(current.opacity),
        was_open_before_delete: current.was_open_before_delete,
    };

    conn.execute(
        "INSERT INTO window_state (note_id, is_open, pinned, collapsed, monitor_key, x, y, expanded_width, expanded_height, opacity, was_open_before_delete)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(note_id) DO UPDATE SET
           is_open = excluded.is_open,
           pinned = excluded.pinned,
           collapsed = excluded.collapsed,
           monitor_key = excluded.monitor_key,
           x = excluded.x,
           y = excluded.y,
           expanded_width = excluded.expanded_width,
           expanded_height = excluded.expanded_height,
           opacity = excluded.opacity",
        params![
            next.note_id,
            if next.is_open { 1 } else { 0 },
            if next.pinned { 1 } else { 0 },
            if next.collapsed { 1 } else { 0 },
            next.monitor_key,
            next.x,
            next.y,
            next.expanded_width,
            next.expanded_height,
            next.opacity,
            if next.was_open_before_delete { 1 } else { 0 }
        ],
    )?;

    Ok(next)
}

pub fn list_open_notes(conn: &Connection) -> Result<Vec<NoteDetail>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT n.id
         FROM notes n
         JOIN window_state w ON w.note_id = n.id
         WHERE n.deleted_at IS NULL AND w.is_open = 1
         ORDER BY n.updated_at ASC",
    )?;
    let ids: Vec<String> = stmt
        .query_map([], |r| r.get(0))?
        .collect::<Result<Vec<_>, _>>()?;

    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        if let Ok(detail) = get_note(conn, &id) {
            out.push(detail);
        }
    }
    Ok(out)
}

pub fn list_notes(
    conn: &Connection,
    partition: NotePartition,
    keyword: Option<&str>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<NoteListResult, AppError> {
    let active_count: usize = conn.query_row(
        "SELECT COUNT(*) FROM notes WHERE deleted_at IS NULL",
        [],
        |r| r.get::<_, i64>(0),
    )? as usize;

    let trash_count: usize = conn.query_row(
        "SELECT COUNT(*) FROM notes WHERE deleted_at IS NOT NULL",
        [],
        |r| r.get::<_, i64>(0),
    )? as usize;

    let kw = keyword.map(|s| s.trim()).unwrap_or("");
    let limit_i64 = limit.unwrap_or(500) as i64;
    let offset_i64 = offset.unwrap_or(0) as i64;

    let (where_part, order_part) = match partition {
        NotePartition::All => ("n.deleted_at IS NULL", "n.updated_at DESC, n.id ASC"),
        NotePartition::Trash => ("n.deleted_at IS NOT NULL", "n.deleted_at DESC, n.id ASC"),
    };

    let (count_sql, list_sql) = if kw.is_empty() {
        (
            format!("SELECT COUNT(*) FROM notes n WHERE {where_part}"),
            format!(
                "SELECT n.id, n.kind, n.name, n.body, n.color, n.created_at, n.updated_at, n.deleted_at, n.revision,
                        COALESCE(w.is_open, 0) AS is_open,
                        COALESCE(w.pinned, 0) AS pinned,
                        COALESCE(w.collapsed, 0) AS collapsed
                 FROM notes n
                 LEFT JOIN window_state w ON w.note_id = n.id
                 WHERE {where_part}
                 ORDER BY {order_part}
                 LIMIT ?1 OFFSET ?2"
            ),
        )
    } else {
        let search_clause = "(instr(lower(n.name), lower(?1)) > 0
            OR instr(lower(n.body), lower(?1)) > 0
            OR EXISTS (SELECT 1 FROM tasks t WHERE t.note_id = n.id AND (instr(lower(t.title), lower(?1)) > 0 OR instr(lower(t.remark), lower(?1)) > 0)))";
        (
            format!("SELECT COUNT(*) FROM notes n WHERE {where_part} AND {search_clause}"),
            format!(
                "SELECT n.id, n.kind, n.name, n.body, n.color, n.created_at, n.updated_at, n.deleted_at, n.revision,
                        COALESCE(w.is_open, 0) AS is_open,
                        COALESCE(w.pinned, 0) AS pinned,
                        COALESCE(w.collapsed, 0) AS collapsed
                 FROM notes n
                 LEFT JOIN window_state w ON w.note_id = n.id
                 WHERE {where_part} AND {search_clause}
                 ORDER BY {order_part}
                 LIMIT ?2 OFFSET ?3"
            ),
        )
    };

    let total: usize = if kw.is_empty() {
        conn.query_row(&count_sql, [], |r| r.get::<_, i64>(0))? as usize
    } else {
        conn.query_row(&count_sql, params![kw], |r| r.get::<_, i64>(0))? as usize
    };

    struct RawNoteRow {
        note: Note,
        is_open: bool,
        pinned: bool,
        collapsed: bool,
    }

    let mut stmt = conn.prepare(&list_sql)?;
    let map_row = |row: &Row| -> rusqlite::Result<RawNoteRow> {
        let note = row_to_note(row)?;
        let is_open: i64 = row.get("is_open")?;
        let pinned: i64 = row.get("pinned")?;
        let collapsed: i64 = row.get("collapsed")?;
        Ok(RawNoteRow {
            note,
            is_open: is_open != 0,
            pinned: pinned != 0,
            collapsed: collapsed != 0,
        })
    };

    let rows: Vec<RawNoteRow> = if kw.is_empty() {
        stmt.query_map(params![limit_i64, offset_i64], map_row)?
            .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map(params![kw, limit_i64, offset_i64], map_row)?
            .collect::<Result<Vec<_>, _>>()?
    };

    let mut items = Vec::with_capacity(rows.len());
    for raw in rows {
        let tasks = if raw.note.kind == NoteKind::Checklist {
            load_tasks_for_note(conn, &raw.note.id)?
        } else {
            Vec::new()
        };
        let progress = compute_progress(&tasks);
        let display_title =
            compute_display_title(raw.note.kind, &raw.note.name, &raw.note.body, &tasks);
        let excerpt = match raw.note.kind {
            NoteKind::Text => compute_text_excerpt(&raw.note.body),
            NoteKind::Checklist => String::new(),
        };
        let preview_tasks = tasks
            .iter()
            .take(4)
            .map(|t| PreviewTask {
                id: t.id.clone(),
                title: t.title.clone(),
                remark: t.remark.clone(),
                priority: t.priority,
                status: t.status,
                completed: t.completed_at.is_some(),
                due_date: t.due_date.clone(),
                revision: t.revision,
            })
            .collect();

        items.push(NoteSummary {
            id: raw.note.id,
            kind: raw.note.kind,
            name: raw.note.name,
            display_title,
            excerpt,
            preview_tasks,
            color: raw.note.color,
            created_at: raw.note.created_at,
            updated_at: raw.note.updated_at,
            deleted_at: raw.note.deleted_at,
            revision: raw.note.revision,
            progress,
            is_open: raw.is_open,
            pinned: raw.pinned,
            collapsed: raw.collapsed,
        });
    }

    Ok(NoteListResult {
        items,
        total,
        active_count,
        trash_count,
    })
}

pub fn compute_task_counts(conn: &Connection, today: &str) -> Result<TaskCounts, AppError> {
    let today_overdue: usize = conn.query_row(
        "SELECT COUNT(*) FROM tasks t JOIN notes n ON n.id = t.note_id
         WHERE n.deleted_at IS NULL AND t.completed_at IS NULL AND t.due_date IS NOT NULL AND t.due_date < ?1",
        params![today],
        |r| r.get::<_, i64>(0),
    )? as usize;

    let today_due: usize = conn.query_row(
        "SELECT COUNT(*) FROM tasks t JOIN notes n ON n.id = t.note_id
         WHERE n.deleted_at IS NULL AND t.completed_at IS NULL AND t.due_date = ?1",
        params![today],
        |r| r.get::<_, i64>(0),
    )? as usize;

    let in_progress: usize = conn.query_row(
        "SELECT COUNT(*) FROM tasks t JOIN notes n ON n.id = t.note_id
         WHERE n.deleted_at IS NULL AND t.completed_at IS NULL AND t.status = 'in_progress'",
        [],
        |r| r.get::<_, i64>(0),
    )? as usize;

    let incomplete: usize = conn.query_row(
        "SELECT COUNT(*) FROM tasks t JOIN notes n ON n.id = t.note_id
         WHERE n.deleted_at IS NULL AND t.completed_at IS NULL",
        [],
        |r| r.get::<_, i64>(0),
    )? as usize;

    let completed: usize = conn.query_row(
        "SELECT COUNT(*) FROM tasks t JOIN notes n ON n.id = t.note_id
         WHERE n.deleted_at IS NULL AND t.completed_at IS NOT NULL",
        [],
        |r| r.get::<_, i64>(0),
    )? as usize;

    Ok(TaskCounts {
        today_total: today_overdue + today_due,
        today_overdue,
        today_due,
        in_progress,
        incomplete,
        overdue: today_overdue,
        completed,
    })
}

pub fn list_tasks(
    conn: &Connection,
    filter: TaskFilter,
    keyword: Option<&str>,
    today: &str,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<TaskListResult, AppError> {
    let counts = compute_task_counts(conn, today)?;
    let kw = keyword.map(|s| s.trim()).unwrap_or("");
    let limit_i64 = limit.unwrap_or(500) as i64;
    let offset_i64 = offset.unwrap_or(0) as i64;

    let (filter_clause, order_clause, uses_today) = match filter {
        TaskFilter::Today => (
            "t.completed_at IS NULL AND t.due_date IS NOT NULL AND t.due_date <= ?1",
            "t.due_date ASC, CASE t.priority WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC, t.created_at ASC, t.id ASC",
            true,
        ),
        TaskFilter::InProgress => (
            "t.completed_at IS NULL AND t.status = 'in_progress'",
            "CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END ASC, t.due_date ASC, CASE t.priority WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC, t.created_at ASC, t.id ASC",
            false,
        ),
        TaskFilter::Incomplete => (
            "t.completed_at IS NULL",
            "CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END ASC, t.due_date ASC, CASE t.priority WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC, t.created_at ASC, t.id ASC",
            false,
        ),
        TaskFilter::Overdue => (
            "t.completed_at IS NULL AND t.due_date IS NOT NULL AND t.due_date < ?1",
            "t.due_date ASC, CASE t.priority WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC, t.created_at ASC, t.id ASC",
            true,
        ),
        TaskFilter::Completed => (
            "t.completed_at IS NOT NULL",
            "t.completed_at DESC, t.id DESC",
            false,
        ),
    };

    // Note: search matches task title, remark AND checklist name (or derived display title)
    let search_clause = if kw.is_empty() {
        ""
    } else if uses_today {
        " AND (instr(lower(t.title), lower(?2)) > 0 OR instr(lower(t.remark), lower(?2)) > 0 OR instr(lower(n.name), lower(?2)) > 0)"
    } else {
        " AND (instr(lower(t.title), lower(?1)) > 0 OR instr(lower(t.remark), lower(?1)) > 0 OR instr(lower(n.name), lower(?1)) > 0)"
    };

    let base_from = "FROM tasks t
         JOIN notes n ON n.id = t.note_id
         LEFT JOIN window_state w ON w.note_id = n.id";

    let limit_param = match (uses_today, !kw.is_empty()) {
        (true, true) => "LIMIT ?3 OFFSET ?4",
        (true, false) | (false, true) => "LIMIT ?2 OFFSET ?3",
        (false, false) => "LIMIT ?1 OFFSET ?2",
    };

    let sql = format!(
        "SELECT t.id, t.note_id, t.title, t.remark, t.priority, t.status, t.position, t.created_at, t.completed_at, t.due_date, t.remind_at, t.notified_at, t.revision,
                n.name AS note_name,
                n.color AS note_color,
                COALESCE(w.is_open, 0) AS note_is_open,
                (SELECT ft.title FROM tasks ft WHERE ft.note_id = n.id ORDER BY CASE WHEN ft.completed_at IS NULL THEN 0 ELSE 1 END, ft.position ASC LIMIT 1) AS first_task_title
         {base_from}
         WHERE n.deleted_at IS NULL AND {filter_clause}{search_clause}
         ORDER BY {order_clause}
         {limit_param}"
    );

    let count_sql = format!(
        "SELECT COUNT(*) {base_from} WHERE n.deleted_at IS NULL AND {filter_clause}{search_clause}"
    );

    let total: usize = match (uses_today, !kw.is_empty()) {
        (true, true) => conn.query_row(&count_sql, params![today, kw], |r| r.get::<_, i64>(0))? as usize,
        (true, false) => conn.query_row(&count_sql, params![today], |r| r.get::<_, i64>(0))? as usize,
        (false, true) => conn.query_row(&count_sql, params![kw], |r| r.get::<_, i64>(0))? as usize,
        (false, false) => conn.query_row(&count_sql, [], |r| r.get::<_, i64>(0))? as usize,
    };

    let today_owned = today.to_string();
    let map_row = |row: &Row| -> rusqlite::Result<TaskWithNote> {
        let task = row_to_task(row)?;
        let note_name: String = row.get("note_name")?;
        let first_task_title: Option<String> = row.get("first_task_title")?;
        let note_color_str: String = row.get("note_color")?;
        let note_is_open: i64 = row.get("note_is_open")?;
        let note_title = if !note_name.trim().is_empty() {
            note_name.trim().to_string()
        } else if let Some(ft) = first_task_title {
            ft.trim().to_string()
        } else {
            "空白清单".to_string()
        };
        let is_overdue = task.completed_at.is_none()
            && task
                .due_date
                .as_deref()
                .map(|d| d < today_owned.as_str())
                .unwrap_or(false);

        Ok(TaskWithNote {
            task,
            note_title,
            note_color: NoteColor::from_db(&note_color_str).unwrap_or(NoteColor::Yellow),
            note_is_open: note_is_open != 0,
            is_overdue,
        })
    };

    let mut stmt = conn.prepare(&sql)?;
    let items: Vec<TaskWithNote> = match (uses_today, !kw.is_empty()) {
        (true, true) => stmt
            .query_map(params![today, kw, limit_i64, offset_i64], map_row)?
            .collect::<Result<Vec<_>, _>>()?,
        (true, false) => stmt
            .query_map(params![today, limit_i64, offset_i64], map_row)?
            .collect::<Result<Vec<_>, _>>()?,
        (false, true) => stmt
            .query_map(params![kw, limit_i64, offset_i64], map_row)?
            .collect::<Result<Vec<_>, _>>()?,
        (false, false) => stmt
            .query_map(params![limit_i64, offset_i64], map_row)?
            .collect::<Result<Vec<_>, _>>()?,
    };

    Ok(TaskListResult {
        items,
        total,
        counts,
        today_date: today.to_string(),
    })
}

/// Query all due, unnotified, incomplete reminders belonging to active notes.
pub fn query_due_reminders(
    conn: &Connection,
    now_ms: i64,
    is_missed: bool,
) -> Result<Vec<ReminderAlertItem>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT t.id AS task_id, t.note_id, t.title AS task_title, t.remark AS task_remark, t.remind_at,
                n.name AS note_name, n.color AS note_color
         FROM tasks t
         JOIN notes n ON n.id = t.note_id
         WHERE n.deleted_at IS NULL
           AND t.completed_at IS NULL
           AND t.remind_at IS NOT NULL
           AND t.notified_at IS NULL
           AND t.remind_at <= ?1
         ORDER BY t.remind_at ASC, t.id ASC",
    )?;
    let rows = stmt
        .query_map(params![now_ms], |row| {
            let note_name: String = row.get("note_name")?;
            let task_title: String = row.get("task_title")?;
            let task_remark: String = row.get("task_remark")?;
            let color_str: String = row.get("note_color")?;
            let note_title = if !note_name.trim().is_empty() {
                note_name
            } else {
                task_title.clone()
            };
            Ok(ReminderAlertItem {
                task_id: row.get("task_id")?,
                note_id: row.get("note_id")?,
                task_title,
                task_remark,
                note_title,
                note_color: NoteColor::from_db(&color_str).unwrap_or(NoteColor::Yellow),
                remind_at: row.get("remind_at")?,
                is_missed,
                fallback_reason: None,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(rows)
}

/// Query earliest pending reminder timestamp (in UTC ms) if any.
pub fn next_pending_reminder_time(conn: &Connection) -> Result<Option<i64>, AppError> {
    let next: Option<i64> = conn
        .query_row(
            "SELECT MIN(t.remind_at)
             FROM tasks t
             JOIN notes n ON n.id = t.note_id
             WHERE n.deleted_at IS NULL
               AND t.completed_at IS NULL
               AND t.remind_at IS NOT NULL
               AND t.notified_at IS NULL",
            [],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    Ok(next)
}

/// Atomically mark a reminder notified ONLY if it is still valid and matches `expected_remind_at`.
pub fn mark_reminder_notified(
    conn: &Connection,
    task_id: &str,
    expected_remind_at: i64,
    notified_at: i64,
) -> Result<bool, AppError> {
    let affected = conn.execute(
        "UPDATE tasks
         SET notified_at = ?1
         WHERE id = ?2
           AND remind_at = ?3
           AND notified_at IS NULL
           AND completed_at IS NULL
           AND EXISTS (SELECT 1 FROM notes n WHERE n.id = tasks.note_id AND n.deleted_at IS NULL)",
        params![notified_at, task_id, expected_remind_at],
    )?;
    Ok(affected > 0)
}
