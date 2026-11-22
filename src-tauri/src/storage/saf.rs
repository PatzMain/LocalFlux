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

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
pub struct StorageStatus {
    pub accessible: bool,
    pub writable: bool,
    pub path: String,
    pub display_name: String,
    pub is_saf: bool,
    pub error: Option<String>,
}

pub fn verify_write_permission(path: &Path) -> Result<(), AppError> {
    let path_str = path.to_string_lossy();
    if path_str.trim().is_empty() || path_str.starts_with("content://") {
        // Empty directory (unconfigured/cleared) or Android SAF URI: handled via Android ContentResolver streaming
        return Ok(());
    }

    if !path.exists() {
        std::fs::create_dir_all(path).map_err(|e| {
            if e.kind() == std::io::ErrorKind::PermissionDenied {
                AppError::permission_denied(format!(
                    "Permission denied creating directory {}: {e}",
                    path.display()
                ))
            } else if e.kind() == std::io::ErrorKind::StorageFull || e.raw_os_error() == Some(28) {
                AppError::insufficient_storage(format!(
                    "Insufficient storage space creating directory {}: {e}",
                    path.display()
                ))
            } else {
                AppError::new(
                    AppErrorCode::PermissionDenied,
                    format!("Failed to create directory {}: {e}", path.display()),
                )
            }
        })?;
    }

    let test_file = path.join(format!(".localflux_perm_test_{}", uuid::Uuid::new_v4()));
    match std::fs::write(&test_file, b"test") {
        Ok(_) => {
            let _ = std::fs::remove_file(test_file);
            Ok(())
        }
        Err(e) => {
            if e.kind() == std::io::ErrorKind::StorageFull || e.raw_os_error() == Some(28) {
                Err(AppError::insufficient_storage(format!(
                    "Insufficient storage space in {}: {e}",
                    path.display()
                )))
            } else {
                Err(AppError::permission_denied(format!(
                    "Directory {} is not writable (permission revoked or denied): {e}",
                    path.display()
                )))
            }
        }
    }
}

pub fn verify_storage_accessibility(path_str: &str) -> StorageStatus {
    let trimmed = path_str.trim();
    if trimmed.is_empty() {
        return StorageStatus {
            accessible: false,
            writable: false,
            path: String::new(),
            display_name: "No folder selected".to_string(),
            is_saf: false,
            error: None,
        };
    }

    if trimmed.starts_with("content://") {
        return StorageStatus {
            accessible: true,
            writable: true,
            path: trimmed.to_string(),
            display_name: "SAF Storage".to_string(),
            is_saf: true,
            error: None,
        };
    }

    let p = Path::new(trimmed);
    let display_name = p
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| trimmed.to_string());

    match verify_write_permission(p) {
        Ok(_) => StorageStatus {
            accessible: true,
            writable: true,
            path: trimmed.to_string(),
            display_name,
            is_saf: false,
            error: None,
        },
        Err(e) => StorageStatus {
            accessible: p.exists(),
            writable: false,
            path: trimmed.to_string(),
            display_name,
            is_saf: false,
            error: Some(e.message),
        },
    }
}

pub fn check_available_space(path: &Path, min_bytes: u64) -> Result<(), AppError> {
    let path_str = path.to_string_lossy();
    if path_str.starts_with("content://") {
        return Ok(());
    }

    #[cfg(unix)]
    {
        use std::ffi::CString;
        let path_to_check = if path.exists() {
            path.to_path_buf()
        } else {
            path.parent().unwrap_or(path).to_path_buf()
        };
        if let Ok(c_path) = CString::new(path_to_check.to_string_lossy().as_bytes()) {
            unsafe {
                let mut stat: libc::statvfs = std::mem::zeroed();
                if libc::statvfs(c_path.as_ptr(), &mut stat) == 0 {
                    let available = (stat.f_bavail as u64).saturating_mul(stat.f_frsize as u64);
                    if available > 0 && available < min_bytes {
                        return Err(AppError::insufficient_storage(format!(
                            "Insufficient storage: {} MB available, but {} MB required",
                            available / (1024 * 1024),
                            min_bytes / (1024 * 1024)
                        )));
                    }
                }
            }
        }
    }

    #[cfg(not(unix))]
    {
        let _ = (path, min_bytes);
    }

    Ok(())
}

