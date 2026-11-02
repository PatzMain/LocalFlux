pub mod commands;
pub mod errors;
pub mod lifecycle;
pub mod media;
pub mod process;
pub mod providers;
pub mod storage;
pub mod security;

use commands::*;
use lifecycle::LifecycleManager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = env_logger::Builder::new().filter_level(log::LevelFilter::Warn).try_init();

    // Set scratch directory for process manager and cleanup hooks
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
        .plugin(tauri::plugin::Builder::<_, ()>::new("local-navigation")
            .on_navigation(|_, url| security::is_local_navigation(url, cfg!(debug_assertions)))
            .build())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            resolve_media,
            start_download,
            cancel_download,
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
        .setup(|_app| {
            log::info!("LocalFlux application initialized.");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
