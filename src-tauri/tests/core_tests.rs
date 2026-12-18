use qingqian_note_lib::db::open_and_migrate;
use qingqian_note_lib::db::repo::{
    self, CreateNoteInput, NewTaskInput, PatchNoteInput, PatchTaskInput, WindowStatePatch,
};
use qingqian_note_lib::domain::{
    format_note_for_export, sanitize_export_filename, AppError, NoteColor, NoteKind,
    NotePartition, ReminderAlertItem, RestoreMode, TaskFilter,
};
use qingqian_note_lib::reminders::{
    process_due_reminders_once, Clock, DeliveryOutcome, NotificationSink,
};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Mutex;
use std::time::Instant;
use tempfile::tempdir;

struct MockClock {
    now_ms: AtomicI64,
    today: Mutex<String>,
}

impl MockClock {
    fn new(now_ms: i64, today: &str) -> Self {
        Self {
            now_ms: AtomicI64::new(now_ms),
            today: Mutex::new(today.to_string()),
        }
    }
    fn set_ms(&self, ms: i64) {
        self.now_ms.store(ms, Ordering::SeqCst);
    }
}

impl Clock for MockClock {
    fn now_utc_ms(&self) -> i64 {
        self.now_ms.load(Ordering::SeqCst)
    }
    fn local_today(&self) -> String {
        self.today.lock().unwrap().clone()
    }
}

struct MockSink {
    delivered: Mutex<Vec<ReminderAlertItem>>,
}

impl MockSink {
    fn new() -> Self {
        Self {
            delivered: Mutex::new(Vec::new()),
        }
    }
    fn count(&self) -> usize {
        self.delivered.lock().unwrap().len()
    }
}

impl NotificationSink for MockSink {
    fn deliver(&self, items: &[ReminderAlertItem]) -> DeliveryOutcome {
        self.delivered.lock().unwrap().extend_from_slice(items);
        DeliveryOutcome::Delivered
    }
}

#[test]
fn test_t01_checklist_creation_and_empty_draft_rejection() {
    let dir = tempdir().unwrap();
    let mut conn = open_and_migrate(&dir.path().join("notes.sqlite3")).unwrap();

    // Completely blank checklist draft is rejected
    let blank_err = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Checklist,
            name: Some("   ".into()),
            body: None,
            color: None,
            tasks: Some(vec![]),
            window_state: None,
        },
        1000,
    );
    assert!(matches!(blank_err, Err(AppError::Validation(_))));

    // Name-only checklist is retained
    let named_only = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Checklist,
            name: Some("发布准备".into()),
            body: None,
            color: None,
            tasks: None,
            window_state: None,
        },
        1000,
    )
    .unwrap();
    assert_eq!(named_only.display_title, "发布准备");
    assert_eq!(named_only.progress.total, 0);

    // Batch creation filters blank lines & preserves exact order (T01)
    let list = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Checklist,
            name: None,
            body: None,
            color: None,
            tasks: Some(vec![
                NewTaskInput { id: None, title: "第一项".into(), due_date: None, remind_at: None },
                NewTaskInput { id: None, title: "   ".into(), due_date: None, remind_at: None },
                NewTaskInput { id: None, title: "第二项".into(), due_date: None, remind_at: None },
                NewTaskInput { id: None, title: "第三项".into(), due_date: None, remind_at: None },
            ]),
            window_state: None,
        },
        2000,
    )
    .unwrap();

    assert_eq!(list.tasks.len(), 3);
    assert_eq!(list.display_title, "第一项");
    assert_eq!(list.progress.completed, 0);
    assert_eq!(list.progress.total, 3);
    assert_eq!(
        list.tasks.iter().map(|t| t.title.as_str()).collect::<Vec<_>>(),
        vec!["第一项", "第二项", "第三项"]
    );
}

