# Task Checklist - LocalFlux Implementation

- [x] 1. Project Initialization & Scaffolding <!-- id: 1 -->
  - [x] 1.1 Create `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts` <!-- id: 1.1 -->
  - [x] 1.2 Setup Tauri 2 configuration (`tauri.conf.json`, `Cargo.toml`, capabilities) <!-- id: 1.2 -->
  - [x] 1.3 Initialize Tauri Android scaffolding <!-- id: 1.3 -->
  - [x] 1.4 Stage and commit logical step <!-- id: 1.4 -->

- [x] 2. Rust Backend Core Architecture <!-- id: 2 -->
  - [x] 2.1 Structured Error Types (`errors.rs`) <!-- id: 2.1 -->
  - [x] 2.2 Native Process Manager with Process Group & Cancellation (`process/`) <!-- id: 2.2 -->
  - [x] 2.3 Storage Manager with Safe Path & Atomic Operations (`storage/`) <!-- id: 2.3 -->
  - [x] 2.4 Android Lifecycle & Recent-Apps Termination Handler (`lifecycle/`) <!-- id: 2.4 -->
  - [x] 2.5 Media Commands and Download Orchestrator (`commands/`, `media/`) <!-- id: 2.5 -->
  - [x] 2.6 Rust Unit Tests (`cargo test`) <!-- id: 2.6 -->
  - [x] 2.7 Stage and commit logical step <!-- id: 2.7 -->

- [x] 3. TypeScript Provider Engine & Download Manager <!-- id: 3 -->
  - [x] 3.1 Core Types & MediaProvider Interface (`src/providers/types.ts`) <!-- id: 3.1 -->
  - [x] 3.2 Provider Registry (`src/providers/registry.ts`) <!-- id: 3.2 -->
  - [x] 3.3 YouTube Provider Implementation (`src/providers/youtube/`) <!-- id: 3.3 -->
  - [x] 3.4 Spotify Adapter Implementation (`src/providers/spotify/`) <!-- id: 3.4 -->
  - [x] 3.5 Direct URL Provider (`src/providers/direct/`) <!-- id: 3.5 -->
  - [x] 3.6 Download Manager & Zustand Stores (`src/stores/`) <!-- id: 3.6 -->
  - [x] 3.7 Stage and commit logical step <!-- id: 3.7 -->

- [x] 4. Responsive Mobile-First Frontend UI <!-- id: 4 -->
  - [x] 4.1 UI Component Kit & Base Layout (`src/components/`) <!-- id: 4.1 -->
  - [x] 4.2 Converter Screen (URL input, preview card, format selector) <!-- id: 4.2 -->
  - [x] 4.3 Active Downloads & Queue View (progress, ETA, speed, cancel button) <!-- id: 4.3 -->
  - [x] 4.4 History Screen with playback/open/remove <!-- id: 4.4 -->
  - [x] 4.5 Settings Screen (storage directory, concurrency, logs) <!-- id: 4.5 -->
  - [x] 4.6 Stage and commit logical step <!-- id: 4.6 -->

- [x] 5. Comprehensive Testing & Verification <!-- id: 5 -->
  - [x] 5.1 Unit Tests for TS providers, sanitization, queue <!-- id: 5.1 -->
  - [x] 5.2 Integration Tests for end-to-end flow <!-- id: 5.2 -->
  - [x] 5.3 Rust process lifecycle & cancellation tests <!-- id: 5.3 -->
  - [x] 5.4 Build & Lint Verification (`npm run build`, `npm run typecheck`, `npm run test`) <!-- id: 5.4 -->
  - [x] 5.5 Android Build Verification (`npm run android:build`) <!-- id: 5.5 -->
  - [x] 5.6 Stage and commit logical step <!-- id: 5.6 -->

