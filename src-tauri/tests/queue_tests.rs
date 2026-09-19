use localflux_lib::errors::{AppError, AppErrorCode};
use localflux_lib::media::formats::{DownloadJob, JobStatus, RequestedFormat, RequestedQuality};
use localflux_lib::process::queue::DownloadQueue;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

#[tokio::test]
async fn test_download_queue_concurrency_limit() {
    let queue = Arc::new(DownloadQueue::new(1));
    assert_eq!(queue.current_limit(), 1);

    // Acquire the single permit
    let permit1 = queue.acquire().await;

    let second_job_started = Arc::new(AtomicBool::new(false));
    let second_job_started_clone = second_job_started.clone();
    let queue_clone = queue.clone();

    // Spawn second job attempt to acquire
    tokio::spawn(async move {
        let _permit2 = queue_clone.acquire().await;
        second_job_started_clone.store(true, Ordering::SeqCst);
    });

    // Wait a brief moment to confirm permit2 is blocked
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(
        !second_job_started.load(Ordering::SeqCst),
        "Second heavy job should NOT start while permit is held"
    );

    // Release first permit
    drop(permit1);

    // Wait for second job to acquire
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(
        second_job_started.load(Ordering::SeqCst),
        "Second heavy job SHOULD start after first permit is released"
    );
}

#[tokio::test]
async fn test_queue_concurrency_dynamic_tuning() {
    let queue = DownloadQueue::new(1);
    assert_eq!(queue.current_limit(), 1);

    // Tune limit to 3
    queue.update_limit(3);
    assert_eq!(queue.current_limit(), 3);

    // Should be able to acquire 3 permits concurrently
    let p1 = queue.acquire().await;
    let p2 = queue.acquire().await;
    let p3 = queue.acquire().await;

    drop((p1, p2, p3));
}

#[tokio::test]
async fn test_queue_job_state_transitions() {
    let mut job = DownloadJob {
        id: "job-queue-1".to_string(),
        source_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ".to_string(),
        provider: "youtube".to_string(),
        title: "Test Video".to_string(),
        requested_format: RequestedFormat::Mp4,
        quality: RequestedQuality::Best,
        status: JobStatus::Queued,
        progress: 0.0,
        downloaded_bytes: 0,
        total_bytes: 1000000,
        speed: "0 B/s".to_string(),
        eta: "--:--".to_string(),
        output_path: None,
        error: None,
        created_at: "2026-09-19T00:00:00Z".to_string(),
        completed_at: None,
    };

    assert_eq!(job.status, JobStatus::Queued);

    // Transition to Downloading
    job.status = JobStatus::Downloading;
    job.progress = 50.0;
    assert_eq!(job.status, JobStatus::Downloading);

    // Transition to Converting
    job.status = JobStatus::Converting;
    job.progress = 99.0;
    assert_eq!(job.status, JobStatus::Converting);

    // Transition to Completed
    job.status = JobStatus::Completed;
    job.progress = 100.0;
    job.output_path = Some("/storage/Download/Test.mp4".to_string());
    assert_eq!(job.status, JobStatus::Completed);
    assert!(job.output_path.is_some());
}

#[test]
fn test_insufficient_storage_error_mapping() {
    let err = AppError::insufficient_storage("Storage space exhausted on device");
    assert_eq!(err.code, AppErrorCode::InsufficientStorage);
    assert_eq!(err.code.to_string(), "INSUFFICIENT_STORAGE");
    assert!(err.message.contains("exhausted"));
}
