use localflux_lib::process::cancellation::{CancellationRegistry, CancellationToken};
use localflux_lib::process::runner::{run_supervised_process, sanitize_log};
use std::time::Duration;

#[tokio::test]
async fn test_cancellation_token_propagation() {
    let token = CancellationToken::new();
    assert!(!token.is_cancelled());

    let token_clone = token.clone();
    token.cancel();
    assert!(token_clone.is_cancelled());
}

#[tokio::test]
async fn test_cancellation_registry_cancel_and_unregister() {
    let registry = CancellationRegistry::new();
    let job_id = "test-job-123";

    let token = registry.register(job_id);
    assert!(!token.is_cancelled());
    assert!(!registry.is_cancelled(job_id));

    let cancelled = registry.cancel(job_id);
    assert!(cancelled);
    assert!(token.is_cancelled());
    assert!(registry.is_cancelled(job_id));

    registry.unregister(job_id);
    assert!(!registry.is_cancelled(job_id));
}

#[tokio::test]
async fn test_process_runner_terminates_on_cancellation() {
    let token = CancellationToken::new();
    let token_clone = token.clone();

    // Spawn a sleep process that should be terminated early
    let sleep_cmd = if cfg!(windows) { "powershell" } else { "sleep" };
    let sleep_args: &[&str] = if cfg!(windows) {
        &["-Command", "Start-Sleep -Seconds 10"]
    } else {
        &["10"]
    };

    // Cancel after 100ms
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(150)).await;
        token_clone.cancel();
    });

    let start = std::time::Instant::now();
    let result = run_supervised_process::<fn(String)>(
        sleep_cmd,
        sleep_args,
        None,
        Some(token),
        None,
    )
    .await;

    let elapsed = start.elapsed();

    assert!(result.is_err());
    let err = result.err().unwrap();
    assert_eq!(err.code, localflux_lib::errors::AppErrorCode::Cancelled);
    // Verified process did not sleep for 10 seconds
    assert!(elapsed < Duration::from_secs(3));
}

#[test]
fn test_log_sanitizer_redacts_tokens_and_secrets() {
    let raw_log = "Downloading from https://example.com/stream?token=SECRET_TOKEN_XYZ&key=AIzaSyD_XYZ123 for user";
    let sanitized = sanitize_log(raw_log);
    assert!(!sanitized.contains("SECRET_TOKEN_XYZ"));
    assert!(!sanitized.contains("AIzaSyD_XYZ123"));
    assert!(sanitized.contains("[REDACTED]"));
}
