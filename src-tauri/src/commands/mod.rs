use crate::db::repo::{
    self, AddTasksResult, CreateNoteInput, DeleteTaskResult, NewTaskInput, PatchNoteInput,
    PatchTaskInput, PatchTaskResult, ReorderTasksResult, WindowStatePatch,
};
use crate::desktop::{
    broadcast_note_changed, coordinate_quit, export_note_to_file, move_note_to_primary_screen,
    note_id_from_label, note_window_label, open_draft_note_window, open_main_window,
    open_note_window, open_task_editor_window, request_window_flush, resolve_window_flush,
    show_undo_toast, AppState,
};
use crate::domain::{
    clamp_window_opacity, local_today_string, now_utc_ms, parse_local_reminder_to_utc_ms, AppError,
    AppSettings, ExportResult, IpcErrorPayload, NoteColor, NoteDetail, NoteKind, NoteListResult,
    NotePartition, ReminderAlertItem, RestoreMode, TaskEditorContext, TaskFilter, TaskListResult,
    UndoToastPayload, WindowState, COLLAPSED_WINDOW_HEIGHT, DEFAULT_WINDOW_OPACITY,
    MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH,
};
use serde::Serialize;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, Size, State, WebviewWindow};
use tauri_plugin_notification::{NotificationExt, PermissionState};

type CmdResult<T> = Result<T, IpcErrorPayload>;

fn err_map(e: AppError) -> IpcErrorPayload {
    e.to_payload()
}

/// Enforce window capability boundaries per Doc 3 Section 6:
/// - `note-<id>` windows can only mutate their own note.
fn ensure_note_access(window: &WebviewWindow, target_note_id: &str) -> Result<(), IpcErrorPayload> {
    if let Some(caller_note_id) = note_id_from_label(window.label()) {
        if caller_note_id != target_note_id {
            return Err(AppError::Forbidden("便签窗口只能修改自身数据".into()).to_payload());
        }
    }
    Ok(())
}

