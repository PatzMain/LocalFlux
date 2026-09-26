pub mod direct;
pub mod spotify;
pub mod spotify_dl;
pub mod twitter;
pub mod tiktok;
pub mod twitch;
pub mod youtube;

use crate::errors::{AppError, AppErrorCode};
use crate::media::formats::MediaInfo;

pub fn detect_provider(url: &str) -> &'static str {
    if youtube::is_youtube_url(url) {
        "youtube"
    } else if spotify::is_spotify_url(url) {
        "spotify"
    } else if twitch::is_twitch_url(url) {
        "twitch"
    } else if twitter::is_twitter_url(url) {
        "twitter_x"
    } else if tiktok::is_tiktok_url(url) {
        "tiktok"
    } else if direct::is_direct_media_url(url) {
        "direct"
    } else {
        "unknown"
    }
}

pub async fn resolve_provider_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let provider = detect_provider(url);
    match provider {
        "youtube" => {
            let normalized = youtube::normalize_youtube_url(url)?;
            Ok(MediaInfo {
                url: normalized,
                provider: "youtube".to_string(),
                title: "Resolving YouTube Video...".to_string(),
                thumbnail: None,
                duration: None,
                formats: Vec::new(),
                description: None,
                ..Default::default()
            })
        }
        "spotify" => spotify::resolve_spotify_metadata(url).await,
        "twitch" => twitch::resolve_twitch_metadata(url).await,
        "twitter_x" => twitter::resolve_twitter_metadata(url).await,
        "tiktok" => tiktok::resolve_tiktok_metadata(url).await,
        "direct" => direct::resolve_direct_metadata(url),
        _ => Err(AppError::new(
            AppErrorCode::UnsupportedProvider,
            format!("No provider registered capable of handling: {url}"),
        )),
    }
}