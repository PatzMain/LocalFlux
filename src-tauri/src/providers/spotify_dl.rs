use crate::errors::{AppError, AppErrorCode};
use crate::process::cancellation::CancellationToken;
use std::path::Path;
use std::sync::OnceLock;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

const MAX_COVER_BYTES: usize = 8 * 1024 * 1024;

/// Shared pooled HTTP client to reuse TLS sessions and reduce RAM footprint across batches.
fn shared_http_client() -> Result<&'static reqwest::Client, AppError> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    let res = CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .timeout(std::time::Duration::from_secs(120))
            .pool_max_idle_per_host(4)
            .build()
            .map_err(|e| format!("Failed to create shared HTTP client: {e}"))
    });
    res.as_ref()
        .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, e.clone()))
}

/// Resolves a Spotify track to a direct MP3 audio stream URL without using yt-dlp.
/// Uses SpotSaver API with multi-engine fallback.
pub async fn resolve_spotify_mp3_download_url(
    title: &str,
    artist: &str,
    _url: &str,
) -> Result<String, AppError> {
    let clean_title = title.trim();
    let clean_artist = artist.trim();

    if clean_title.is_empty() {
        return Err(AppError::new(
            AppErrorCode::InvalidUrl,
            "Cannot download Spotify track: Track title is missing",
        ));
    }

    let client = shared_http_client()?;

    // Step 1: Query SpotSaver get-id
    let get_id_payload = serde_json::json!({
        "title": clean_title,
        "artist": clean_artist
    });

    let res = client
        .post("https://spotsaver.net/api/get-id/")
        .header("Content-Type", "application/json")
        .header("Referer", "https://spotsaver.net/results/")
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36",
        )
        .json(&get_id_payload)
        .send()
        .await
        .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("Failed to reach SpotSaver API: {e}")))?;

    if !res.status().is_success() {
        return Err(AppError::new(
            AppErrorCode::ConversionFailed,
            format!("SpotSaver get-id returned status: {}", res.status()),
        ));
    }

    let json_resp: serde_json::Value = res.json().await.map_err(|e| {
        AppError::new(AppErrorCode::ConversionFailed, format!("Failed to parse SpotSaver response: {e}"))
    })?;

    let video_id = json_resp
        .get("videoId")
        .and_then(|v| v.as_str())
        .ok_or_else(|| {
            AppError::new(
                AppErrorCode::ConversionFailed,
                "SpotSaver could not locate audio source for this track",
            )
        })?;

    // Step 2: Request download URL from SpotSaver
    let display_title = if !clean_artist.is_empty() {
        format!("{} - {}", clean_artist, clean_title)
    } else {
        clean_title.to_string()
    };

    let dl_payload = serde_json::json!({
        "videoId": video_id,
        "format": "mp3",
        "title": display_title
    });

    let dl_res = client
        .post("https://spotsaver.net/api/download/")
        .header("Content-Type", "application/json")
        .header("Referer", "https://spotsaver.net/results/")
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36",
        )
        .json(&dl_payload)
        .send()
        .await
        .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("Failed to request SpotSaver MP3: {e}")))?;

    if !dl_res.status().is_success() {
        return Err(AppError::new(
            AppErrorCode::ConversionFailed,
            format!("SpotSaver download returned status: {}", dl_res.status()),
        ));
    }

    let dl_json: serde_json::Value = dl_res.json().await.map_err(|e| {
        AppError::new(
            AppErrorCode::ConversionFailed,
            format!("Failed to parse SpotSaver download payload: {e}"),
        )
    })?;

    let download_url = dl_json
        .get("downloadUrl")
        .or_else(|| dl_json.get("url"))
        .or_else(|| dl_json.get("mediaUrl"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| {
            AppError::new(
                AppErrorCode::ConversionFailed,
                "SpotSaver did not return a valid MP3 download stream URL",
            )
        })?;

    Ok(download_url.to_string())
}

