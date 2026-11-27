use crate::errors::{AppError, AppErrorCode};
use crate::media::binaries::BinaryPaths;
use crate::media::formats::{DownloadJob, DownloadRequest, JobStatus, RequestedFormat};
use crate::process::cancellation::CancellationRegistry;
use crate::process::runner::run_supervised_process;
use crate::providers::spotify::verify_spotify_download_allowed;
use crate::providers::youtube::{build_ytdlp_download_args, map_ytdlp_error, normalize_youtube_url};
use crate::storage::atomic::{atomic_move_or_copy, cleanup_incomplete_files};
use crate::storage::paths::{resolve_unique_path, sanitize_filename};
use crate::storage::persistence::StateStore;
use crate::storage::saf::{get_default_download_directory, verify_write_permission};
use chrono::Utc;
use regex::Regex;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};

fn parse_bytes_from_string(size_str: &str) -> u64 {
    let s = size_str.trim();
    let num_part: String = s.chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect();
    let unit_part: String = s.chars().skip_while(|c| c.is_ascii_digit() || *c == '.').collect();
    let val: f64 = num_part.parse().unwrap_or(0.0);
    let unit = unit_part.trim().to_lowercase();
    if unit.contains("gib") || unit.contains("gb") {
        (val * 1024.0 * 1024.0 * 1024.0) as u64
    } else if unit.contains("mib") || unit.contains("mb") {
        (val * 1024.0 * 1024.0) as u64
    } else if unit.contains("kib") || unit.contains("kb") {
        (val * 1024.0) as u64
    } else {
        val as u64
    }
}

