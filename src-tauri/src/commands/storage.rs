use crate::errors::AppError;
use crate::storage::saf::verify_write_permission;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub download_directory: String,
    pub max_concurrent_downloads: usize,
    pub auto_cleanup_temp: bool,
    #[serde(default = "default_true")]
    pub keep_partial_on_cancel: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            download_directory: String::new(),
            max_concurrent_downloads: 1,
            auto_cleanup_temp: true,
            keep_partial_on_cancel: true,
        }
    }
}

static CUSTOM_CONFIG_DIR: OnceLock<PathBuf> = OnceLock::new();

pub struct SettingsStore {
    file_path: PathBuf,
    settings: Mutex<AppSettings>,
}

impl SettingsStore {
    pub fn init_global(config_dir: &Path) {
        let _ = fs::create_dir_all(config_dir);
        let _ = CUSTOM_CONFIG_DIR.set(config_dir.to_path_buf());
        let _ = Self::global();
    }

    pub fn global() -> &'static SettingsStore {
        static STORE: OnceLock<SettingsStore> = OnceLock::new();
        STORE.get_or_init(|| {
            let config_dir = CUSTOM_CONFIG_DIR
                .get()
                .cloned()
                .unwrap_or_else(|| std::env::temp_dir().join("localflux_config"));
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
pub async fn verify_storage_location(path: String) -> Result<crate::storage::StorageStatus, AppError> {
    Ok(crate::storage::verify_storage_accessibility(&path))
}

#[tauri::command]
pub async fn save_settings(settings: AppSettings) -> Result<(), AppError> {
    if !settings.download_directory.trim().is_empty() {
        verify_write_permission(Path::new(&settings.download_directory))?;
    }
    crate::process::DownloadQueue::global().update_limit(settings.max_concurrent_downloads);
    SettingsStore::global().set(settings)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DirectoryPreset {
    pub id: String,
    pub label: String,
    pub path: String,
    pub sublabel: String,
}

#[tauri::command]
pub async fn get_directory_presets() -> Result<Vec<DirectoryPreset>, AppError> {
    Ok(Vec::new())
}

#[tauri::command]
pub async fn select_download_directory(app: tauri::AppHandle) -> Result<Option<String>, AppError> {
    #[cfg(not(target_os = "android"))]
    {
        use tauri_plugin_dialog::DialogExt;
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.dialog().file().pick_folder(move |folder_path| {
            let res = folder_path.map(|p| p.to_string());
            let _ = tx.send(res);
        });
        rx.await.map_err(|e| AppError::new(crate::errors::AppErrorCode::UnknownError, format!("Dialog cancelled or failed: {e}")))
    }
    #[cfg(target_os = "android")]
    {
        let _ = app;
        Ok(None)
    }
}
