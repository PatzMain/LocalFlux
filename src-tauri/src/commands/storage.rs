use crate::errors::AppError;
use crate::storage::saf::{get_default_download_directory, verify_write_permission};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub download_directory: String,
    pub max_concurrent_downloads: usize,
    pub auto_cleanup_temp: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            download_directory: get_default_download_directory().to_string_lossy().to_string(),
            max_concurrent_downloads: 1,
            auto_cleanup_temp: true,
        }
    }
}

pub struct SettingsStore {
    file_path: PathBuf,
    settings: Mutex<AppSettings>,
}

impl SettingsStore {
    pub fn global() -> &'static SettingsStore {
        static STORE: OnceLock<SettingsStore> = OnceLock::new();
        STORE.get_or_init(|| {
            let config_dir = std::env::temp_dir().join("localflux_config");
            let _ = fs::create_dir_all(&config_dir);
            let file_path = config_dir.join("settings.json");

            let settings = if file_path.exists() {
                fs::read_to_string(&file_path)
                    .ok()
                    .and_then(|s| serde_json::from_str(&s).ok())
                    .unwrap_or_default()
            } else {
                AppSettings::default()
            };

            SettingsStore {
                file_path,
                settings: Mutex::new(settings),
            }
        })
    }

    pub fn get(&self) -> AppSettings {
        self.settings.lock().unwrap().clone()
    }

    pub fn set(&self, new_settings: AppSettings) -> Result<(), AppError> {
        let mut s = self.settings.lock().unwrap();
        *s = new_settings;
        let json = serde_json::to_string_pretty(&*s).unwrap_or_default();
        let _ = fs::write(&self.file_path, json);
        Ok(())
    }
}

#[tauri::command]
pub async fn get_settings() -> Result<AppSettings, AppError> {
    Ok(SettingsStore::global().get())
}

#[tauri::command]
pub async fn save_settings(settings: AppSettings) -> Result<(), AppError> {
    verify_write_permission(Path::new(&settings.download_directory))?;
    crate::process::DownloadQueue::global().update_limit(settings.max_concurrent_downloads);
    SettingsStore::global().set(settings)
}


#[tauri::command]
pub async fn select_download_directory() -> Result<Option<String>, AppError> {
    // Return current or default directory for now, dialog plugin can be invoked on frontend
    Ok(Some(get_default_download_directory().to_string_lossy().to_string()))
}
