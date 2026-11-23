use localflux_lib::commands::media::resolve_media;
use localflux_lib::commands::updater::{
    is_newer_semver, parse_latest_release, should_strip_auth_header,
};
use localflux_lib::errors::AppErrorCode;
use localflux_lib::lifecycle::LifecycleManager;
use localflux_lib::media::formats::{DownloadJob, JobStatus, RequestedFormat, RequestedQuality};
use localflux_lib::process::cancellation::CancellationRegistry;
use localflux_lib::process::queue::DownloadQueue;
use localflux_lib::process::runner::sanitize_log;
use localflux_lib::providers::detect_provider;
use localflux_lib::storage::persistence::{StateStore, MAX_STORED_FINISHED_JOBS};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tempfile::tempdir;

fn make_job(id: &str, status: JobStatus) -> DownloadJob {
    let progress = if matches!(status, JobStatus::Completed) {
        100.0
    } else {
        0.0
    };
    DownloadJob {
        id: id.to_string(),
        source_url: format!("https://open.spotify.com/track/{id}"),
        provider: "spotify".to_string(),
        title: format!("Track {id}"),
        requested_format: RequestedFormat::Mp3,
        quality: RequestedQuality::Best,
        status,
        progress,
        downloaded_bytes: 0,
        total_bytes: 1_000_000,
        speed: "0 B/s".to_string(),
        eta: "--:--".to_string(),
        output_path: None,
        error: None,
        created_at: "2026-11-23T00:00:00Z".to_string(),
        completed_at: None,
    }
}

#[test]
fn test_all_providers_detected_and_log_sanitization_fast() {
    let urls = [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"),
        ("https://youtu.be/dQw4w9WgXcQ", "youtube"),
        ("https://open.spotify.com/intl-en/track/4cOdK2wGLETKBW3PvgPWqT", "spotify"),
        ("spotify:album:1234567890", "spotify"),
        ("https://www.twitch.tv/videos/2882888067", "twitch"),
        ("https://clips.twitch.tv/TestClipSlug123", "twitch"),
        ("https://x.com/user/status/1789123456789012345", "twitter_x"),
        ("https://www.tiktok.com/@creator/video/7301234567890123456", "tiktok"),
        ("https://cdn.example.com/media/audio.flac?token=abc", "direct"),
        ("https://example.com/invalid-page", "unknown"),
    ];

    for (url, expected) in urls {
        assert_eq!(detect_provider(url), expected, "URL failed: {url}");
    }

    // High-load throughput check (cached OnceLock<Regex>): 10,000 log lines + 5,000 URL classifications
    let start = Instant::now();
    for i in 0..10_000 {
        let line = format!(
            "GET https://usher.ttvnw.net/vod/v2/123.m3u8?sig=secret{i}&token=tok{i}&auth=abc{i}"
        );
        let cleaned = sanitize_log(&line);
        assert!(!cleaned.contains(&format!("secret{i}")));
        assert!(!cleaned.contains(&format!("tok{i}")));
        assert!(cleaned.contains("[REDACTED]"));
    }
    for _ in 0..500 {
        for (url, expected) in urls {
            assert_eq!(detect_provider(url), expected);
        }
    }
    let elapsed = start.elapsed();
    assert!(
        elapsed < Duration::from_secs(3),
        "Cached regex hot path too slow: {elapsed:?}"
    );
}