- [x] 6. 100% Local Release Pipeline & In-App APK Updater <!-- id: 6 -->
  - [x] 6.1 Unified Versioning Sync Protocol (`scripts/bump-version.mjs`, `CHANGELOG.md`, `npm run version:bump`) <!-- id: 6.1 -->
  - [x] 6.2 Fast Local Android Build Script (`build-apk.ps1`) with smart Rust hashing, auto-detection, signing, and `npm run build:apk` <!-- id: 6.2 -->
  - [x] 6.3 Streamed GitHub Release Publisher (`scripts/publish-release.mjs`) with `git credential fill`, sha256 checksums table, half-duplex upload, and `npm run publish:release` <!-- id: 6.3 -->
  - [x] 6.4 Android Native Layer (`AndroidManifest.xml` permissions & `FileProvider`, `MainActivity.kt` with `SafBridge` download thread, S3 header stripping, and package installer) <!-- id: 6.4 -->
  - [x] 6.5 Rust Updater Tauri Bridge (`commands/updater.rs`) for cross-platform invocation and testing <!-- id: 6.5 -->
  - [x] 6.6 Frontend React In-App Updater (`updateService.ts`, `useUpdateStore.ts`, `UpdateDialog.tsx`, Settings & App integration) <!-- id: 6.6 -->
  - [x] 6.7 Automated Unit & Integration Tests for Version Bump, Updater Service, Store, and Rust Commands <!-- id: 6.7 -->
  - [x] 6.8 Build, Test, and Local APK Release Verification <!-- id: 6.8 -->
  - [x] 6.9 Update `context.md`, `task.md`, and `implementation_plan.md` <!-- id: 6.9 -->

- [x] 7. Skeptical Review & Hardening <!-- id: 7 -->
  - [x] 7.1 Fix version desynchronization: dynamically source `CURRENT_APP_VERSION` from `package.json` <!-- id: 7.1 -->
  - [x] 7.2 Fix path spaces bug in `build-apk.ps1` for `keytool`, `zipalign`, and `apksigner` <!-- id: 7.2 -->
  - [x] 7.3 Fix Rust `.so` cache synchronization to ensure library is always present in `jniLibs` <!-- id: 7.3 -->
  - [x] 7.4 Prioritize project release keystore generation over debug keystore <!-- id: 7.4 -->
  - [x] 7.5 Implement download cancellation support in `SafBridge.kt` and `updateService.ts` <!-- id: 7.5 -->
  - [x] 7.6 Add focus and visibilitychange auto-refresh for `canInstall` in `useUpdateStore.ts` <!-- id: 7.6 -->
  - [x] 7.7 Prefer version-tagged APK over generic release APK in Rust and TypeScript <!-- id: 7.7 -->
  - [x] 7.8 Add test coverage for `uploadAssetWithTelemetry`, dashed bump flags, and version-tagged APK selection <!-- id: 7.8 -->
  - [x] 7.9 Run full build, test suite (90 tests passing), and local APK build (<35s) <!-- id: 7.9 -->

- [x] 8. Robust Browser Dev Mode & IPC Safety <!-- id: 8 -->
  - [x] 8.1 Create `src/utils/ipc.ts` with `isTauriAvailable()`, `safeInvoke()`, `safeListen()`, and full browser mock simulation <!-- id: 8.1 -->
  - [x] 8.2 Add `app.withGlobalTauri: true` to `src-tauri/tauri.conf.json` <!-- id: 8.2 -->
  - [x] 8.3 Update YouTube, Spotify, and Direct providers to use `safeInvoke` <!-- id: 8.3 -->
  - [x] 8.4 Update downloadStore, settingsStore, SettingsView, and updateService to use `safeInvoke` and `safeListen` <!-- id: 8.4 -->
  - [x] 8.5 Verify typecheck (0 errors), test suite (94 passing), and APK build (<45s) <!-- id: 8.5 -->

