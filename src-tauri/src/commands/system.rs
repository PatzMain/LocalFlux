use crate::errors::AppError;
use crate::lifecycle::LifecycleManager;
use std::process::Command;

#[tauri::command]
pub async fn emergency_cleanup() -> Result<(), AppError> {
    LifecycleManager::global().emergency_terminate_all();
    Ok(())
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