#[tokio::test]
async fn test_resolve_media_routes_twitch_and_rejects_unsupported() {
    // Unsupported URL returns UnsupportedProvider
    let err = resolve_media("https://example.com/plain-page".to_string())
        .await
        .expect_err("expected unsupported provider error");
    assert_eq!(err.code, AppErrorCode::UnsupportedProvider);

    // Invalid Twitch channel URL (no VOD/clip) must route to Twitch handler (InvalidUrl), NOT UnsupportedProvider!
    let twitch_err = resolve_media("https://www.twitch.tv/somechannel".to_string())
        .await
        .expect_err("channel homepage is not a VOD or clip");
    assert_eq!(
        twitch_err.code,
        AppErrorCode::InvalidUrl,
        "Twitch URLs must route to Twitch resolver instead of UnsupportedProvider"
    );

    // Direct media URL resolves cleanly without network
    let direct = resolve_media("https://cdn.example.com/audio/song.mp3?v=1".to_string())
        .await
        .expect("direct media should resolve offline");
    assert_eq!(direct.provider, "direct");
    assert_eq!(direct.title, "song.mp3");
}

#[tokio::test]
async fn test_low_load_queue_and_dynamic_decrease_enforcement() {
    let queue = Arc::new(DownloadQueue::new(3));
    assert_eq!(queue.current_limit(), 3);

    // Low load: acquire 3 permits
    let p1 = queue.acquire().await;
    let p2 = queue.acquire().await;
    let p3 = queue.acquire().await;
    assert_eq!(queue.active_count(), 3);

    // Dynamically lower concurrency limit from 3 down to 1!
    queue.update_limit(1);
    assert_eq!(queue.current_limit(), 1);

    let acquired_after_decrease = Arc::new(AtomicUsize::new(0));
    let flag = acquired_after_decrease.clone();
    let q_clone = queue.clone();

    let waiter = tokio::spawn(async move {
        let _p4 = q_clone.acquire().await;
        flag.store(1, Ordering::SeqCst);
    });

    // Drop p1 and p2 -> active is still 1 (== limit 1), so waiter MUST stay blocked
    drop(p1);
    drop(p2);
    tokio::time::sleep(Duration::from_millis(60)).await;
    assert_eq!(queue.active_count(), 1);
    assert_eq!(
        acquired_after_decrease.load(Ordering::SeqCst),
        0,
        "New permit must NOT be granted while active_count (1) >= lowered limit (1)"
    );

    // Drop p3 -> active becomes 0 (< limit 1), so waiter MUST unblock immediately
    drop(p3);
    tokio::time::timeout(Duration::from_secs(2), waiter)
        .await
        .expect("waiter timed out after permit release")
        .unwrap();
    assert_eq!(acquired_after_decrease.load(Ordering::SeqCst), 1);
    assert_eq!(queue.active_count(), 0);
}

#[tokio::test]
async fn test_high_load_queue_150_concurrent_tasks_with_dynamic_tuning() {
    let queue = Arc::new(DownloadQueue::new(3));
    let running = Arc::new(AtomicUsize::new(0));
    let peak = Arc::new(AtomicUsize::new(0));
    let completed = Arc::new(AtomicUsize::new(0));

    let total_tasks = 150usize;
    let mut handles = Vec::with_capacity(total_tasks);

    for i in 0..total_tasks {
        let q = queue.clone();
        let r = running.clone();
        let pk = peak.clone();
        let done = completed.clone();

        handles.push(tokio::spawn(async move {
            // Exercise dynamic limit changes mid-flight under heavy contention
            if i == 40 {
                q.update_limit(1);
            } else if i == 80 {
                q.update_limit(2);
            } else if i == 110 {
                q.update_limit(3);
            }

            let _permit = q.acquire().await;
            let now = r.fetch_add(1, Ordering::SeqCst) + 1;
            pk.fetch_max(now, Ordering::SeqCst);

            tokio::time::sleep(Duration::from_millis(2)).await;

            r.fetch_sub(1, Ordering::SeqCst);
            done.fetch_add(1, Ordering::SeqCst);
        }));
    }

    let all = async {
        for h in handles {
            h.await.unwrap();
        }
    };

    tokio::time::timeout(Duration::from_secs(15), all)
        .await
        .expect("High-load queue stress test deadlocked or timed out");

    assert_eq!(completed.load(Ordering::SeqCst), total_tasks);
    assert_eq!(running.load(Ordering::SeqCst), 0);
    assert_eq!(queue.active_count(), 0);
    assert!(
        peak.load(Ordering::SeqCst) <= 3,
        "Peak concurrency {} exceeded max limit 3",
        peak.load(Ordering::SeqCst)
    );
}

