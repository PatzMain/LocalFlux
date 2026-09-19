# LocalFlux - Context

## Project Overview
LocalFlux is a 100% purely local, mobile-first Android and desktop media converter and downloader built with Tauri 2, Rust, React, TypeScript, and Vite.
- No backend server.
- No media uploaded to any server.
- No remote conversion service.
- All extraction, conversion, temporary scratch storage, and final output files happen locally on device.
- Final files saved via Android Storage Access Framework (SAF) / user-selected Downloads directory.
- Never embeds API keys, tokens, or credentials.

## Architecture & Codebase Structure
```text
src/
  types/
    index.ts            # DownloadJob, JobStatus, MediaInfo, FormatInfo, AppSettings
  features/
    converter/          # URL input, auto-detection, preview, format/quality controls
    downloads/          # Active downloads queue with progress, speed, ETA, cancel
    history/            # Download history with open/remove/clear
    settings/           # Storage directory, concurrency, diagnostics, emergency cleanup
  providers/
    types.ts            # MediaProvider interface, DownloadRequest, DownloadResult
    registry.ts         # ProviderRegistry (youtube, spotify, direct)
    youtube/            # YouTube provider adapter
    spotify/            # Spotify adapter (metadata notice, DRM protected - no catalog ripping)
    direct/             # Direct audio/video URLs
  components/
    ui/                 # Button, Badge, ProgressBar
    layout/             # Header, Navigation
  stores/
    downloadStore.ts    # Zustand store with live Tauri event subscriptions
    settingsStore.ts    # Settings store
  utils/
    formatters.ts       # Duration, bytes, date formatting
    sanitize.ts         # Filename sanitization & traversal prevention
    validation.ts       # URL validation & provider detection

src-tauri/
  src/
    commands/           # Tauri commands: resolve_media, start_download, cancel_download, etc.
    providers/          # YouTube, Spotify, and Direct providers in Rust
    media/              # Format definitions, binary resolution (yt-dlp, ffmpeg)
    process/            # Argv runner, process group supervision (Job Object/PGID), cancellation, queue semaphore
    storage/            # Path validation, collision avoidance, atomic moves, persistence
    lifecycle/          # Task killer, emergency cleanup, Android JNI hook (onTaskRemoved)
    errors.rs           # Structured errors (INVALID_URL, UNSUPPORTED_PROVIDER, etc.)
    lib.rs              # Tauri initialization, command registration, panic hook
    main.rs             # Windows/desktop entry point
  binaries/             # Architectural documentation and location for Android/desktop native binaries
  gen/android/
    app/src/main/java/com/localflux/app/
      MainActivity.kt                 # JNI emergency cleanup and lifecycle hooks
      MediaCleanupSentinelService.kt  # onTaskRemoved sentinel service for Recent Apps kill
```

## Available Commands & Verification
- `npm run dev`: Starts local Vite development server.
- `npm run build`: Compiles TypeScript and packages production Vite assets.
- `npm run test`: Executes Vitest suite + Rust Cargo test suite.
- `npm run test:unit`: Executes TypeScript unit tests.
- `npm run test:integration`: Executes TypeScript integration pipeline tests.
- `npm run test:android`: Compiles `aarch64-linux-android` debug APK (`app-arm64-debug.apk`).
- `npm run android:build`: Compiles `aarch64-linux-android` release APK (`app-arm64-release-unsigned.apk`).
- `npm run typecheck`: Validates TypeScript typing (`tsc --noEmit`).
- `npm run lint`: Validates code style and unused symbols.