#[tauri::command]
pub async fn start_download(
    app: AppHandle,
    request: DownloadRequest,
) -> Result<DownloadJob, AppError> {
    if request.provider == "spotify" {
        verify_spotify_download_allowed()?;
    }

    let normalized_url = if request.provider == "youtube" {
        normalize_youtube_url(&request.url)?
    } else if request.provider == "twitch" {
        crate::providers::twitch::normalize_twitch_url_sync(&request.url)?
    } else if request.provider == "twitter_x" {
        crate::providers::twitter::normalize_twitter_url_sync(&request.url)?
    } else if request.provider == "tiktok" {
        crate::providers::tiktok::normalize_tiktok_url_sync(&request.url)?
    } else {
        request.url.clone()
    };

    let target_dir = if let Some(ref dir) = request.output_dir {
        if !dir.trim().is_empty() {
            PathBuf::from(dir)
        } else {
            let saved = crate::commands::storage::SettingsStore::global().get().download_directory;
            if !saved.trim().is_empty() {
                PathBuf::from(saved)
            } else {
                get_default_download_directory()
            }
        }
    } else {
        let saved = crate::commands::storage::SettingsStore::global().get().download_directory;
        if !saved.trim().is_empty() {
            PathBuf::from(saved)
        } else {
            get_default_download_directory()
        }
    };

    verify_write_permission(&target_dir)?;
    crate::storage::saf::check_available_space(&target_dir, 50 * 1024 * 1024)?;

    let job_id = uuid::Uuid::new_v4().to_string();
    let now_str = Utc::now().to_rfc3339();

    let initial_title = if let Some(ref t) = request.title {
        if !t.trim().is_empty() {
            if let Some(ref a) = request.author {
                if !a.trim().is_empty() {
                    format!("{} - {}", a.trim(), t.trim())
                } else {
                    t.trim().to_string()
                }
            } else {
                t.trim().to_string()
            }
        } else {
            format!("Media_{}", &job_id[..8])
        }
    } else {
        format!("Media_{}", &job_id[..8])
    };

    let job = DownloadJob {
        id: job_id.clone(),
        source_url: normalized_url.clone(),
        provider: request.provider.clone(),
        title: initial_title,
        requested_format: request.format,
        quality: request.quality,
        status: JobStatus::Queued,
        progress: 0.0,
        downloaded_bytes: 0,
        total_bytes: 0,
        speed: "0 B/s".to_string(),
        eta: "--:--".to_string(),
        output_path: None,
        error: None,
        created_at: now_str,
        completed_at: None,
    };

    let store = StateStore::global();
    store.add_or_update(job.clone())?;
    let _ = app.emit("download-update", &job);

    let token = CancellationRegistry::global().register(&job_id);

    // Scratch directory for atomic processing (uses Tauri app_cache_dir when initialized)
    let scratch_dir = crate::lifecycle::LifecycleManager::global()
        .temp_dir()
        .join(&job_id);
    let _ = fs::create_dir_all(&scratch_dir);

    let job_id_clone = job_id.clone();
    let app_clone = app.clone();

    tokio::spawn(async move {
        // Controlled concurrency queue: acquire permit before heavy media processing
        let _permit = crate::process::DownloadQueue::global().acquire().await;

        // Verify job wasn't cancelled while waiting in queue
        if token.is_cancelled() {
            CancellationRegistry::global().unregister(&job_id_clone);
            cleanup_incomplete_files(&scratch_dir, &job_id_clone);
            let _ = fs::remove_dir_all(&scratch_dir);
            let store = StateStore::global();
            if let Some(mut current_job) = store.get_job(&job_id_clone) {
                current_job.status = JobStatus::Cancelled;
                current_job.error = Some("Cancelled while queued".to_string());
                let _ = store.add_or_update(current_job.clone());
                let _ = app_clone.emit("download-update", &current_job);
            }
            return;
        }

        let keep_partial = request.keep_partial.unwrap_or_else(|| {
            crate::commands::storage::SettingsStore::global()
                .get()
                .keep_partial_on_cancel
        });
        let requested_format = request.format;
        let req_title = request.title.clone();
        let req_author = request.author.clone();

        let res = execute_download_pipeline(
            &app_clone,
            &job_id_clone,
            &normalized_url,
            request,
            &scratch_dir,
            &target_dir,
            token,
        )
        .await;

        CancellationRegistry::global().unregister(&job_id_clone);

        let mut partial_salvaged_path: Option<String> = None;
        if let Err(ref err) = res {
            if err.code == AppErrorCode::Cancelled && keep_partial {
                let bins = BinaryPaths::discover();
                if let Ok(Some(salvaged)) = salvage_partial_file(
                    &bins.ffmpeg,
                    &scratch_dir,
                    &target_dir,
                    &job_id_clone,
                    &requested_format,
                    req_title.as_deref(),
                    req_author.as_deref(),
                )
                .await
                {
                    partial_salvaged_path = Some(salvaged);
                }
            }
        }

        cleanup_incomplete_files(&scratch_dir, &job_id_clone);
        let _ = fs::remove_dir_all(&scratch_dir);

        let store = StateStore::global();
        if let Some(mut current_job) = store.get_job(&job_id_clone) {
            match res {
                Ok(final_path) => {
                    current_job.status = JobStatus::Completed;
                    current_job.progress = 100.0;
                    current_job.output_path = Some(final_path);
                    current_job.completed_at = Some(Utc::now().to_rfc3339());
                    current_job.error = None;
                }
                Err(err) => {
                    if err.code == AppErrorCode::Cancelled {
                        current_job.status = JobStatus::Cancelled;
                        if let Some(salvaged_path) = partial_salvaged_path {
                            current_job.output_path = Some(salvaged_path);
                            current_job.error = Some("Cancelled by user (Partial saved)".to_string());
                        } else {
                            current_job.error = Some("Cancelled by user".to_string());
                        }
                    } else {
                        current_job.status = JobStatus::Failed;
                        current_job.error = Some(err.message);
                    }
                }
            }
            let _ = store.add_or_update(current_job.clone());
            let _ = app_clone.emit("download-update", &current_job);
        }
    });

    Ok(job)
}

