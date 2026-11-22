# Implementation Plan - LocalFlux: Android Tauri 2 Media Converter & Downloader

LocalFlux is a 100% purely local, mobile-first Android and desktop media converter and downloader built with Tauri 2, Rust, React, TypeScript, and Vite.

## User Review Required

> [!IMPORTANT]
> - Android environment: Android SDK is at `C:\Users\Patz\AppData\Local\Android\Sdk`, OpenJDK 17 at `C:\Program Files\Microsoft\jdk-17.0.20.8-hotspot`.
> - All media processing is local via Rust process manager invoking device-appropriate yt-dlp & FFmpeg binaries with process-group supervision and native Android lifecycle hooks.
> - Final files saved via Android Storage Access Framework (SAF) or local filesystem with atomic moves and duplicate resolution.

## Proposed Architecture & Directory Structure

```text
LocalFlux/
├── context.md
├── implementation_plan.md
├── task.md
├── package.json
├── tsconfig.json
├── tsconfig.node.json
├── vite.config.ts
├── vitest.config.ts
├── src/
│   ├── index.html
│   ├── main.tsx
│   ├── App.tsx
│   ├── types/
│   │   └── index.ts
│   ├── features/
│   │   ├── converter/
│   │   │   ├── components/
│   │   │   └── hooks/
│   │   ├── downloads/
│   │   │   ├── components/
│   │   │   └── hooks/
│   │   ├── history/
│   │   │   └── components/
│   │   └── settings/
│   │       └── components/
│   ├── providers/
│   │   ├── types.ts
│   │   ├── registry.ts
│   │   ├── youtube/
│   │   │   └── index.ts
│   │   ├── spotify/
│   │   │   └── index.ts
│   │   └── direct/
│   │       └── index.ts
│   ├── components/
│   │   ├── layout/
│   │   └── ui/
│   ├── stores/
│   │   ├── downloadStore.ts
│   │   └── settingsStore.ts
│   ├── utils/
│   │   ├── formatters.ts
│   │   ├── sanitize.ts
│   │   └── validation.ts
│   └── tests/
│       ├── unit/
│       └── integration/
├── src-tauri/
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── capabilities/
│   │   └── default.json
│   ├── gen/android/ (generated during tauri android init)
│   ├── src/
│   │   ├── lib.rs
│   │   ├── main.rs
│   │   ├── commands/
│   │   │   ├── mod.rs
│   │   │   ├── media.rs
│   │   │   ├── download.rs
│   │   │   ├── storage.rs
│   │   │   └── system.rs
│   │   ├── providers/
│   │   │   ├── mod.rs
│   │   │   ├── youtube.rs
│   │   │   └── spotify.rs
│   │   ├── media/
│   │   │   ├── mod.rs
│   │   │   ├── formats.rs
│   │   │   └── stream.rs
│   │   ├── process/
│   │   │   ├── mod.rs
│   │   │   ├── runner.rs
│   │   │   ├── group.rs
│   │   │   └── cancellation.rs
│   │   ├── storage/
│   │   │   ├── mod.rs
│   │   │   ├── saf.rs
│   │   │   ├── persistence.rs
│   │   │   └── paths.rs
│   │   ├── lifecycle/
│   │   │   ├── mod.rs
│   │   │   └── task_killer.rs
│   │   └── errors.rs
│   └── tests/
│       ├── process_tests.rs
│       ├── storage_tests.rs
│       └── cancellation_tests.rs
```

## Step-by-Step Implementation Strategy

1. **Project Initialization & Scaffolding**:
   - Initialize package.json with dependencies (`@tauri-apps/api`, `@tauri-apps/plugin-shell`, `@tauri-apps/plugin-fs`, `@tauri-apps/plugin-dialog`, lucide-react, zustand, tailwindcss / lightweight css, vitest).
   - Configure Vite, TypeScript, Vitest, and ESLint.
   - Initialize Tauri 2 project with `tauri.conf.json` and `Cargo.toml`.
   - Setup Android project scaffolding with Tauri 2 Android tools.

