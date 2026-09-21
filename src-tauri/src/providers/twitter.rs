use crate::errors::{AppError, AppErrorCode};
use crate::media::formats::{FormatInfo, MediaInfo};
use regex::Regex;

pub fn is_twitter_url(url: &str) -> bool {
    let trimmed = url.trim();
    let re = Regex::new(
        r"(?i)^https?://(www\.)?(twitter\.com|x\.com|mobile\.twitter\.com)/[^/]+/status(?:es)?/\d+"
    ).unwrap();
    re.is_match(trimmed)
}

pub fn normalize_twitter_url(url: &str) -> Result<String, AppError> {
    let trimmed = url.trim();
    if !is_twitter_url(trimmed) {
        return Err(AppError::invalid_url(format!(
            "Invalid Twitter/X URL: {trimmed}"
        )));
    }

    let re = Regex::new(r"/status(?:es)?/(\d{5,25})").unwrap();
    if let Some(caps) = re.captures(trimmed) {
        if let Some(id) = caps.get(1) {
            return Ok(format!("https://twitter.com/i/web/status/{}", id.as_str()));
        }
    }

    Ok(trimmed.to_string())
}

pub fn resolve_twitter_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let normalized = normalize_twitter_url(url)?;
    let status_id = extract_status_id(&normalized)
        .unwrap_or_else(|| "unknown".to_string());

    let formats = vec![
        FormatInfo {
            format_id: "best-mp4".to_string(),
            ext: "mp4".to_string(),
            resolution: Some("1080p".to_string()),
            vcodec: Some("h264".to_string()),
            acodec: Some("aac".to_string()),
            filesize: None,
        },
        FormatInfo {
            format_id: "720-mp4".to_string(),
            ext: "mp4".to_string(),
            resolution: Some("720p".to_string()),
            vcodec: Some("h264".to_string()),
            acodec: Some("aac".to_string()),
            filesize: None,
        },
        FormatInfo {
            format_id: "best-mp3".to_string(),
            ext: "mp3".to_string(),
            resolution: None,
            vcodec: None,
            acodec: Some("mp3".to_string()),
            filesize: None,
        },
    ];

    Ok(MediaInfo {
        url: normalized,
        provider: "twitter_x".to_string(),
        title: format!("Twitter/X Post ({status_id})"),
        author: None,
        thumbnail: None,
        duration: None,
        formats,
        description: Some("Twitter/X media post".to_string()),
        ..Default::default()
    })
}

fn extract_status_id(url: &str) -> Option<String> {
    let re = Regex::new(r"/status(?:es)?/(\d{5,25})").unwrap();
    re.captures(url).and_then(|caps| {
        caps.get(1).map(|m| m.as_str().to_string())
    })
}