pub mod commands;
pub mod errors;
pub mod lifecycle;
pub mod media;
pub mod process;
pub mod providers;
pub mod storage;

use commands::*;
use lifecycle::LifecycleManager;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = env_logger::try_init();

    // Default fallback scratch directory before Tauri setup resolves app-private paths
    let temp_scratch = std::env::temp_dir().join("localflux_scratch");
    LifecycleManager::global().set_temp_dir(temp_scratch);

    // Global panic hook to ensure all native child processes are terminated
    let default_panic = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log::error!("PANIC DETECTED: Triggering emergency process termination!");
        LifecycleManager::global().emergency_terminate_all();
        default_panic(info);
    }));

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            resolve_media,
            start_download,
            cancel_download,
            cancel_all_downloads,
            get_active_jobs,
            get_history,
            clear_history,
            get_settings,
            save_settings,
            select_download_directory,
            get_directory_presets,
            verify_storage_location,
            emergency_cleanup,
            read_clipboard,
            get_system_info,
            get_app_version,
            parse_update_info,
            check_strip_s3_auth,
            install_update,
        ])
        .setup(|app| {
            // Use writable app-private data & cache directories (essential on Android where /data/local/tmp is read-only)
            if let Ok(data_dir) = app.path().app_data_dir() {
                let _ = std::fs::create_dir_all(&data_dir);
                storage::persistence::StateStore::init_global(&data_dir);
                commands::storage::SettingsStore::init_global(&data_dir);
            }
            if let Ok(cache_dir) = app.path().app_cache_dir() {
                let scratch = cache_dir.join("localflux_scratch");
                let _ = std::fs::create_dir_all(&scratch);
                LifecycleManager::global().set_temp_dir(scratch);
            }
            let saved_limit = commands::storage::SettingsStore::global()
                .get()
                .max_concurrent_downloads;
            process::DownloadQueue::global().update_limit(saved_limit);
            log::info!("LocalFlux application initialized.");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