#[test]
fn test_t02_reorder_complete_and_uncomplete_restores_position() {
    let dir = tempdir().unwrap();
    let mut conn = open_and_migrate(&dir.path().join("notes.sqlite3")).unwrap();

    let list = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Checklist,
            name: Some("项目".into()),
            body: None,
            color: None,
            tasks: Some(vec![
                NewTaskInput { id: Some("t1".into()), title: "A".into(), due_date: None, remind_at: None },
                NewTaskInput { id: Some("t2".into()), title: "B".into(), due_date: None, remind_at: None },
                NewTaskInput { id: Some("t3".into()), title: "C".into(), due_date: None, remind_at: None },
            ]),
            window_state: None,
        },
        1000,
    )
    .unwrap();

    // Drag 2nd task (t2) to 1st position
    let reordered = repo::reorder_tasks(
        &mut conn,
        &list.note.id,
        list.note.revision,
        vec!["t2".into(), "t1".into(), "t3".into()],
        2000,
    )
    .unwrap();
    assert_eq!(
        reordered.tasks.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
        vec!["t2", "t1", "t3"]
    );

    // Complete t2 -> 1/3
    let t2_rev = reordered.tasks[0].revision;
    let completed = repo::patch_task(
        &mut conn,
        PatchTaskInput {
            task_id: "t2".into(),
            expected_revision: t2_rev,
            completed: Some(true),
            ..Default::default()
        },
        3000,
    )
    .unwrap();
    assert_eq!(completed.progress.completed, 1);
    assert_eq!(completed.progress.total, 3);

    // Uncomplete t2 -> returns to 1st position & 0/3
    let uncompleted = repo::patch_task(
        &mut conn,
        PatchTaskInput {
            task_id: "t2".into(),
            expected_revision: completed.task.revision,
            completed: Some(false),
            ..Default::default()
        },
        4000,
    )
    .unwrap();
    assert_eq!(uncompleted.progress.completed, 0);
    let refreshed = repo::get_note(&conn, &list.note.id).unwrap();
    assert_eq!(
        refreshed.tasks.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
        vec!["t2", "t1", "t3"]
    );
}

#[test]
fn test_t03_t04_due_date_aggregation_and_midnight_rollover() {
    let dir = tempdir().unwrap();
    let mut conn = open_and_migrate(&dir.path().join("notes.sqlite3")).unwrap();

    let n1 = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Checklist,
            name: Some("清单1".into()),
            body: None,
            color: None,
            tasks: Some(vec![
                NewTaskInput { id: Some("yest".into()), title: "昨天任务".into(), due_date: Some("2026-12-17".into()), remind_at: None },
                NewTaskInput { id: Some("tod".into()), title: "今天任务".into(), due_date: Some("2026-12-18".into()), remind_at: None },
            ]),
            window_state: None,
        },
        1000,
    )
    .unwrap();

    // Second checklist is closed on desktop (is_open = false)
    let _n2 = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Checklist,
            name: Some("清单2".into()),
            body: None,
            color: None,
            tasks: Some(vec![
                NewTaskInput { id: Some("tom".into()), title: "明天任务".into(), due_date: Some("2026-12-19".into()), remind_at: None },
                NewTaskInput { id: Some("none".into()), title: "无日期任务".into(), due_date: None, remind_at: None },
            ]),
            window_state: Some(WindowStatePatch {
                is_open: Some(false),
                ..Default::default()
            }),
        },
        2000,
    )
    .unwrap();

    // T03: Today view shows yesterday (overdue) + today; Incomplete shows all 4 (including closed note)
    let today_res = repo::list_tasks(&conn, TaskFilter::Today, None, "2026-12-18", None, None).unwrap();
    assert_eq!(today_res.items.len(), 2);
    assert_eq!(today_res.counts.today_overdue, 1);
    assert_eq!(today_res.counts.today_due, 1);
    assert_eq!(today_res.counts.incomplete, 4);
    assert!(today_res.items[0].is_overdue);
    assert!(!today_res.items[1].is_overdue);

    // T04: Cross local midnight to 2026-12-19 -> both yest and tod become overdue
    let next_day_overdue = repo::list_tasks(&conn, TaskFilter::Overdue, None, "2026-12-19", None, None).unwrap();
    assert_eq!(next_day_overdue.items.len(), 2);

    // Complete all tasks in n1 -> overdue cleared, checklist still retained
    for task in &n1.tasks {
        repo::patch_task(
            &mut conn,
            PatchTaskInput {
                task_id: task.id.clone(),
                expected_revision: task.revision,
                completed: Some(true),
                ..Default::default()
            },
            5000,
        )
        .unwrap();
    }
    let after_done = repo::list_tasks(&conn, TaskFilter::Overdue, None, "2026-12-19", None, None).unwrap();
    assert_eq!(after_done.items.len(), 0);
    assert_eq!(repo::get_note(&conn, &n1.note.id).unwrap().progress.completed, 2);
}

