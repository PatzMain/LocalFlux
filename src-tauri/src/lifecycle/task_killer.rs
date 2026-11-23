use crate::media::formats::JobStatus;
use crate::process::cancellation::CancellationRegistry;
use crate::storage::persistence::StateStore;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

pub struct LifecycleManager {
    temp_dir: Mutex<Option<PathBuf>>,
}

impl LifecycleManager {
    pub fn new() -> Self {
        Self {
            temp_dir: Mutex::new(None),
        }
    }

    pub fn global() -> &'static LifecycleManager {
        static MANAGER: OnceLock<LifecycleManager> = OnceLock::new();
        MANAGER.get_or_init(LifecycleManager::new)
    }

    pub fn set_temp_dir(&self, path: PathBuf) {
        let mut dir = self.temp_dir.lock().unwrap();
        *dir = Some(path);
    }

    pub fn temp_dir(&self) -> PathBuf {
        self.temp_dir
            .lock()
            .unwrap()
            .clone()
            .unwrap_or_else(|| std::env::temp_dir().join("localflux_scratch"))
    }

    pub fn emergency_terminate_all(&self) {
        log::warn!("LIFECYCLE: Emergency termination triggered. Cleaning up all native child processes and temp files...");

        // 1. Signal all active tokens to cancel
        CancellationRegistry::global().cancel_all();

        // 2. Mark active jobs as cancelled in persistence
        let store = StateStore::global();
        let active_jobs = store.get_active();
        for mut job in active_jobs {
            job.status = JobStatus::Cancelled;
            job.error = Some("Terminated by user dismissing app".to_string());
            let _ = store.add_or_update(job);
        }

        // 3. Clean up scratch directory
        let temp_dir = self.temp_dir.lock().unwrap().clone();
        if let Some(dir) = temp_dir {
            if dir.exists() {
                if let Ok(entries) = fs::read_dir(&dir) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        if path.is_file() {
                            let _ = fs::remove_file(path);
                        } else if path.is_dir() {
                            let _ = fs::remove_dir_all(path);
                        }

                    }
                }
            }
        }

        log::info!("LIFECYCLE: Cleanup complete.");
    }
}

#[cfg(target_os = "android")]
#[no_mangle]
pub extern "C" fn Java_com_localflux_app_MainActivity_nativeEmergencyCleanup(
    _env: jni::JNIEnv,
    _class: jni::objects::JClass,
) {
    LifecycleManager::global().emergency_terminate_all();
}
