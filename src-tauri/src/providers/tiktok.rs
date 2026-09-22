use crate::errors::AppError;
use crate::media::formats::{FormatInfo, MediaInfo};
use regex::Regex;
use std::time::Duration;

/// Returns true if the URL belongs to any TikTok domain.
pub fn is_tiktok_url(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return false;
    }
    let re = Regex::new(
        r"(?i)^https?://(?:(?:www\.|m\.|vm\.|vt\.)?tiktok\.com)/"
    ).unwrap();
    re.is_match(trimmed)
}

/// Returns true if the URL specifically targets a TikTok video rather than a profile or general page.
pub fn is_tiktok_video_url(url: &str) -> bool {
    let trimmed = url.trim();
    if !is_tiktok_url(trimmed) {
        return false;
    }

    // 1. Short links are always video redirects (vm.tiktok.com/ZM... or vt.tiktok.com/ZM...)
    let short_re = Regex::new(r"(?i)^https?://(?:vm|vt)\.tiktok\.com/[a-zA-Z0-9_-]+").unwrap();
    if short_re.is_match(trimmed) {
        return true;
    }

    // 2. Direct video paths: /video/<id>, /t/<id>, or mobile /v/<id>.html
    let video_re = Regex::new(r"/(?:video|t|v)/(\d{5,25})").unwrap();
    video_re.is_match(trimmed)
}

/// Extracts numeric video ID from supported TikTok video URLs.
pub fn extract_video_id(url: &str) -> Option<String> {
    let trimmed = url.trim();
    let re = Regex::new(r"/(?:video|t|v)/(\d{5,25})").unwrap();
    re.captures(trimmed).and_then(|caps| {
        caps.get(1).map(|m| m.as_str().to_string())
    })
}

/// Synchronously normalizes a TikTok video URL to canonical form.
pub fn normalize_tiktok_url_sync(url: &str) -> Result<String, AppError> {
    let trimmed = url.trim();
    if !is_tiktok_url(trimmed) {
        return Err(AppError::invalid_url(format!(
            "Invalid TikTok URL: {trimmed}"
        )));
    }

    if !is_tiktok_video_url(trimmed) {
        return Err(AppError::invalid_url(
            "TikTok URL does not point to a specific video (e.g. user profile or feed URL)".to_string(),
        ));
    }

    if let Some(id) = extract_video_id(trimmed) {
        return Ok(format!("https://www.tiktok.com/video/{}", id));
    }

    // Short links (vm.tiktok.com, vt.tiktok.com)
    Ok(trimmed.to_string())
}

/// Asynchronously resolves HTTP redirects for TikTok short links (vm.tiktok.com / vt.tiktok.com).
pub async fn resolve_tiktok_redirect(url: &str) -> Option<String> {
    let trimmed = url.trim();
    let short_re = Regex::new(r"(?i)^https?://(?:vm|vt)\.tiktok\.com/").unwrap();
    if !short_re.is_match(trimmed) {
        return None;
    }

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(6))
        .timeout(Duration::from_secs(5))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
        .build()
        .ok()?;

    match client.head(trimmed).send().await {
        Ok(res) => {
            let final_url = res.url().to_string();
            if final_url != trimmed {
                Some(final_url)
            } else {
                None
            }
        }
        Err(_) => None,
    }
}

/// Asynchronously normalizes a TikTok URL, resolving redirects for short links if possible.
pub async fn normalize_tiktok_url(url: &str) -> Result<String, AppError> {
    let trimmed = url.trim();
    if !is_tiktok_url(trimmed) {
        return Err(AppError::invalid_url(format!(
            "Invalid TikTok URL: {trimmed}"
        )));
    }

    if let Some(resolved) = resolve_tiktok_redirect(trimmed).await {
        return normalize_tiktok_url_sync(&resolved);
    }

    normalize_tiktok_url_sync(trimmed)
}

/// Generates standard format choices for TikTok media.
pub fn get_tiktok_formats() -> Vec<FormatInfo> {
    vec![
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
    ]
}

/// Resolves TikTok media metadata.
pub async fn resolve_tiktok_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let normalized = normalize_tiktok_url(url).await?;
    let video_id = extract_video_id(&normalized)
        .unwrap_or_else(|| "unknown".to_string());

    Ok(MediaInfo {
        url: normalized,
        provider: "tiktok".to_string(),
        title: format!("TikTok Video ({video_id})"),
        author: None,
        thumbnail: None,
        duration: None,
        formats: get_tiktok_formats(),
        description: Some("TikTok video".to_string()),
        ..Default::default()
    })
}