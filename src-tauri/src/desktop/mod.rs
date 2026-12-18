use crate::db::{repo, DbWorker};
use crate::domain::{
    clamp_window_opacity, format_note_for_export, local_today_string, sanitize_export_filename,
    AppError, ExportResult, NoteChangedEvent, NoteColor, NoteDetail, NoteKind, ReminderAlertItem,
    TaskEditorContext, UndoToastPayload, COLLAPSED_WINDOW_HEIGHT, DEFAULT_WINDOW_HEIGHT,
    DEFAULT_WINDOW_WIDTH, MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH, WINDOW_STAGGER_PX,
};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize,
    Position, Size, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::{NotificationExt, PermissionState};
use tokio::sync::{oneshot, Notify};
use uuid::Uuid;

pub struct AppState {
    pub db: DbWorker,
    pub opening_notes: Mutex<HashSet<String>>,
    pub pending_alerts: Mutex<Vec<ReminderAlertItem>>,
    pub pending_undo: Mutex<Option<UndoToastPayload>>,
    pub pending_task_editor: Mutex<Option<TaskEditorContext>>,
    pub is_quitting: AtomicBool,
    pub stagger_counter: AtomicUsize,
    pub reminder_notify: Arc<Notify>,
    pub flush_waiters: Mutex<HashMap<String, Vec<oneshot::Sender<bool>>>>,
}

impl AppState {
    pub fn new(db: DbWorker) -> Self {
        Self {
            db,
            opening_notes: Mutex::new(HashSet::new()),
            pending_alerts: Mutex::new(Vec::new()),
            pending_undo: Mutex::new(None),
            pending_task_editor: Mutex::new(None),
            is_quitting: AtomicBool::new(false),
            stagger_counter: AtomicUsize::new(0),
            reminder_notify: Arc::new(Notify::new()),
            flush_waiters: Mutex::new(HashMap::new()),
        }
    }

    pub fn notify_reminders(&self) {
        self.reminder_notify.notify_one();
    }
}

pub fn note_window_label(note_id: &str) -> String {
    format!("note-{note_id}")
}

pub fn note_id_from_label(label: &str) -> Option<&str> {
    label.strip_prefix("note-")
}

/// Emit `note-changed` to all windows so list and open notes stay synchronized.
pub fn broadcast_note_changed(
    app: &AppHandle,
    note_id: String,
    task_id: Option<String>,
    revision: i64,
    action: &str,
) {
    let payload = NoteChangedEvent {
        note_id,
        task_id,
        revision,
        action: action.to_string(),
    };
    let _ = app.emit("note-changed", payload);
}