#[test]
fn test_t05_t06_reminders_fire_once_cancel_and_missed_dedup() {
    let dir = tempdir().unwrap();
    let mut conn = open_and_migrate(&dir.path().join("notes.sqlite3")).unwrap();

    let note = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Checklist,
            name: Some("提醒清单".into()),
            body: None,
            color: None,
            tasks: Some(vec![
                NewTaskInput { id: Some("r1".into()), title: "准点提醒".into(), due_date: None, remind_at: Some(10_000) },
                NewTaskInput { id: Some("r2".into()), title: "提前完成".into(), due_date: None, remind_at: Some(10_000) },
            ]),
            window_state: None,
        },
        1000,
    )
    .unwrap();

    // Complete r2 before due time -> reminder cancelled (T05)
    let r2 = note.tasks.iter().find(|t| t.id == "r2").unwrap();
    let patched_r2 = repo::patch_task(
        &mut conn,
        PatchTaskInput {
            task_id: "r2".into(),
            expected_revision: r2.revision,
            completed: Some(true),
            ..Default::default()
        },
        5000,
    )
    .unwrap();
    assert!(patched_r2.task.remind_at.is_none());

    // Clock advances past 10_000 (simulating missed startup check T06)
    let clock = MockClock::new(20_000, "2026-12-18");
    let sink = MockSink::new();

    let first_run = process_due_reminders_once(&conn, &clock, &sink, true).unwrap();
    assert_eq!(first_run.len(), 1);
    assert_eq!(first_run[0].task_id, "r1");
    assert_eq!(sink.count(), 1);

    // Second startup run does NOT repeat already notified reminder (T06)
    clock.set_ms(25_000);
    let second_run = process_due_reminders_once(&conn, &clock, &sink, true).unwrap();
    assert!(second_run.is_empty());
    assert_eq!(sink.count(), 1);

    // Verify JSON null explicitly deserializes as Some(None) to clear dueDate & remindAt
    let clear_patch: PatchTaskInput = serde_json::from_str(
        r#"{"taskId":"r1","expectedRevision":1,"dueDate":null,"remindAt":null}"#,
    )
    .unwrap();
    assert_eq!(clear_patch.due_date, Some(None));
    assert_eq!(clear_patch.remind_at, Some(None));

    let omit_patch: PatchTaskInput =
        serde_json::from_str(r#"{"taskId":"r1","expectedRevision":1}"#).unwrap();
    assert_eq!(omit_patch.due_date, None);
    assert_eq!(omit_patch.remind_at, None);
}

#[test]
fn test_t07_trash_restore_and_export_format() {
    let dir = tempdir().unwrap();
    let mut conn = open_and_migrate(&dir.path().join("notes.sqlite3")).unwrap();

    let note = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Checklist,
            name: Some("发布/清单:v1".into()),
            body: None,
            color: Some(NoteColor::Green),
            tasks: Some(vec![
                NewTaskInput { id: Some("a".into()), title: "待完成项".into(), due_date: Some("2026-12-18".into()), remind_at: Some(99_999) },
                NewTaskInput { id: Some("b".into()), title: "已完成项".into(), due_date: None, remind_at: None },
            ]),
            window_state: None,
        },
        1000,
    )
    .unwrap();

    let b_rev = note.tasks.iter().find(|t| t.id == "b").unwrap().revision;
    let b_done = repo::patch_task(
        &mut conn,
        PatchTaskInput {
            task_id: "b".into(),
            expected_revision: b_rev,
            completed: Some(true),
            ..Default::default()
        },
        2000,
    )
    .unwrap();
    let original_updated_at = repo::get_note(&conn, &note.note.id).unwrap().note.updated_at;

    // Move to trash -> removed from Todo, reminders cancelled
    repo::trash_note(&mut conn, &note.note.id, Some(b_done.note_revision), 3000).unwrap();
    let todo_after_trash = repo::list_tasks(&conn, TaskFilter::Incomplete, None, "2026-12-18", None, None).unwrap();
    assert_eq!(todo_after_trash.items.len(), 0);

    // Restore from trash -> closed by default, preserves updated_at/order/status/due_date, reminder stays cleared
    let restored = repo::restore_note(&mut conn, &note.note.id, RestoreMode::FromTrash).unwrap();
    assert!(!restored.window_state.is_open);
    assert_eq!(restored.note.updated_at, original_updated_at);
    let task_a = restored.tasks.iter().find(|t| t.id == "a").unwrap();
    assert_eq!(task_a.due_date.as_deref(), Some("2026-12-18"));
    assert!(task_a.remind_at.is_none());

    // Export formatting & filename sanitization
    let exported = format_note_for_export(&restored);
    assert!(exported.contains("[ ] 待完成项 (截止: 2026-12-18)"));
    assert!(exported.contains("[x] 已完成项"));
    assert_eq!(sanitize_export_filename(&restored.display_title), "发布_清单_v1.txt");
    assert_eq!(sanitize_export_filename("CON"), "CON_.txt");
}