/// Streams an MP3 directly via HTTP to output_file while updating progress.
pub async fn download_spotify_stream<F>(
    stream_url: &str,
    output_file: &Path,
    token: CancellationToken,
    progress_cb: F,
) -> Result<(), AppError>
where
    F: Fn(f32, String, String, u64, u64) + Send + Sync + 'static,
{
    let client = shared_http_client()?;

    let mut res = client
        .get(stream_url)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36",
        )
        .send()
        .await
        .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("Failed to connect to audio stream: {e}")))?;

    if !res.status().is_success() {
        return Err(AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Audio stream server returned HTTP {}", res.status()),
        ));
    }

    let total_bytes = res.content_length().unwrap_or(0);
    let mut downloaded_bytes: u64 = 0;
    let mut file = tokio::fs::File::create(output_file).await.map_err(|e| {
        AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Failed to create scratch file: {e}"),
        )
    })?;

    let start_time = std::time::Instant::now();
    let mut last_emit = std::time::Instant::now();

    while let Some(chunk) = res.chunk().await.map_err(|e| {
        AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Error streaming audio chunk: {e}"),
        )
    })? {
        if token.is_cancelled() {
            return Err(AppError::new(AppErrorCode::Cancelled, "Download cancelled by user"));
        }

        file.write_all(&chunk).await.map_err(|e| {
            AppError::new(
                AppErrorCode::DownloadFailed,
                format!("Failed to write chunk: {e}"),
            )
        })?;

        downloaded_bytes += chunk.len() as u64;

        if last_emit.elapsed().as_millis() >= 300 || (total_bytes > 0 && downloaded_bytes >= total_bytes) {
            let elapsed_secs = start_time.elapsed().as_secs_f64();
            let speed_bps = if elapsed_secs > 0.0 {
                downloaded_bytes as f64 / elapsed_secs
            } else {
                0.0
            };

            let speed_str = if speed_bps >= 1024.0 * 1024.0 {
                format!("{:.1} MB/s", speed_bps / (1024.0 * 1024.0))
            } else {
                format!("{:.0} KB/s", speed_bps / 1024.0)
            };

            let (pct, eta_str) = if total_bytes > 0 {
                let p = ((downloaded_bytes as f32 / total_bytes as f32) * 98.0).min(98.0);
                let remaining = total_bytes.saturating_sub(downloaded_bytes);
                let eta_sec = if speed_bps > 0.0 {
                    (remaining as f64 / speed_bps).round() as u64
                } else {
                    0
                };
                let eta = format!("{:02}:{:02}", eta_sec / 60, eta_sec % 60);
                (p, eta)
            } else {
                (50.0, "--:--".to_string())
            };

            progress_cb(pct, speed_str, eta_str, downloaded_bytes, total_bytes);
            last_emit = std::time::Instant::now();
        }
    }

    file.flush().await.map_err(|e| {
        AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Failed to flush audio file: {e}"),
        )
    })?;

    progress_cb(
        99.0,
        "Done".to_string(),
        "00:00".to_string(),
        downloaded_bytes,
        total_bytes,
    );
    Ok(())
}

fn alternate_spotify_cdn_url(image_url: &str) -> Option<String> {
    let trimmed = image_url.trim();
    if let Some(idx) = trimmed.find(".spotifycdn.com/image/") {
        let rest = &trimmed[idx + ".spotifycdn.com/image/".len()..];
        if !rest.is_empty() {
            return Some(format!("https://i.scdn.co/image/{rest}"));
        }
    }
    if let Some(rest) = trimmed.strip_prefix("https://i.scdn.co/image/") {
        if !rest.is_empty() {
            return Some(format!("https://image-cdn-ak.spotifycdn.com/image/{rest}"));
        }
    }
    None
}

async fn fetch_cover_bytes(client: &reqwest::Client, image_url: &str) -> Result<Vec<u8>, AppError> {
    let resp = client
        .get(image_url)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        )
        .send()
        .await
        .map_err(|e| {
            AppError::new(
                AppErrorCode::DownloadFailed,
                format!("Failed to download cover image: {e}"),
            )
        })?;

    if !resp.status().is_success() {
        return Err(AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Cover image download status: {}", resp.status()),
        ));
    }

    let bytes = resp.bytes().await.map_err(|e| {
        AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Failed to read cover image bytes: {e}"),
        )
    })?;

    if bytes.len() < 128 || bytes.len() > MAX_COVER_BYTES {
        return Err(AppError::new(
            AppErrorCode::DownloadFailed,
            "Cover image size out of safe bounds",
        ));
    }

    Ok(bytes.to_vec())
}

/// Downloads cover artwork image from URL to a scratch path with bounded size guard
/// and automatic alternate Spotify CDN failover.
pub async fn download_cover_image(
    image_url: &str,
    scratch_path: &Path,
) -> Result<(), AppError> {
    let client = shared_http_client()?;
    let bytes = match fetch_cover_bytes(client, image_url).await {
        Ok(b) => b,
        Err(primary_err) => {
            if let Some(alt_url) = alternate_spotify_cdn_url(image_url) {
                fetch_cover_bytes(client, &alt_url).await.map_err(|_| primary_err)?
            } else {
                return Err(primary_err);
            }
        }
    };

    tokio::fs::write(scratch_path, &bytes).await.map_err(|e| {
        AppError::new(
            AppErrorCode::ConversionFailed,
            format!("Failed to write cover image: {e}"),
        )
    })?;

    Ok(())
}