#[derive(Debug, Clone)]
struct MonitorWorkArea {
    key: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn monitor_to_work_area(m: &tauri::Monitor, fallback_key: &str) -> MonitorWorkArea {
    let scale = m.scale_factor();
    let pos = m.position();
    let size = m.size();
    MonitorWorkArea {
        key: m.name().cloned().unwrap_or_else(|| fallback_key.into()),
        x: pos.x as f64 / scale,
        y: pos.y as f64 / scale,
        width: size.width as f64 / scale,
        height: size.height as f64 / scale,
    }
}

fn get_monitors_logical(app: &AppHandle) -> (Vec<MonitorWorkArea>, Option<MonitorWorkArea>) {
    let mut list = Vec::new();
    let mut primary = None;

    if let Ok(Some(pm)) = app.primary_monitor() {
        primary = Some(monitor_to_work_area(&pm, "primary"));
    }

    if let Ok(monitors) = app.available_monitors() {
        for (idx, m) in monitors.into_iter().enumerate() {
            list.push(monitor_to_work_area(&m, &format!("monitor-{idx}")));
        }
    }

    if primary.is_none() {
        primary = list.first().cloned();
    }

    (list, primary)
}

/// Resolve the currently active monitor in logical coordinates:
/// 1. Monitor under the mouse cursor (handles macOS logical CGDisplayBounds vs Windows physical pixels)
/// 2. Monitor hosting any currently focused app window
/// 3. Primary monitor (or first available monitor / safe default)
fn get_active_monitor_logical(app: &AppHandle) -> MonitorWorkArea {
    if let Ok(cursor) = app.cursor_position() {
        #[cfg(target_os = "macos")]
        let (pt_x, pt_y) = {
            let primary_scale = app
                .primary_monitor()
                .ok()
                .flatten()
                .map(|m| m.scale_factor())
                .unwrap_or(1.0);
            (cursor.x / primary_scale, cursor.y / primary_scale)
        };
        #[cfg(not(target_os = "macos"))]
        let (pt_x, pt_y) = (cursor.x, cursor.y);

        if let Ok(Some(m)) = app.monitor_from_point(pt_x, pt_y) {
            return monitor_to_work_area(&m, "active");
        }
    }

    for win in app.webview_windows().values() {
        if win.is_focused().unwrap_or(false) {
            if let Ok(Some(m)) = win.current_monitor() {
                return monitor_to_work_area(&m, "focused");
            }
        }
    }

    let (_, primary) = get_monitors_logical(app);
    primary.unwrap_or(MonitorWorkArea {
        key: "primary".into(),
        x: 0.0,
        y: 0.0,
        width: 1440.0,
        height: 900.0,
    })
}

/// Clamps (x, y, width, height) so at least the top bar is fully visible inside an active monitor.
fn clamp_to_work_area(
    app: &AppHandle,
    desired_x: Option<f64>,
    desired_y: Option<f64>,
    width: f64,
    height: f64,
    stagger_index: usize,
) -> (f64, f64, Option<String>) {
    let (monitors, primary_opt) = get_monitors_logical(app);
    let fallback = primary_opt.unwrap_or(MonitorWorkArea {
        key: "primary".into(),
        x: 0.0,
        y: 0.0,
        width: 1440.0,
        height: 900.0,
    });

    if let (Some(x), Some(y)) = (desired_x, desired_y) {
        // Check if the top bar intersects any available monitor's visible bounds
        let top_bar_center_x = x + width / 2.0;
        let top_bar_y = y + 20.0;
        if let Some(m) = monitors.iter().find(|m| {
            top_bar_center_x >= m.x
                && top_bar_center_x <= m.x + m.width
                && top_bar_y >= m.y
                && top_bar_y <= m.y + m.height - 40.0
        }) {
            let clamped_x = x.clamp(m.x + 8.0, (m.x + m.width - width - 8.0).max(m.x + 8.0));
            let clamped_y = y.clamp(m.y + 32.0, (m.y + m.height - 80.0).max(m.y + 32.0));
            return (clamped_x, clamped_y, Some(m.key.clone()));
        }
    }

    // Fallback to primary monitor with 24px stagger
    let offset = (stagger_index % 10) as f64 * WINDOW_STAGGER_PX;
    let base_x = fallback.x + (fallback.width - width).max(40.0) * 0.65 + offset;
    let base_y = fallback.y + 96.0 + offset;
    let clamped_x = base_x.clamp(
        fallback.x + 20.0,
        (fallback.x + fallback.width - width - 20.0).max(fallback.x + 20.0),
    );
    let clamped_y = base_y.clamp(
        fallback.y + 40.0,
        (fallback.y + fallback.height - height - 40.0).max(fallback.y + 40.0),
    );

    (clamped_x, clamped_y, Some(fallback.key))
}

/// Opens or focuses the main management window.
pub fn open_main_window(
    app: &AppHandle,
    tab: Option<&str>,
    focus_search: bool,
) -> Result<WebviewWindow, AppError> {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        if tab.is_some() || focus_search {
            let _ = win.emit(
                "main-navigate",
                serde_json::json!({
                    "tab": tab,
                    "focusSearch": focus_search,
                }),
            );
        }
        return Ok(win);
    }

    let mut url = "index.html?window=main".to_string();
    if let Some(t) = tab {
        url.push_str(&format!("&tab={t}"));
    }
    if focus_search {
        url.push_str("&focusSearch=1");
    }

    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(url.into()))
        .title("轻签 Note")
        .inner_size(1040.0, 680.0)
        .min_inner_size(780.0, 520.0)
        .center()
        .visible(true);

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true);
    }

    let win = builder
        .build()
        .map_err(|e| AppError::Storage(format!("Failed to create main window: {e}")))?;

    Ok(win)
}

