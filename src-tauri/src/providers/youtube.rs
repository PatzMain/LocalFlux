use crate::errors::{AppError, AppErrorCode};
use crate::media::formats::{FormatInfo, MediaInfo, RequestedFormat, RequestedQuality};
use regex::Regex;
use serde_json::Value;

use std::sync::OnceLock;

pub fn is_youtube_url(url: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(
            r"^(https?://)?(www\.|m\.|music\.)?(youtube\.com/(watch\?.*v=|shorts/|embed/|live/|v/)|youtu\.be/)[a-zA-Z0-9_-]+",
        )
        .unwrap()
    });
    re.is_match(url.trim())
}

pub fn normalize_youtube_url(url: &str) -> Result<String, AppError> {
    let trimmed = url.trim();
    if !is_youtube_url(trimmed) {
        return Err(AppError::invalid_url(format!(
            "Invalid YouTube URL: {trimmed}"
        )));
    }

    static RE_WATCH: OnceLock<Regex> = OnceLock::new();
    static RE_SHORT: OnceLock<Regex> = OnceLock::new();
    static RE_PATH: OnceLock<Regex> = OnceLock::new();
    let re_watch = RE_WATCH.get_or_init(|| Regex::new(r"[?&]v=([a-zA-Z0-9_-]{11})").unwrap());
    let re_short = RE_SHORT.get_or_init(|| Regex::new(r"youtu\.be/([a-zA-Z0-9_-]{11})").unwrap());
    let re_path = RE_PATH.get_or_init(|| Regex::new(r"(?:shorts|embed|live|v)/([a-zA-Z0-9_-]{11})").unwrap());

    let id = if let Some(caps) = re_watch.captures(trimmed) {
        caps.get(1).map(|m| m.as_str())
    } else if let Some(caps) = re_short.captures(trimmed) {
        caps.get(1).map(|m| m.as_str())
    } else if let Some(caps) = re_path.captures(trimmed) {
        caps.get(1).map(|m| m.as_str())
    } else {
        None
    };

    if let Some(vid) = id {
        Ok(format!("https://www.youtube.com/watch?v={vid}"))
    } else {
        // Return cleaned url without query tracking params
        if let Ok(mut parsed) = url::Url::parse(trimmed) {
            parsed.set_query(None);
            Ok(parsed.to_string())
        } else {
            Ok(trimmed.to_string())
        }
    }
}

pub fn parse_youtube_json(json_str: &str, original_url: &str) -> Result<MediaInfo, AppError> {
    let val: Value = if let Ok(v) = serde_json::from_str(json_str) {
        v
    } else {
        // Fallback: search lines for first valid JSON object
        let mut found = None;
        for line in json_str.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with('{') && trimmed.ends_with('}') {
                if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
                    found = Some(v);
                    break;
                }
            }
        }
        found.ok_or_else(|| {
            AppError::extraction_failed(
                "Failed to parse yt-dlp metadata JSON",
                format!("No valid JSON found in output: {json_str}"),
            )
        })?
    };

    let title = val["title"]
        .as_str()
        .unwrap_or("Unknown YouTube Title")
        .to_string();
    let thumbnail = val["thumbnail"].as_str().map(|s| s.to_string());
    let duration = val["duration"].as_u64();
    let description = val["description"].as_str().map(|s| s.to_string());

    let mut formats = Vec::new();
    if let Some(fmts) = val["formats"].as_array() {
        for f in fmts {
            let format_id = f["format_id"].as_str().unwrap_or("").to_string();
            let ext = f["ext"].as_str().unwrap_or("").to_string();
            let resolution = f["resolution"].as_str().map(|s| s.to_string());
            let vcodec = f["vcodec"].as_str().map(|s| s.to_string());
            let acodec = f["acodec"].as_str().map(|s| s.to_string());
            let filesize = f["filesize"]
                .as_u64()
                .or_else(|| f["filesize_approx"].as_u64());

            if !format_id.is_empty() {
                formats.push(FormatInfo {
                    format_id,
                    ext,
                    resolution,
                    vcodec,
                    acodec,
                    filesize,
                });
            }
        }
    }

    Ok(MediaInfo {
        url: original_url.to_string(),
        provider: "youtube".to_string(),
        title,
        thumbnail,
        duration,
        formats,
        description,
        ..Default::default()
    })
}

pub fn build_ytdlp_extract_args<'a>(url: &'a str) -> Vec<&'a str> {
    vec![
        "--dump-json",
        "--no-playlist",
        "--no-warnings",
        "--ignore-errors",
        "--skip-download",
        url,
    ]
}