#[test]
fn test_t08_duplicate_titles_and_delete_last_task() {
    let dir = tempdir().unwrap();
    let mut conn = open_and_migrate(&dir.path().join("notes.sqlite3")).unwrap();

    let note = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Checklist,
            name: Some("同名测试".into()),
            body: None,
            color: None,
            tasks: Some(vec![
                NewTaskInput { id: Some("dup1".into()), title: "核对报价".into(), due_date: None, remind_at: None },
                NewTaskInput { id: Some("dup2".into()), title: "核对报价".into(), due_date: None, remind_at: None },
            ]),
            window_state: None,
        },
        1000,
    )
    .unwrap();

    // Complete first duplicate only
    let res = repo::patch_task(
        &mut conn,
        PatchTaskInput {
            task_id: "dup1".into(),
            expected_revision: note.tasks[0].revision,
            completed: Some(true),
            ..Default::default()
        },
        2000,
    )
    .unwrap();
    assert_eq!(res.progress.completed, 1);
    assert_eq!(res.progress.total, 2);

    // Delete both tasks -> empty checklist still exists
    repo::delete_task(&mut conn, "dup1", res.task.revision, true, 3000).unwrap();
    let after_last = repo::delete_task(&mut conn, "dup2", note.tasks[1].revision, true, 4000).unwrap();
    assert_eq!(after_last.progress.total, 0);
    let empty_list = repo::get_note(&conn, &note.note.id).unwrap();
    assert_eq!(empty_list.tasks.len(), 0);
}

#[test]
fn test_a02_a06_a08_a09_text_search_color_and_conflicts() {
    let dir = tempdir().unwrap();
    let mut conn = open_and_migrate(&dir.path().join("notes.sqlite3")).unwrap();

    let text_note = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Text,
            name: None,
            body: Some("第一行标题\n中间内容 100%_Match\n末尾的报价".into()),
            color: Some(NoteColor::Yellow),
            tasks: None,
            window_state: None,
        },
        1000,
    )
    .unwrap();
    assert_eq!(text_note.display_title, "第一行标题");

    // Color change does NOT alter updated_at (PRD F04)
    let recolored = repo::patch_note(
        &mut conn,
        PatchNoteInput {
            note_id: text_note.note.id.clone(),
            expected_revision: text_note.note.revision,
            color: Some(NoteColor::Blue),
            ..Default::default()
        },
        5000,
    )
    .unwrap();
    assert_eq!(recolored.note.updated_at, 1000);
    assert_eq!(recolored.note.color, NoteColor::Blue);

    // Stale revision conflict returns Conflict with latest snapshot
    let conflict = repo::patch_note(
        &mut conn,
        PatchNoteInput {
            note_id: text_note.note.id.clone(),
            expected_revision: 1, // stale!
            body: Some("stale".into()),
            ..Default::default()
        },
        6000,
    );
    assert!(matches!(conflict, Err(AppError::Conflict { latest: Some(_), .. })));

    // Search Chinese at end, ASCII case-insensitively, literal % and _ (A06)
    assert_eq!(repo::list_notes(&conn, NotePartition::All, Some("报价"), None, None).unwrap().total, 1);
    assert_eq!(repo::list_notes(&conn, NotePartition::All, Some("100%_match"), None, None).unwrap().total, 1);
    assert_eq!(repo::list_notes(&conn, NotePartition::All, Some("100X_match"), None, None).unwrap().total, 0);

    // Clearing existing text note preserves it as "空白便签" (A02)
    let cleared = repo::patch_note(
        &mut conn,
        PatchNoteInput {
            note_id: text_note.note.id.clone(),
            expected_revision: recolored.note.revision,
            body: Some("".into()),
            ..Default::default()
        },
        7000,
    )
    .unwrap();
    assert_eq!(cleared.display_title, "空白便签");

    // Undo restores open state; Purge deletes permanently (A08, A09)
    repo::trash_note(&mut conn, &text_note.note.id, Some(cleared.note.revision), 8000).unwrap();
    let undone = repo::restore_note(&mut conn, &text_note.note.id, RestoreMode::Undo).unwrap();
    assert!(undone.window_state.is_open);

    repo::trash_note(&mut conn, &text_note.note.id, Some(undone.note.revision), 9000).unwrap();
    repo::purge_note(&mut conn, &text_note.note.id, true).unwrap();
    assert!(repo::get_note(&conn, &text_note.note.id).is_err());
}