fn ensure_main_window(window: &WebviewWindow) -> Result<(), IpcErrorPayload> {
    if window.label() != "main" {
        return Err(AppError::Forbidden("该操作仅允许在主管理窗口执行".into()).to_payload());
    }
    Ok(())
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> CmdResult<AppSettings> {
    state
        .db
        .read(|conn| repo::get_settings(conn))
        .await
        .map_err(err_map)
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> CmdResult<AppSettings> {
    let saved = state
        .db
        .write(move |conn| repo::save_settings(conn, &settings))
        .await
        .map_err(err_map)?;
    let _ = app.emit("settings-changed", &saved);
    Ok(saved)
}

#[tauri::command]
pub async fn list_tasks(
    state: State<'_, AppState>,
    filter: TaskFilter,
    keyword: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> CmdResult<TaskListResult> {
    let today = local_today_string();
    state
        .db
        .read(move |conn| repo::list_tasks(conn, filter, keyword.as_deref(), &today, limit, offset))
        .await
        .map_err(err_map)
}

#[tauri::command]
pub async fn list_notes(
    state: State<'_, AppState>,
    partition: NotePartition,
    keyword: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> CmdResult<NoteListResult> {
    state
        .db
        .read(move |conn| repo::list_notes(conn, partition, keyword.as_deref(), limit, offset))
        .await
        .map_err(err_map)
}

#[tauri::command]
pub async fn get_note(state: State<'_, AppState>, note_id: String) -> CmdResult<NoteDetail> {
    state
        .db
        .read(move |conn| repo::get_note(conn, &note_id))
        .await
        .map_err(err_map)
}

#[tauri::command]
pub async fn create_note(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    input: CreateNoteInput,
) -> CmdResult<NoteDetail> {
    if let Some(ref requested_id) = input.id {
        ensure_note_access(&window, requested_id)?;
    }

    let now = now_utc_ms();
    let detail = state
        .db
        .write(move |conn| repo::create_note(conn, input, now))
        .await
        .map_err(err_map)?;

    broadcast_note_changed(&app, detail.note.id.clone(), None, detail.note.revision, "created");
    state.notify_reminders();
    Ok(detail)
}

#[tauri::command]
pub async fn patch_note(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    input: PatchNoteInput,
) -> CmdResult<NoteDetail> {
    ensure_note_access(&window, &input.note_id)?;
    let now = now_utc_ms();
    let detail = state
        .db
        .write(move |conn| repo::patch_note(conn, input, now))
        .await
        .map_err(err_map)?;

    broadcast_note_changed(&app, detail.note.id.clone(), None, detail.note.revision, "patched");
    Ok(detail)
}

#[tauri::command]
pub async fn add_tasks(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    note_id: String,
    expected_note_revision: i64,
    insert_after_task_id: Option<String>,
    tasks: Vec<NewTaskInput>,
) -> CmdResult<AddTasksResult> {
    ensure_note_access(&window, &note_id)?;
    let nid = note_id.clone();
    let now = now_utc_ms();
    let res = state
        .db
        .write(move |conn| {
            repo::add_tasks(
                conn,
                &nid,
                expected_note_revision,
                insert_after_task_id.as_deref(),
                tasks,
                now,
            )
        })
        .await
        .map_err(err_map)?;

    broadcast_note_changed(&app, note_id, None, res.note_revision, "tasks-added");
    state.notify_reminders();
    Ok(res)
}

#[tauri::command]
pub async fn patch_task(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    input: PatchTaskInput,
) -> CmdResult<PatchTaskResult> {
    // Check note ownership if called from a note-* window
    if let Some(caller_note_id) = note_id_from_label(window.label()) {
        let tid = input.task_id.clone();
        let owner_note_id: Option<String> = state
            .db
            .read(move |conn| {
                let mut stmt = conn.prepare("SELECT note_id FROM tasks WHERE id = ?1")?;
                let mut rows = stmt.query([tid])?;
                if let Some(row) = rows.next()? {
                    Ok(Some(row.get(0)?))
                } else {
                    Ok(None)
                }
            })
            .await
            .map_err(err_map)?;
        if let Some(owner) = owner_note_id {
            if owner != caller_note_id {
                return Err(AppError::Forbidden("便签窗口只能修改自身任务".into()).to_payload());
            }
        }
    }

    let now = now_utc_ms();
    let res = state
        .db
        .write(move |conn| repo::patch_task(conn, input, now))
        .await
        .map_err(err_map)?;

    broadcast_note_changed(
        &app,
        res.task.note_id.clone(),
        Some(res.task.id.clone()),
        res.note_revision,
        "task-patched",
    );
    state.notify_reminders();
    Ok(res)
}

#[tauri::command]
pub async fn reorder_tasks(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    note_id: String,
    expected_note_revision: i64,
    ordered_incomplete_ids: Vec<String>,
) -> CmdResult<ReorderTasksResult> {
    ensure_note_access(&window, &note_id)?;
    let nid = note_id.clone();
    let now = now_utc_ms();
    let res = state
        .db
        .write(move |conn| {
            repo::reorder_tasks(conn, &nid, expected_note_revision, ordered_incomplete_ids, now)
        })
        .await
        .map_err(err_map)?;

    broadcast_note_changed(&app, note_id, None, res.note_revision, "tasks-reordered");
    Ok(res)
}

#[tauri::command]
pub async fn delete_task(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    task_id: String,
    expected_task_revision: i64,
    confirmed: bool,
) -> CmdResult<DeleteTaskResult> {
    if let Some(caller_note_id) = note_id_from_label(window.label()) {
        let tid = task_id.clone();
        let owner_note_id: Option<String> = state
            .db
            .read(move |conn| {
                let mut stmt = conn.prepare("SELECT note_id FROM tasks WHERE id = ?1")?;
                let mut rows = stmt.query([tid])?;
                if let Some(row) = rows.next()? {
                    Ok(Some(row.get(0)?))
                } else {
                    Ok(None)
                }
            })
            .await
            .map_err(err_map)?;
        if let Some(owner) = owner_note_id {
            if owner != caller_note_id {
                return Err(AppError::Forbidden("便签窗口只能删除自身任务".into()).to_payload());
            }
        }
    }

    let now = now_utc_ms();
    let res = state
        .db
        .write(move |conn| repo::delete_task(conn, &task_id, expected_task_revision, confirmed, now))
        .await
        .map_err(err_map)?;

    broadcast_note_changed(
        &app,
        res.note_id.clone(),
        Some(res.task_id.clone()),
        res.note_revision,
        "task-deleted",
    );
    state.notify_reminders();
    Ok(res)
}

#[tauri::command]
pub async fn trash_note(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    note_id: String,
    expected_revision: Option<i64>,
) -> CmdResult<NoteDetail> {
    ensure_note_access(&window, &note_id)?;

    // If invoked from main window while note window is open, flush editor first per Doc 3 4.2
    if window.label() == "main" {
        let flushed = request_window_flush(&app, &note_id, 1500).await;
        if !flushed {
            return Err(AppError::Storage("便签窗口保存未完成，已中止移至回收站".into()).to_payload());
        }
    }

    let nid = note_id.clone();
    let now = now_utc_ms();
    let trashed = state
        .db
        .write(move |conn| repo::trash_note(conn, &nid, expected_revision, now))
        .await
        .map_err(err_map)?;

    // Close the corresponding sticky note window if open
    if let Some(note_win) = app.get_webview_window(&note_window_label(&note_id)) {
        let _ = note_win.destroy();
    }

    broadcast_note_changed(&app, note_id.clone(), None, trashed.note.revision, "trashed");
    state.notify_reminders();

    show_undo_toast(
        &app,
        UndoToastPayload {
            note_id,
            title: trashed.display_title.clone(),
            revision: trashed.note.revision,
            duration_ms: 5000,
        },
    );

    Ok(trashed)
}

#[tauri::command]
pub async fn restore_note(
    app: AppHandle,
    state: State<'_, AppState>,
    note_id: String,
    mode: RestoreMode,
) -> CmdResult<NoteDetail> {
    let nid = note_id.clone();
    let restored = state
        .db
        .write(move |conn| repo::restore_note(conn, &nid, mode))
        .await
        .map_err(err_map)?;

    if restored.window_state.is_open {
        let _ = open_note_window(&app, &restored, None, false);
    }

    // Hide independent toast window if open
    if let Some(toast_win) = app.get_webview_window("toast") {
        let _ = toast_win.close();
    }

    broadcast_note_changed(&app, note_id, None, restored.note.revision, "restored");
    Ok(restored)
}

#[tauri::command]
pub async fn purge_note(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    note_id: String,
    confirmed: bool,
) -> CmdResult<String> {
    ensure_main_window(&window)?;
    let nid = note_id.clone();
    let removed = state
        .db
        .write(move |conn| repo::purge_note(conn, &nid, confirmed))
        .await
        .map_err(err_map)?;

    broadcast_note_changed(&app, note_id, None, 0, "purged");
    Ok(removed)
}

#[tauri::command]
pub async fn open_note(
    app: AppHandle,
    state: State<'_, AppState>,
    note_id: String,
    highlight_task_id: Option<String>,
) -> CmdResult<String> {
    let nid = note_id.clone();
    let detail = state
        .db
        .read(move |conn| repo::get_note(conn, &nid))
        .await
        .map_err(err_map)?;

    if detail.note.deleted_at.is_some() {
        return Err(AppError::Validation("回收站中的便签需先恢复后再打开编辑".into()).to_payload());
    }

    let label = open_note_window(&app, &detail, highlight_task_id, true).map_err(err_map)?;
    broadcast_note_changed(&app, note_id, None, detail.note.revision, "window-opened");
    Ok(label)
}

#[tauri::command]
pub async fn open_draft_note(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: NoteKind,
    color: Option<NoteColor>,
    opacity: Option<f64>,
    default_due_date: Option<String>,
) -> CmdResult<String> {
    let settings = state
        .db
        .read(|conn| repo::get_settings(conn))
        .await
        .unwrap_or_default();
    let resolved_color = color.unwrap_or(settings.default_note_color);
    let resolved_opacity = clamp_window_opacity(opacity.unwrap_or(settings.default_note_opacity));
    open_draft_note_window(
        &app,
        kind,
        resolved_color,
        resolved_opacity,
        default_due_date,
    )
    .map_err(err_map)
}

#[tauri::command]
pub async fn open_main_window_cmd(
    app: AppHandle,
    tab: Option<String>,
    focus_search: Option<bool>,
) -> CmdResult<()> {
    open_main_window(&app, tab.as_deref(), focus_search.unwrap_or(false)).map_err(err_map)?;
    Ok(())
}

#[tauri::command]
pub async fn close_note_window(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    note_id: String,
    persisted: bool,
) -> CmdResult<()> {
    ensure_note_access(&window, &note_id)?;
    if persisted && !state.is_quitting.load(std::sync::atomic::Ordering::SeqCst) {
        let nid = note_id.clone();
        let _ = state
            .db
            .write(move |conn| {
                let _ = repo::set_window_state(
                    conn,
                    &nid,
                    WindowStatePatch {
                        is_open: Some(false),
                        ..Default::default()
                    },
                );
                Ok(())
            })
            .await;
        broadcast_note_changed(&app, note_id.clone(), None, 0, "window-closed");
    }

    if let Some(win) = app.get_webview_window(&note_window_label(&note_id)) {
        let _ = win.destroy();
    }
    Ok(())
}

#[tauri::command]
pub async fn set_window_state(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    note_id: String,
    patch: WindowStatePatch,
    persisted: Option<bool>,
) -> CmdResult<WindowState> {
    ensure_note_access(&window, &note_id)?;
    let is_persisted = persisted.unwrap_or(true);

    let ws = if is_persisted {
        let nid = note_id.clone();
        let p = patch.clone();
        state
            .db
            .write(move |conn| repo::set_window_state(conn, &nid, p))
            .await
            .map_err(err_map)?
    } else {
        WindowState {
            note_id: note_id.clone(),
            is_open: patch.is_open.unwrap_or(true),
            pinned: patch.pinned.unwrap_or(false),
            collapsed: patch.collapsed.unwrap_or(false),
            monitor_key: patch.monitor_key.flatten(),
            x: patch.x,
            y: patch.y,
            expanded_width: patch.expanded_width.unwrap_or(320.0),
            expanded_height: patch.expanded_height.unwrap_or(280.0),
            opacity: patch
                .opacity
                .map(clamp_window_opacity)
                .unwrap_or(DEFAULT_WINDOW_OPACITY),
            was_open_before_delete: false,
        }
    };

    // Apply native window changes immediately
    if let Some(win) = app.get_webview_window(&note_window_label(&note_id)) {
        if let Some(pinned) = patch.pinned {
            let _ = win.set_always_on_top(pinned);
        }
        if let Some(collapsed) = patch.collapsed {
            let scale = win.scale_factor().unwrap_or(1.0);
            let current_w = win
                .inner_size()
                .map(|s| s.width as f64 / scale)
                .unwrap_or(ws.expanded_width)
                .max(MIN_WINDOW_WIDTH);
            if collapsed {
                let _ = win.set_min_size(Some(Size::Logical(LogicalSize::new(
                    MIN_WINDOW_WIDTH,
                    COLLAPSED_WINDOW_HEIGHT,
                ))));
                let _ = win.set_size(Size::Logical(LogicalSize::new(
                    current_w,
                    COLLAPSED_WINDOW_HEIGHT,
                )));
            } else {
                let target_w = ws.expanded_width.max(MIN_WINDOW_WIDTH);
                let target_h = ws.expanded_height.max(MIN_WINDOW_HEIGHT);
                let _ = win.set_min_size(Some(Size::Logical(LogicalSize::new(
                    MIN_WINDOW_WIDTH,
                    MIN_WINDOW_HEIGHT,
                ))));
                let _ = win.set_size(Size::Logical(LogicalSize::new(target_w, target_h)));
            }
        }
    }

    if is_persisted {
        broadcast_note_changed(&app, note_id, None, 0, "window-state-changed");
    }

    Ok(ws)
}

#[tauri::command]
pub async fn move_note_to_primary_screen_cmd(
    app: AppHandle,
    note_id: String,
) -> CmdResult<WindowState> {
    move_note_to_primary_screen(&app, &note_id)
        .await
        .map_err(err_map)
}

#[tauri::command]
pub async fn export_note(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    note_id: String,
) -> CmdResult<ExportResult> {
    ensure_note_access(&window, &note_id)?;
    if window.label() == "main" {
        let _ = request_window_flush(&app, &note_id, 1000).await;
    }

    let nid = note_id.clone();
    let detail = state
        .db
        .read(move |conn| repo::get_note(conn, &nid))
        .await
        .map_err(err_map)?;

    if detail.note.deleted_at.is_some() {
        return Err(AppError::Validation("无法导出回收站中的便签".into()).to_payload());
    }

    export_note_to_file(&app, detail).await.map_err(err_map)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderValidationResult {
    pub utc_ms: i64,
    pub warning: Option<String>,
}

#[tauri::command]
pub async fn validate_reminder_time(local_datetime: String) -> CmdResult<ReminderValidationResult> {
    let (utc_ms, warning) = parse_local_reminder_to_utc_ms(&local_datetime).map_err(err_map)?;
    if utc_ms <= now_utc_ms() {
        return Err(AppError::Validation("请选择未来的提醒时间".into()).to_payload());
    }
    Ok(ReminderValidationResult { utc_ms, warning })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationPermissionStatus {
    pub granted: bool,
    pub state: String,
}

#[tauri::command]
pub async fn request_notification_permission(
    app: AppHandle,
) -> CmdResult<NotificationPermissionStatus> {
    let current = app.notification().permission_state();
    let final_state = match current {
        Ok(PermissionState::Granted) => PermissionState::Granted,
        Ok(PermissionState::Prompt) | Ok(PermissionState::PromptWithRationale) => app
            .notification()
            .request_permission()
            .unwrap_or(PermissionState::Denied),
        _ => PermissionState::Denied,
    };

    let (granted, label) = match final_state {
        PermissionState::Granted => (true, "granted"),
        PermissionState::Denied => (false, "denied"),
        _ => (false, "prompt"),
    };

    Ok(NotificationPermissionStatus {
        granted,
        state: label.to_string(),
    })
}

#[tauri::command]
pub async fn get_pending_reminders(
    state: State<'_, AppState>,
) -> CmdResult<Vec<ReminderAlertItem>> {
    let guard = state.pending_alerts.lock().unwrap();
    Ok(guard.clone())
}

#[tauri::command]
pub async fn dismiss_reminder_alerts(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: Option<String>,
) -> CmdResult<()> {
    let remaining = {
        let mut guard = state.pending_alerts.lock().unwrap();
        if let Some(tid) = task_id {
            guard.retain(|item| item.task_id != tid);
        } else {
            guard.clear();
        }
        guard.len()
    };

    if remaining == 0 {
        if let Some(win) = app.get_webview_window("reminder") {
            let _ = win.close();
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn locate_task_from_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    note_id: String,
    task_id: String,
) -> CmdResult<()> {
    // Re-verify task & note are still active before locating (Doc 3 5.2)
    let nid = note_id.clone();
    let detail = state
        .db
        .read(move |conn| repo::get_note(conn, &nid))
        .await
        .map_err(err_map)?;

    if detail.note.deleted_at.is_some() {
        return Err(AppError::NotFound("该任务所属清单已在回收站中".into()).to_payload());
    }
    if !detail.tasks.iter().any(|t| t.id == task_id) {
        return Err(AppError::NotFound("该任务已被删除".into()).to_payload());
    }

    open_note_window(&app, &detail, Some(task_id.clone()), true).map_err(err_map)?;

    let remaining = {
        let mut guard = state.pending_alerts.lock().unwrap();
        guard.retain(|item| item.task_id != task_id);
        guard.len()
    };
    if remaining == 0 {
        if let Some(win) = app.get_webview_window("reminder") {
            let _ = win.close();
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn get_pending_undo_toast(
    state: State<'_, AppState>,
) -> CmdResult<Option<UndoToastPayload>> {
    let guard = state.pending_undo.lock().unwrap();
    Ok(guard.clone())
}

#[tauri::command]
pub async fn dismiss_undo_toast(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    {
        let mut guard = state.pending_undo.lock().unwrap();
        *guard = None;
    }
    if let Some(win) = app.get_webview_window("toast") {
        let _ = win.close();
    }
    Ok(())
}

#[tauri::command]
pub async fn open_task_editor(
    app: AppHandle,
    context: TaskEditorContext,
) -> CmdResult<()> {
    open_task_editor_window(&app, context).map_err(err_map)
}

#[tauri::command]
pub async fn get_task_editor_context(
    state: State<'_, AppState>,
) -> CmdResult<Option<TaskEditorContext>> {
    let guard = state.pending_task_editor.lock().unwrap();
    Ok(guard.clone())
}

#[tauri::command]
pub async fn close_task_editor(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    {
        let mut guard = state.pending_task_editor.lock().unwrap();
        *guard = None;
    }
    if let Some(win) = app.get_webview_window("task-editor") {
        let _ = win.destroy();
    }
    Ok(())
}

#[tauri::command]
pub async fn ack_window_flush(app: AppHandle, note_id: String, ok: bool) -> CmdResult<()> {
    resolve_window_flush(&app, &note_id, ok);
    Ok(())
}

#[tauri::command]
pub async fn quit_app(app: AppHandle) -> CmdResult<()> {
    coordinate_quit(app).await.map_err(err_map)
}

#[tauri::command]
pub async fn set_simulate_write_error(
    state: State<'_, AppState>,
    enabled: bool,
) -> CmdResult<bool> {
    state.db.set_simulate_write_error(enabled);
    Ok(enabled)
}
