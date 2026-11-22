# LocalFlux - Context

## Project Overview
LocalFlux is a 100% purely local, mobile-first Android and desktop media converter and downloader built with Tauri 2, Rust, React, TypeScript, and Vite.
- No backend server.
- No media uploaded to any server.
- No remote conversion service.
- All extraction, conversion, temporary scratch storage, and final output files happen locally on device.
- Final files saved strictly via user-chosen storage through Android Storage Access Framework (SAF) (all hardcoded presets removed), formatted as `/internal/{folder}` or `/sdcard/{folder}`, with full SD card support, persistable permissions, and active validity checks.
- Universal mobile media playback: Enforced H.264/AAC transcoding with ffmpeg `+faststart` (moov atom upfront) and container header validation for flawless playback in Android Gallery, Google Photos, and VLC.
- Never embeds API keys, tokens, or credentials.

## Frontend Design System & Adaptive UI
- **Aesthetic**: Tactile Cyber-Minimalism with deep OLED obsidian (`#030712`), subtle frosted borders (`border-white/10`), restrained electric cyan accents (`#06b6d4`), and clean monospace typography (`font-mono tabular-nums`).
- **Adaptive Layout**: Responsive grid supporting mobile phones (`<640px`) through desktops (`>1024px`). Mobile displays use an ergonomic thumb-zone bottom navigation dock (`Navigation.tsx`); desktops and tablets use inline top-bar navigation pills (`Header.tsx`).
- **Tactile Micro-interactions**: Buttons feature haptic-like active scale (`active:scale-[0.98]`), accessible touch targets ($\ge 44\times 44$px), and iOS/Android zoom-prevention input font sizing (`text-base sm:text-sm`).
- **Brand SVG Assets**: Official vector icons for YouTube, Spotify, Twitter/X, TikTok, Twitch, and direct media sources in `BrandIcons.tsx`.

