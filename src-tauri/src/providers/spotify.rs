use crate::errors::{AppError, AppErrorCode};
use crate::media::formats::MediaInfo;
use regex::Regex;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SpotifyType {
    Track,
    Album,
    Playlist,
    Episode,
}

pub fn is_spotify_url(url: &str) -> bool {
    let re = Regex::new(r"^(https?://)?open\.spotify\.com/(track|album|playlist|episode)/[a-zA-Z0-9]+").unwrap();
    re.is_match(url.trim())
}

pub fn parse_spotify_url(url: &str) -> Result<(SpotifyType, String), AppError> {
    let re = Regex::new(r"open\.spotify\.com/(track|album|playlist|episode)/([a-zA-Z0-9]+)").unwrap();
    if let Some(caps) = re.captures(url.trim()) {
        let kind_str = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        let id = caps.get(2).map(|m| m.as_str()).unwrap_or("").to_string();

        let kind = match kind_str {
            "track" => SpotifyType::Track,
            "album" => SpotifyType::Album,
            "playlist" => SpotifyType::Playlist,
            "episode" => SpotifyType::Episode,
            _ => return Err(AppError::invalid_url("Unsupported Spotify URL type")),
        };

        Ok((kind, id))
    } else {
        Err(AppError::invalid_url(format!("Invalid Spotify URL: {url}")))
    }
}

pub fn resolve_spotify_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let (kind, id) = parse_spotify_url(url)?;
    let kind_name = match kind {
        SpotifyType::Track => "Track",
        SpotifyType::Album => "Album",
        SpotifyType::Playlist => "Playlist",
        SpotifyType::Episode => "Episode",
    };

    Ok(MediaInfo {
        url: url.to_string(),
        provider: "spotify".to_string(),
        title: format!("Spotify {kind_name} ({id})"),
        thumbnail: None,
        duration: None,
        formats: Vec::new(),
        description: Some(
            "Spotify catalog streaming content is protected by DRM and cannot be downloaded or ripped. LocalFlux does not bypass digital rights management.".to_string(),
        ),
    })
}

pub fn verify_spotify_download_allowed() -> Result<(), AppError> {
    Err(AppError::new(
        AppErrorCode::UnsupportedProvider,
        "Spotify catalog audio cannot be downloaded through Spotify platform. LocalFlux strictly complies with platform terms and does not rip DRM protected streams.",
    ))
}
