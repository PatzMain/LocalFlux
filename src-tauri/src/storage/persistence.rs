use crate::errors::{AppError, AppErrorCode};
use crate::media::formats::{DownloadJob, JobStatus};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub const MAX_STORED_FINISHED_JOBS: usize = 200;

static CUSTOM_DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

pub struct StateStore {
    state_file: PathBuf,
    jobs: Mutex<Vec<DownloadJob>>,
}

impl StateStore {
    pub fn new(app_dir: &Path) -> Self {
        let state_file = app_dir.join("downloads_state.json");
        let jobs = Self::load_jobs(&state_file);
        Self {
            state_file,
            jobs: Mutex::new(jobs),
        }
    }

    pub fn global() -> &'static StateStore {
        static STORE: OnceLock<StateStore> = OnceLock::new();
        STORE.get_or_init(|| {
            let default_dir = CUSTOM_DATA_DIR
                .get()
                .cloned()
                .unwrap_or_else(|| std::env::temp_dir().join("localflux_data"));
            let _ = fs::create_dir_all(&default_dir);
            StateStore::new(&default_dir)
        })
    }

    pub fn init_global(app_dir: &Path) {
        let _ = fs::create_dir_all(app_dir);
        let _ = CUSTOM_DATA_DIR.set(app_dir.to_path_buf());
        let _ = Self::global();
    }

    fn load_jobs(path: &Path) -> Vec<DownloadJob> {
        if !path.exists() {
            return Vec::new();
        }

        let content = match fs::read_to_string(path) {
            Ok(c) => c,
            Err(_) => return Vec::new(),
        };

        let mut jobs: Vec<DownloadJob> = serde_json::from_str(&content).unwrap_or_default();

        // Startup recovery: any job stuck in Queued, Resolving, Downloading, Converting
        // is marked as Cancelled or Failed due to process restart
        for job in &mut jobs {
            match job.status {
                JobStatus::Queued
                | JobStatus::Resolving
                | JobStatus::Downloading
                | JobStatus::Converting => {
                    job.status = JobStatus::Cancelled;
                    job.error = Some("Interrupted by application restart".to_string());
                }
                _ => {}
            }
        }

        jobs
    }

    pub fn save_jobs(&self) -> Result<(), AppError> {
        let jobs = self.jobs.lock().unwrap();
        let json = serde_json::to_string_pretty(&*jobs).map_err(|e| {
            AppError::new(
                AppErrorCode::UnknownError,
                format!("Failed to serialize job history: {e}"),
            )
        })?;

        if let Some(parent) = self.state_file.parent() {
            let _ = fs::create_dir_all(parent);
        }

        let temp_file = self.state_file.with_extension("tmp");
        fs::write(&temp_file, json).map_err(|e| {
            AppError::new(
                AppErrorCode::UnknownError,
                format!("Failed to write job state: {e}"),
            )
        })?;

        let _ = fs::rename(&temp_file, &self.state_file);
        Ok(())
    }

    pub fn add_or_update(&self, job: DownloadJob) -> Result<(), AppError> {
        let mut jobs = self.jobs.lock().unwrap();
        if let Some(existing) = jobs.iter_mut().find(|j| j.id == job.id) {
            *existing = job;
        } else {
            jobs.insert(0, job);
        }
        // Keep all active jobs and cap historical terminal jobs to protect memory & disk under high load
        let mut finished_seen = 0usize;
        jobs.retain(|j| {
            let is_active = matches!(
                j.status,
                JobStatus::Queued
                    | JobStatus::Resolving
                    | JobStatus::Downloading
                    | JobStatus::Converting
            );
            if is_active {
                true
            } else {
                finished_seen += 1;
                finished_seen <= MAX_STORED_FINISHED_JOBS
            }
        });
        drop(jobs);
        self.save_jobs()
    }

    pub fn get_job(&self, id: &str) -> Option<DownloadJob> {
        let jobs = self.jobs.lock().unwrap();
        jobs.iter().find(|j| j.id == id).cloned()
    }

    pub fn get_all(&self) -> Vec<DownloadJob> {
        let jobs = self.jobs.lock().unwrap();
        jobs.clone()
    }

    pub fn get_active(&self) -> Vec<DownloadJob> {
        let jobs = self.jobs.lock().unwrap();
        jobs.iter()
            .filter(|j| {
                matches!(
                    j.status,
                    JobStatus::Queued
                        | JobStatus::Resolving
                        | JobStatus::Downloading
                        | JobStatus::Converting
                )
            })
            .cloned()
            .collect()
    }

    pub fn clear(&self, job_id: Option<&str>) -> Result<(), AppError> {
        let mut jobs = self.jobs.lock().unwrap();
        if let Some(id) = job_id {
            jobs.retain(|j| j.id != id);
        } else {
            // Keep active jobs, clear finished ones
            jobs.retain(|j| {
                matches!(
                    j.status,
                    JobStatus::Queued
                        | JobStatus::Resolving
                        | JobStatus::Downloading
                        | JobStatus::Converting
                )
            });
        }
        drop(jobs);
        self.save_jobs()
    }
}
