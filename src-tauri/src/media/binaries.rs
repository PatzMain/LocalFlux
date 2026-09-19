#[allow(unused_imports)]
use std::path::PathBuf;

pub struct BinaryPaths {
    pub ytdlp: String,
    pub ffmpeg: String,
}

impl BinaryPaths {
    pub fn discover() -> Self {
        #[cfg(target_os = "android")]
        {
            // On Android, binaries can reside in nativeLibraryDir or app internal files/bin
            let android_bin = PathBuf::from("/data/data/com.localflux.app/files/bin");
            let ytdlp_path = android_bin.join("yt-dlp");
            let ffmpeg_path = android_bin.join("ffmpeg");

            let ytdlp = if ytdlp_path.exists() {
                ytdlp_path.to_string_lossy().to_string()
            } else {
                "yt-dlp".to_string()
            };

            let ffmpeg = if ffmpeg_path.exists() {
                ffmpeg_path.to_string_lossy().to_string()
            } else {
                "ffmpeg".to_string()
            };

            BinaryPaths { ytdlp, ffmpeg }
        }

        #[cfg(not(target_os = "android"))]
        {
            // Desktop fallback: check current dir binaries/ or system PATH
            let local_bin = std::env::current_dir().unwrap_or_default().join("binaries");
            let exe_ext = if cfg!(windows) { ".exe" } else { "" };

            let local_ytdlp = local_bin.join(format!("yt-dlp{exe_ext}"));
            let local_ffmpeg = local_bin.join(format!("ffmpeg{exe_ext}"));

            let ytdlp = if local_ytdlp.exists() {
                local_ytdlp.to_string_lossy().to_string()
            } else {
                "yt-dlp".to_string()
            };

            let ffmpeg = if local_ffmpeg.exists() {
                local_ffmpeg.to_string_lossy().to_string()
            } else {
                "ffmpeg".to_string()
            };

            BinaryPaths { ytdlp, ffmpeg }
        }
    }
}