/// Opens or focuses a persisted note window (max 1 window per note).
pub fn open_note_window(
    app: &AppHandle,
    detail: &NoteDetail,
    highlight_task_id: Option<String>,
    expand_if_collapsed: bool,
) -> Result<String, AppError> {
    let label = note_window_label(&detail.note.id);
    let state = app.state::<AppState>();

    // Check existing window
    if let Some(win) = app.get_webview_window(&label) {
        if expand_if_collapsed && detail.window_state.collapsed {
            let w = detail.window_state.expanded_width.max(MIN_WINDOW_WIDTH);
            let h = detail.window_state.expanded_height.max(MIN_WINDOW_HEIGHT);
            let _ = win.set_min_size(Some(Size::Logical(LogicalSize::new(
                MIN_WINDOW_WIDTH,
                MIN_WINDOW_HEIGHT,
            ))));
            let _ = win.set_size(Size::Logical(LogicalSize::new(w, h)));
            let db = state.db.clone();
            let note_id = detail.note.id.clone();
            tauri::async_runtime::spawn(async move {
                let _ = db
                    .write(move |conn| {
                        repo::set_window_state(
                            conn,
                            &note_id,
                            repo::WindowStatePatch {
                                collapsed: Some(false),
                                is_open: Some(true),
                                ..Default::default()
                            },
                        )
                    })
                    .await;
            });
            let _ = win.emit("window-expanded", true);
        }
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        if let Some(tid) = highlight_task_id {
            let _ = win.emit("focus-task", serde_json::json!({ "taskId": tid }));
        }
        return Ok(label);
    }

    // Guard against concurrent duplicate creation
    {
        let mut opening = state.opening_notes.lock().unwrap();
        if !opening.insert(detail.note.id.clone()) {
            return Ok(label);
        }
    }

    let collapsed = detail.window_state.collapsed && !expand_if_collapsed;
    let width = detail.window_state.expanded_width.max(MIN_WINDOW_WIDTH);
    let height = if collapsed {
        COLLAPSED_WINDOW_HEIGHT
    } else {
        detail.window_state.expanded_height.max(MIN_WINDOW_HEIGHT)
    };
    let stagger = state.stagger_counter.fetch_add(1, Ordering::Relaxed);
    let (x, y, monitor_key) = clamp_to_work_area(
        app,
        detail.window_state.x,
        detail.window_state.y,
        width,
        height,
        stagger,
    );

    let initial_opacity = clamp_window_opacity(detail.window_state.opacity);
    let mut url = format!(
        "index.html?window=note&id={}&kind={}&color={}&opacity={:.2}",
        detail.note.id,
        detail.note.kind.as_str(),
        detail.note.color.as_str(),
        initial_opacity
    );
    if let Some(ref tid) = highlight_task_id {
        url.push_str(&format!("&highlightTask={tid}"));
    }

    let min_h = if collapsed {
        COLLAPSED_WINDOW_HEIGHT
    } else {
        MIN_WINDOW_HEIGHT
    };

    let build_res = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
        .title(&detail.display_title)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .resizable(true)
        .inner_size(width, height)
        .min_inner_size(MIN_WINDOW_WIDTH, min_h)
        .position(x, y)
        .always_on_top(detail.window_state.pinned)
        .visible(true)
        .build();

    {
        let mut opening = state.opening_notes.lock().unwrap();
        opening.remove(&detail.note.id);
    }

    let win = build_res.map_err(|e| AppError::Storage(format!("Failed to open note window: {e}")))?;

    attach_note_window_handlers(app.clone(), win, detail.note.id.clone());

    // Persist open state & clamped coordinates
    let db = state.db.clone();
    let note_id = detail.note.id.clone();
    tauri::async_runtime::spawn(async move {
        let _ = db
            .write(move |conn| {
                repo::set_window_state(
                    conn,
                    &note_id,
                    repo::WindowStatePatch {
                        is_open: Some(true),
                        collapsed: Some(collapsed),
                        x: Some(x),
                        y: Some(y),
                        monitor_key: Some(monitor_key),
                        ..Default::default()
                    },
                )
            })
            .await;
    });

    Ok(label)
}

