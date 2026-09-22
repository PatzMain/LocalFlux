use crate::errors::AppError;
use crate::media::formats::{FormatInfo, MediaInfo};
use regex::Regex;
use std::time::Duration;

/// Returns true if the URL belongs to Twitter/X (status URL or t.co short link).
pub fn is_twitter_url(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return false;
    }

    // 1. Status URL on twitter.com, x.com, mobile.twitter.com
    let status_re = Regex::new(
        r"(?i)^https?://(?:(?:www\.|mobile\.)?(?:twitter\.com|x\.com))/(?:[^/?#]+/)+status(?:es)?/\d{5,25}"
    ).unwrap();

    // 2. Direct status URL without username (/status/123 or /i/web/status/123)
    let direct_status_re = Regex::new(
        r"(?i)^https?://(?:(?:www\.|mobile\.)?(?:twitter\.com|x\.com))/(?:i/web/)?status(?:es)?/\d{5,25}"
    ).unwrap();

    // 3. Shortened link on t.co
    let tco_re = Regex::new(
        r"(?i)^https?://(?:www\.)?t\.co/[a-zA-Z0-9]+"
    ).unwrap();

    status_re.is_match(trimmed) || direct_status_re.is_match(trimmed) || tco_re.is_match(trimmed)
}

/// Synchronously normalizes a Twitter/X URL.
pub fn normalize_twitter_url_sync(url: &str) -> Result<String, AppError> {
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

    // Return trimmed for t.co or shortened links
    Ok(trimmed.to_string())
}

/// Asynchronously resolves HTTP redirects for t.co links if possible.
pub async fn resolve_twitter_redirect(url: &str) -> Option<String> {
    let trimmed = url.trim();
    if !trimmed.to_lowercase().contains("t.co/") {
        return None;
    }

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(6))
        .timeout(Duration::from_secs(5))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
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

/// Asynchronously normalizes a Twitter/X URL, resolving redirects for t.co if needed.
pub async fn normalize_twitter_url(url: &str) -> Result<String, AppError> {
    let trimmed = url.trim();
    if !is_twitter_url(trimmed) {
        return Err(AppError::invalid_url(format!(
            "Invalid Twitter/X URL: {trimmed}"
        )));
    }

    if let Some(resolved) = resolve_twitter_redirect(trimmed).await {
        return normalize_twitter_url_sync(&resolved);
    }

    normalize_twitter_url_sync(trimmed)
}

/// Extracts numeric status ID from a Twitter/X URL.
pub fn extract_status_id(url: &str) -> Option<String> {
    let re = Regex::new(r"/status(?:es)?/(\d{5,25})").unwrap();
    re.captures(url).and_then(|caps| {
        caps.get(1).map(|m| m.as_str().to_string())
    })
}

/// Generates standard format choices for Twitter/X media.
pub fn get_twitter_formats() -> Vec<FormatInfo> {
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

/// Resolves Twitter/X media info metadata.
pub async fn resolve_twitter_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let normalized = normalize_twitter_url(url).await?;
    let status_id = extract_status_id(&normalized)
        .unwrap_or_else(|| "unknown".to_string());

    Ok(MediaInfo {
        url: normalized,
        provider: "twitter_x".to_string(),
        title: format!("Twitter/X Post ({status_id})"),
        author: None,
        thumbnail: None,
        duration: None,
        formats: get_twitter_formats(),
        description: Some("Twitter/X media post".to_string()),
        ..Default::default()
    })
}