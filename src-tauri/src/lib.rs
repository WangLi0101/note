pub mod commands;
pub mod db;
pub mod desktop;
pub mod domain;
pub mod reminders;

use crate::db::{repo, DbWorker};
use crate::desktop::{
    deliver_reminders, open_draft_note_window, open_main_window, open_note_window, setup_tray,
    AppState,
};
use crate::domain::{local_today_string, NoteKind};
use std::sync::atomic::Ordering;
use tauri::{Emitter, Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // 1. Register single-instance plugin FIRST per Doc 3 5.1
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = open_main_window(app, None, false);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_local_data_dir()
                .expect("failed to resolve app_local_data_dir");
            let db_path = data_dir.join("notes.sqlite3");

            let db = DbWorker::open(db_path).expect("failed to initialize SQLite database");
            let state = AppState::new(db.clone());
            let reminder_notify = state.reminder_notify.clone();
            app.manage(state);

            // Set up system tray / macOS menu bar
            setup_tray(app.handle())?;

            // Start background reminder + midnight watcher
            let app_for_rem = app.handle().clone();
            let app_for_date = app.handle().clone();
            reminders::spawn_scheduler(
                db.clone(),
                reminder_notify,
                move |items, force_in_app| {
                    let ok = deliver_reminders(&app_for_rem, items.clone(), force_in_app);
                    if ok {
                        for item in &items {
                            desktop::broadcast_note_changed(
                                &app_for_rem,
                                item.note_id.clone(),
                                Some(item.task_id.clone()),
                                0,
                                "reminder-notified",
                            );
                        }
                    }
                    ok
                },
                move |new_today| {
                    let _ = app_for_date.emit("date-changed", new_today);
                },
            );

            // Startup session restoration vs first launch (PRD 4.2 & Doc 3 5.1)
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let init_result = db
                    .read(|conn| {
                        let initialized = repo::is_initialized(conn)?;
                        let settings = repo::get_settings(conn)?;
                        let open_notes = repo::list_open_notes(conn)?;
                        Ok((initialized, settings, open_notes))
                    })
                    .await;

                match init_result {
                    Ok((false, settings, _)) => {
                        // First launch: mark initialized and open a blank checklist focused on first task
                        let _ = db.write(|conn| repo::mark_initialized(conn)).await;
                        let _ = open_draft_note_window(
                            &app_handle,
                            NoteKind::Checklist,
                            settings.default_note_color,
                            settings.default_note_opacity,
                            Some(local_today_string()),
                        );
                    }
                    Ok((true, _settings, open_notes)) => {
                        if open_notes.is_empty() {
                            let _ = open_main_window(&app_handle, Some("todo"), false);
                        } else {
                            // Restore open sticky notes in small batches
                            for detail in open_notes {
                                let _ = open_note_window(&app_handle, &detail, None, false);
                            }
                        }
                    }
                    Err(_) => {
                        // Read failure: open main window to show error/retry without overwriting DB
                        let _ = open_main_window(&app_handle, Some("todo"), false);
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::update_settings,
            commands::list_tasks,
            commands::list_notes,
            commands::get_note,
            commands::create_note,
            commands::patch_note,
            commands::add_tasks,
            commands::patch_task,
            commands::reorder_tasks,
            commands::delete_task,
            commands::trash_note,
            commands::restore_note,
            commands::purge_note,
            commands::open_note,
            commands::open_draft_note,
            commands::open_main_window_cmd,
            commands::close_note_window,
            commands::set_window_state,
            commands::move_note_to_primary_screen_cmd,
            commands::export_note,
            commands::validate_reminder_time,
            commands::request_notification_permission,
            commands::get_pending_reminders,
            commands::dismiss_reminder_alerts,
            commands::locate_task_from_reminder,
            commands::get_pending_undo_toast,
            commands::dismiss_undo_toast,
            commands::open_task_editor,
            commands::get_task_editor_context,
            commands::close_task_editor,
            commands::ack_window_flush,
            commands::quit_app,
            commands::set_simulate_write_error,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { api, .. } = event {
            // Keep app running in system tray / menu bar after closing the last window
            let state = app_handle.state::<AppState>();
            if !state.is_quitting.load(Ordering::SeqCst) {
                api.prevent_exit();
            }
        }
    });
}
