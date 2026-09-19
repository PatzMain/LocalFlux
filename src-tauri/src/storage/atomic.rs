use crate::errors::{AppError, AppErrorCode};
use std::fs;
use std::path::Path;

pub fn atomic_move_or_copy(src: &Path, dst: &Path) -> Result<(), AppError> {
    if !src.exists() {
        return Err(AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Source file does not exist: {}", src.display()),
        ));
    }

    if let Some(parent) = dst.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| {
                AppError::new(
                    AppErrorCode::PermissionDenied,
                    format!("Failed to create destination directory: {e}"),
                )
            })?;
        }
    }

    // Try atomic rename first (works on same filesystem)
    if fs::rename(src, dst).is_ok() {
        return Ok(());
    }

    // Fallback: Copy to a temporary file in destination directory, then rename
    let dst_parent = dst.parent().unwrap_or_else(|| Path::new("."));
    let temp_dst = dst_parent.join(format!(
        ".{}.tmp_{}",
        dst.file_name().and_then(|f| f.to_str()).unwrap_or("transfer"),
        uuid::Uuid::new_v4()
    ));

    if let Err(e) = fs::copy(src, &temp_dst) {
        let _ = fs::remove_file(&temp_dst);
        let msg = e.to_string().to_lowercase();
        if e.kind() == std::io::ErrorKind::StorageFull
            || e.raw_os_error() == Some(28)
            || msg.contains("space")
            || msg.contains("full")
        {
            return Err(AppError::insufficient_storage(format!(
                "Insufficient storage space while saving file: {e}"
            )));
        }
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            return Err(AppError::permission_denied(format!(
                "Permission denied while saving file to destination: {e}"
            )));
        }
        return Err(AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Failed to copy to destination: {e}"),
        ));
    }

    if let Err(e) = fs::rename(&temp_dst, dst) {
        let _ = fs::remove_file(&temp_dst);
        let msg = e.to_string().to_lowercase();
        if e.kind() == std::io::ErrorKind::StorageFull
            || e.raw_os_error() == Some(28)
            || msg.contains("space")
            || msg.contains("full")
        {
            return Err(AppError::insufficient_storage(format!(
                "Insufficient storage space while finalizing file: {e}"
            )));
        }
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            return Err(AppError::permission_denied(format!(
                "Permission denied while finalizing file: {e}"
            )));
        }
        return Err(AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Failed to finalize destination file: {e}"),
        ));
    }

    // Remove source file after successful copy
    let _ = fs::remove_file(src);

    Ok(())
}

pub fn cleanup_incomplete_files(dir: &Path, job_id: &str) {
    if !dir.exists() {
        return;
    }

    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if let Some(file_name) = path.file_name().and_then(|n| n.to_str()) {
                if file_name.contains(job_id)
                    || file_name.ends_with(".part")
                    || file_name.ends_with(".ytdl")
                    || file_name.ends_with(".tmp")
                {
                    let _ = fs::remove_file(&path);
                }
            }
        }
    }
}