#[test]
fn test_a13_performance_1000_notes_search() {
    let dir = tempdir().unwrap();
    let mut conn = open_and_migrate(&dir.path().join("perf.sqlite3")).unwrap();

    let filler = "这是用于性能测试的桌面便签正文内容，包含中文和英文关键词。".repeat(16);
    {
        let tx = conn.transaction().unwrap();
        for i in 0..1000 {
            let id = format!("note-{i}");
            let body = if i == 987 {
                format!("{filler}\n目标报价条目 TargetQuote_{i}")
            } else {
                format!("{filler}\n普通记录 {i}")
            };
            tx.execute(
                "INSERT INTO notes (id, kind, name, body, color, created_at, updated_at, deleted_at, revision)
                 VALUES (?1, 'text', '', ?2, 'yellow', ?3, ?3, NULL, 1)",
                rusqlite::params![id, body, 1_700_000_000_000i64 + i as i64],
            )
            .unwrap();
            tx.execute(
                "INSERT INTO window_state (note_id, is_open) VALUES (?1, 0)",
                rusqlite::params![id],
            )
            .unwrap();
        }
        tx.commit().unwrap();
    }

    let mut timings_ms = Vec::with_capacity(30);
    for _ in 0..30 {
        let start = Instant::now();
        let res = repo::list_notes(&conn, NotePartition::All, Some("targetquote_987"), Some(100), Some(0)).unwrap();
        timings_ms.push(start.elapsed().as_secs_f64() * 1000.0);
        assert_eq!(res.total, 1);
        assert_eq!(res.items[0].id, "note-987");
    }
    timings_ms.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let p95 = timings_ms[28];
    assert!(
        p95 < 200.0,
        "Expected P95 search latency < 200ms for 1,000 notes, got {p95:.2}ms"
    );
}

#[test]
fn test_window_opacity_persistence_and_settings_default() {
    let dir = tempdir().unwrap();
    let mut conn = open_and_migrate(&dir.path().join("opacity.sqlite3")).unwrap();

    // Legacy app_settings JSON without defaultNoteOpacity deserializes safely with 1.0
    repo::set_meta(
        &conn,
        "app_settings",
        r##"{"themeMode":"dark","accentColor":"blue","customAccentHex":"#3B82F6","defaultNoteColor":"blue"}"##,
    )
    .unwrap();
    let legacy_settings = repo::get_settings(&conn).unwrap();
    assert_eq!(legacy_settings.default_note_opacity, 1.0);
    assert_eq!(legacy_settings.theme_mode, "dark");

    // Saving out-of-range defaultNoteOpacity clamps to [0.2, 1.0]
    let mut updated_settings = legacy_settings;
    updated_settings.default_note_opacity = 0.05;
    let saved_settings = repo::save_settings(&conn, &updated_settings).unwrap();
    assert_eq!(saved_settings.default_note_opacity, 0.2);

    // Creating note with explicit initial opacity persists and clamps
    let created = repo::create_note(
        &mut conn,
        CreateNoteInput {
            id: None,
            kind: NoteKind::Text,
            name: None,
            body: Some("半透明便签".into()),
            color: Some(NoteColor::Yellow),
            tasks: None,
            window_state: Some(WindowStatePatch {
                opacity: Some(0.65),
                ..Default::default()
            }),
        },
        1000,
    )
    .unwrap();
    assert_eq!(created.window_state.opacity, 0.65);

    // Updating opacity via set_window_state persists and clamps
    let ws = repo::set_window_state(
        &mut conn,
        &created.note.id,
        WindowStatePatch {
            opacity: Some(1.5),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(ws.opacity, 1.0);

    let ws2 = repo::set_window_state(
        &mut conn,
        &created.note.id,
        WindowStatePatch {
            opacity: Some(0.45),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(ws2.opacity, 0.45);
    let reloaded = repo::get_note(&conn, &created.note.id).unwrap();
    assert_eq!(reloaded.window_state.opacity, 0.45);
}
