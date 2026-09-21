use crate::errors::{AppError, AppErrorCode};
use crate::media::formats::{FormatInfo, MediaInfo};
use regex::Regex;

pub fn is_tiktok_url(url: &str) -> bool {
    let trimmed = url.trim();
    let re = Regex::new(
        r"(?i)^https?://(www\.|m\.|vm\.|vt\.)?tiktok\.com/"
    ).unwrap();
    re.is_match(trimmed)
}

pub fn normalize_tiktok_url(url: &str) -> Result<String, AppError> {
    let trimmed = url.trim();
    if !is_tiktok_url(trimmed) {
        return Err(AppError::invalid_url(format!(
            "Invalid TikTok URL: {trimmed}"
        )));
    }

    // Extract video ID from /video/<id> or /t/<id> patterns
    let re = Regex::new(r"/(?:video|t)/(\d{5,25})").unwrap();
    if let Some(caps) = re.captures(trimmed) {
        if let Some(id) = caps.get(1) {
            return Ok(format!("https://www.tiktok.com/video/{}", id.as_str()));
        }
    }

    // Extract from /v/<id>.html pattern (mobile)
    let re_mobile = Regex::new(r"/v/(\d{5,25})\.html").unwrap();
    if let Some(caps) = re_mobile.captures(trimmed) {
        if let Some(id) = caps.get(1) {
            return Ok(format!("https://www.tiktok.com/video/{}", id.as_str()));
        }
    }

    // Short links (vm.tiktok.com/ZM...) - return as-is
    Ok(trimmed.to_string())
}

pub fn resolve_tiktok_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let normalized = normalize_tiktok_url(url)?;
    let video_id = extract_video_id(&normalized)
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
        provider: "tiktok".to_string(),
        title: format!("TikTok Video ({video_id})"),
        author: None,
        thumbnail: None,
        duration: None,
        formats,
        description: Some("TikTok video".to_string()),
        ..Default::default()
    })
}

fn extract_video_id(url: &str) -> Option<String> {
    let re = Regex::new(r"/(?:video|t)/(\d{5,25})").unwrap();
    re.captures(url).and_then(|caps| {
        caps.get(1).map(|m| m.as_str().to_string())
    })
}