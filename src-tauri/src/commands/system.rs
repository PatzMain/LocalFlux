use crate::errors::AppError;
use crate::lifecycle::LifecycleManager;
use std::process::Command;

#[tauri::command]
pub async fn emergency_cleanup() -> Result<(), AppError> {
    LifecycleManager::global().emergency_terminate_all();
    Ok(())
}

#[tauri::command]
pub fn read_clipboard() -> Result<String, String> {
    #[cfg(not(target_os = "android"))]
    {
        let mut clipboard = arboard::Clipboard::new()
            .map_err(|e| format!("Failed to open system clipboard: {e}"))?;
        clipboard
            .get_text()
            .map_err(|e| format!("Failed to read clipboard text: {e}"))
    }
    #[cfg(target_os = "android")]
    {
        Err("Native clipboard reading on Android is handled via DownloaderBridge".into())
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