/// Opens a new unsaved draft sticky note window (persisted on first non-whitespace input).
pub fn open_draft_note_window(
    app: &AppHandle,
    kind: NoteKind,
    color: NoteColor,
    opacity: f64,
    default_due_date: Option<String>,
) -> Result<String, AppError> {
    let state = app.state::<AppState>();
    if state.is_quitting.load(Ordering::SeqCst) {
        return Err(AppError::Forbidden("应用正在退出，无法新建便签".into()));
    }

    let note_id = Uuid::new_v4().to_string();
    let label = note_window_label(&note_id);
    let stagger = state.stagger_counter.fetch_add(1, Ordering::Relaxed);
    let (x, y, _) = clamp_to_work_area(
        app,
        None,
        None,
        DEFAULT_WINDOW_WIDTH,
        DEFAULT_WINDOW_HEIGHT,
        stagger,
    );

    let clamped_opacity = clamp_window_opacity(opacity);
    let mut url = format!(
        "index.html?window=note&id={}&draft=1&kind={}&color={}&opacity={:.2}",
        note_id,
        kind.as_str(),
        color.as_str(),
        clamped_opacity
    );
    if let Some(due) = default_due_date {
        url.push_str(&format!("&dueDate={due}"));
    }

    let title = match kind {
        NoteKind::Checklist => "新建清单便签",
        NoteKind::Text => "新建文本便签",
    };

    let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
        .title(title)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .resizable(true)
        .inner_size(DEFAULT_WINDOW_WIDTH, DEFAULT_WINDOW_HEIGHT)
        .min_inner_size(MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT)
        .position(x, y)
        .always_on_top(false)
        .visible(true)
        .build()
        .map_err(|e| AppError::Storage(format!("Failed to open draft window: {e}")))?;

    attach_note_window_handlers(app.clone(), win, note_id);
    Ok(label)
}

/// Attaches move/resize persistence and close-request interception to a sticky note window.
fn attach_note_window_handlers(app: AppHandle, win: WebviewWindow, note_id: String) {
    let win_clone = win.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            let state = app.state::<AppState>();
            if state.is_quitting.load(Ordering::SeqCst) {
                return;
            }
            // Intercept OS close so frontend can flush unsaved changes / check error state first
            api.prevent_close();
            let _ = win_clone.emit("note-close-requested", ());
        }
        WindowEvent::Moved(PhysicalPosition { x, y }) => {
            let scale = win_clone.scale_factor().unwrap_or(1.0);
            let lx = *x as f64 / scale;
            let ly = *y as f64 / scale;
            let db = app.state::<AppState>().db.clone();
            let nid = note_id.clone();
            tauri::async_runtime::spawn(async move {
                let _ = db
                    .write(move |conn| {
                        let _ = repo::set_window_state(
                            conn,
                            &nid,
                            repo::WindowStatePatch {
                                x: Some(lx),
                                y: Some(ly),
                                ..Default::default()
                            },
                        );
                        Ok(())
                    })
                    .await;
            });
        }
        WindowEvent::Resized(PhysicalSize { width, height }) => {
            let scale = win_clone.scale_factor().unwrap_or(1.0);
            let lw = *width as f64 / scale;
            let lh = *height as f64 / scale;
            // Do not overwrite expanded_height when window is collapsed (height <= 64)
            if lh <= 64.0 || lw < MIN_WINDOW_WIDTH {
                return;
            }
            let db = app.state::<AppState>().db.clone();
            let nid = note_id.clone();
            tauri::async_runtime::spawn(async move {
                let _ = db
                    .write(move |conn| {
                        let _ = repo::set_window_state(
                            conn,
                            &nid,
                            repo::WindowStatePatch {
                                expanded_width: Some(lw),
                                expanded_height: Some(lh),
                                ..Default::default()
                            },
                        );
                        Ok(())
                    })
                    .await;
            });
        }
        _ => {}
    });
}

/// Request an open note window to flush any pending draft changes before destructive operations (trash/export/quit).
pub async fn request_window_flush(app: &AppHandle, note_id: &str, timeout_ms: u64) -> bool {
    let label = note_window_label(note_id);
    let Some(win) = app.get_webview_window(&label) else {
        return true;
    };

    let (tx, rx) = oneshot::channel();
    {
        let state = app.state::<AppState>();
        let mut waiters = state.flush_waiters.lock().unwrap();
        waiters.entry(note_id.to_string()).or_default().push(tx);
    }

    if win.emit("flush-draft-requested", ()).is_err() {
        return false;
    }

    match tokio::time::timeout(std::time::Duration::from_millis(timeout_ms), rx).await {
        Ok(Ok(ok)) => ok,
        _ => false,
    }
}

