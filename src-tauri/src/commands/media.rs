use crate::errors::{AppError, AppErrorCode};
use crate::media::binaries::BinaryPaths;
use crate::media::formats::MediaInfo;
use crate::process::runner::run_supervised_process;
use crate::providers::youtube::{build_ytdlp_extract_args, normalize_youtube_url, parse_youtube_json};
use crate::providers::{detect_provider, direct, spotify, tiktok, twitter};

#[tauri::command]
pub async fn resolve_media(url: String) -> Result<MediaInfo, AppError> {
    let provider = detect_provider(&url);
    match provider {
        "youtube" => {
            let normalized = normalize_youtube_url(&url)?;
            let bins = BinaryPaths::discover();
            let args = build_ytdlp_extract_args(&normalized);

            // Execute local yt-dlp binary with safe args to dump metadata JSON
            let output = match run_supervised_process::<fn(String)>(&bins.ytdlp, &args, None, None, None).await {
                Ok(out) => out,
                Err(e) => {
                    log::warn!("yt-dlp metadata extraction failed: {e}. Falling back to basic metadata.");
                    // Fallback to basic info if yt-dlp isn't installed yet or offline
                    return Ok(MediaInfo {
                        url: normalized,
                        provider: "youtube".to_string(),
                        title: "YouTube Media".to_string(),
                        thumbnail: None,
                        duration: None,
                        formats: Vec::new(),
                        description: Some("Extracted via YouTube provider".to_string()),
                        ..Default::default()
                    });
                }
            };

            parse_youtube_json(&output.stdout, &normalized)
        }
        "spotify" => spotify::resolve_spotify_metadata(&url).await,
        "twitch" => crate::providers::twitch::resolve_twitch_metadata(&url).await,
        "twitter_x" => {
            let normalized = twitter::normalize_twitter_url(&url).await?;
            let bins = BinaryPaths::discover();
            let args = build_ytdlp_extract_args(&normalized);

            let output = match run_supervised_process::<fn(String)>(&bins.ytdlp, &args, None, None, None).await {
                Ok(out) => out,
                Err(e) => {
                    log::warn!("yt-dlp metadata extraction failed for Twitter/X: {e}. Falling back to provider metadata.");
                    return twitter::resolve_twitter_metadata(&normalized).await;
                }
            };

            match parse_youtube_json(&output.stdout, &normalized) {
                Ok(mut info) => {
                    info.provider = "twitter_x".to_string();
                    if info.formats.is_empty() {
                        info.formats = twitter::get_twitter_formats(None);
                    }
                    Ok(info)
                }
                Err(_) => twitter::resolve_twitter_metadata(&normalized).await,
            }
        }
        "tiktok" => {
            let normalized = tiktok::normalize_tiktok_url(&url).await?;
            let bins = BinaryPaths::discover();
            let args = build_ytdlp_extract_args(&normalized);

            let output = match run_supervised_process::<fn(String)>(&bins.ytdlp, &args, None, None, None).await {
                Ok(out) => out,
                Err(e) => {
                    log::warn!("yt-dlp metadata extraction failed for TikTok: {e}. Falling back to provider metadata.");
                    return tiktok::resolve_tiktok_metadata(&normalized).await;
                }
            };

            match parse_youtube_json(&output.stdout, &normalized) {
                Ok(mut info) => {
                    info.provider = "tiktok".to_string();
                    if info.formats.is_empty() {
                        info.formats = tiktok::get_tiktok_formats(None);
                    }
                    Ok(info)
                }
                Err(_) => tiktok::resolve_tiktok_metadata(&normalized).await,
            }
        }
        "direct" => direct::resolve_direct_metadata(&url),
        _ => Err(AppError::new(
            AppErrorCode::UnsupportedProvider,
            format!("Unsupported URL or provider: {url}"),
        )),
    }
}