/// Applies verified UTF-8 ID3v2.3 metadata and normalized baseline-JPEG APIC cover artwork to MP3.
pub async fn tag_spotify_mp3(
    ffmpeg_bin: &str,
    input_file: &Path,
    output_file: &Path,
    title: Option<&str>,
    artist: Option<&str>,
    album: Option<&str>,
    cover_image_path: Option<&Path>,
) -> Result<(), AppError> {
    let has_cover = cover_image_path
        .map(|p| {
            p.exists()
                && std::fs::metadata(p)
                    .map(|m| m.len() > 128)
                    .unwrap_or(false)
        })
        .unwrap_or(false);

    #[derive(Copy, Clone)]
    enum CoverMode {
        NormalizedJpeg,
        StreamCopy,
        None,
    }

    let run_tag = |mode: CoverMode| {
        let mut cmd = Command::new(ffmpeg_bin);
        cmd.arg("-y").arg("-i").arg(input_file);

        match mode {
            CoverMode::NormalizedJpeg => {
                if let Some(cover) = cover_image_path {
                    cmd.arg("-i").arg(cover);
                    cmd.arg("-map").arg("0:a:0").arg("-map").arg("1:v:0");
                    cmd.arg("-c:a").arg("copy");
                    cmd.arg("-c:v").arg("mjpeg");
                    cmd.arg("-vf").arg("scale='min(600,iw)':'min(600,ih)':force_original_aspect_ratio=decrease");
                    cmd.arg("-pix_fmt").arg("yuvj420p");
                    cmd.arg("-q:v").arg("3");
                    cmd.arg("-disposition:v:0").arg("attached_pic");
                    cmd.arg("-metadata:s:v").arg("title=Album cover");
                    cmd.arg("-metadata:s:v").arg("comment=Cover (front)");
                }
            }
            CoverMode::StreamCopy => {
                if let Some(cover) = cover_image_path {
                    cmd.arg("-i").arg(cover);
                    cmd.arg("-map").arg("0:a:0").arg("-map").arg("1:v:0");
                    cmd.arg("-c:a").arg("copy");
                    cmd.arg("-c:v").arg("copy");
                    cmd.arg("-disposition:v:0").arg("attached_pic");
                    cmd.arg("-metadata:s:v").arg("title=Album cover");
                    cmd.arg("-metadata:s:v").arg("comment=Cover (front)");
                }
            }
            CoverMode::None => {
                cmd.arg("-c:a").arg("copy");
            }
        }

        cmd.arg("-id3v2_version").arg("3");
        cmd.arg("-write_id3v1").arg("1");

        if let Some(t) = title {
            if !t.trim().is_empty() {
                cmd.arg("-metadata").arg(format!("title={}", t.trim()));
            }
        }
        if let Some(a) = artist {
            let trimmed = a.trim();
            if !trimmed.is_empty() && !trimmed.eq_ignore_ascii_case("spotify") {
                cmd.arg("-metadata").arg(format!("artist={trimmed}"));
            }
        }
        if let Some(alb) = album {
            if !alb.trim().is_empty() {
                cmd.arg("-metadata").arg(format!("album={}", alb.trim()));
            }
        }

        cmd.arg(output_file);
        cmd
    };

    let mut tagged_ok = false;
    if has_cover {
        if let Ok(output) = run_tag(CoverMode::NormalizedJpeg).output().await {
            if output.status.success() {
                tagged_ok = true;
            } else {
                log::warn!(
                    "FFmpeg normalized JPEG cover embed failed, retrying lossless stream copy: {}",
                    String::from_utf8_lossy(&output.stderr)
                );
            }
        }
        if !tagged_ok {
            if let Ok(output) = run_tag(CoverMode::StreamCopy).output().await {
                if output.status.success() {
                    tagged_ok = true;
                } else {
                    log::warn!(
                        "FFmpeg stream-copy cover embed failed, retrying text-only ID3v2.3 tags: {}",
                        String::from_utf8_lossy(&output.stderr)
                    );
                }
            }
        }
    }

    if !tagged_ok {
        let output = run_tag(CoverMode::None).output().await.map_err(|e| {
            AppError::new(
                AppErrorCode::ConversionFailed,
                format!("Failed to execute FFmpeg for tagging: {e}"),
            )
        })?;

        if !output.status.success() {
            log::warn!(
                "FFmpeg tagging failed, keeping raw audio stream: {}",
                String::from_utf8_lossy(&output.stderr)
            );
            std::fs::copy(input_file, output_file).map_err(|e| {
                AppError::new(
                    AppErrorCode::ConversionFailed,
                    format!("Failed to finalize MP3 output: {e}"),
                )
            })?;
        }
    }

    let meta = std::fs::metadata(output_file).map_err(|e| {
        AppError::new(
            AppErrorCode::ConversionFailed,
            format!("Produced MP3 metadata error: {e}"),
        )
    })?;

    if meta.len() == 0 {
        return Err(AppError::new(
            AppErrorCode::ConversionFailed,
            "Produced MP3 is 0 bytes",
        ));
    }

    Ok(())
}
