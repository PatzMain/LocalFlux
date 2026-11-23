use crate::errors::AppError;
use crate::media::formats::{FormatInfo, MediaInfo};
use regex::Regex;
use std::time::Duration;

use std::sync::OnceLock;

/// Returns true if the URL belongs to any TikTok domain.
pub fn is_tiktok_url(url: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return false;
    }
    let re = RE.get_or_init(|| {
        Regex::new(r"(?i)^https?://(?:(?:www\.|m\.|vm\.|vt\.)?tiktok\.com)/").unwrap()
    });
    re.is_match(trimmed)
}

/// Returns true if the URL specifically targets a TikTok video rather than a profile or general page.
pub fn is_tiktok_video_url(url: &str) -> bool {
    static SHORT_RE: OnceLock<Regex> = OnceLock::new();
    static APP_SHARE_RE: OnceLock<Regex> = OnceLock::new();
    static VIDEO_RE: OnceLock<Regex> = OnceLock::new();
    let trimmed = url.trim();
    if !is_tiktok_url(trimmed) {
        return false;
    }

    let short_re = SHORT_RE.get_or_init(|| {
        Regex::new(r"(?i)^https?://(?:vm|vt)\.tiktok\.com/[a-zA-Z0-9_-]+").unwrap()
    });
    if short_re.is_match(trimmed) {
        return true;
    }

    let app_share_re = APP_SHARE_RE.get_or_init(|| {
        Regex::new(r"(?i)tiktok\.com/t/[a-zA-Z0-9_-]+").unwrap()
    });
    if app_share_re.is_match(trimmed) {
        return true;
    }

    let video_re = VIDEO_RE.get_or_init(|| Regex::new(r"/(?:video|photo|v|t)/(\d{5,25})").unwrap());
    video_re.is_match(trimmed)
}

/// Extracts numeric video ID from supported TikTok video URLs.
pub fn extract_video_id(url: &str) -> Option<String> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let trimmed = url.trim();
    let re = RE.get_or_init(|| Regex::new(r"/(?:video|photo|v|t)/(\d{5,25})").unwrap());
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

    // Short links (vm.tiktok.com, vt.tiktok.com, tiktok.com/t/...)
    Ok(trimmed.to_string())
}

/// Asynchronously resolves HTTP redirects for TikTok short links (vm.tiktok.com, vt.tiktok.com, tiktok.com/t/...).
pub async fn resolve_tiktok_redirect(url: &str) -> Option<String> {
    let trimmed = url.trim();
    let short_re = Regex::new(r"(?i)^https?://(?:(?:www\.|m\.)?tiktok\.com/t/|(?:vm|vt)\.tiktok\.com/)").unwrap();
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

#[derive(Debug, Clone)]
pub struct TikTokDirectInfo {
    pub stream_url: String,
    pub music_url: Option<String>,
    pub title: String,
    pub author: Option<String>,
    pub thumbnail: Option<String>,
    pub duration: Option<u64>,
    pub resolution: String,
}

/// Resolves a TikTok video to a direct MP4/MP3 stream URL via TikWM API with 1.1s rate-limit retry.
pub async fn resolve_tiktok_direct_stream(url: &str) -> Result<TikTokDirectInfo, AppError> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| AppError::new(crate::errors::AppErrorCode::DownloadFailed, format!("Failed to create HTTP client: {e}")))?;

    let encoded_url: String = url::form_urlencoded::byte_serialize(url.as_bytes()).collect();
    let post_body = format!("url={encoded_url}&hd=1");

    let query_api = |client: &reqwest::Client, body: &str| {
        let req = client
            .post("https://www.tikwm.com/api/")
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body.to_string());
        async move {
            let res = req.send().await
                .map_err(|e| AppError::new(crate::errors::AppErrorCode::DownloadFailed, format!("Failed to query TikWM: {e}")))?;

            if !res.status().is_success() {
                return Err(AppError::new(crate::errors::AppErrorCode::DownloadFailed, format!("TikWM returned HTTP {}", res.status())));
            }

            let json: serde_json::Value = res.json().await
                .map_err(|e| AppError::new(crate::errors::AppErrorCode::ExtractionFailed, format!("Failed to parse TikWM JSON: {e}")))?;
            Ok(json)
        }
    };

    let mut json = query_api(&client, &post_body).await?;
    let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
    let msg = json.get("msg").and_then(|m| m.as_str()).unwrap_or("");
    if code == -1 && msg.to_lowercase().contains("limit") {
        tokio::time::sleep(Duration::from_millis(1100)).await;
        json = query_api(&client, &post_body).await?;
    }

    if json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1) != 0 {
        let err_msg = json.get("msg").and_then(|m| m.as_str()).unwrap_or("TikWM returned error");
        return Err(AppError::new(crate::errors::AppErrorCode::ExtractionFailed, err_msg.to_string()));
    }

    let data = json.get("data").ok_or_else(|| {
        AppError::new(crate::errors::AppErrorCode::ExtractionFailed, "Missing data in TikWM response")
    })?;

    let stream_url = data.get("hdplay")
        .or_else(|| data.get("play"))
        .and_then(|s| s.as_str())
        .ok_or_else(|| AppError::new(crate::errors::AppErrorCode::ExtractionFailed, "TikWM did not return a valid MP4 play URL"))?
        .to_string();

    let music_url = data.get("music").and_then(|s| s.as_str()).map(|s| s.to_string());
    let title = data.get("title").and_then(|s| s.as_str()).unwrap_or("TikTok Video").to_string();
    let author = data.get("author").and_then(|a| {
        let nickname = a.get("nickname").and_then(|n| n.as_str());
        let unique_id = a.get("unique_id").and_then(|u| u.as_str());
        match (nickname, unique_id) {
            (Some(nick), Some(uid)) if !uid.is_empty() => Some(format!("{nick} (@{uid})")),
            (Some(nick), _) => Some(nick.to_string()),
            (None, Some(uid)) => Some(format!("@{uid}")),
            _ => None,
        }
    });
    let thumbnail = data.get("origin_cover").or_else(|| data.get("cover")).and_then(|s| s.as_str()).map(|s| s.to_string());
    let duration = data.get("duration").and_then(|d| d.as_u64());

    Ok(TikTokDirectInfo {
        stream_url,
        music_url,
        title,
        author,
        thumbnail,
        duration,
        resolution: "Original / Native".to_string(),
    })
}

/// Generates standard format choices for TikTok media preserving native resolution.
pub fn get_tiktok_formats(native_res: Option<String>) -> Vec<FormatInfo> {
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

/// Resolves TikTok media metadata.
pub async fn resolve_tiktok_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let normalized = normalize_tiktok_url(url).await?;
    let video_id = extract_video_id(&normalized)
        .unwrap_or_else(|| "unknown".to_string());

    if let Ok(direct_info) = resolve_tiktok_direct_stream(&normalized).await {
        return Ok(MediaInfo {
            url: normalized,
            provider: "tiktok".to_string(),
            title: direct_info.title,
            author: direct_info.author,
            thumbnail: direct_info.thumbnail,
            duration: direct_info.duration,
            formats: get_tiktok_formats(Some(direct_info.resolution)),
            description: Some("TikTok video".to_string()),
            ..Default::default()
        });
    }

    Ok(MediaInfo {
        url: normalized,
        provider: "tiktok".to_string(),
        title: format!("TikTok Video ({video_id})"),
        author: None,
        thumbnail: None,
        duration: None,
        formats: get_tiktok_formats(None),
        description: Some("TikTok video".to_string()),
        ..Default::default()
    })
}