## Architecture & Codebase Structure
```text
src/
  types/
    index.ts            # DownloadJob, JobStatus, MediaInfo, FormatInfo, AppSettings, StorageStatus
    scripts.d.ts        # Declarations for release pipeline scripts
  features/
    converter/          # URL input, auto-detection, preview, SpotifyTracklist, format/quality controls, user-selected Catalyst-Mobile destination card with Select/Change/Clear actions & live verification
    downloads/          # Active downloads queue with progress, speed, ETA, cancel, throttled sequential batch queue execution
    history/            # Download history with open/remove/clear
    settings/           # Storage destination (Catalyst-Mobile SAF folder card + permission validator + clear action), concurrency, diagnostics, emergency cleanup, SettingsAppUpdateCard
    updater/            # In-app updater (Catalyst-Mobile architecture): updateService (REST API + S3 strip rule), useUpdateStore (fine-grained PAT validation), UpdateDialog (sparkles header, latest badge, gradient progress)
  providers/
    types.ts            # MediaProvider interface, DownloadRequest, DownloadResult
    registry.ts         # ProviderRegistry (youtube, spotify, twitch, twitter_x, tiktok, direct)
    youtube/            # YouTube provider adapter (client-side video ID extraction, direct oEmbed title & artist resolution, deterministic HQ thumbnail)
    spotify/            # Spotify adapter (spotify: URI normalizer, SpotSaver API metadata resolver, oEmbed fallback, album/playlist tracklist mapping, MP3 audio-only enforcement)
    twitch/             # Twitch adapter (VOD & Clip GQL token resolver, Usher HLS playlist parser, zero yt-dlp dependency, multi-resolution MP4/MP3)
    twitter/            # Twitter/X adapter (x.com, twitter.com, t.co support, status ID extractor, publish.twitter.com/FxTwitter/Syndication native resolution extractor, and bulletproof fallback)
    tiktok/             # TikTok adapter (video path validator, regex ID extractor, vm/vt.tiktok.com shortlinks, TikWM API native resolution parsing, watermark-free direct MP4/MP3 fallback)
    direct/             # Direct audio/video URLs
  
## Media Extraction & Bulletproof Fallback Engine (v0.6.3 — Built on Proven v0.5.0 Core)
- **Android 10 (API 29) through Android 16 (API 36) Universal Compatibility**:
  - `minSdk = 24`, `targetSdk = 36`, `compileSdk = 36`, `isMinifyEnabled = false` (zero R8 reflection crashes on `youtubedl-android`/`FFmpeg`/JS bridges), `useLegacyPackaging = true`, and Android 15/16 16 KB ELF page alignment (`-Wl,-z,max-page-size=16384`).
  - Optional `-IncludeArmv7` flag in `build-apk.ps1` for legacy 32-bit `armeabi-v7a` Android 10 devices alongside default `arm64-v8a`.
  - Android 10–16 Scoped Storage support: SAF primary (256 KB buffered stream) + `MediaStore.Downloads` fallback on API 29+ (eliminating `EACCES`), `MediaScannerConnection.scanFile` (no `FileUriExposedException`), and `requestLegacyExternalStorage="true"` for Android 10.
  - Android 12–16 Foreground Service safety (`DownloadService.kt`): starts once per batch, updates directly via throttled `NotificationManager.notify()`, stops only when entire queue drains, requests `POST_NOTIFICATIONS` at runtime on API 33+, and implements `onTimeout(startId, fgsType)` for Android 15/16 `dataSync` safety.
  - Android 10–16 Edge-to-Edge (`MainActivity.kt`): `enableEdgeToEdge(SystemBarStyle.dark(...))` with `systemBars() | displayCutout() | ime()` insets and `WindowInsetsControllerCompat`.
- **Download Speed & Low-RAM Architecture**:
  - Independent async init for FFmpeg (~300ms) vs YoutubeDL so Spotify, TikTok, Twitter/X, Twitch, and Direct downloads start immediately without waiting for Python extraction.
  - Direct-API-first routing on Android for TikTok (TikWM), Twitter/X (FxTwitter/VxTwitter), Spotify (SpotSaver + `yt-dlp ytsearch1` fallback), Twitch (GQL + 4-worker parallel HLS segment downloader), and Direct Media (128 KB buffered HTTP) — avoiding 80–150 MB Python/yt-dlp RAM overhead whenever possible.
  - Accelerated yt-dlp flags: `--concurrent-fragments 4` (Android) / `8` (Desktop), `--http-chunk-size 10M`, `--buffer-size 64K`, `--no-mtime`, H.264/AAC MP4 preference for universal Android 10–16 Gallery playback.
  - Bounded FIFO queue dispatcher (`maxConcurrent = 2` network I/O, `heavyProcessSemaphore = 1` for native FFmpeg/yt-dlp peak RAM protection), `try/finally { conn.disconnect() }` on every HTTP socket, 20-line circular ring buffer in `runFFmpeg()`, 400ms JS event throttling, `WeakReference<WebView>`, debounced `localStorage` persistence, capped 200-item history, and paginated UI lists (`Pagination.tsx`, `loading="lazy" decoding="async"`).
  - Shared pooled `OnceLock<reqwest::Client>` in Rust backend.
- **Guaranteed MP3 Cover Artwork & Metadata Embedding**:
  - Passes `thumbnail`, `title`, `author`, and `album` across all converters on Frontend, Android, and Desktop Rust.
  - Concurrent cover art fetching with deterministic fallbacks (YouTube `i.ytimg.com`, Spotify oEmbed, TikWM cover, FxTwitter/VxTwitter poster, Twitch thumbnail).
  - Universal FFmpeg ID3v2.3 APIC front-cover embedding normalizes any input image (WebP/PNG/AVIF/JPEG) to <=600x600 baseline JPEG (`mjpeg`, `yuvj420p`, `-disposition:v:0 attached_pic`, `Cover (front)`) with graceful text-only fallback.
- **Multi-Song & Multi-Content Batch Downloading**:
  - Multi-Link Batch Mode in `ConverterView.tsx` supports pasting multiple URLs across any converter (YouTube, Spotify, TikTok, Twitter/X, Twitch, Direct) plus 1-tap native clipboard paste (`ClipboardAccess.kt` / `arboard`).
  - Queue controls: `Cancel All` in `DownloadsView.tsx`, `Retry Failed` in `HistoryView.tsx`, and batch progress counters (`(3/15)`) in Android foreground notifications.
- **Expanded Converter Coverage**:
  - YouTube: `watch?v=`, `youtu.be/`, `shorts/`, `embed/`, `live/`, `v/`, `music.youtube.com`.
  - Spotify: `open.spotify.com/(intl-xx/)?(track|album|playlist|episode)/`, `spotify:` URIs, SpotSaver + `yt-dlp ytsearch1` fallback.
  - TikTok: `/video/`, `/photo/`, `/t/`, `vm.tiktok.com`, `vt.tiktok.com`, `m.tiktok.com/v/`.
  - Twitter/X: `x.com`, `twitter.com`, `mobile.x.com`, `mobile.twitter.com`, `fxtwitter.com`, `vxtwitter.com`, `t.co` with quality-aware bitrate selection.
  - Twitch: universal VOD/Clip URLs, 4-worker parallel HLS downloader, clip quality selection.
  - Direct Media: `.mp4`, `.mp3`, `.m4a`, `.webm`, `.wav`, `.flac`, `.ogg`, `.aac`, `.opus`, `.mkv`, `.mov`.
- **Native Resolution Extraction**: Preserves exact native dimensions and aspect ratios for portrait and vertical videos.
- **Storage Directory Dialog**: Tauri v2 capability permissions (`dialog:allow-open`, `dialog:allow-save`) enabled in `default.json` with native folder picker (`tauri_plugin_dialog::DialogExt`) implemented in `select_download_directory` for desktop, alongside SAF directory picker for Android.
- **Spotify Metadata & Unicode Tagging**:
  - Waterfall prioritization parses Spotify embed HTML (`__NEXT_DATA__`, `<title>` tags `Song - song and lyrics by Artist`, `og:description`) before oEmbed.
  - Strict author filter drops `"Spotify"` provider label as artist across frontend (`parser.ts`, `index.ts`), backend Rust (`spotify.rs`), and Android (`DownloaderBridge.kt`).
  - Android MP3 tagging utilizes FFmpeg ID3v2.3 with full UTF-8 Unicode support (`-metadata title=... -metadata artist=...`), replacing legacy 128-byte Latin-1 ID3v1 writer to prevent `???` question mark corruption.
  - Filename sanitization preserves Japanese, Cyrillic, Korean, accented characters, and smart quotes across all platforms.
- **TikTok Direct Stream Fallback (TikWM)**:
  - Extended regex supports `/t/[a-zA-Z0-9_-]+` share links alongside `vm.tiktok.com`, `vt.tiktok.com`, and `/video/<id>`.
  - Automatic 1.1s rate-limit retry backoff implemented across TypeScript, Rust, and Android when TikWM returns `code: -1` rate limit error.
  - Multi-hop redirect streaming follows cross-protocol 301/302/303/307/308 redirects up to 5 hops.
- **Twitch Non-yt-dlp VOD & Clip Engine**:
  - Universal URL pattern recognition across TypeScript, Rust, Android Kotlin, and dev backend supporting canonical `/videos/<id>`, mobile app share links (`/<channel>/v/<id>?sr=a`), channel video paths (`/<channel>/video/<id>`), mobile subdomains (`m.twitch.tv`), schedule links (`?vodID=<id>`), and player embeds (`player.twitch.tv/?video=<id>`).
  - Direct GraphQL integration (`https://gql.twitch.tv/gql` with web client ID `kimne78kx3ncx6brgo4mv6wki5h1ko`).
  - VOD playback access token & Usher master playlist (`usher.ttvnw.net/vod/v2/{id}.m3u8`) parsing with full resolution ladder (1080p60 Source down to 160p, and `audio_only`).
  - Clip playback token & direct MP4 stream extraction from Amazon CloudFront CDN.
  - Supervised local FFmpeg HLS stream copy (`-c copy -movflags +faststart`) and MP3 transcoding (`-acodec libmp3lame`) with real-time progress parsing without yt-dlp.
