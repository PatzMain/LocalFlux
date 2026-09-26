use crate::errors::{AppError, AppErrorCode};
use crate::media::binaries::BinaryPaths;
use crate::media::formats::{DownloadRequest, FormatInfo, JobStatus, MediaInfo, RequestedFormat};
use crate::process::cancellation::CancellationToken;
use crate::process::runner::run_supervised_process;
use crate::storage::atomic::atomic_move_or_copy;
use crate::storage::paths::{resolve_unique_path, sanitize_filename};
use crate::storage::persistence::StateStore;
use regex::Regex;
use std::path::Path;
use tauri::{AppHandle, Emitter};

pub const TWITCH_CLIENT_ID: &str = "kimne78kx3ncx6brgo4mv6wki5h1ko";
pub const TWITCH_GQL_ENDPOINT: &str = "https://gql.twitch.tv/gql";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TwitchMedia {
    Vod { id: String },
    Clip { slug: String },
}

fn encode_url_param(input: &str) -> String {
    url::form_urlencoded::byte_serialize(input.as_bytes()).collect()
}

/// Checks if the URL belongs to Twitch.
pub fn is_twitch_url(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return false;
    }
    let re = Regex::new(r"(?i)^https?://(?:(?:www\.|m\.|go\.)?twitch\.tv|clips\.twitch\.tv|player\.twitch\.tv)/").unwrap();
    re.is_match(trimmed)
}

/// Extracts VOD ID or Clip slug from a Twitch URL.
pub fn extract_twitch_media(url: &str) -> Option<TwitchMedia> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return None;
    }

    // 1. Universal Twitch VOD:
    // - /videos/<id>
    // - /<channel>/v/<id> (e.g. mobile app share /crelly/v/2882124660?sr=a)
    // - /<channel>/video/<id>
    // - player.twitch.tv/?video=<id> or ?video=v<id>
    // - twitch.tv/<channel>/schedule?vodID=<id>
    let vod_re = Regex::new(r"(?i)(?:twitch\.tv/(?:(?:[^/?#]+)/v(?:ideo)?|videos)/|player\.twitch\.tv/\?.*?\bvideo=v?|twitch\.tv/[^/?#]+/schedule\?.*?\bvodID=)(\d+)").unwrap();
    if let Some(caps) = vod_re.captures(trimmed) {
        if let Some(m) = caps.get(1) {
            return Some(TwitchMedia::Vod {
                id: m.as_str().to_string(),
            });
        }
    }

    // 2. Universal Twitch Clip:
    // - clips.twitch.tv/<slug>
    // - twitch.tv/<channel>/clip/<slug>
    // - twitch.tv/clip/<slug>
    // - m.twitch.tv/<channel>/clip/<slug>
    let clip_re = Regex::new(r"(?i)(?:clips\.twitch\.tv/|(?:(?:www\.|m\.|go\.)?twitch\.tv/(?:[^/?#]+/)?clip/))([a-zA-Z0-9_-]+)").unwrap();
    if let Some(caps) = clip_re.captures(trimmed) {
        if let Some(m) = caps.get(1) {
            return Some(TwitchMedia::Clip {
                slug: m.as_str().to_string(),
            });
        }
    }

    None
}

/// Synchronously normalizes a Twitch URL into canonical form.
pub fn normalize_twitch_url_sync(url: &str) -> Result<String, AppError> {
    let trimmed = url.trim();
    match extract_twitch_media(trimmed) {
        Some(TwitchMedia::Vod { id }) => Ok(format!("https://www.twitch.tv/videos/{}", id)),
        Some(TwitchMedia::Clip { slug }) => Ok(format!("https://clips.twitch.tv/{}", slug)),
        None => Err(AppError::invalid_url(format!(
            "URL does not point to a supported Twitch VOD (/videos/<id>) or Clip (/clip/<slug>): {trimmed}"
        ))),
    }
}

/// Resolves Twitch metadata for VODs or Clips via GQL without yt-dlp.
pub async fn resolve_twitch_metadata(url: &str) -> Result<MediaInfo, AppError> {
    let media = extract_twitch_media(url).ok_or_else(|| {
        AppError::invalid_url(format!("Unsupported Twitch URL structure: {url}"))
    })?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("HTTP client error: {e}")))?;

    match media {
        TwitchMedia::Vod { id } => resolve_vod_metadata(&client, &id, url).await,
        TwitchMedia::Clip { slug } => resolve_clip_metadata(&client, &slug, url).await,
    }
}

