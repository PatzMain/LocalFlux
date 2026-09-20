use crate::errors::AppError;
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
        ..Default::default()
    })
}

pub fn verify_spotify_download_allowed() -> Result<(), AppError> {
    Ok(())
}

pub fn build_spotify_search_query(author: Option<&str>, title: Option<&str>, url: &str) -> String {
    let a = author.unwrap_or("").trim();
    let t = title.unwrap_or("").trim();

    if !a.is_empty() && !t.is_empty() {
        format!("ytsearch1:{} - {} Official Audio", a, t)
    } else if !t.is_empty() {
        format!("ytsearch1:{} Official Audio", t)
    } else {
        format!("ytsearch1:{}", url.trim())
    }
}

pub fn build_spotify_download_args(
    search_query: &str,
    output_template: &str,
    quality: crate::media::formats::RequestedQuality,
    ffmpeg_location: &str,
    author: Option<&str>,
    title: Option<&str>,
    album: Option<&str>,
) -> Vec<String> {
    let mut args = vec![
        "--no-playlist".to_string(),
        "--no-warnings".to_string(),
        "--newline".to_string(),
        "-o".to_string(),
        output_template.to_string(),
        "-x".to_string(),
        "--audio-format".to_string(),
        "mp3".to_string(),
        "--add-metadata".to_string(),
        "--embed-thumbnail".to_string(),
    ];

    if !ffmpeg_location.trim().is_empty() {
        args.push("--ffmpeg-location".to_string());
        args.push(ffmpeg_location.to_string());
    }

    let quality_val = match quality {
        crate::media::formats::RequestedQuality::Best => "0",
        crate::media::formats::RequestedQuality::High => "2",
        crate::media::formats::RequestedQuality::Medium => "4",
        crate::media::formats::RequestedQuality::Low => "7",
    };
    args.push("--audio-quality".to_string());
    args.push(quality_val.to_string());

    if let Some(t) = title {
        if !t.trim().is_empty() {
            args.push("--postprocessor-args".to_string());
            args.push(format!("ffmpeg:-metadata title=\"{}\"", t.replace('"', "\\\"")));
        }
    }

    if let Some(a) = author {
        if !a.trim().is_empty() {
            args.push("--postprocessor-args".to_string());
            args.push(format!("ffmpeg:-metadata artist=\"{}\"", a.replace('"', "\\\"")));
        }
    }

    if let Some(alb) = album {
        if !alb.trim().is_empty() {
            args.push("--postprocessor-args".to_string());
            args.push(format!("ffmpeg:-metadata album=\"{}\"", alb.replace('"', "\\\"")));
        }
    }

    args.push(search_query.to_string());
    args
}
