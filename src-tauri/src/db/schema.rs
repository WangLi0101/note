use crate::domain::AppError;
use rusqlite::Connection;
use std::path::Path;

pub const CURRENT_SCHEMA_VERSION: i32 = 4;

const MIGRATION_V1: &str = r#"
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('checklist', 'text')),
  name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  revision INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY NOT NULL,
  note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  due_date TEXT,
  remind_at INTEGER,
  notified_at INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  CHECK (completed_at IS NULL OR remind_at IS NULL)
);

CREATE TABLE IF NOT EXISTS window_state (
  note_id TEXT PRIMARY KEY NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  is_open INTEGER NOT NULL DEFAULT 1,
  pinned INTEGER NOT NULL DEFAULT 0,
  collapsed INTEGER NOT NULL DEFAULT 0,
  monitor_key TEXT,
  x REAL,
  y REAL,
  expanded_width REAL NOT NULL DEFAULT 320,
  expanded_height REAL NOT NULL DEFAULT 280,
  was_open_before_delete INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_list ON notes(deleted_at, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_order ON tasks(note_id, position);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(completed_at, due_date, created_at);
CREATE INDEX IF NOT EXISTS idx_tasks_reminder ON tasks(remind_at)
  WHERE remind_at IS NOT NULL AND notified_at IS NULL;
"#;

const MIGRATION_V2: &str = r#"
ALTER TABLE window_state ADD COLUMN opacity REAL NOT NULL DEFAULT 1.0;
"#;

const MIGRATION_V3: &str = r#"
ALTER TABLE tasks ADD COLUMN remark TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN priority TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'low', 'medium', 'high'));
"#;

const MIGRATION_V4: &str = r#"
ALTER TABLE tasks ADD COLUMN status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'completed'));
UPDATE tasks SET status = 'completed' WHERE completed_at IS NOT NULL;
"#;

pub fn configure_connection(conn: &Connection) -> Result<(), AppError> {
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA busy_timeout = 5000;",
    )?;
    Ok(())
}

pub fn migrate(conn: &mut Connection, db_path: Option<&Path>) -> Result<(), AppError> {
    configure_connection(conn)?;

    let user_version: i32 = conn.query_row("PRAGMA user_version;", [], |row| row.get(0))?;
    if user_version > CURRENT_SCHEMA_VERSION {
        return Err(AppError::Storage(format!(
            "Database schema version {user_version} is newer than supported version {CURRENT_SCHEMA_VERSION}"
        )));
    }

    if user_version < CURRENT_SCHEMA_VERSION {
        // Create consistency backup before upgrading existing non-empty database
        if user_version > 0 {
            if let Some(path) = db_path {
                if path.exists() {
                    let backup_name = format!(
                        "{}.v{}.bak",
                        path.file_name().unwrap_or_default().to_string_lossy(),
                        user_version
                    );
                    let backup_path = path.with_file_name(backup_name);
                    let mut backup_conn = Connection::open(&backup_path)?;
                    let backup = rusqlite::backup::Backup::new(conn, &mut backup_conn)?;
                    backup.run_to_completion(100, std::time::Duration::from_millis(10), None)?;
                }
            }
        }

        let tx = conn.transaction()?;
        if user_version < 1 {
            tx.execute_batch(MIGRATION_V1)?;
        }
        if user_version < 2 {
            tx.execute_batch(MIGRATION_V2)?;
        }
        if user_version < 3 {
            tx.execute_batch(MIGRATION_V3)?;
        }
        if user_version < 4 {
            tx.execute_batch(MIGRATION_V4)?;
        }
        tx.pragma_update(None, "user_version", CURRENT_SCHEMA_VERSION)?;
        tx.commit()?;
    }

    Ok(())
}