async fn resolve_vod_metadata(
    client: &reqwest::Client,
    vod_id: &str,
    _original_url: &str,
) -> Result<MediaInfo, AppError> {
    // 1. Fetch VOD info
    let info_query = serde_json::json!({
        "query": format!(
            "query {{ video(id: \"{}\") {{ title thumbnailURLs(height: 360, width: 640) lengthSeconds owner {{ displayName login }} description status }} }}",
            vod_id
        )
    });

    let res = client
        .post(TWITCH_GQL_ENDPOINT)
        .header("Client-ID", TWITCH_CLIENT_ID)
        .header("Content-Type", "application/json")
        .json(&info_query)
        .send()
        .await
        .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("Twitch GQL error: {e}")))?;

    if !res.status().is_success() {
        return Err(AppError::new(
            AppErrorCode::DownloadFailed,
            format!("Twitch GQL returned HTTP {}", res.status()),
        ));
    }

    let val: serde_json::Value = res
        .json()
        .await
        .map_err(|e| AppError::new(AppErrorCode::ExtractionFailed, format!("Failed to parse GQL JSON: {e}")))?;

    let video = val.get("data").and_then(|d| d.get("video")).ok_or_else(|| {
        AppError::new(AppErrorCode::ExtractionFailed, format!("Twitch VOD not found: {vod_id}"))
    })?;

    let title = video
        .get("title")
        .and_then(|t| t.as_str())
        .unwrap_or("Twitch VOD")
        .to_string();

    let author = video
        .get("owner")
        .and_then(|o| o.get("displayName").or_else(|| o.get("login")))
        .and_then(|s| s.as_str())
        .unwrap_or("Twitch Streamer")
        .to_string();

    let duration = video.get("lengthSeconds").and_then(|d| d.as_f64()).map(|d| d as u64);
    let thumbnail = video
        .get("thumbnailURLs")
        .and_then(|arr| arr.as_array())
        .and_then(|arr| arr.first())
        .and_then(|t| t.as_str())
        .map(|s| s.to_string());

    let description = video.get("description").and_then(|d| d.as_str()).map(|s| s.to_string());

    // 2. Fetch Playback Access Token
    let token_query = serde_json::json!({
        "operationName": "PlaybackAccessToken",
        "query": "query PlaybackAccessToken($vodID: ID!, $playerType: String!) { videoPlaybackAccessToken(id: $vodID, params: {platform: \"web\", playerBackend: \"mediaplayer\", playerType: $playerType}) { value signature } }",
        "variables": {
            "vodID": vod_id,
            "playerType": "embed"
        }
    });

    let mut formats = Vec::new();
    let token_res = client
        .post(TWITCH_GQL_ENDPOINT)
        .header("Client-ID", TWITCH_CLIENT_ID)
        .header("Content-Type", "application/json")
        .json(&token_query)
        .send()
        .await;

    if let Ok(tok_resp) = token_res {
        if let Ok(tok_val) = tok_resp.json::<serde_json::Value>().await {
            let tok_opt = tok_val
                .get("data")
                .and_then(|d| d.get("videoPlaybackAccessToken"));
            let token = tok_opt.and_then(|t| t.get("value")).and_then(|v| v.as_str());
            let sig = tok_opt.and_then(|t| t.get("signature")).and_then(|s| s.as_str());

            if let (Some(token), Some(sig)) = (token, sig) {
                let encoded_token = encode_url_param(token);
                let usher_url = format!(
                    "https://usher.ttvnw.net/vod/v2/{vod_id}.m3u8?sig={sig}&token={encoded_token}&allow_source=true&allow_audio_only=true&include_unavailable=true&platform=web&player_backend=mediaplayer&playlist_include_framerate=true&supported_codecs=av1,h265,h264"
                );

                if let Ok(usher_res) = client.get(&usher_url).send().await {
                    if let Ok(m3u8_text) = usher_res.text().await {
                        formats = parse_m3u8_formats(&m3u8_text);
                    }
                }
            }
        }
    }

    if formats.is_empty() {
        formats.push(FormatInfo {
            format_id: "best-mp4".to_string(),
            ext: "mp4".to_string(),
            resolution: Some("Source (1080p60)".to_string()),
            filesize: None,
            vcodec: None,
            acodec: None,
        });
        formats.push(FormatInfo {
            format_id: "audio_only".to_string(),
            ext: "mp3".to_string(),
            resolution: Some("Audio Only".to_string()),
            filesize: None,
            vcodec: None,
            acodec: None,
        });
    }

    Ok(MediaInfo {
        url: format!("https://www.twitch.tv/videos/{vod_id}"),
        provider: "twitch".to_string(),
        title,
        author: Some(author),
        thumbnail,
        duration,
        formats,
        description,
        is_collection: None,
        collection_type: None,
        tracks: None,
    })
}