- [x] 9. Transparent App Icon Background <!-- id: 9 -->
  - [x] 9.1 Make `app-icon.svg` background transparent while keeping white logo as is <!-- id: 9.1 -->
  - [x] 9.2 Add `public/app-icon.svg` and link in `index.html` <!-- id: 9.2 -->
  - [x] 9.3 Regenerate desktop and platform icons via Tauri icon generator <!-- id: 9.3 -->
  - [x] 9.4 Set Android adaptive icon background to transparent `#00000000` in both `src-tauri/icons` and `src-tauri/gen/android` <!-- id: 9.4 -->
  - [x] 9.5 Synchronize transparent `mipmap-*` icons into Android resources <!-- id: 9.5 -->
  - [x] 9.6 Verify build integrity and Vitest test suite (118 passing) <!-- id: 9.6 -->

- [x] 10. Android Native Download Progress & History Synchronization Fix <!-- id: 10 -->
  - [x] 10.1 Refactor `safeListen` & add direct Android download listener in `src/utils/ipc.ts` <!-- id: 10.1 -->
  - [x] 10.2 Add `getActiveJobIds` and harden `emitEventToFrontend` in `DownloaderBridge.kt` <!-- id: 10.2 -->
  - [x] 10.3 Update `downloadStore.ts` to reconcile active jobs and guarantee clean completion/history transitions <!-- id: 10.3 -->
  - [x] 10.4 Add unit tests in `src/tests/unit/android_event_delivery.test.ts` <!-- id: 10.4 -->
  - [x] 10.5 Verify test suite, typecheck, and build <!-- id: 10.5 -->
  - [x] 10.6 Stage and commit logical step <!-- id: 10.6 -->

- [x] 11. New App Logo Design (Transparent Background, No Text) <!-- id: 11 -->
  - [x] 11.1 Design sleek vector SVG logo with transparent background <!-- id: 11.1 -->
  - [x] 11.2 Update `app-icon.svg` and `public/app-icon.svg` <!-- id: 11.2 -->
  - [x] 11.3 Generate master PNG and compile Tauri platform icons (`src-tauri/icons`) <!-- id: 11.3 -->
  - [x] 11.4 Synchronize transparent Android mipmaps and adaptive icon background <!-- id: 11.4 -->
  - [x] 11.5 Integrate new logo into in-app header UI (`Header.tsx`) <!-- id: 11.5 -->
  - [x] 11.6 Verify build, typecheck, and tests <!-- id: 11.6 -->
  - [x] 11.7 Update `context.md` and commit changes <!-- id: 11.7 -->

- [x] 12. Full Frontend Redesign (Tactile Cyber-Minimalism & Adaptive Layout) <!-- id: 12 -->
  - [x] 12.1 Create official brand vector SVG registry (`BrandIcons.tsx`) <!-- id: 12.1 -->
  - [x] 12.2 Polish UI component kit (`Button.tsx`, `Badge.tsx`, `ProgressBar.tsx`) with tactile states <!-- id: 12.2 -->
  - [x] 12.3 Redesign adaptive Header & responsive Navigation dock (`Header.tsx`, `Navigation.tsx`) <!-- id: 12.3 -->
  - [x] 12.4 Redesign Instant Hero Converter screen (`ConverterView.tsx`) <!-- id: 12.4 -->
  - [x] 12.5 Redesign Active Downloads Queue with rich telemetry cards (`DownloadsView.tsx`) <!-- id: 12.5 -->
  - [x] 12.6 Redesign Media Library History screen (`HistoryView.tsx`) <!-- id: 12.6 -->
  - [x] 12.7 Redesign grouped Settings screen (`SettingsView.tsx`) <!-- id: 12.7 -->
  - [x] 12.8 Update root layout container and responsive breakpoints in `App.tsx` <!-- id: 12.8 -->
  - [x] 12.9 Verify build, typecheck, unit test suite (121 passing), and visual responsiveness <!-- id: 12.9 -->
  - [x] 12.10 Update `context.md` and commit changes in worktree <!-- id: 12.10 -->

