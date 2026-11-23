use crate::errors::{AppError, AppErrorCode};
use crate::media::formats::{FormatInfo, MediaInfo};
use regex::Regex;

pub fn is_direct_media_url(url: &str) -> bool {
    static RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(r"(?i)^https?://[^\s/$.?#].[^\s]*\.(mp4|mp3|m4a|webm|ogg|wav|flac|aac|opus|mkv|mov)(\?.*)?$").unwrap()
    });
    re.is_match(url.trim())
}

pub fn resolve_direct_metadata(url: &str) -> Result<MediaInfo, AppError> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(AppError::new(
            AppErrorCode::InvalidUrl,
            "Direct media URL must be http or https",
        ));
    }

    let file_name = url
        .split('?')
        .next()
        .and_then(|u| u.split('/').last())
        .unwrap_or("direct_media");

    let ext = file_name
        .split('.')
        .last()
        .unwrap_or("mp4")
        .to_string();

    Ok(MediaInfo {
        url: url.to_string(),
        provider: "direct".to_string(),
        title: file_name.to_string(),
        thumbnail: None,
        duration: None,
        formats: vec![FormatInfo {
            format_id: "direct".to_string(),
            ext,
            resolution: None,
            vcodec: None,
            acodec: None,
            filesize: None,
        }],
        description: Some("Direct user-authorized media link".to_string()),
        ..Default::default()
    })
}
