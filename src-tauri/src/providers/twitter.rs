use crate::errors::AppError;
use crate::media::formats::{FormatInfo, MediaInfo};
use regex::Regex;
use std::time::Duration;

use std::sync::OnceLock;

/// Returns true if the URL belongs to Twitter/X (status URL or t.co short link).
pub fn is_twitter_url(url: &str) -> bool {
    static STATUS_RE: OnceLock<Regex> = OnceLock::new();
    static DIRECT_STATUS_RE: OnceLock<Regex> = OnceLock::new();
    static TCO_RE: OnceLock<Regex> = OnceLock::new();
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return false;
    }

    let status_re = STATUS_RE.get_or_init(|| {
        Regex::new(
            r"(?i)^https?://(?:(?:www\.|mobile\.)?(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com))/(?:[^/?#]+/)+status(?:es)?/\d{5,25}"
        ).unwrap()
    });

    let direct_status_re = DIRECT_STATUS_RE.get_or_init(|| {
        Regex::new(
            r"(?i)^https?://(?:(?:www\.|mobile\.)?(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com))/(?:i/web/)?status(?:es)?/\d{5,25}"
        ).unwrap()
    });

    let tco_re = TCO_RE.get_or_init(|| {
        Regex::new(r"(?i)^https?://(?:www\.)?t\.co/[a-zA-Z0-9]+").unwrap()
    });

    status_re.is_match(trimmed) || direct_status_re.is_match(trimmed) || tco_re.is_match(trimmed)
}