/// Resolve pending flush waiters for a note window.
pub fn resolve_window_flush(app: &AppHandle, note_id: &str, ok: bool) {
    let state = app.state::<AppState>();
    let mut waiters = state.flush_waiters.lock().unwrap();
    if let Some(list) = waiters.remove(note_id) {
        for tx in list {
            let _ = tx.send(ok);
        }
    }
}

/// Move a note window back to primary screen safe bounds (PRD F03).
pub async fn move_note_to_primary_screen(
    app: &AppHandle,
    note_id: &str,
) -> Result<crate::domain::WindowState, AppError> {
    let state = app.state::<AppState>();
    let nid = note_id.to_string();
    let detail = state.db.read(move |conn| repo::get_note(conn, &nid)).await?;

    let (_, primary) = get_monitors_logical(app);
    let area = primary.unwrap_or(MonitorWorkArea {
        key: "primary".into(),
        x: 0.0,
        y: 0.0,
        width: 1440.0,
        height: 900.0,
    });

    let width = detail.window_state.expanded_width.max(MIN_WINDOW_WIDTH);
    let height = if detail.window_state.collapsed {
        COLLAPSED_WINDOW_HEIGHT
    } else {
        detail.window_state.expanded_height.max(MIN_WINDOW_HEIGHT)
    };

    let target_x = area.x + ((area.width - width) / 2.0).max(24.0);
    let target_y = area.y + ((area.height - height) / 3.0).max(48.0);
    let mkey = Some(area.key);

    let nid2 = note_id.to_string();
    let updated_ws = state
        .db
        .write(move |conn| {
            repo::set_window_state(
                conn,
                &nid2,
                repo::WindowStatePatch {
                    x: Some(target_x),
                    y: Some(target_y),
                    monitor_key: Some(mkey),
                    is_open: Some(true),
                    ..Default::default()
                },
            )
        })
        .await?;

    let label = note_window_label(note_id);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.set_position(Position::Logical(LogicalPosition::new(target_x, target_y)));
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    } else {
        let mut refreshed = detail;
        refreshed.window_state = updated_ws.clone();
        let _ = open_note_window(app, &refreshed, None, false);
    }

    Ok(updated_ws)
}

/// Show Undo Toast: inside main window if open & visible, otherwise as an independent floating toast window.
pub fn show_undo_toast(app: &AppHandle, payload: UndoToastPayload) {
    let state = app.state::<AppState>();
    {
        let mut pending = state.pending_undo.lock().unwrap();
        *pending = Some(payload.clone());
    }

    if let Some(main_win) = app.get_webview_window("main") {
        if main_win.is_visible().unwrap_or(false) && !main_win.is_minimized().unwrap_or(false) {
            let _ = main_win.emit("undo-toast", payload);
            return;
        }
    }

    // Main window is not open: show floating toast window on primary monitor
    if let Some(toast_win) = app.get_webview_window("toast") {
        let _ = toast_win.show();
        let _ = toast_win.emit("undo-toast", payload);
        return;
    }

    let (_, primary) = get_monitors_logical(app);
    let area = primary.unwrap_or(MonitorWorkArea {
        key: "primary".into(),
        x: 0.0,
        y: 0.0,
        width: 1440.0,
        height: 900.0,
    });
    let w = 360.0;
    let h = 68.0;
    let x = area.x + (area.width - w) / 2.0;
    let y = area.y + area.height - h - 48.0;

    if let Ok(win) = WebviewWindowBuilder::new(
        app,
        "toast",
        WebviewUrl::App("index.html?window=toast".into()),
    )
    .title("撤销提示")
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .inner_size(w, h)
    .position(x, y)
    .visible(true)
    .build()
    {
        let _ = win.emit("undo-toast", payload);
    }
}