async fn salvage_partial_file(
    ffmpeg_bin: &str,
    scratch_dir: &Path,
    target_dir: &Path,
    job_id: &str,
    format: &RequestedFormat,
    title: Option<&str>,
    author: Option<&str>,
) -> Result<Option<String>, AppError> {
    if !scratch_dir.exists() {
        return Ok(None);
    }

    // Find any media files in scratch_dir >= 1 MB
    let mut candidates: Vec<(PathBuf, u64)> = Vec::new();
    if let Ok(entries) = fs::read_dir(scratch_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if let Ok(meta) = entry.metadata() {
                    let len = meta.len();
                    if len >= 1_000_000 {
                        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
                        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
                        if ext == "part" || ext == "ts" || ext == "mp4" || ext == "webm" || ext == "m4a" || ext == "mp3" || name.contains(job_id) {
                            candidates.push((path, len));
                        }
                    }
                }
            }
        }
    }

    if candidates.is_empty() {
        return Ok(None);
    }

    // Sort by largest candidate file
    candidates.sort_by(|a, b| b.1.cmp(&a.1));
    let (best_candidate, _) = &candidates[0];

    let target_ext = match format {
        RequestedFormat::Mp3 => "mp3",
        RequestedFormat::Mp4 => "mp4",
    };

    let base_name = if let Some(t) = title {
        if let Some(a) = author {
            format!("{a} - {t}")
        } else {
            t.to_string()
        }
    } else {
        format!("LocalFlux_{job_id}")
    };

    let partial_filename = format!("[Partial] {}.{}", sanitize_filename(&base_name), target_ext);
    let output_in_scratch = scratch_dir.join(format!("salvaged_partial_{}.{}", job_id, target_ext));

    let best_candidate_str = best_candidate.to_string_lossy();
    let output_in_scratch_str = output_in_scratch.to_string_lossy();

    let ff_args: Vec<&str> = match format {
        RequestedFormat::Mp4 => {
            vec![
                "-y",
                "-err_detect", "ignore_err",
                "-i", best_candidate_str.as_ref(),
                "-c", "copy",
                "-movflags", "+faststart",
                output_in_scratch_str.as_ref(),
            ]
        }
        RequestedFormat::Mp3 => {
            vec![
                "-y",
                "-err_detect", "ignore_err",
                "-i", best_candidate_str.as_ref(),
                "-vn",
                "-c:a", "libmp3lame",
                "-b:a", "192k",
                output_in_scratch_str.as_ref(),
            ]
        }
    };

    let ff_res = run_supervised_process::<fn(String)>(
        ffmpeg_bin,
        &ff_args,
        Some(scratch_dir),
        None,
        None,
    )
    .await;

    let final_src = if ff_res.is_ok() && output_in_scratch.exists() && output_in_scratch.metadata().map(|m| m.len() > 0).unwrap_or(false) {
        output_in_scratch
    } else {
        best_candidate.clone()
    };

    let final_dest = resolve_unique_path(&target_dir.join(partial_filename));
    atomic_move_or_copy(&final_src, &final_dest)?;

    Ok(Some(final_dest.to_string_lossy().to_string()))
}