#[test]
fn test_high_load_state_store_500_jobs_cap_and_recovery() {
    let dir = tempdir().unwrap();
    let store = StateStore::new(dir.path());

    // Insert 480 completed jobs and 20 active jobs
    for i in 0..480 {
        store
            .add_or_update(make_job(&format!("done-{i}"), JobStatus::Completed))
            .unwrap();
    }
    for i in 0..20 {
        store
            .add_or_update(make_job(&format!("active-{i}"), JobStatus::Downloading))
            .unwrap();
    }

    let all = store.get_all();
    let active = store.get_active();
    let finished_count = all.len() - active.len();

    assert_eq!(active.len(), 20, "All active jobs must be preserved");
    assert_eq!(
        finished_count, MAX_STORED_FINISHED_JOBS,
        "Finished jobs must be capped at MAX_STORED_FINISHED_JOBS"
    );

    // Reload from disk and verify startup crash recovery converts 20 active jobs to Cancelled
    let reloaded = StateStore::new(dir.path());
    assert_eq!(reloaded.get_active().len(), 0);
    assert_eq!(reloaded.get_all().len(), 20 + MAX_STORED_FINISHED_JOBS);

    // Clear all finished history
    reloaded.clear(None).unwrap();
    assert_eq!(reloaded.get_all().len(), 0);
}

#[test]
fn test_high_load_cancellation_registry_and_lifecycle_cleanup() {
    let registry = CancellationRegistry::new();
    let mut tokens = Vec::with_capacity(200);
    for i in 0..200 {
        let id = format!("stress-job-{i}");
        tokens.push((id.clone(), registry.register(&id)));
    }

    // Cancel first 100 individually
    for (id, _) in &tokens[..100] {
        assert!(registry.cancel(id));
        assert!(registry.is_cancelled(id));
    }
    for (id, _) in &tokens[100..] {
        assert!(!registry.is_cancelled(id));
    }

    // Bulk cancel remaining 100
    registry.cancel_all();
    for (id, tok) in &tokens {
        assert!(tok.is_cancelled());
        assert!(registry.is_cancelled(id));
        registry.unregister(id);
    }

    // Verify LifecycleManager purges 50 scratch directories on emergency cleanup
    let scratch_root = tempdir().unwrap();
    for i in 0..50 {
        let sub = scratch_root.path().join(format!("job_scratch_{i}"));
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("part.tmp"), vec![0u8; 1024]).unwrap();
    }

    let mgr = LifecycleManager::new();
    mgr.set_temp_dir(scratch_root.path().to_path_buf());
    assert_eq!(mgr.temp_dir(), scratch_root.path().to_path_buf());
    mgr.emergency_terminate_all();

    let remaining: Vec<_> = std::fs::read_dir(scratch_root.path())
        .unwrap()
        .flatten()
        .collect();
    assert!(
        remaining.is_empty(),
        "Emergency cleanup should remove all scratch subdirectories"
    );

    // Verify updater helpers
    assert!(is_newer_semver("v0.7.0", "0.6.3"));
    assert!(should_strip_auth_header(
        "https://objects.githubusercontent.com/github-production-release-asset-123"
    ));
    let releases_json = r#"[{"tag_name":"v0.7.0","body":"Fixes","draft":false,"prerelease":false,"assets":[{"name":"LocalFlux-v0.7.0.apk","size":65000000,"browser_download_url":"https://example.com/a.apk","url":"https://api.github.com/a"}]}]"#;
    let parsed = parse_latest_release(releases_json, "0.6.3", None)
        .unwrap()
        .unwrap();
    assert_eq!(parsed.version, "0.7.0");
}