2. **Core Rust Engine**:
   - Structured error types: `INVALID_URL`, `UNSUPPORTED_PROVIDER`, `EXTRACTION_FAILED`, etc.
   - Process manager: Safe argv execution, process group supervision (Job Objects on Windows, `setpgid`/process group kill on Unix/Android), non-blocking output streaming, cancellation tokens with atomic child tree kills.
   - Storage manager: Safe path validation, sandboxed app-private scratch directory, atomic move/copy, collision avoidance (`(1)`, `(2)`), and Android SAF integration.
   - Android lifecycle integration: `onTaskRemoved` signal receiver and Rust termination cleanup hook that sweeps all active child processes and temporary files.
   - Download queue & persistence: State serialization with recovery for interrupted jobs.

3. **Provider System**:
   - TypeScript `MediaProvider` interface and extensible `ProviderRegistry`.
   - YouTube provider: local URL normalization, metadata extraction, format resolution, MP3/MP4 pipeline with local ffmpeg merge/transcode.
   - Spotify adapter: metadata inspection, clear non-catalog-ripping user notice, extensible architecture for legal metadata/tracks.
   - Direct media provider: for direct user-authorized URLs.

4. **Mobile-First Responsive UI**:
   - URL input with automatic provider detection badge.
   - Metadata preview card: thumbnail, title, duration, source provider.
   - Format selector (MP3 / MP4) and quality presets.
   - Single-concurrency heavy queue manager with live progress bars, speed, ETA, and immediate native cancellation.
   - Download history list with file status and playback/open actions.
   - Settings for default download directory, concurrency, and temp file cleanup.

5. **Automated Verification & Testing**:
   - Unit tests for TypeScript provider detection, URL normalization, filename sanitization, queue transitions.
   - Rust unit tests for process killing, cancellation tokens, path traversal guards, error mapping, state persistence.
   - Integration tests exercising mocked and local media fixtures.
   - Android APK build verification via `npm run android:build`.

6. **100% Local Release Pipeline & In-App APK Updater**:
   - Unified version synchronization protocol (`scripts/bump-version.mjs`, `CHANGELOG.md`, `npm run version:bump`).
   - Fast local Android build automation (`build-apk.ps1`) with smart SHA-256 Rust input hashing (`.cache/rust-build-stamp.sha`), flags (`-SkipFrontend`, `-SkipRust`, `-SkipSign`, `-Publish`, `-ForceRust`), zipalign & apksigner keystore signing, and outputs to `dist-apk/`.
   - Streamed GitHub release publisher (`scripts/publish-release.mjs`) using zero-config `git credential fill`, sha256 checksums markdown table, and half-duplex upload telemetry with backoff retries.
   - Native Android download & in-place installer bridge in `MainActivity.kt` (`SafBridge` with background download thread, AWS S3 authorization strip rule, `FileProvider` package installer, and install permission management).
   - Rust updater bridge (`src-tauri/src/commands/updater.rs`) providing cross-platform fallback and testing capabilities.
   - Frontend React updater in `src/features/updater/` (`updateService.ts`, `useUpdateStore.ts`, `UpdateDialog.tsx`, with `App.tsx` and `SettingsView.tsx` integration).
   - Unit tests and build-then-test verification.

7. **Skeptical Review & Hardening**:
   - Single Source of Truth Versioning: Prevented version desynchronization by dynamically sourcing `CURRENT_APP_VERSION` from `package.json` in `updateService.ts`, ensuring bump operations always reflect immediately without stale constants.
   - Spaces in Paths Fix: Wrapped variables and used native call operator `&` in `build-apk.ps1` for `keytool`, `zipalign`, and `apksigner` to resolve `Illegal option` failures on path spaces (e.g. `My Projects`).
   - Rust Cache Sync Fix: Ensured `liblocalflux_lib.so` is synchronized to `jniLibs/arm64-v8a` when present before checking whether to skip `cargo build`, preventing missing shared library errors.
   - Project Keystore Priority: Enforced project release keystore auto-generation and resolution in `.keystore/release.keystore` to guarantee consistent release signatures across pipeline runs.
   - Native Download Cancellation: Added `@JavascriptInterface fun cancelDownload()` in `SafBridge.kt` and `cancelDownloadApk` in `updateService.ts` to abort background HTTP streams and delete partial `.apk` files on cancel.
   - Automatic Permission Refresh: Added `focus` and `visibilitychange` listeners to `useUpdateStore.ts` so `canInstall` refreshes instantly when users return from system settings.
   - Version-Tagged APK Preference: Prioritized versioned APK names over generic release APKs in both Rust and TypeScript release parsers.