async fn resolve_clip_metadata(
    client: &reqwest::Client,
    slug: &str,
    _original_url: &str,
) -> Result<MediaInfo, AppError> {
    // Clip details query
    let clip_query = serde_json::json!({
        "query": format!(
            "query {{ clip(slug: \"{}\") {{ title thumbnailURL durationSeconds broadcaster {{ displayName login }} }} }}",
            slug
        )
    });

    let res = client
        .post(TWITCH_GQL_ENDPOINT)
        .header("Client-ID", TWITCH_CLIENT_ID)
        .header("Content-Type", "application/json")
        .json(&clip_query)
        .send()
        .await
        .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("Twitch GQL error: {e}")))?;

    let val: serde_json::Value = res
        .json()
        .await
        .map_err(|e| AppError::new(AppErrorCode::ExtractionFailed, format!("Failed to parse Clip GQL: {e}")))?;

    let clip = val.get("data").and_then(|d| d.get("clip")).ok_or_else(|| {
        AppError::new(AppErrorCode::ExtractionFailed, format!("Twitch Clip not found: {slug}"))
    })?;

    let title = clip
        .get("title")
        .and_then(|t| t.as_str())
        .unwrap_or("Twitch Clip")
        .to_string();

    let author = clip
        .get("broadcaster")
        .and_then(|b| b.get("displayName").or_else(|| b.get("login")))
        .and_then(|s| s.as_str())
        .unwrap_or("Twitch Creator")
        .to_string();

    let duration = clip.get("durationSeconds").and_then(|d| d.as_f64()).map(|d| d as u64);
    let thumbnail = clip.get("thumbnailURL").and_then(|t| t.as_str()).map(|s| s.to_string());

    let formats = vec![
        FormatInfo {
            format_id: "best-mp4".to_string(),
            ext: "mp4".to_string(),
            resolution: Some("HD 1080p / Source".to_string()),
            filesize: None,
            vcodec: None,
            acodec: None,
        },
        FormatInfo {
            format_id: "best-mp3".to_string(),
            ext: "mp3".to_string(),
            resolution: Some("Audio Only".to_string()),
            filesize: None,
            vcodec: None,
            acodec: None,
        },
    ];

    Ok(MediaInfo {
        url: format!("https://clips.twitch.tv/{slug}"),
        provider: "twitch".to_string(),
        title,
        author: Some(author),
        thumbnail,
        duration,
        formats,
        description: Some("Twitch clip".to_string()),
        is_collection: None,
        collection_type: None,
        tracks: None,
    })
}

fn parse_m3u8_formats(m3u8_text: &str) -> Vec<FormatInfo> {
    let mut formats = Vec::new();
    let mut current_res: Option<String> = None;
    let mut current_fps: Option<String> = None;
    let mut current_variant_id: Option<String> = None;

    let res_re = Regex::new(r"RESOLUTION=(\d+x\d+)").unwrap();
    let fps_re = Regex::new(r"FRAME-RATE=([\d.]+)").unwrap();
    let variant_re = Regex::new(r#"STABLE-VARIANT-ID="([^"]+)""#).unwrap();

    for line in m3u8_text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("#EXT-X-STREAM-INF:") {
            current_res = res_re.captures(trimmed).and_then(|c| c.get(1)).map(|m| m.as_str().to_string());
            current_fps = fps_re.captures(trimmed).and_then(|c| c.get(1)).map(|m| {
                let f: f32 = m.as_str().parse().unwrap_or(0.0);
                format!("{}fps", f.round() as u32)
            });
            current_variant_id = variant_re.captures(trimmed).and_then(|c| c.get(1)).map(|m| m.as_str().to_string());
        } else if trimmed.starts_with("http") && (current_res.is_some() || current_variant_id.is_some()) {
            let is_audio = current_variant_id.as_deref().map(|v| v.contains("audio")).unwrap_or(false)
                || current_res.is_none();
            let label = if is_audio {
                "Audio Only".to_string()
            } else {
                let r = current_res.clone().unwrap_or_else(|| "Video".to_string());
                if let Some(ref fps) = current_fps {
                    format!("{r} @ {fps}")
                } else {
                    r
                }
            };

            let fid = current_variant_id.clone().unwrap_or_else(|| {
                current_res
                    .as_deref()
                    .and_then(|r| r.split('x').nth(1))
                    .map(|h| format!("{h}p"))
                    .unwrap_or_else(|| "best-mp4".to_string())
            });

            formats.push(FormatInfo {
                format_id: fid,
                ext: if is_audio { "mp3".to_string() } else { "mp4".to_string() },
                resolution: Some(label),
                filesize: None,
                vcodec: None,
                acodec: None,
            });

            current_res = None;
            current_fps = None;
            current_variant_id = None;
        }
    }

    if !formats.iter().any(|f| f.ext == "mp3" || f.format_id == "audio_only") {
        formats.push(FormatInfo {
            format_id: "audio_only".to_string(),
            ext: "mp3".to_string(),
            resolution: Some("Audio Only".to_string()),
            filesize: None,
            vcodec: None,
            acodec: None,
        });
    }

    formats
}