/// Synchronously normalizes a Twitter/X URL.
pub fn normalize_twitter_url_sync(url: &str) -> Result<String, AppError> {
    static ID_RE: OnceLock<Regex> = OnceLock::new();
    let trimmed = url.trim();
    if !is_twitter_url(trimmed) {
        return Err(AppError::invalid_url(format!(
            "Invalid Twitter/X URL: {trimmed}"
        )));
    }

    let re = ID_RE.get_or_init(|| Regex::new(r"/status(?:es)?/(\d{5,25})").unwrap());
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

#[derive(Debug, Clone)]
pub struct TwitterDirectInfo {
    pub stream_url: String,
    pub title: String,
    pub author: Option<String>,
    pub thumbnail: Option<String>,
    pub duration: Option<u64>,
    pub resolution: String,
}

/// Resolves a Twitter/X post to a direct MP4 stream URL via FxTwitter / Syndication.
pub async fn resolve_twitter_direct_stream(url: &str) -> Result<TwitterDirectInfo, AppError> {
    let normalized = normalize_twitter_url(url).await?;
    let status_id = extract_status_id(&normalized)
        .ok_or_else(|| AppError::invalid_url(format!("Could not extract status ID from: {url}")))?;

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| AppError::new(crate::errors::AppErrorCode::DownloadFailed, format!("Failed to create HTTP client: {e}")))?;

    // 1. Try FxTwitter public API (no token needed)
    let fx_url = format!("https://api.fxtwitter.com/i/status/{status_id}");
    if let Ok(res) = client.get(&fx_url)
        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
        .send().await
    {
        if res.status().is_success() {
            if let Ok(json) = res.json::<serde_json::Value>().await {
                if let Some(tweet) = json.get("tweet") {
                    let title = tweet.get("text").and_then(|t| t.as_str()).unwrap_or("Twitter/X Video").to_string();
                    let author = tweet.get("author").and_then(|a| a.get("name")).and_then(|n| n.as_str()).map(|s| s.to_string());
                    
                    if let Some(media) = tweet.get("media") {
                        if let Some(videos) = media.get("videos").and_then(|v| v.as_array()) {
                            if let Some(first_vid) = videos.first() {
                                let thumbnail = first_vid.get("thumbnail_url").and_then(|t| t.as_str()).map(|s| s.to_string());
                                let duration = first_vid.get("duration").and_then(|d| d.as_f64()).map(|d| d.round() as u64);
                                let mut resolution = "Original / Native".to_string();

                                if let (Some(w), Some(h)) = (first_vid.get("width").and_then(|w| w.as_u64()), first_vid.get("height").and_then(|h| h.as_u64())) {
                                    resolution = format!("{w}x{h}");
                                }

                                // Inspect formats array or direct url
                                let mut stream_url: Option<String> = None;
                                if let Some(fmts) = first_vid.get("formats").and_then(|f| f.as_array()) {
                                    let mut mp4s: Vec<&serde_json::Value> = fmts.iter()
                                        .filter(|f| f.get("container").and_then(|c| c.as_str()) == Some("mp4") || f.get("url").and_then(|u| u.as_str()).unwrap_or("").contains(".mp4"))
                                        .collect();
                                    mp4s.sort_by_key(|f| f.get("bitrate").and_then(|b| b.as_u64()).unwrap_or(0));
                                    if let Some(best) = mp4s.last() {
                                        stream_url = best.get("url").and_then(|u| u.as_str()).map(|s| s.to_string());
                                    }
                                }

                                if stream_url.is_none() {
                                    stream_url = first_vid.get("url").and_then(|u| u.as_str()).map(|s| s.to_string());
                                }

                                if let Some(url) = stream_url {
                                    return Ok(TwitterDirectInfo {
                                        stream_url: url,
                                        title,
                                        author,
                                        thumbnail,
                                        duration,
                                        resolution,
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Try VxTwitter API fallback
    let vx_url = format!("https://api.vxtwitter.com/Twitter/status/{status_id}");
    if let Ok(res) = client.get(&vx_url)
        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
        .send().await
    {
        if res.status().is_success() {
            if let Ok(json) = res.json::<serde_json::Value>().await {
                let title = json.get("text").and_then(|t| t.as_str()).unwrap_or("Twitter/X Video").to_string();
                let author = json.get("user_name").and_then(|n| n.as_str()).map(|s| s.to_string());
                
                if let Some(media_list) = json.get("media_extended").and_then(|m| m.as_array()) {
                    for m in media_list {
                        let m_type = m.get("type").and_then(|t| t.as_str()).unwrap_or("");
                        if m_type == "video" || m_type == "gif" {
                            if let Some(url) = m.get("url").and_then(|u| u.as_str()) {
                                return Ok(TwitterDirectInfo {
                                    stream_url: url.to_string(),
                                    title,
                                    author,
                                    thumbnail: m.get("thumbnail_url").and_then(|t| t.as_str()).map(|s| s.to_string()),
                                    duration: m.get("duration_millis").and_then(|d| d.as_f64()).map(|d| (d / 1000.0).round() as u64),
                                    resolution: "Original / Native".to_string(),
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    // 3. Direct media redirection fallback (d.fxtwitter.com with .mp4 suffix)
    let d_url = format!("https://d.fxtwitter.com/i/status/{status_id}.mp4");
    Ok(TwitterDirectInfo {
        stream_url: d_url,
        title: format!("Twitter/X Post ({status_id})"),
        author: None,
        thumbnail: None,
        duration: None,
        resolution: "Original / Native".to_string(),
    })
}

/// Generates standard format choices for Twitter/X media preserving native resolution.
pub fn get_twitter_formats(native_res: Option<String>) -> Vec<FormatInfo> {
    vec![
        FormatInfo {
            format_id: "best-mp4".to_string(),
            ext: "mp4".to_string(),
            resolution: Some(native_res.unwrap_or_else(|| "Original / Native".to_string())),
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

    if let Ok(direct_info) = resolve_twitter_direct_stream(&normalized).await {
        return Ok(MediaInfo {
            url: normalized,
            provider: "twitter_x".to_string(),
            title: direct_info.title,
            author: direct_info.author,
            thumbnail: direct_info.thumbnail,
            duration: direct_info.duration,
            formats: get_twitter_formats(Some(direct_info.resolution)),
            description: Some("Twitter/X media post".to_string()),
            ..Default::default()
        });
    }

    Ok(MediaInfo {
        url: normalized,
        provider: "twitter_x".to_string(),
        title: format!("Twitter/X Post ({status_id})"),
        author: None,
        thumbnail: None,
        duration: None,
        formats: get_twitter_formats(None),
        description: Some("Twitter/X media post".to_string()),
        ..Default::default()
    })
}