- **Partial Media Retention on Cancellation**:
  - Automatically salvages and retains partially downloaded media (MP3/MP4) on user cancellation across all platforms if $\ge 1\text{ MB}$ of valid media was downloaded.
  - User-configurable toggle in Settings: `"Save Partial Downloads on Cancel"` (`keep_partial_on_cancel`, default `true`).
  - Container-level repair via local FFmpeg using `-err_detect ignore_err` (`-c copy -movflags +faststart` for MP4, LAME transcode for MP3) ensuring playable files up to the cancellation timestamp.
  - Finalized directly into the user's destination folder / SAF as `[Partial] <Title>.<ext>` and recorded in Download History.
- **Cross-Platform Parity**: Implemented consistently across Android Kotlin (`DownloaderBridge.kt`), Desktop Tauri Rust (`src-tauri/src/commands/download.rs`), Node dev backend (`scripts/dev-backend.ts`), and Frontend IPC (`src/utils/ipc.ts`).
  components/
    ui/                 # Button (tactile scale, cyber-minimalist variants, >=44px touch targets), Badge (glowing border accents, tabular-nums), ProgressBar, BrandIcons (official SVGs: YouTube, Spotify, Direct)
    layout/             # Header (adaptive desktop nav pills, transparent logo mark, privacy indicator), Navigation (mobile-only floating dock, thumb-zone optimized)
  stores/
    downloadStore.ts    # Zustand store with persistent localStorage queue/history sync & deep event merging
    settingsStore.ts    # Settings store for user-chosen storage without presets, /internal/{folder} and /sdcard/{folder} display formatting, native SAF synchronization, and live storage verification
  utils/
    formatters.ts       # Duration, bytes, date formatting
    ipc.ts              # Resilient IPC abstraction (Tauri native bridge, direct Android callback bus, DOM events, and browser dev simulation)
    sanitize.ts         # Filename sanitization & traversal prevention
    validation.ts       # URL validation & provider detection

