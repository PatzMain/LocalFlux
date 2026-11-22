use crate::errors::AppError;
use crate::lifecycle::LifecycleManager;
use std::process::Command;

#[tauri::command]
pub async fn emergency_cleanup() -> Result<(), AppError> {
    LifecycleManager::global().emergency_terminate_all();
    Ok(())
}

#[tauri::command]
pub async fn read_clipboard() -> Result<String, AppError> {
    #[cfg(not(target_os = "android"))]
    {
        let text = tokio::task::spawn_blocking(|| {
            arboard::Clipboard::new()
                .and_then(|mut cb| cb.get_text())
                .map_err(|e| format!("Failed to read clipboard: {e}"))
        })
        .await
        .map_err(|e| AppError::new(crate::errors::AppErrorCode::UnknownError, format!("Clipboard task failed: {e}")))?
        .map_err(|e| AppError::new(crate::errors::AppErrorCode::PermissionDenied, e))?;
        Ok(text.trim().to_string())
    }
    #[cfg(target_os = "android")]
    {
        Ok(String::new())
    }
}

#[derive(serde::Serialize)]
pub struct SystemInfo {
    pub platform: String,
    pub ytdlp_available: bool,
    pub ffmpeg_available: bool,
}

#[tauri::command]
pub async fn get_system_info() -> Result<SystemInfo, AppError> {
    let bins = crate::media::BinaryPaths::discover();

    let ytdlp_available = Command::new(&bins.ytdlp)
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);

    let ffmpeg_available = Command::new(&bins.ffmpeg)
        .arg("-version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);

    Ok(SystemInfo {
        platform: std::env::consts::OS.to_string(),
        ytdlp_available,
        ffmpeg_available,
    })
}