/// Play a non-blocking native OS notification sound when a reminder fires.
/// Bypasses WebView autoplay restrictions so reminders remain audible in both dev and packaged builds.
pub fn play_native_reminder_sound() {
    #[cfg(target_os = "macos")]
    {
        std::thread::spawn(|| {
            const CANDIDATES: [&str; 3] = [
                "/System/Library/Sounds/Glass.aiff",
                "/System/Library/Sounds/Ping.aiff",
                "/System/Library/Sounds/Tink.aiff",
            ];
            for path in CANDIDATES {
                if std::path::Path::new(path).exists() {
                    if let Ok(mut child) = std::process::Command::new("/usr/bin/afplay")
                        .arg(path)
                        .spawn()
                    {
                        let _ = child.wait();
                    }
                    break;
                }
            }
        });
    }

    #[cfg(target_os = "windows")]
    {
        #[link(name = "user32")]
        extern "system" {
            fn MessageBeep(u_type: u32) -> i32;
        }
        const MB_ICONASTERISK: u32 = 0x00000040;
        std::thread::spawn(|| unsafe {
            MessageBeep(MB_ICONASTERISK);
        });
    }
}

/// Deliver reminder alerts via OS notification (best-effort) AND our clickable in-app floating reminder window.
/// Always showing the in-app floating card guarantees visibility in both dev & packaged builds,
/// bypasses macOS silent suppression of unsigned dev notifications, and provides 1-click task location.
pub fn deliver_reminders(app: &AppHandle, items: Vec<ReminderAlertItem>, force_in_app: bool) -> bool {
    if items.is_empty() {
        return true;
    }

    let mut prepared_items = items;

    if !force_in_app && prepared_items.len() == 1 && !prepared_items[0].is_missed {
        let perm = app.notification().permission_state();
        match perm {
            Ok(PermissionState::Granted) => {
                let item = &prepared_items[0];
                let remark = item.task_remark.trim();
                let body = if remark.is_empty() {
                    item.task_title.clone()
                } else {
                    format!("{}\n备注：{}", item.task_title, remark)
                };
                let _ = app
                    .notification()
                    .builder()
                    .title(format!("待办提醒 · {}", item.note_title))
                    .body(&body)
                    .show();
            }
            _ => {
                prepared_items[0].fallback_reason =
                    Some("系统通知未授权，已使用应用内提醒".into());
            }
        }
    }

    play_native_reminder_sound();
    show_reminder_window(app, prepared_items);
    true
}

/// Show or update the independent floating in-app Reminder window.
pub fn show_reminder_window(app: &AppHandle, new_items: Vec<ReminderAlertItem>) {
    let state = app.state::<AppState>();
    let all_items = {
        let mut guard = state.pending_alerts.lock().unwrap();
        for item in new_items {
            if !guard.iter().any(|existing| existing.task_id == item.task_id) {
                guard.push(item);
            }
        }
        guard.clone()
    };

    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let has_fallback = all_items.iter().any(|a| a.fallback_reason.is_some());
        let w = 400.0;
        let estimate_lines = |text: &str, chars_per_line: usize| -> usize {
            let trimmed = text.trim();
            if trimmed.is_empty() {
                return 0;
            }
            trimmed
                .lines()
                .map(|line| {
                    let count = line.chars().count().max(1);
                    count.div_ceil(chars_per_line)
                })
                .sum()
        };
        let h = if all_items.len() > 1 {
            let content_h: usize = all_items
                .iter()
                .map(|item| {
                    let title_lines = estimate_lines(&item.task_title, 18).max(1);
                    let remark_lines = estimate_lines(&item.task_remark, 22);
                    let remark_block = if remark_lines > 0 {
                        18 + remark_lines * 18
                    } else {
                        0
                    };
                    56 + title_lines * 20 + remark_block
                })
                .sum();
            let base = 112.0 + if has_fallback { 28.0 } else { 0.0 };
            (base + content_h as f64).clamp(280.0, 440.0)
        } else if let Some(item) = all_items.first() {
            let title_lines = estimate_lines(&item.task_title, 22).max(1);
            let remark_lines = estimate_lines(&item.task_remark, 24);
            let remark_block = if remark_lines > 0 {
                26 + remark_lines * 19
            } else {
                0
            };
            let base = 152.0 + if has_fallback { 28.0 } else { 0.0 };
            (base + (title_lines * 22 + remark_block) as f64).clamp(206.0, 400.0)
        } else {
            206.0
        };

        let area = get_active_monitor_logical(&app_handle);
        let x = area.x + area.width - w - 20.0;
        let y = area.y + 44.0;

        if let Some(win) = app_handle.get_webview_window("reminder") {
            let _ = win.set_size(Size::Logical(LogicalSize::new(w, h)));
            let _ = win.set_position(Position::Logical(LogicalPosition::new(x, y)));
            let _ = win.set_always_on_top(true);
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.emit("reminder-alerts", &all_items);
            return;
        }

        if let Ok(win) = WebviewWindowBuilder::new(
            &app_handle,
            "reminder",
            WebviewUrl::App("index.html?window=reminder".into()),
        )
        .title("待办提醒")
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .inner_size(w, h)
        .position(x, y)
        .visible(true)
        .build()
        {
            let _ = win.show();
            let _ = win.emit("reminder-alerts", &all_items);
        }
    });
}

