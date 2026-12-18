use crate::db::{repo, DbWorker};
use crate::domain::{local_today_string, now_utc_ms, AppError, ReminderAlertItem};
use rusqlite::Connection;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Notify;

/// Injectable clock for deterministic reminder and midnight tests.
pub trait Clock: Send + Sync {
    fn now_utc_ms(&self) -> i64;
    fn local_today(&self) -> String;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now_utc_ms(&self) -> i64 {
        now_utc_ms()
    }

    fn local_today(&self) -> String {
        local_today_string()
    }
}

/// Result of attempting to deliver a reminder alert.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeliveryOutcome {
    Delivered,
    Failed(String),
}

/// Abstraction over OS notifications / in-app fallback for testing.
pub trait NotificationSink: Send + Sync {
    fn deliver(&self, items: &[ReminderAlertItem]) -> DeliveryOutcome;
}

/// Core testable function: scans due reminders, delivers them (OS or fallback), and atomically marks notified_at.
pub fn process_due_reminders_once(
    conn: &Connection,
    clock: &dyn Clock,
    sink: &dyn NotificationSink,
    is_missed: bool,
) -> Result<Vec<ReminderAlertItem>, AppError> {
    let now = clock.now_utc_ms();
    let due = repo::query_due_reminders(conn, now, is_missed)?;
    if due.is_empty() {
        return Ok(Vec::new());
    }

    match sink.deliver(&due) {
        DeliveryOutcome::Delivered => {
            let mut marked = Vec::new();
            for item in due {
                if repo::mark_reminder_notified(conn, &item.task_id, item.remind_at, now)? {
                    marked.push(item);
                }
            }
            Ok(marked)
        }
        DeliveryOutcome::Failed(_) => Ok(Vec::new()),
    }
}

/// Spawns the background reminder + midnight watcher loop.
pub fn spawn_scheduler<F, G>(
    db: DbWorker,
    notify: Arc<Notify>,
    on_deliver: F,
    on_date_changed: G,
) where
    F: Fn(Vec<ReminderAlertItem>, bool) -> bool + Send + Sync + 'static,
    G: Fn(String) + Send + Sync + 'static,
{
    let on_deliver = Arc::new(on_deliver);
    let on_date_changed = Arc::new(on_date_changed);

    tauri::async_runtime::spawn(async move {
        let mut last_today = local_today_string();

        // 1. Startup missed reminders check (aggregated once)
        if let Ok(missed) = db
            .read(move |conn| repo::query_due_reminders(conn, now_utc_ms(), true))
            .await
        {
            if !missed.is_empty() {
                let delivered = on_deliver(missed.clone(), true);
                if delivered {
                    let now = now_utc_ms();
                    let _ = db
                        .read(move |conn| {
                            for item in missed {
                                let _ = repo::mark_reminder_notified(
                                    conn,
                                    &item.task_id,
                                    item.remind_at,
                                    now,
                                );
                            }
                            Ok(())
                        })
                        .await;
                }
            }
        }

        // 2. Main polling + event-driven wait loop (max 30s wake interval to detect sleep/wake/midnight)
        loop {
            let next_due = db
                .read(|conn| repo::next_pending_reminder_time(conn))
                .await
                .ok()
                .flatten();

            let now = now_utc_ms();
            let sleep_ms: u64 = match next_due {
                Some(ts) if ts <= now => 0,
                Some(ts) => ((ts - now) as u64).min(30_000),
                None => 30_000,
            };

            if sleep_ms > 0 {
                let _ = tokio::time::timeout(
                    Duration::from_millis(sleep_ms),
                    notify.notified(),
                )
                .await;
            }

            // Detect local natural day change (midnight / timezone / system clock change / wake)
            let current_today = local_today_string();
            if current_today != last_today {
                last_today = current_today.clone();
                on_date_changed(current_today);
            }

            // Scan due reminders; detect if wake from sleep caused a >60s gap (missed batch)
            let check_now = now_utc_ms();
            if let Ok(due) = db
                .read(move |conn| repo::query_due_reminders(conn, check_now, false))
                .await
            {
                if !due.is_empty() {
                    let has_stale = due.iter().any(|item| check_now - item.remind_at > 90_000);
                    let batch: Vec<ReminderAlertItem> = due
                        .into_iter()
                        .map(|mut item| {
                            if has_stale && check_now - item.remind_at > 90_000 {
                                item.is_missed = true;
                            }
                            item
                        })
                        .collect();

                    let delivered = on_deliver(batch.clone(), has_stale && batch.len() > 1);
                    if delivered {
                        let mark_now = now_utc_ms();
                        let _ = db
                            .read(move |conn| {
                                for item in batch {
                                    let _ = repo::mark_reminder_notified(
                                        conn,
                                        &item.task_id,
                                        item.remind_at,
                                        mark_now,
                                    );
                                }
                                Ok(())
                            })
                            .await;
                    }
                }
            }
        }
    });
}