- [/] 13. Release v0.1.9 (Frontend Redesign Deployment) <!-- id: 13 -->
  - [x] 13.1 Merge `feat/frontend-redesign` into `main` <!-- id: 13.1 -->
  - [x] 13.2 Bump version to `v0.1.9` across project configs & `CHANGELOG.md` <!-- id: 13.2 -->
  - [x] 13.3 Build & verify signed release APK (`dist-apk/LocalFlux-v0.1.9.apk`) <!-- id: 13.3 -->
  - [ ] 13.4 Push commits to GitHub (`git push origin main`) <!-- id: 13.4 -->
  - [ ] 13.5 Publish release via `npm run release` <!-- id: 13.5 -->

- [x] 14. Fix Default Download Location & Backend Connection Status <!-- id: 14 -->
  - [x] 14.1 Android SAF permission hardening & `verifyStorageLocation` in `MainActivity.kt` & `SafBridge.kt` <!-- id: 14.1 -->
  - [x] 14.2 Rust SAF URI support & `verify_storage_location` command in `storage.rs`, `saf.rs`, `download.rs`, `lib.rs` <!-- id: 14.2 -->
  - [x] 14.3 IPC bridge & dev mock storage verification support in `ipc.ts` <!-- id: 14.3 -->
  - [x] 14.4 `settingsStore.ts` live connection state (`storageStatus`) & persistent directory sync <!-- id: 14.4 -->
  - [x] 14.5 Converter view synchronization & live connection badge in `ConverterView.tsx` <!-- id: 14.5 -->
  - [x] 14.6 Settings view synchronization & live connection badge in `SettingsView.tsx` <!-- id: 14.6 -->
  - [x] 14.7 Automated tests for directory update & verification in `download_location.test.ts` <!-- id: 14.7 -->
  - [x] 14.8 Verify build, typecheck, tests, and update documentation (`context.md`, `task.md`) <!-- id: 14.8 -->



- [x] 15. Twitch VOD & Clip Provider (Non-yt-dlp GQL & HLS Parser) <!-- id: 15 -->
  - [x] 15.1 Create Twitch Provider in TypeScript (`src/providers/twitch/`) with GQL metadata and HLS manifest parsing <!-- id: 15.1 -->
  - [x] 15.2 Register Twitch in `ProviderRegistry`, `BrandIcons.tsx`, and URL validation utilities <!-- id: 15.2 -->
  - [x] 15.3 Implement Rust backend Twitch downloader (`src-tauri/src/providers/twitch.rs`) with supervised FFmpeg remuxing <!-- id: 15.3 -->
  - [x] 15.4 Update Android bridge (`DownloaderBridge.kt`) for Twitch HLS remuxing parity <!-- id: 15.4 -->
  - [x] 15.5 Update dev backend mock/proxy (`scripts/dev-backend.ts`) <!-- id: 15.5 -->
  - [x] 15.6 Add automated unit tests (`src/providers/twitch/twitch.test.ts`) & verify `npm run build` and `npm run test` <!-- id: 15.6 -->
  - [x] 15.7 Update `context.md`, commit changes, and prepare walkthrough <!-- id: 15.7 -->

- [x] 16. Universal Twitch VOD & Clip URL Parsing <!-- id: 16 -->
  - [x] 16.1 Update Frontend TypeScript Twitch provider (`src/providers/twitch/index.ts`) with universal VOD & Clip regex patterns <!-- id: 16.1 -->
  - [x] 16.2 Update Desktop Rust backend (`src-tauri/src/providers/twitch.rs`) URL extraction and validation <!-- id: 16.2 -->
  - [x] 16.3 Update Android Kotlin bridge (`DownloaderBridge.kt`) stream URL resolution <!-- id: 16.3 -->
  - [x] 16.4 Update dev backend (`scripts/dev-backend.ts`) resolution logic <!-- id: 16.4 -->
  - [x] 16.5 Expand unit tests (`src/tests/unit/twitch.test.ts`) with mobile share URLs (`?sr=a`), channel-prefixed paths, and negative tests <!-- id: 16.5 -->
  - [x] 16.6 Verify test suite (`npm run test`) and production build (`npm run build`) <!-- id: 16.6 -->
  - [x] 16.7 Update `context.md`, commit changes, and create walkthrough artifact <!-- id: 16.7 -->

