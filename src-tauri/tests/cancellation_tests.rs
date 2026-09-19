use localflux_lib::lifecycle::LifecycleManager;
use localflux_lib::process::cancellation::CancellationRegistry;
use std::fs;
use tempfile::tempdir;

#[test]
fn test_emergency_lifecycle_termination() {
    let dir = tempdir().unwrap();
    let scratch_dir = dir.path().join("scratch");
    fs::create_dir_all(&scratch_dir).unwrap();

    // Create scratch files
    let scratch_file1 = scratch_dir.join("partial_download.mp4.part");
    let scratch_file2 = scratch_dir.join("temp_transcode.tmp");
    fs::write(&scratch_file1, b"unfinished").unwrap();
    fs::write(&scratch_file2, b"unfinished").unwrap();

    let manager = LifecycleManager::global();
    manager.set_temp_dir(scratch_dir.clone());

    // Register active tokens
    let token = CancellationRegistry::global().register("active-task-999");
    assert!(!token.is_cancelled());

    // Trigger emergency termination (simulates onTaskRemoved)
    manager.emergency_terminate_all();

    // Verify token cancelled
    assert!(token.is_cancelled());

    // Verify scratch files cleaned
    assert!(!scratch_file1.exists());
    assert!(!scratch_file2.exists());
}