/// Open or focus the independent floating Task Editor window (create or edit a task).
pub fn open_task_editor_window(
    app: &AppHandle,
    context: TaskEditorContext,
) -> Result<(), AppError> {
    let state = app.state::<AppState>();
    if state.is_quitting.load(Ordering::SeqCst) {
        return Err(AppError::Forbidden("应用正在退出，无法打开待办窗口".into()));
    }

    {
        let mut guard = state.pending_task_editor.lock().unwrap();
        *guard = Some(context.clone());
    }

    let area = get_active_monitor_logical(app);
    let w = 440.0_f64.min((area.width - 32.0).max(320.0));
    let h = 588.0_f64.min((area.height - 64.0).max(420.0));
    let x = area.x + ((area.width - w) / 2.0).max(16.0);
    let y = area.y + ((area.height - h) / 2.6).max(32.0);
    let title = if context.mode == "edit" {
        "编辑待办"
    } else {
        "添加待办"
    };

    if let Some(win) = app.get_webview_window("task-editor") {
        let _ = win.set_title(title);
        let _ = win.set_size(Size::Logical(LogicalSize::new(w, h)));
        let _ = win.set_position(Position::Logical(LogicalPosition::new(x, y)));
        let _ = win.set_always_on_top(true);
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.emit("task-editor-context", &context);
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(
        app,
        "task-editor",
        WebviewUrl::App("index.html?window=task-editor".into()),
    )
    .title(title)
    .decorations(false)
    .transparent(true)
    .shadow(true)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .inner_size(w, h)
    .position(x, y)
    .visible(true)
    .build()
    .map_err(|e| AppError::Storage(format!("Failed to open task editor window: {e}")))?;

    let _ = win.set_focus();
    let _ = win.emit("task-editor-context", &context);
    Ok(())
}

/// Export a single note to UTF-8 `.txt` via native save dialog.
pub async fn export_note_to_file(
    app: &AppHandle,
    detail: NoteDetail,
) -> Result<ExportResult, AppError> {
    let default_filename = sanitize_export_filename(&detail.display_title);
    let content = format_note_for_export(&detail);

    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("导出便签")
        .set_file_name(&default_filename)
        .add_filter("文本文件", &["txt"])
        .save_file(move |file_path| {
            let _ = tx.send(file_path);
        });

    let chosen = rx
        .await
        .map_err(|_| AppError::Export("导出对话框异常关闭".into()))?;

    let Some(file_path) = chosen else {
        return Ok(ExportResult {
            status: "cancelled".into(),
            path: None,
        });
    };

    let path_buf = file_path
        .into_path()
        .map_err(|e| AppError::Export(format!("无法解析导出路径: {e}")))?;

    std::fs::write(&path_buf, content.as_bytes())
        .map_err(|e| AppError::Export(format!("写入文件失败: {e}")))?;

    Ok(ExportResult {
        status: "saved".into(),
        path: Some(path_buf.to_string_lossy().to_string()),
    })
}

/// Coordinate graceful app quit: flush open note editors without clearing `is_open`, then exit.
pub async fn coordinate_quit(app: AppHandle) -> Result<(), AppError> {
    let state = app.state::<AppState>();
    if state.is_quitting.swap(true, Ordering::SeqCst) {
        return Ok(());
    }

    // Flush all open note windows concurrently
    let note_ids: Vec<String> = app
        .webview_windows()
        .keys()
        .filter_map(|label| note_id_from_label(label).map(|s| s.to_string()))
        .collect();

    for nid in note_ids {
        let flushed = request_window_flush(&app, &nid, 1500).await;
        if !flushed {
            // Abort quit if a note window explicitly blocked due to unsaved write failure
            state.is_quitting.store(false, Ordering::SeqCst);
            if let Some(win) = app.get_webview_window(&note_window_label(&nid)) {
                let _ = win.show();
                let _ = win.set_focus();
            }
            return Err(AppError::Storage(
                "存在未保存成功的便签，已中止退出，请重试或处理后再退出".into(),
            ));
        }
    }

    app.exit(0);
    Ok(())
}

/// Set up macOS Menu Bar / Windows System Tray per PRD 4.2 and UI Spec 7.1.
pub fn setup_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let new_checklist = MenuItem::with_id(app, "tray_new_checklist", "新建清单便签", true, None::<&str>)?;
    let new_text = MenuItem::with_id(app, "tray_new_text", "新建文本便签", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let open_todo = MenuItem::with_id(app, "tray_open_todo", "打开待办日程", true, None::<&str>)?;
    let open_list = MenuItem::with_id(app, "tray_open_list", "打开便签墙", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;

    let theme_light = MenuItem::with_id(app, "tray_theme_light", "浅色模式", true, None::<&str>)?;
    let theme_dark = MenuItem::with_id(app, "tray_theme_dark", "深色模式", true, None::<&str>)?;
    let theme_system = MenuItem::with_id(app, "tray_theme_system", "跟随系统", true, None::<&str>)?;
    let theme_submenu = Submenu::with_items(
        app,
        "外观主题",
        true,
        &[&theme_light, &theme_dark, &theme_system],
    )?;

    let quit_item = MenuItem::with_id(app, "tray_quit", "退出", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &new_checklist,
            &new_text,
            &sep1,
            &open_todo,
            &open_list,
            &sep2,
            &theme_submenu,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .tooltip("轻签 Note")
        .show_menu_on_left_click(true);

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder
        .on_menu_event(|app, event| {
            let id = event.id.as_ref().to_string();
            let app_handle = app.clone();
            match id.as_str() {
                "tray_new_checklist" => {
                    tauri::async_runtime::spawn(async move {
                        let settings = app_handle
                            .state::<AppState>()
                            .db
                            .read(|conn| repo::get_settings(conn))
                            .await
                            .unwrap_or_default();
                        let _ = open_draft_note_window(
                            &app_handle,
                            NoteKind::Checklist,
                            settings.default_note_color,
                            settings.default_note_opacity,
                            Some(local_today_string()),
                        );
                    });
                }
                "tray_new_text" => {
                    tauri::async_runtime::spawn(async move {
                        let settings = app_handle
                            .state::<AppState>()
                            .db
                            .read(|conn| repo::get_settings(conn))
                            .await
                            .unwrap_or_default();
                        let _ = open_draft_note_window(
                            &app_handle,
                            NoteKind::Text,
                            settings.default_note_color,
                            settings.default_note_opacity,
                            None,
                        );
                    });
                }
                "tray_open_todo" => {
                    let _ = open_main_window(&app_handle, Some("todo"), false);
                }
                "tray_open_list" => {
                    let _ = open_main_window(&app_handle, Some("all"), false);
                }
                "tray_theme_light" | "tray_theme_dark" | "tray_theme_system" => {
                    let mode = match id.as_str() {
                        "tray_theme_light" => "light",
                        "tray_theme_dark" => "dark",
                        _ => "system",
                    }
                    .to_string();
                    tauri::async_runtime::spawn(async move {
                        let db = app_handle.state::<AppState>().db.clone();
                        if let Ok(updated) = db
                            .write(move |conn| {
                                let mut s = repo::get_settings(conn)?;
                                s.theme_mode = mode;
                                repo::save_settings(conn, &s)
                            })
                            .await
                        {
                            let _ = app_handle.emit("settings-changed", updated);
                        }
                    });
                }
                "tray_quit" => {
                    tauri::async_runtime::spawn(async move {
                        let _ = coordinate_quit(app_handle).await;
                    });
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = tray.app_handle();
            }
        })
        .build(app)?;

    Ok(())
}