async fn execute_download_pipeline(
    app: &AppHandle,
    job_id: &str,
    url: &str,
    request: DownloadRequest,
    scratch_dir: &Path,
    target_dir: &Path,
    token: crate::process::cancellation::CancellationToken,
) -> Result<String, AppError> {
    let store = StateStore::global();
    let bins = BinaryPaths::discover();

    // Mark as downloading
    if let Some(mut job) = store.get_job(job_id) {
        job.status = JobStatus::Downloading;
        let _ = store.add_or_update(job.clone());
        let _ = app.emit("download-update", &job);
    }

    if request.provider == "twitch" {
        return crate::providers::twitch::execute_twitch_download(
            app,
            job_id,
            request,
            scratch_dir,
            target_dir,
            token,
        )
        .await;
    }

    let is_spotify = request.provider == "spotify";
    if is_spotify {
        let title = request.title.as_deref().unwrap_or("");
        let author = request.author.as_deref().unwrap_or("");
        let album = request.album.as_deref();
        let raw_file = scratch_dir.join(format!("raw_{}.mp3", job_id));
        let cover_file = scratch_dir.join("cover.jpg");

        // Fetch cover art concurrently while downloading audio (with Spotify oEmbed fallback if thumbnail omitted)
        let thumb_url_owned = request
            .thumbnail
            .as_deref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let spotify_url_owned = url.to_string();
        let cover_path_clone = cover_file.clone();
        let cover_handle = tokio::spawn(async move {
            let effective_thumb = match thumb_url_owned {
                Some(t) => Some(t),
                None => crate::providers::spotify::fetch_spotify_oembed(&spotify_url_owned)
                    .await
                    .and_then(|(_, t)| t),
            };
            if let Some(thumb) = effective_thumb {
                crate::providers::spotify_dl::download_cover_image(&thumb, &cover_path_clone)
                    .await
                    .is_ok()
            } else {
                false
            }
        });

        let job_id_clone = job_id.to_string();
        let app_clone = app.clone();
        let progress_cb = move |pct: f32, speed: String, eta: String, downloaded: u64, total: u64| {
            let store = StateStore::global();
            if let Some(mut job) = store.get_job(&job_id_clone) {
                job.progress = pct;
                job.speed = speed;
                job.eta = eta;
                job.downloaded_bytes = downloaded;
                job.total_bytes = total;
                if pct >= 98.0 {
                    job.status = JobStatus::Converting;
                }
                let _ = store.add_or_update(job.clone());
                let _ = app_clone.emit("download-update", &job);
            }
        };

        // 1. Try direct SpotSaver stream; fall back cleanly to yt-dlp ytsearch1 if SpotSaver is unavailable
        let spot_ok = match crate::providers::spotify_dl::resolve_spotify_mp3_download_url(title, author, url).await {
            Ok(stream_url) => crate::providers::spotify_dl::download_spotify_stream(
                &stream_url,
                &raw_file,
                token.clone(),
                progress_cb,
            )
            .await
            .is_ok(),
            Err(e) => {
                log::warn!("SpotSaver failed ({e}), falling back to yt-dlp audio search");
                false
            }
        };

        if !spot_ok {
            if token.is_cancelled() {
                return Err(AppError::new(AppErrorCode::Cancelled, "Download cancelled by user"));
            }
            let query = if !author.trim().is_empty() && !author.eq_ignore_ascii_case("spotify") {
                format!("ytsearch1:{} - {} audio", author.trim(), title.trim())
            } else {
                format!("ytsearch1:{} audio", title.trim())
            };
            let out_tpl = scratch_dir.join("fallback_spotify.%(ext)s");
            let out_tpl_str = out_tpl.to_string_lossy().to_string();
            let yt_args = vec![
                "--no-playlist",
                "--no-warnings",
                "-x",
                "--audio-format",
                "mp3",
                "--audio-quality",
                "0",
                "--ffmpeg-location",
                &bins.ffmpeg,
                "-o",
                &out_tpl_str,
                &query,
            ];
            run_supervised_process::<fn(String)>(&bins.ytdlp, &yt_args, Some(scratch_dir), Some(token.clone()), None).await?;
            let fb_mp3 = scratch_dir.join("fallback_spotify.mp3");
            if fb_mp3.exists() {
                let _ = fs::rename(&fb_mp3, &raw_file).or_else(|_| fs::copy(&fb_mp3, &raw_file).map(|_| ()));
            }
        }

        let has_cover = cover_handle.await.unwrap_or(false) && cover_file.exists();

        // 3. Tag and finalize with local FFmpeg (UTF-8 ID3v2.3 + normalized JPEG cover art)
        let prefix = if !author.trim().is_empty() && !title.trim().is_empty() {
            sanitize_filename(&format!("{} - {}", author.trim(), title.trim()))
        } else if !title.trim().is_empty() {
            sanitize_filename(title.trim())
        } else {
            format!("spotify_{}", job_id)
        };
        let final_scratch = scratch_dir.join(format!("{}.mp3", prefix));

        crate::providers::spotify_dl::tag_spotify_mp3(
            &bins.ffmpeg,
            &raw_file,
            &final_scratch,
            Some(title),
            Some(author),
            album,
            if has_cover { Some(&cover_file) } else { None },
        )
        .await?;

        let _ = fs::remove_file(&cover_file);
        let safe_name = sanitize_filename(&format!("{}.mp3", prefix));
        let final_dest = resolve_unique_path(&target_dir.join(safe_name));
        atomic_move_or_copy(&final_scratch, &final_dest)?;

        return Ok(final_dest.to_string_lossy().to_string());
    }

    let out_template = scratch_dir.join("%(title)s.%(ext)s");
    let out_template_str = out_template.to_string_lossy();

    let args: Vec<String> = build_ytdlp_download_args(
        url,
        &out_template_str,
        request.format,
        request.quality,
        &bins.ffmpeg,
    )
    .into_iter()
    .map(|s| s.to_string())
    .collect();

    let progress_regex = Regex::new(
        r"\[download\]\s+([0-9.]+)%\s+of\s+~?([0-9.]+[A-Za-z]+)\s+at\s+([0-9.]+[A-Za-z]+/s)\s+ETA\s+([0-9:]+)",
    ).unwrap();

    let job_id_for_cb = job_id.to_string();
    let app_for_cb = app.clone();

    let progress_callback = move |line: String| {
        if let Some(caps) = progress_regex.captures(&line) {
            let pct: f32 = caps.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0.0);
            let size_str = caps.get(2).map(|m| m.as_str()).unwrap_or("").to_string();
            let speed = caps.get(3).map(|m| m.as_str()).unwrap_or("").to_string();
            let eta = caps.get(4).map(|m| m.as_str()).unwrap_or("").to_string();

            let store = StateStore::global();
            if let Some(mut job) = store.get_job(&job_id_for_cb) {
                job.progress = pct;
                job.speed = speed;
                job.eta = eta;
                if job.total_bytes == 0 && !size_str.is_empty() {
                    job.total_bytes = parse_bytes_from_string(&size_str);
                }
                if job.total_bytes > 0 {
                    job.downloaded_bytes = (job.total_bytes as f64 * (pct as f64 / 100.0)) as u64;
                }
                if pct >= 99.0 && request.format == RequestedFormat::Mp3 {
                    job.status = JobStatus::Converting;
                }
                let _ = store.add_or_update(job.clone());
                let _ = app_for_cb.emit("download-update", &job);
            }
        }
    };

    let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();

    let mut fallback_file: Option<PathBuf> = None;

    let result = run_supervised_process(
        &bins.ytdlp,
        &arg_refs,
        Some(scratch_dir),
        Some(token.clone()),
        Some(progress_callback),
    )
    .await;

    if result.is_err() || token.is_cancelled() {
        if token.is_cancelled() {
            return Err(AppError::new(AppErrorCode::Cancelled, "Download cancelled by user"));
        }

        // Direct Stream Fallback for TikTok and Twitter
        if request.provider == "tiktok" {
            log::info!("yt-dlp encountered an issue for TikTok; initiating direct stream fallback via TikWM");
            if let Ok(tiktok_info) = crate::providers::tiktok::resolve_tiktok_direct_stream(url).await {
                let stream_url = if request.format == RequestedFormat::Mp3 && tiktok_info.music_url.is_some() {
                    tiktok_info.music_url.unwrap()
                } else {
                    tiktok_info.stream_url
                };

                let raw_scratch = scratch_dir.join(format!("direct_tiktok_{}.{}", job_id, if request.format == RequestedFormat::Mp3 { "mp3" } else { "mp4" }));
                let job_id_clone = job_id.to_string();
                let app_clone = app.clone();
                let dl_res = crate::providers::spotify_dl::download_spotify_stream(
                    &stream_url,
                    &raw_scratch,
                    token.clone(),
                    move |pct, spd, eta, down, tot| {
                        let store = StateStore::global();
                        if let Some(mut job) = store.get_job(&job_id_clone) {
                            job.progress = pct;
                            job.speed = spd;
                            job.eta = eta;
                            job.downloaded_bytes = down;
                            job.total_bytes = tot;
                            let _ = store.add_or_update(job.clone());
                            let _ = app_clone.emit("download-update", &job);
                        }
                    },
                ).await;

                if dl_res.is_ok() && raw_scratch.exists() && raw_scratch.metadata().map(|m| m.len() > 0).unwrap_or(false) {
                    fallback_file = Some(raw_scratch);
                }
            }
        } else if request.provider == "twitter_x" {
            log::info!("yt-dlp encountered an issue for Twitter/X; initiating direct stream fallback via Syndication/FxTwitter");
            if let Ok(twitter_info) = crate::providers::twitter::resolve_twitter_direct_stream(url).await {
                let raw_scratch = scratch_dir.join(format!("direct_twitter_{}.mp4", job_id));
                let job_id_clone = job_id.to_string();
                let app_clone = app.clone();
                let dl_res = crate::providers::spotify_dl::download_spotify_stream(
                    &twitter_info.stream_url,
                    &raw_scratch,
                    token.clone(),
                    move |pct, spd, eta, down, tot| {
                        let store = StateStore::global();
                        if let Some(mut job) = store.get_job(&job_id_clone) {
                            job.progress = pct;
                            job.speed = spd;
                            job.eta = eta;
                            job.downloaded_bytes = down;
                            job.total_bytes = tot;
                            let _ = store.add_or_update(job.clone());
                            let _ = app_clone.emit("download-update", &job);
                        }
                    },
                ).await;

                if dl_res.is_ok() && raw_scratch.exists() && raw_scratch.metadata().map(|m| m.len() > 0).unwrap_or(false) {
                    if request.format == RequestedFormat::Mp3 {
                        let converted_path = scratch_dir.join(format!("direct_twitter_{}.mp3", job_id));
                        let p_str = raw_scratch.to_string_lossy();
                        let c_str = converted_path.to_string_lossy();
                        let ff_args = vec!["-y", "-i", p_str.as_ref(), "-vn", "-c:a", "libmp3lame", "-q:a", "2", c_str.as_ref()];
                        if run_supervised_process::<fn(String)>(&bins.ffmpeg, &ff_args, Some(scratch_dir), None, None).await.is_ok() {
                            fallback_file = Some(converted_path);
                        } else {
                            fallback_file = Some(raw_scratch);
                        }
                    } else {
                        fallback_file = Some(raw_scratch);
                    }
                }
            }
        }

        if fallback_file.is_none() {
            if let Err(err) = result {
                if let Some(ref details) = err.details {
                    return Err(map_ytdlp_error(details));
                }
                return Err(err);
            }
        }
    }

    // Find produced file in scratch directory
    let mut produced_file: Option<PathBuf> = fallback_file;
    let expected_ext = match request.format {
        RequestedFormat::Mp3 => "mp3",
        RequestedFormat::Mp4 => "mp4",
    };

    if let Ok(entries) = fs::read_dir(scratch_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                    if ext.eq_ignore_ascii_case(expected_ext) {
                        produced_file = Some(path);
                        break;
                    }
                }
            }
        }
    }

    // Fallback: If target format was not directly output, inspect any candidate media container and transcode via FFmpeg
    if produced_file.is_none() {
        if let Ok(entries) = fs::read_dir(scratch_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() {
                    let ext_str = path.extension().and_then(|e| e.to_str()).unwrap_or("");
                    if !ext_str.eq_ignore_ascii_case("part") && !ext_str.eq_ignore_ascii_case("ytdl") {
                        if let Ok(meta) = path.metadata() {
                            if meta.len() > 0 {
                                let converted_path = scratch_dir.join(format!("transcoded_{}.{}", job_id, expected_ext));
                                let path_str = path.to_string_lossy();
                                let conv_str = converted_path.to_string_lossy();
                                let args = match request.format {
                                    RequestedFormat::Mp3 => vec![
                                        "-y", "-i", path_str.as_ref(),
                                        "-vn", "-c:a", "libmp3lame", "-q:a", "2",
                                        conv_str.as_ref(),
                                    ],
                                    RequestedFormat::Mp4 => vec![
                                        "-y", "-i", path_str.as_ref(),
                                        "-c:v", "libx264", "-c:a", "aac", "-movflags", "+faststart",
                                        conv_str.as_ref(),
                                    ],
                                };
                                if run_supervised_process::<fn(String)>(&bins.ffmpeg, &args, Some(scratch_dir), None, None).await.is_ok() {
                                    if converted_path.exists() && converted_path.metadata().map(|m| m.len() > 0).unwrap_or(false) {
                                        produced_file = Some(converted_path);
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let src_file = produced_file.ok_or_else(|| {
        AppError::new(
            AppErrorCode::ConversionFailed,
            "Target media file not produced by converter pipeline",
        )
    })?;

    let meta = fs::metadata(&src_file).map_err(|e| {
        AppError::new(AppErrorCode::ConversionFailed, format!("Failed to read produced file metadata: {e}"))
    })?;
    if meta.len() == 0 {
        return Err(AppError::new(
            AppErrorCode::ConversionFailed,
            "Produced media file is empty (0 bytes)",
        ));
    }

    let is_twitter = request.provider == "twitter_x";
    let twitter_target_name = if is_twitter {
        let auth = request.author.as_deref().unwrap_or("").trim();
        let clean_auth: String = auth.chars().filter(|c| c.is_alphanumeric() || *c == '_').collect();
        let status_id = crate::providers::twitter::extract_status_id(url).unwrap_or_else(|| job_id[..8].to_string());
        if !clean_auth.is_empty() {
            Some(format!("Twitter_@{clean_auth}_{status_id}.{expected_ext}"))
        } else {
            Some(format!("Twitter_{status_id}.{expected_ext}"))
        }
    } else {
        None
    };

    // Update title in job if available from file stem (non-spotify)
    if let Some(mut job) = store.get_job(job_id) {
        if !is_spotify {
            if let Some(ref t_name) = twitter_target_name {
                job.title = t_name.strip_suffix(&format!(".{expected_ext}")).unwrap_or(t_name).to_string();
            } else if let Some(stem) = src_file.file_stem().and_then(|s| s.to_str()) {
                job.title = stem.to_string();
            }
        }
        let _ = store.add_or_update(job);
    }

    let safe_name = if let Some(ref t_name) = twitter_target_name {
        sanitize_filename(t_name)
    } else {
        let file_name = src_file.file_name().and_then(|n| n.to_str()).unwrap_or("output");
        sanitize_filename(file_name)
    };

    // Guaranteed cover art & UTF-8 ID3v2.3 pass for non-Spotify MP3 downloads (YouTube/TikTok/Twitter/Direct)
    let mut final_src = src_file;
    if !is_spotify && request.format == RequestedFormat::Mp3 {
        if let Some(thumb_url) = request.thumbnail.as_deref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
            let cover_file = scratch_dir.join("cover_nonspotify.img");
            if crate::providers::spotify_dl::download_cover_image(thumb_url, &cover_file).await.is_ok() {
                let tagged_path = scratch_dir.join(format!("tagged_mp3_{}.mp3", job_id));
                if crate::providers::spotify_dl::tag_spotify_mp3(
                    &bins.ffmpeg,
                    &final_src,
                    &tagged_path,
                    request.title.as_deref(),
                    request.author.as_deref(),
                    request.album.as_deref(),
                    Some(&cover_file),
                )
                .await
                .is_ok()
                {
                    final_src = tagged_path;
                }
                let _ = fs::remove_file(&cover_file);
            }
        }
    }

    let final_dest = resolve_unique_path(&target_dir.join(safe_name));

    atomic_move_or_copy(&final_src, &final_dest)?;

    Ok(final_dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn cancel_download(app: AppHandle, job_id: String) -> Result<bool, AppError> {
    let cancelled = CancellationRegistry::global().cancel(&job_id);
    let store = StateStore::global();
    if let Some(mut job) = store.get_job(&job_id) {
        job.status = JobStatus::Cancelled;
        job.error = if job.output_path.is_some() {
            Some("Cancelled by user (Partial saved)".to_string())
        } else {
            Some("Cancelled by user".to_string())
        };
        let _ = store.add_or_update(job.clone());
        let _ = app.emit("download-update", &job);
    }
    Ok(cancelled)
}

#[tauri::command]
pub async fn cancel_all_downloads(app: AppHandle) -> Result<bool, AppError> {
    let store = StateStore::global();
    let active = store.get_active();
    for mut job in active {
        CancellationRegistry::global().cancel(&job.id);
        job.status = JobStatus::Cancelled;
        job.error = Some("Cancelled by user".to_string());
        let _ = store.add_or_update(job.clone());
        let _ = app.emit("download-update", &job);
    }
    Ok(true)
}


#[tauri::command]
pub async fn get_active_jobs() -> Result<Vec<DownloadJob>, AppError> {
    Ok(StateStore::global().get_active())
}

#[tauri::command]
pub async fn get_history() -> Result<Vec<DownloadJob>, AppError> {
    Ok(StateStore::global().get_all())
}

#[tauri::command]
pub async fn clear_history(job_id: Option<String>) -> Result<(), AppError> {
    StateStore::global().clear(job_id.as_deref())
}