- [x] 17. Fix Android Native Twitch HLS Segment Downloading & FFmpeg Pipe Deadlock <!-- id: 17 -->
  - [x] 17.1 Implement `downloadHlsStream` in `DownloaderBridge.kt` using native `HttpURLConnection` chunk streaming <!-- id: 17.1 -->
  - [x] 17.2 Update `downloadTwitchDirect` to download segments locally to `raw.ts` before running local `runFFmpeg` <!-- id: 17.2 -->
  - [x] 17.3 Harden `runFFmpeg` to drain `proc.inputStream` asynchronously to avoid OS pipe buffer deadlocks <!-- id: 17.3 -->
  - [x] 17.4 Pass requested `quality` into `resolveTwitchStreamUrl` for resolution matching <!-- id: 17.4 -->
  - [x] 17.5 Build signed release APK and verify signatures <!-- id: 17.5 -->

- [x] 18. Partial Media Retention on Cancellation <!-- id: 18 -->
  - [x] 18.1 Add `keep_partial_on_cancel` to settings types and store (`src/types/index.ts`, `src/stores/settingsStore.ts`) <!-- id: 18.1 -->
  - [x] 18.2 Add "Save Partial Downloads on Cancel" toggle in `SettingsView.tsx` <!-- id: 18.2 -->
  - [x] 18.3 Pass `keep_partial` in `DownloadRequest` and update `downloadStore.ts` history retention <!-- id: 18.3 -->
  - [x] 18.4 Implement partial stream preservation and FFmpeg remuxing on cancel in `DownloaderBridge.kt` <!-- id: 18.4 -->
  - [x] 18.5 Implement partial stream salvage and FFmpeg remuxing on cancel in Desktop Rust `commands/download.rs` & `storage.rs` <!-- id: 18.5 -->
  - [x] 18.6 Update dev backend mock/IPC parity in `scripts/dev-backend.ts` and `src/utils/ipc.ts` <!-- id: 18.6 -->
  - [x] 18.7 Add unit tests for partial settings and store retention <!-- id: 18.7 -->
  - [x] 18.8 Verify `npm run build`, `npm run test`, and assemble signed APK (`build-apk.ps1`) <!-- id: 18.8 -->





- [x] 19. Fix & Enhance Paste Button Functionality Across Desktop & Android <!-- id: 19 -->
  - [x] 19.1 Implement native Desktop clipboard reading command in Rust (`commands/system.rs`, `commands/mod.rs`, `lib.rs`, `Cargo.toml`) <!-- id: 19.1 -->
  - [x] 19.2 Harden Android clipboard focus and rich clip reading in Kotlin (`DownloaderBridge.kt`, `ClipboardAccess.kt`) <!-- id: 19.2 -->
  - [x] 19.3 Add URL extraction and multi-platform clipboard resolution in TypeScript (`src/utils/clipboard.ts`) <!-- id: 19.3 -->
  - [x] 19.4 Integrate 1-tap paste & auto-resolve in `ConverterView.tsx` <!-- id: 19.4 -->
  - [x] 19.5 Update unit tests in `src/tests/unit/clipboard.test.ts` <!-- id: 19.5 -->
  - [x] 19.6 Run full verification (`npm run build`, `npm run test:unit`, `cargo check`) <!-- id: 19.6 -->
  - [x] 19.7 Update `context.md`, stage, and commit changes <!-- id: 19.7 -->