pub fn build_ytdlp_download_args<'a>(
    url: &'a str,
    output_template: &'a str,
    format: RequestedFormat,
    quality: RequestedQuality,
    ffmpeg_location: &'a str,
) -> Vec<&'a str> {
    let mut args = vec![
        "--no-playlist",
        "--no-warnings",
        "--newline",
        "--no-mtime",
        "--concurrent-fragments",
        "8",
        "--http-chunk-size",
        "10M",
        "--buffer-size",
        "64K",
        "--retries",
        "3",
        "--fragment-retries",
        "3",
        "-o",
        output_template,
        "--ffmpeg-location",
        ffmpeg_location,
    ];

    match format {
        RequestedFormat::Mp3 => {
            args.push("-x");
            args.push("--audio-format");
            args.push("mp3");
            args.push("--embed-thumbnail");
            args.push("--embed-metadata");
            args.push("--convert-thumbnails");
            args.push("jpg");
            args.push("--no-abort-on-error");
            match quality {
                RequestedQuality::Best | RequestedQuality::High => {
                    args.push("--audio-quality");
                    args.push("0"); // Best VBR
                }
                RequestedQuality::Medium => {
                    args.push("--audio-quality");
                    args.push("4"); // ~160-192k
                }
                RequestedQuality::Low => {
                    args.push("--audio-quality");
                    args.push("8"); // ~128k
                }
            }
        }
        RequestedFormat::Mp4 => {
            args.push("--merge-output-format");
            args.push("mp4");
            args.push("--postprocessor-args");
            args.push("ffmpeg:-movflags +faststart");
            let is_social = url.contains("tiktok.com")
                || url.contains("twitter.com")
                || url.contains("x.com")
                || url.contains("t.co");

            if is_social {
                args.push("-S");
                args.push("vcodec:h264,ext:mp4:m4a");
                args.push("-f");
                args.push("bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best");
            } else {
                match quality {
                    RequestedQuality::Best => {
                        args.push("-S");
                        args.push("vcodec:h264,ext:mp4:m4a");
                        args.push("-f");
                        args.push("bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best");
                    }
                    RequestedQuality::High => {
                        args.push("-S");
                        args.push("res:1080,vcodec:h264,ext:mp4:m4a");
                        args.push("-f");
                        args.push("bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best");
                    }
                    RequestedQuality::Medium => {
                        args.push("-S");
                        args.push("res:720,vcodec:h264,ext:mp4:m4a");
                        args.push("-f");
                        args.push("bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best");
                    }
                    RequestedQuality::Low => {
                        args.push("-S");
                        args.push("res:480,vcodec:h264,ext:mp4:m4a");
                        args.push("-f");
                        args.push("bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best");
                    }
                }
            }
        }
    }

    args.push(url);
    args
}

pub fn map_ytdlp_error(stderr: &str) -> AppError {
    let lower = stderr.to_lowercase();
    if lower.contains("no space left on device")
        || lower.contains("disk full")
        || lower.contains("not enough space")
        || lower.contains("insufficient storage")
    {
        AppError::new(
            AppErrorCode::InsufficientStorage,
            "Insufficient storage space on device for media download.",
        )
    } else if lower.contains("private video") || lower.contains("this video is private") {
        AppError::new(
            AppErrorCode::PermissionDenied,
            "This YouTube video is private.",
        )
    } else if lower.contains("sign in to confirm your age") || lower.contains("login required") {
        AppError::new(
            AppErrorCode::PermissionDenied,
            "This video requires authentication or age verification.",
        )
    } else if lower.contains("geo-restricted")
        || lower.contains("not available in your country")
        || lower.contains("blocked in your country")
    {
        AppError::new(
            AppErrorCode::PermissionDenied,
            "This video is geo-restricted in your region.",
        )
    } else if lower.contains("video unavailable") || lower.contains("does not exist") {
        AppError::new(
            AppErrorCode::ExtractionFailed,
            "The requested video was not found or is unavailable.",
        )
    } else if lower.contains("requested format is not available") {
        AppError::new(
            AppErrorCode::FormatUnavailable,
            "The requested video or audio format is not available.",
        )
    } else if lower.contains("network is unreachable")
        || lower.contains("timed out")
        || lower.contains("connection reset")
    {
        AppError::new(
            AppErrorCode::DownloadFailed,
            "Network connection failed during media download.",
        )
    } else {
        AppError::with_details(
            AppErrorCode::DownloadFailed,
            "Media processing failed.",
            stderr,
        )
    }
}