/// Resolves the actual playable stream URL (HLS playlist or direct MP4) for download.
pub async fn resolve_twitch_stream_url(
    url: &str,
    requested_quality: &str,
    is_audio: bool,
) -> Result<String, AppError> {
    let media = extract_twitch_media(url).ok_or_else(|| {
        AppError::invalid_url(format!("Invalid Twitch URL for download: {url}"))
    })?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("HTTP client error: {e}")))?;

    match media {
        TwitchMedia::Vod { id } => {
            // 1. Fetch playback access token
            let token_query = serde_json::json!({
                "operationName": "PlaybackAccessToken",
                "query": "query PlaybackAccessToken($vodID: ID!, $playerType: String!) { videoPlaybackAccessToken(id: $vodID, params: {platform: \"web\", playerBackend: \"mediaplayer\", playerType: $playerType}) { value signature } }",
                "variables": {
                    "vodID": id,
                    "playerType": "embed"
                }
            });

            let res = client
                .post(TWITCH_GQL_ENDPOINT)
                .header("Client-ID", TWITCH_CLIENT_ID)
                .header("Content-Type", "application/json")
                .json(&token_query)
                .send()
                .await
                .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("GQL token error: {e}")))?;

            let val: serde_json::Value = res
                .json()
                .await
                .map_err(|e| AppError::new(AppErrorCode::ExtractionFailed, format!("Token parse error: {e}")))?;

            let tok_opt = val.get("data").and_then(|d| d.get("videoPlaybackAccessToken"));
            let token = tok_opt
                .and_then(|t| t.get("value"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| AppError::new(AppErrorCode::DownloadFailed, "Failed to retrieve VOD playback token"))?;
            let sig = tok_opt
                .and_then(|t| t.get("signature"))
                .and_then(|s| s.as_str())
                .ok_or_else(|| AppError::new(AppErrorCode::DownloadFailed, "Failed to retrieve VOD playback signature"))?;

            let encoded_token = encode_url_param(token);
            let usher_url = format!(
                "https://usher.ttvnw.net/vod/v2/{id}.m3u8?sig={sig}&token={encoded_token}&allow_source=true&allow_audio_only=true&include_unavailable=true&platform=web&player_backend=mediaplayer&playlist_include_framerate=true&supported_codecs=av1,h265,h264"
            );

            let usher_res = client
                .get(&usher_url)
                .send()
                .await
                .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("Usher request failed: {e}")))?;

            if usher_res.status() == reqwest::StatusCode::FORBIDDEN {
                return Err(AppError::new(
                    AppErrorCode::DownloadFailed,
                    "This Twitch VOD is subscriber-only or restricted.",
                ));
            }

            let m3u8_text = usher_res
                .text()
                .await
                .map_err(|e| AppError::new(AppErrorCode::ExtractionFailed, format!("Usher response read error: {e}")))?;

            // Parse lines to select target variant
            let mut variant_urls: Vec<(String, String)> = Vec::new(); // (variant_id, url)
            let mut pending_variant: Option<String> = None;
            let variant_re = Regex::new(r#"STABLE-VARIANT-ID="([^"]+)""#).unwrap();

            for line in m3u8_text.lines() {
                let trimmed = line.trim();
                if trimmed.starts_with("#EXT-X-STREAM-INF:") {
                    if let Some(c) = variant_re.captures(trimmed) {
                        if let Some(m) = c.get(1) {
                            pending_variant = Some(m.as_str().to_string());
                        }
                    }
                } else if trimmed.starts_with("http") {
                    let vid = pending_variant.take().unwrap_or_else(|| "source".to_string());
                    variant_urls.push((vid, trimmed.to_string()));
                }
            }

            if variant_urls.is_empty() {
                return Err(AppError::new(
                    AppErrorCode::DownloadFailed,
                    "No playable video streams found in Twitch VOD playlist",
                ));
            }

            // If audio is requested, look for audio_only
            if is_audio {
                if let Some((_, url)) = variant_urls.iter().find(|(v, _)| v.contains("audio")) {
                    return Ok(url.clone());
                }
            }

            // Look for matching requested_quality or default to first/source
            if let Some((_, url)) = variant_urls.iter().find(|(v, _)| v.eq_ignore_ascii_case(requested_quality)) {
                return Ok(url.clone());
            }

            // Default to first variant (which is typically highest/source)
            Ok(variant_urls[0].1.clone())
        }
        TwitchMedia::Clip { slug } => {
            let clip_token_query = serde_json::json!({
                "operationName": "VideoAccessToken_Clip",
                "variables": { "slug": slug },
                "extensions": {
                    "persistedQuery": {
                        "version": 1,
                        "sha256Hash": "36b89d2507fce29e5ca551df756d27c1cfe079e2609642b4390aa4c35796eb11"
                    }
                }
            });

            let res = client
                .post(TWITCH_GQL_ENDPOINT)
                .header("Client-ID", TWITCH_CLIENT_ID)
                .header("Content-Type", "application/json")
                .json(&clip_token_query)
                .send()
                .await
                .map_err(|e| AppError::new(AppErrorCode::DownloadFailed, format!("Clip token error: {e}")))?;

            let val: serde_json::Value = res
                .json()
                .await
                .map_err(|e| AppError::new(AppErrorCode::ExtractionFailed, format!("Clip JSON parse error: {e}")))?;

            let clip = val.get("data").and_then(|d| d.get("clip")).ok_or_else(|| {
                AppError::new(AppErrorCode::ExtractionFailed, format!("Twitch Clip not found: {slug}"))
            })?;

            let tok_obj = clip.get("playbackAccessToken");
            let token = tok_obj.and_then(|t| t.get("value")).and_then(|v| v.as_str()).ok_or_else(|| {
                AppError::new(AppErrorCode::DownloadFailed, "Failed to get clip playback token")
            })?;
            let sig = tok_obj.and_then(|t| t.get("signature")).and_then(|s| s.as_str()).ok_or_else(|| {
                AppError::new(AppErrorCode::DownloadFailed, "Failed to get clip playback signature")
            })?;

            let qualities = clip
                .get("videoQualities")
                .and_then(|q| q.as_array())
                .ok_or_else(|| AppError::new(AppErrorCode::DownloadFailed, "No video qualities for clip"))?;

            let source_url = qualities
                .first()
                .and_then(|q| q.get("sourceURL"))
                .and_then(|s| s.as_str())
                .ok_or_else(|| AppError::new(AppErrorCode::DownloadFailed, "Clip source URL missing"))?;

            let encoded_tok = encode_url_param(token);
            Ok(format!("{source_url}?sig={sig}&token={encoded_tok}"))
        }
    }
}

