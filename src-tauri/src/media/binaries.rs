#[allow(unused_imports)]
use std::path::PathBuf;

pub struct BinaryPaths {
    pub ytdlp: String,
    pub ffmpeg: String,
}

impl BinaryPaths {
    pub fn discover() -> Self {
        // 1. Check custom environment variable override
        if let Ok(custom_dir) = std::env::var("LOCALFLUX_BIN_DIR") {
            let custom_path = PathBuf::from(custom_dir);
            let ytdlp = custom_path.join(if cfg!(windows) { "yt-dlp.exe" } else { "yt-dlp" });
            let ffmpeg = custom_path.join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" });
            if ytdlp.exists() && ffmpeg.exists() {
                return BinaryPaths {
                    ytdlp: ytdlp.to_string_lossy().to_string(),
                    ffmpeg: ffmpeg.to_string_lossy().to_string(),
                };
            }
        }

        #[cfg(target_os = "android")]
        {
            // On Android, binaries can reside in nativeLibraryDir (as libffmpeg.so / libytdlp.so)
            // or in app internal files/bin directory
            let possible_dirs = [
                PathBuf::from("/data/data/com.localflux.app/lib"),
                PathBuf::from("/data/user/0/com.localflux.app/lib"),
                PathBuf::from("/data/data/com.localflux.app/files/bin"),
                PathBuf::from("/data/user/0/com.localflux.app/files/bin"),
            ];

            let mut ytdlp = "yt-dlp".to_string();
            let mut ffmpeg = "ffmpeg".to_string();

            for dir in &possible_dirs {
                if ytdlp == "yt-dlp" {
                    for candidate in &["yt-dlp", "libytdlp.so", "libyt-dlp.so"] {
                        let p = dir.join(candidate);
                        if p.exists() {
                            ytdlp = p.to_string_lossy().to_string();
                            break;
                        }
                    }
                }
                if ffmpeg == "ffmpeg" {
                    for candidate in &["ffmpeg", "libffmpeg.so"] {
                        let p = dir.join(candidate);
                        if p.exists() {
                            ffmpeg = p.to_string_lossy().to_string();
                            break;
                        }
                    }
                }
            }

            BinaryPaths { ytdlp, ffmpeg }
        }

        #[cfg(not(target_os = "android"))]
        {
            let exe_ext = if cfg!(windows) { ".exe" } else { "" };
            let candidates = [
                std::env::current_dir().unwrap_or_default().join("binaries"),
                std::env::current_dir().unwrap_or_default().join("src-tauri").join("binaries"),
                std::env::current_exe()
                    .ok()
                    .and_then(|p| p.parent().map(|dir| dir.join("binaries")))
                    .unwrap_or_default(),
            ];

            let mut ytdlp = "yt-dlp".to_string();
            let mut ffmpeg = "ffmpeg".to_string();

            for dir in &candidates {
                let candidate_ytdlp = dir.join(format!("yt-dlp{exe_ext}"));
                let candidate_ffmpeg = dir.join(format!("ffmpeg{exe_ext}"));

                if ytdlp == "yt-dlp" && candidate_ytdlp.exists() {
                    ytdlp = candidate_ytdlp.to_string_lossy().to_string();
                }
                if ffmpeg == "ffmpeg" && candidate_ffmpeg.exists() {
                    ffmpeg = candidate_ffmpeg.to_string_lossy().to_string();
                }
            }

            BinaryPaths { ytdlp, ffmpeg }
        }
    }
}