src-tauri/
  tauri.conf.json       # Base Tauri desktop/dev configuration (devUrl: http://localhost:1420)
  tauri.android.conf.json # Android platform override (devUrl: null, frontendDist: ../dist)
  icons/                # Platform icons (transparent background, electric cyan/indigo flux vortex emblem: desktop PNGs, ICO, ICNS, iOS, and Android mipmaps)
  src/
    commands/           # Tauri commands: download (per-job output_dir, direct spotify_dl routing), media, storage (presets, verify_storage_location), system, updater
    providers/          # YouTube, Spotify, Twitter/X, TikTok, and Direct providers in Rust (spotify_dl: non-yt-dlp SpotSaver API stream tunneling & FFmpeg ID3 tagging)
    media/              # Format definitions, binary resolution (yt-dlp, ffmpeg)
    process/            # Argv runner, process group supervision (Job Object/PGID), cancellation, queue semaphore
    storage/            # Path validation, collision avoidance (Song (1).mp3), atomic moves, persistence, SAF URI write support
    lifecycle/          # Task killer, emergency cleanup, Android JNI hook (onTaskRemoved)
    errors.rs           # Structured errors (INVALID_URL, UNSUPPORTED_PROVIDER, etc.)
    lib.rs              # Tauri initialization, command registration, panic hook
    main.rs             # Windows/desktop entry point
  binaries/             # Architectural documentation and location for Android/desktop native binaries
  gen/android/
    app/src/main/java/com/localflux/app/
      MainActivity.kt                 # Non-blocking async engine init (Dispatchers.IO), JNI cleanup, lifecycle hooks, SafBridge and DownloaderBridge registration, modern ActivityResultContracts.OpenDocumentTree launcher, Catalyst-Mobile WindowInsets root framing (ViewCompat.setOnApplyWindowInsetsListener) and system bar controllers (solid black status & nav bars)
      DownloaderBridge.kt             # WebView JS Interface: non-yt-dlp Spotify HTTP streaming (downloadSpotifyDirect), bundled youtubedl-android for YouTube, Twitter/X (Twitter_@{author}_{statusId}.ext sanitization), TikTok (vertical res sorting & FFmpeg auto-transcode fallback), SD card SAF streaming, container header validation, foreground notifications
      DownloadService.kt              # Android Foreground Service with FOREGROUND_SERVICE_TYPE_DATA_SYNC (Android 14+ / targetSdk 36)
      SafBridge.kt                    # Catalyst-Mobile SAF bridge: pickDirectory, getPersistedDirectoryUri, clearPersistedDirectoryUri, isPermissionValid (normalized URI matching), verifyStorageLocation, clean /internal and /sdcard path format, S3 strip rule (AndroidSaf alias), and FileProvider installer
      MediaCleanupSentinelService.kt  # onTaskRemoved sentinel service for Recent Apps kill
    app/proguard-rules.pro            # Comprehensive ProGuard/R8 rules preserving youtubedl-android, FFmpeg, JNI, and WebView JavascriptInterfaces
    app/localflux-release.jks         # Integrated Gradle release keystore
    app/build.gradle.kts              # isMinifyEnabled=false (rock-solid runtime stability), dynamic versionCode/versionName, integrated signingConfigs