/// Executes supervised FFmpeg downloading and remuxing directly from HLS/MP4 streams.
pub async fn execute_twitch_download(
    app: &AppHandle,
    job_id: &str,
    request: DownloadRequest,
    scratch_dir: &Path,
    target_dir: &Path,
    token: CancellationToken,
) -> Result<String, AppError> {
    let bins = BinaryPaths::discover();
    let is_mp3 = request.format == RequestedFormat::Mp3;
    let ext = if is_mp3 { "mp3" } else { "mp4" };

    // 1. Resolve direct stream URL
    let stream_url = resolve_twitch_stream_url(&request.url, "source", is_mp3).await?;

    if token.is_cancelled() {
        return Err(AppError::new(AppErrorCode::Cancelled, "Download cancelled"));
    }

    // 2. Prepare scratch output filename
    let scratch_filename = format!("{job_id}_raw.{ext}");
    let scratch_output = scratch_dir.join(&scratch_filename);
    let scratch_str = scratch_output.to_string_lossy().to_string();

    // 3. Build FFmpeg command args
    let title = request.title.clone().unwrap_or_else(|| "Twitch Broadcast".to_string());
    let author = request.author.clone().unwrap_or_else(|| "Twitch Streamer".to_string());
    let title_meta = format!("title={title}");
    let artist_meta = format!("artist={author}");

    let mut ff_args: Vec<&str> = vec!["-y", "-i", &stream_url];
    if is_mp3 {
        ff_args.extend_from_slice(&[
            "-vn",
            "-acodec",
            "libmp3lame",
            "-q:a",
            "2",
            "-metadata",
            &title_meta,
            "-metadata",
            &artist_meta,
            &scratch_str,
        ]);
    } else {
        ff_args.extend_from_slice(&[
            "-c",
            "copy",
            "-movflags",
            "+faststart",
            &scratch_str,
        ]);
    }

    let app_handle = app.clone();
    let job_id_clone = job_id.to_string();
    let speed_re = Regex::new(r"speed=\s*([\d.]+x)").unwrap();

    let progress_cb = move |line: String| {
        let store = StateStore::global();
        if let Some(mut current_job) = store.get_job(&job_id_clone) {
            let mut changed = false;

            if let Some(speed_caps) = speed_re.captures(&line) {
                if let Some(m) = speed_caps.get(1) {
                    current_job.speed = m.as_str().to_string();
                    changed = true;
                }
            }

            if line.contains("time=") {
                current_job.progress = (current_job.progress + 2.0).min(95.0);
                changed = true;
            }

            if changed {
                current_job.status = JobStatus::Downloading;
                let _ = store.add_or_update(current_job.clone());
                let _ = app_handle.emit("download-update", &current_job);
            }
        }
    };

    let run_res = run_supervised_process(
        &bins.ffmpeg,
        &ff_args,
        Some(scratch_dir),
        Some(token),
        Some(progress_cb),
    )
    .await;

    if let Err(e) = run_res {
        return Err(e);
    }

    if !scratch_output.exists() {
        return Err(AppError::new(
            AppErrorCode::DownloadFailed,
            "FFmpeg finished but output media file was not created",
        ));
    }

    // 4. Atomic move to target destination directory
    let safe_title = sanitize_filename(&title);
    let safe_author = sanitize_filename(&author);
    let final_name = if !safe_author.is_empty() {
        format!("Twitch_{safe_author}_{safe_title}.{ext}")
    } else {
        format!("Twitch_{safe_title}.{ext}")
    };

    let destination = resolve_unique_path(&target_dir.join(&final_name));
    atomic_move_or_copy(&scratch_output, &destination)?;

    Ok(destination.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_twitch_media_universal() {
        // Desktop canonical VOD
        assert_eq!(
            extract_twitch_media("https://www.twitch.tv/videos/2882888067"),
            Some(TwitchMedia::Vod {
                id: "2882888067".into()
            })
        );

        // Mobile app share link
        assert_eq!(
            extract_twitch_media("https://www.twitch.tv/crelly/v/2882124660?sr=a"),
            Some(TwitchMedia::Vod {
                id: "2882124660".into()
            })
        );

        // Channel video path
        assert_eq!(
            extract_twitch_media("https://www.twitch.tv/crelly/video/2882124660"),
            Some(TwitchMedia::Vod {
                id: "2882124660".into()
            })
        );

        // Mobile m.twitch.tv
        assert_eq!(
            extract_twitch_media("https://m.twitch.tv/crelly/v/2882124660"),
            Some(TwitchMedia::Vod {
                id: "2882124660".into()
            })
        );

        // Player embed
        assert_eq!(
            extract_twitch_media("https://player.twitch.tv/?video=2882124660"),
            Some(TwitchMedia::Vod {
                id: "2882124660".into()
            })
        );

        // Clip
        assert_eq!(
            extract_twitch_media("https://clips.twitch.tv/TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ"),
            Some(TwitchMedia::Clip {
                slug: "TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ".into()
            })
        );

        // Rejection
        assert_eq!(extract_twitch_media("https://www.twitch.tv/crelly"), None);
        assert_eq!(extract_twitch_media("https://www.youtube.com/watch?v=123"), None);
    }
}
