use crate::errors::{AppError, AppErrorCode};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SafLocation {
    pub uri: Option<String>,
    pub local_path: String,
    pub is_saf: bool,
}

pub fn get_default_download_directory() -> PathBuf {
    #[cfg(target_os = "android")]
    {
        // On Android, app files or public Downloads
        PathBuf::from("/sdcard/Download")
    }
    #[cfg(not(target_os = "android"))]
    {
        if let Some(user_dirs) = dirs_next() {
            return user_dirs;
        }
        std::env::temp_dir().join("LocalFlux_Downloads")
    }
}

#[cfg(not(target_os = "android"))]
fn dirs_next() -> Option<PathBuf> {
    if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let dl = Path::new(&home).join("Downloads");
        if dl.exists() {
            return Some(dl);
        }
    }
    None
}

pub fn verify_write_permission(path: &Path) -> Result<(), AppError> {
    if !path.exists() {
        std::fs::create_dir_all(path).map_err(|e| {
            AppError::new(
                AppErrorCode::PermissionDenied,
                format!("Failed to create directory {}: {e}", path.display()),
            )
        })?;
    }

    let test_file = path.join(format!(".localflux_perm_test_{}", uuid::Uuid::new_v4()));
    match std::fs::write(&test_file, b"test") {
        Ok(_) => {
            let _ = std::fs::remove_file(test_file);
            Ok(())
        }
        Err(e) => Err(AppError::new(
            AppErrorCode::PermissionDenied,
            format!("Directory {} is not writable: {e}", path.display()),
        )),
    }
}