scripts/
  dev-backend.ts        # Vite Node.js dev middleware (real media resolution, yt-dlp execution, playable fixtures, SSE events)
  setup-binaries.mjs    # Automated local downloader/locator for yt-dlp.exe and ffmpeg.exe into src-tauri/binaries
  bump-version.mjs      # Unified version synchronizer across package.json, Cargo.toml, tauri.conf.json, CHANGELOG.md
  publish-release.mjs   # Parallel GitHub release publisher targeting strictly current version APK and release APK (Catalyst Mobile pattern)

build-apk.ps1           # Catalyst-Mobile architecture: NDK LLD linker, smart SHA-256 Rust cache stamp, parallel Gradle daemon, dist-apk pruning, apksigner verification

## Available Commands & Verification
- `npm run dev`: Starts local Vite development server with Node dev backend for real browser testing.
- `npm run setup:binaries`: Locates or downloads standalone `yt-dlp.exe` and `ffmpeg.exe` into `src-tauri/binaries/`.
- `npm run build`: Compiles TypeScript and packages production Vite assets.
- `npm run build:apk`: Builds and signs release APK into `dist-apk/` via Catalyst-Mobile pipeline.
- `npm run release`: Publishes signed release APKs in parallel to GitHub with telemetry and verified checksums table (strictly latest 2 APKs).
- `npm run version:bump <patch|minor|major>`: Atomically updates version across all project configurations and changelog.
- `npm run test`: Executes Vitest suite + Rust Cargo test suite.
- `npm run test:unit`: Executes TypeScript unit tests.
- `npm run test:integration`: Executes TypeScript integration pipeline tests.
- `npm run test:android`: Compiles and packages standalone test/debug APK via `build-apk.ps1 -SkipSign`.
- `npm run android:build`: Compiles and packages standalone release APK via `build-apk.ps1`.
- `npm run typecheck`: Validates TypeScript typing (`tsc --noEmit`).
- `npm run lint`: Validates code style and unused symbols.
