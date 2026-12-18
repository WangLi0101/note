pub mod repo;
pub mod schema;

use crate::domain::AppError;
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use tokio::sync::oneshot;

type DbJob = Box<dyn FnOnce(&mut Connection) + Send + 'static>;

#[derive(Clone)]
pub struct DbWorker {
    tx: mpsc::Sender<DbJob>,
    simulate_write_error: Arc<AtomicBool>,
}

impl DbWorker {
    pub fn open(db_path: PathBuf) -> Result<Self, AppError> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| AppError::Storage(format!("Failed to create DB directory: {e}")))?;
        }

        let (init_tx, init_rx) = mpsc::sync_channel::<Result<(), AppError>>(1);
        let (job_tx, job_rx) = mpsc::channel::<DbJob>();

        thread::Builder::new()
            .name("sqlite-worker".into())
            .spawn(move || {
                let mut conn = match open_and_migrate(&db_path) {
                    Ok(c) => {
                        let _ = init_tx.send(Ok(()));
                        c
                    }
                    Err(err) => {
                        let _ = init_tx.send(Err(err));
                        return;
                    }
                };

                while let Ok(job) = job_rx.recv() {
                    job(&mut conn);
                }
            })
            .map_err(|e| AppError::Storage(format!("Failed to spawn DB thread: {e}")))?;

        init_rx
            .recv()
            .map_err(|e| AppError::Storage(format!("DB init channel error: {e}")))??;

        Ok(Self {
            tx: job_tx,
            simulate_write_error: Arc::new(AtomicBool::new(false)),
        })
    }

    pub fn set_simulate_write_error(&self, enabled: bool) {
        self.simulate_write_error.store(enabled, Ordering::SeqCst);
    }

    pub fn is_write_error_simulated(&self) -> bool {
        self.simulate_write_error.load(Ordering::SeqCst)
    }

    pub async fn read<T, F>(&self, f: F) -> Result<T, AppError>
    where
        T: Send + 'static,
        F: FnOnce(&mut Connection) -> Result<T, AppError> + Send + 'static,
    {
        let (resp_tx, resp_rx) = oneshot::channel();
        let job: DbJob = Box::new(move |conn| {
            let res = f(conn);
            let _ = resp_tx.send(res);
        });
        self.tx
            .send(job)
            .map_err(|_| AppError::Storage("Database worker unavailable".into()))?;
        resp_rx
            .await
            .map_err(|_| AppError::Storage("Database worker dropped response".into()))?
    }

    pub async fn write<T, F>(&self, f: F) -> Result<T, AppError>
    where
        T: Send + 'static,
        F: FnOnce(&mut Connection) -> Result<T, AppError> + Send + 'static,
    {
        if self.is_write_error_simulated() {
            return Err(AppError::Storage("模拟磁盘写入失败，请重试".into()));
        }
        self.read(f).await
    }
}

pub fn open_and_migrate(path: &Path) -> Result<Connection, AppError> {
    let mut conn = Connection::open(path)?;
    schema::migrate(&mut conn, Some(path))?;
    Ok(conn)
}
