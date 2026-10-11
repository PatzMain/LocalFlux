use localflux_lib::media::formats::{DownloadJob, JobStatus, RequestedFormat, RequestedQuality};
use localflux_lib::storage::atomic::{atomic_move_or_copy, cleanup_incomplete_files};
use localflux_lib::storage::paths::{resolve_unique_path, sanitize_filename, validate_safe_path};
use localflux_lib::storage::persistence::StateStore;
use std::fs;
use std::path::Path;
use tempfile::tempdir;

#[test]
fn test_sanitize_filename_strips_illegal_characters() {
    assert_eq!(
        sanitize_filename("foo/bar\\baz:qux*test?cool<cool>end|1"),
        "foo_bar_baz_qux_test_cool_cool_end_1"
    );
    assert_eq!(sanitize_filename("???:::***///"), "download");
    assert_eq!(sanitize_filename("   ...song.mp3   "), "song.mp3");
}

#[test]
fn test_validate_safe_path_rejects_traversal() {
    let base = Path::new("/downloads");
    let safe_subpath = Path::new("sub/file.mp4");
    assert!(validate_safe_path(base, safe_subpath).is_ok());

    let traversal_path = Path::new("../../../etc/passwd");
    assert!(validate_safe_path(base, traversal_path).is_err());
    assert!(validate_safe_path(base, Path::new("/outside/file.mp4")).is_err());
    #[cfg(windows)]
    {
        assert!(validate_safe_path(base, Path::new("C:\\outside\\file.mp4")).is_err());
        assert!(validate_safe_path(base, Path::new("C:file.mp4")).is_err());
        assert!(validate_safe_path(base, Path::new("\\\\server\\share\\file.mp4")).is_err());
    }
}

#[test]
fn test_resolve_unique_path_prevents_overwrite() {
    let dir = tempdir().unwrap();
    let file1 = dir.path().join("song.mp3");
    fs::write(&file1, b"first").unwrap();

    let unique1 = resolve_unique_path(&file1);
    assert_eq!(
        unique1.file_name().unwrap().to_str().unwrap(),
        "song (1).mp3"
    );

    fs::write(&unique1, b"second").unwrap();
    let unique2 = resolve_unique_path(&file1);
    assert_eq!(
        unique2.file_name().unwrap().to_str().unwrap(),
        "song (2).mp3"
    );
}

#[test]
fn test_atomic_move_or_copy() {
    let dir = tempdir().unwrap();
    let src = dir.path().join("scratch.tmp");
    let dst = dir.path().join("final.mp4");

    fs::write(&src, b"audio_video_payload_bytes").unwrap();
    assert!(src.exists());

    atomic_move_or_copy(&src, &dst).unwrap();

    assert!(dst.exists());
    assert!(!src.exists());
    let read_back = fs::read(&dst).unwrap();
    assert_eq!(read_back, b"audio_video_payload_bytes");
}

#[test]
fn test_cleanup_incomplete_files() {
    let dir = tempdir().unwrap();
    let job_id = "job-abc-456";

    let part_file = dir.path().join(format!("{job_id}.mp4.part"));
    let ytdl_file = dir.path().join(format!("{job_id}.ytdl"));
    let other_file = dir.path().join("permanent.mp4");

    fs::write(&part_file, b"partial").unwrap();
    fs::write(&ytdl_file, b"metadata").unwrap();
    fs::write(&other_file, b"keep me").unwrap();

    cleanup_incomplete_files(dir.path(), job_id);

    assert!(!part_file.exists());
    assert!(!ytdl_file.exists());
    assert!(other_file.exists());
}

#[test]
fn test_persistence_state_recovery() {
    let dir = tempdir().unwrap();
    let state_file = dir.path().join("downloads_state.json");

    // Create a mock state with stuck active jobs
    let raw_jobs = vec![
        DownloadJob {
            id: "active-1".to_string(),
            source_url: "https://example.com/1".to_string(),
            provider: "youtube".to_string(),
            title: "Interrupted Video".to_string(),
            requested_format: RequestedFormat::Mp4,
            quality: RequestedQuality::Best,
            status: JobStatus::Downloading,
            progress: 45.0,
            downloaded_bytes: 1000,
            total_bytes: 2000,
            speed: "1 MB/s".to_string(),
            eta: "00:05".to_string(),
            output_path: None,
            error: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            completed_at: None,
        },
        DownloadJob {
            id: "finished-2".to_string(),
            source_url: "https://example.com/2".to_string(),
            provider: "youtube".to_string(),
            title: "Completed Video".to_string(),
            requested_format: RequestedFormat::Mp3,
            quality: RequestedQuality::Best,
            status: JobStatus::Completed,
            progress: 100.0,
            downloaded_bytes: 5000,
            total_bytes: 5000,
            speed: "".to_string(),
            eta: "".to_string(),
            output_path: Some("/downloads/song.mp3".to_string()),
            error: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            completed_at: Some("2026-01-01T00:01:00Z".to_string()),
        },
    ];

    fs::write(&state_file, serde_json::to_string(&raw_jobs).unwrap()).unwrap();

    // Now instantiate StateStore, which should recover interrupted active jobs as Cancelled
    let store = StateStore::new(dir.path());
    let loaded = store.get_all();

    assert_eq!(loaded.len(), 2);
    let recovered = loaded.iter().find(|j| j.id == "active-1").unwrap();
    assert_eq!(recovered.status, JobStatus::Cancelled);
    assert!(recovered.error.as_ref().unwrap().contains("restart"));

    let finished = loaded.iter().find(|j| j.id == "finished-2").unwrap();
    assert_eq!(finished.status, JobStatus::Completed);
}
