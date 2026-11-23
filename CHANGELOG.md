# Changelog

All notable changes to the LocalFlux project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.6.4] - 2026-11-23

### Fixed
- **Android Startup Crash Eliminated (`ClassNotFoundException: app.tauri.shell.ShellPlugin`)**:
  - Auto-synced all Tauri Android plugins (`:tauri-android`, `:tauri-plugin-dialog`, `:tauri-plugin-fs`, `:tauri-plugin-shell`) in `build-apk.ps1` directly from `Cargo.lock` with pre-build verification against `src-tauri/src/lib.rs`, added ProGuard keep rules for `com.plugin.fs.**`, guarded `enableEdgeToEdge` in `MainActivity.kt`, and deferred Android 13+ `POST_NOTIFICATIONS` permission requests until after UI boot.
  - Initialized Rust `StateStore`, `SettingsStore`, `LifecycleManager` scratch paths, and `DownloadQueue` concurrency from Tauri's writable `app_data_dir` and `app_cache_dir` instead of non-writable `/data/local/tmp` on Android.
- **Android 11 (API 30) & Legacy WebView (Chromium 83) Compatibility**:
  - Added Chromium `< 88` button/`[hidden]` reset (without `:where()`), `button:focus { outline: none; }` for Chromium `< 86`, and runtime-detected `.no-flex-gap` flexbox spacing polyfill for Chromium 83 WebView.
  - Added persistent SAF directory listeners (`localflux-directory-selected`, `safDirectorySelected`, `window.onDirectorySelected`) and foreground resume sync (`window.focus` / `visibilitychange`) so folder selections completed after the 60s picker timeout still update the UI immediately, plus resolved the timeout cleanly instead of leaking an unsettled promise.
  - Added Android 11+ `<queries>` entry for `ACTION_VIEW` + `application/vnd.android.package-archive` in `AndroidManifest.xml` for in-app APK updates via `SafBridge.installApk`.
- **Cross-Platform Functional & High-Load Fixes**:
  - Wired the missing `"twitch"` route in Rust `resolve_media`, rewrote `DownloadQueue` with `Mutex` + `AtomicUsize` + `Notify` + RAII `QueuePermit` so dynamic concurrency decreases work accurately, capped finished persisted Rust jobs at 200, and cached hot-path regexes via `OnceLock<Regex>` across all 6 providers and `sanitize_log`.
  - Wired `DownloaderBridge` `setMaxConcurrentJobs(1..3)`, `emergencyCleanup()`, retryable engine initialization, and thread-safe FFmpeg stderr buffering; fixed `enqueueBatch` live/terminal state preservation, bounded batch metadata resolution concurrency, and clamped pagination when lists shrink.

### Added
- **Startup, Functional, Low-Load & High-Load Test Suites**:
  - Added automated low-load and high-load suites across Vitest (`startup_and_functions.test.ts`, `load_stress.test.ts`), Rust Cargo (`load_and_functions_tests.rs`), and Android Robolectric (`StartupAndLoadTest.kt` on API 29 & 34), plus verified live startup and UI navigation on Android 11 (API 30) and Android 15 (API 35) emulators.

## [0.6.3] - 2026-11-22

### Changed & Improved (Rebuilt on Proven v0.5.0 Core)
- **Android 10 (API 29) through Android 16 (API 36) Universal Compatibility**:
  - Restored the reliable v0.5.0 engine architecture with `isMinifyEnabled = false` (eliminating v0.6.x R8 stripping & queue regressions), Android 10 `MediaStore.Downloads` fallback + `MediaScannerConnection.scanFile`, Android 12–16 single-start foreground service with throttled `NotificationManager.notify()`, Android 13+ runtime `POST_NOTIFICATIONS` request, Android 15/16 `onTimeout` FGS handler, 16 KB ELF page alignment, and edge-to-edge + IME inset handling.
- **Download Speed**:
  - Added `--concurrent-fragments 4` (Android) / `8` (Desktop) and `--http-chunk-size 10M` to yt-dlp, 4-worker parallel HLS segment downloading for Twitch VODs, 128 KB HTTP & 256 KB SAF streaming buffers, direct-API-first routing for TikTok/Twitter/Spotify/Direct, concurrent cover art fetching, and independent FFmpeg vs. YoutubeDL startup.
- **Guaranteed MP3 Cover Artwork & Metadata**:
  - Universal FFmpeg ID3v2.3 APIC Front Cover embedding normalized to baseline JPEG (<=600x600, `mjpeg`, `yuvj420p`, `attached_pic`) across Spotify, YouTube, TikTok, Twitter/X, Twitch, and Direct MP3 downloads with deterministic thumbnail fallbacks.
- **All Converters & Multi-Content Batching**:
  - Added `intl-xx` Spotify URLs + `yt-dlp ytsearch1` fallback + oEmbed title recovery, YouTube `/live/` & `/v/` + H.264/AAC preferred MP4, TikTok `/photo/` + TikWM-first routing, Twitter/X `mobile.x.com`/`fxtwitter.com`/`vxtwitter.com` + quality-aware FxTwitter/VxTwitter routing, Twitch clip quality selection, expanded Direct Media extensions, Multi-Link Batch Mode in ConverterView, `Cancel All`, and `Retry Failed`.
- **Lower RAM Usage**:
  - Closed all HTTP connections in `finally`, bounded FFmpeg log ring buffer (20 lines), serialized heavy native processes (`heavyProcessSemaphore(1)`), `WeakReference<WebView>`, 400ms JS event throttling, debounced `localStorage` persistence, capped 200-item history, paginated UI lists, and shared pooled `OnceLock<reqwest::Client>` in Rust.

## [0.6.2] - 2026-11-02

### Added
- **MP3 Metadata Cover Image Loading & Embedding**:
  - Embedded cover artwork directly into MP3 ID3v2 APIC tags across Desktop and Android.
  - Added `--embed-thumbnail`, `--embed-metadata`, and `--convert-thumbnails jpg` to yt-dlp arguments for MP3 downloads.
  - Implemented automated album cover art downloading and FFmpeg APIC stream mapping (`-map 0:a -map 1:v`) for direct Spotify streaming.
  - Hardened frontend image previews with graceful `onError` fallback placeholders across Converter, SpotifyTracklist, Downloads, and History views.

## [0.6.1] - 2026-11-02

### Fixed
- **Cross-Platform Native Paste**:
  - Implemented Desktop Tauri native `read_clipboard` command using `arboard`, resolving WebView2 and WebKit browser clipboard permission blocks.
  - Hardened Android window focus checks across Activity and WebView in `DownloaderBridge.kt` to prevent premature clipboard exceptions on app focus transitions.
  - Added `coerceToText(context)` fallback in Android `ClipboardAccess.kt` to reliably read URLs from rich, styled, and intent-based clipboard items.
- **Smart URL Extraction & Auto-Resolve**:
  - Added automatic media URL extraction from shared text snippets (YouTube, Spotify, TikTok, Twitter/X share sheets) with trailing punctuation stripping.
  - 1-tap paste workflow: clicking Paste automatically triggers metadata resolution when a supported provider URL is pasted.

## [0.6.0] - 2026-10-11

### Added
- Android saves entire batches to SQLite before starting, with stable job IDs and one foreground-service worker. Interrupted submissions can be retried without duplicate jobs.
- Saved queue/history recovery and **Resume remaining songs** after reopening. Legacy records migrate once; missing or revoked destination permissions require a valid folder before resuming.
- Interrupted exports are checked before retrying, preserving completed files. Local bounded diagnostics record job/service failures and memory without song titles or media URLs.

### Fixed
- Android Paste uses native clipboard access, with helpful feedback for empty or inaccessible clipboards.
- Phone, tablet, landscape and keyboard layouts adapt to available space. Playlist actions stay clear of bottom navigation, and update dialogs scroll on short screens.
- Spotify playlists, queue and history render 50 rows per page. Android progress updates are throttled and no longer rewrite full localStorage queues.
- HTTP streams/connections and FFmpeg processes are released reliably on completion, cancellation and service interruption. Engine initialization and folder failures preserve remaining jobs.
- Release version synchronization now includes Cargo.lock. Release builds retain the existing signing identity and use optimized packaging.

### Validation
- Passed frontend, TypeScript, Rust and Android automated checks, including 51/100/500-song admission and recovery fixtures and ten browser screen sizes.
- A physical-device 100-song stress run, screen-lock behavior and memory measurement remain pending; see ANDROID_VALIDATION.md.

## [0.5.0] - 2026-09-26

### Added
- **Automatic Partial Media Retention on Cancellation**:
  - Automatically salvages and retains partially downloaded media (MP3 and MP4, including multi-hour Twitch VODs, YouTube videos, and direct streams) when a download is cancelled, provided at least 1 MB of media has been received.
  - Container-level repair via local FFmpeg using `-err_detect ignore_err` (`-c copy -movflags +faststart` for MP4, LAME audio transcode for MP3) ensuring finalized files are playable up to the exact cancellation timestamp.
  - Saved directly to user's selected storage location or SD card via Storage Access Framework (SAF) with `[Partial] ` filename prefix.
  - Full history tracking displaying the saved partial file location and `"Cancelled by user (Partial saved)"` diagnostic badge.
- **Configurable Settings Toggle**:
  - Added "Save Partial Downloads on Cancel" preference under Settings > Storage & Downloads (enabled by default).
- **Cross-Platform Parity**:
  - Implemented across Android Kotlin bridge (`DownloaderBridge.kt`), Desktop Tauri Rust backend (`src-tauri/src/commands/download.rs`), and browser Dev Backend (`scripts/dev-backend.ts`).

## [0.4.2] - 2026-09-26

### Fixed
- **Android Twitch VOD HLS Segment Streaming**:
  - Implemented `downloadHlsStream` in `DownloaderBridge.kt` using native Android `HttpURLConnection` to stream HLS `.ts` video segments into local scratch storage (`raw.ts`), fixing `"failed to download or remux"` on mobile devices where bundled `libffmpeg.so` cannot open direct HTTPS URLs.
  - Added non-blocking asynchronous draining of stdout and stderr in `runFFmpeg` to eliminate Android OS pipe buffer deadlocks on multi-gigabyte streams.
  - Added resolution variant matching in `resolveTwitchStreamUrl` so user quality selections (1080p, 720p, 480p, or Audio Only MP3) download the matching stream.

## [0.4.1] - 2026-09-26

### Fixed
- **Twitch Mobile App Share Links & Channel Video Paths**:
  - Resolved URL validation failure when pasting Twitch mobile app share links (`https://www.twitch.tv/<channel>/v/<id>?sr=a`) and channel-prefixed paths (`https://www.twitch.tv/<channel>/video/<id>`).
  - Added universal pattern recognition across Frontend TypeScript, Desktop Rust backend, and Android Kotlin bridge to support mobile share paths (`/<channel>/v/<id>`), mobile web subdomains (`m.twitch.tv/...`), player embeds (`player.twitch.tv/?video=<id>`), and schedule broadcast links.
  - Automatic normalization ensures all VOD variations canonicalize to `https://www.twitch.tv/videos/<id>`.

## [0.4.0] - 2026-09-26

### Added
- **Native Twitch VOD & Clip Downloader (Non-yt-dlp Engine)**:
  - Custom zero-yt-dlp parser querying Twitch GraphQL API (`gql.twitch.tv`) with public client identification to acquire authorized `PlaybackAccessToken` signatures without user credentials.
  - Usher HLS master manifest resolution (`usher.ttvnw.net/vod/v2/{id}.m3u8`) parsing all available multi-bitrate stream qualities (1080p60 Source, 720p60, 480p, 360p, 160p, and audio_only).
  - Twitch Clip support resolving direct high-speed CloudFront MP4 video streams via `VideoAccessToken_Clip`.
  - High-performance direct FFmpeg remuxing (`-c copy` for lossless MP4 video downloads at up to 35x+ stream speed) and pristine MP3 audio extraction with ID3 tagging.
  - Graceful error detection and user guidance for subscriber-only VODs (`vod_manifest_restricted`) and unavailable broadcasts.
- **Official Twitch Brand Asset & Converter Integration**:
  - Added official Twitch SVG vector icon to `BrandIcons.tsx`.
  - Seamlessly integrated Twitch URL detection (`twitch.tv/videos/*`, `twitch.tv/*/clip/*`, `clips.twitch.tv/*`) into the universal Converter view, active Downloads monitor, and persistent History view.
  - URL validation guards to reject channel homepages or live broadcasts with actionable user guidance.
- **Cross-Platform Parity**:
  - Desktop: Native Rust provider (`src-tauri/src/providers/twitch.rs`) with Usher HLS stream acquisition and FFmpeg subprocess management.
  - Android: Native Kotlin engine (`DownloaderBridge.kt`) with `downloadTwitchDirect` and `resolveTwitchStreamUrl` utilizing mobile FFmpeg `ProcessBuilder` and Storage Access Framework (SAF).
  - Development: Integrated Twitch direct stream handling into `scripts/dev-backend.ts` for Vite development.

## [0.3.4] - 2026-09-24

### Fixed
- **Desktop Storage Location Selection**: Added missing Tauri v2 capabilities (`dialog:allow-open`, `dialog:allow-save`) to `default.json` and implemented the native directory picker in `select_download_directory`, resolving silent failure when choosing download storage folders on desktop.
- **Spotify Metadata & Unicode Preservation**:
  - Reordered metadata waterfall so embed HTML parsing runs before oEmbed, extracting true track titles and artists from `__NEXT_DATA__`, `<title>` tags (`Song - song and lyrics by Artist`), and `og:description`.
  - Filtered out `"Spotify"` provider label from being recorded as the song artist.
  - Replaced legacy 128-byte Latin-1 ID3v1 Android tagging with FFmpeg ID3v2.3 UTF-8 tagging (`-metadata title=... -metadata artist=...`), preventing `???` question mark corruption on non-ASCII characters (Japanese, Cyrillic, Korean, smart quotes).
  - Updated filename sanitization to preserve Unicode characters across all platforms.
- **TikTok Converter Reliability & Share Links**:
  - Added support for mobile app share links (`tiktok.com/t/<alphanumeric>`) alongside `vm.tiktok.com`, `vt.tiktok.com`, and canonical video paths.
  - Implemented automatic 1.1s rate-limit backoff retry across TypeScript, Rust, and Android when TikWM returns rate-limit error `code: -1`.
- **Twitter/X Direct Stream Resilience**:
  - Added secondary VxTwitter API fallback (`api.vxtwitter.com`) and ensured direct fallback URLs use `.mp4` extensions (`d.fxtwitter.com/i/status/{id}.mp4`).
  - Added HTML `Content-Type` validation to immediately reject HTML responses instead of saving invalid video files.
  - Upgraded Android HTTP streaming to follow multi-hop 301/302/303/307/308 redirects across protocols up to 5 hops.

## [0.3.3] - 2026-09-23

### Added
- **Native Resolution Preservation for TikTok & Twitter/X**: Eliminated hardcoded horizontal `1080p`/`720p` restrictions. Video streams now retain their native portrait/vertical aspect ratios (`720x1280`, `1080x1920`, or original dimensions) without quality loss or forced cropping.
- **Bulletproof Direct HTTP Fallback Downloader**:
  - **TikTok (TikWM)**: If yt-dlp encounters anti-bot challenges or IP restrictions, downloads automatically fall back to direct watermark-free HD video (`hdplay`/`play`) and audio (`music`) streaming via TikWM REST API.
  - **Twitter/X (FxTwitter & Syndication)**: Direct fallback extracting high-bitrate video stream variants via Twitter Syndication and FxTwitter API with local FFmpeg transcoding.
- **Dynamic Resolution UI Badge**: Added electric cyan badge on the Converter preview card displaying the resolved native resolution and format quality label.

### Fixed
- **yt-dlp Height-Filter Constraint**: Removed restrictive horizontal `-S res:1080` sorting from yt-dlp CLI arguments on TikTok and Twitter/X jobs, allowing vertical and non-standard video streams to be properly discovered and merged.

## [0.3.2] - 2026-09-22

### Fixed
- **Android FFmpeg Execution via ProcessBuilder**: Fixed native execution of bundled `libffmpeg.so` using `ProcessBuilder` with configured `LD_LIBRARY_PATH` in `DownloaderBridge.kt`, enabling reliable on-device fallback remuxing and transcoding for non-standard media streams.
- **Twitter/X SAF Storage Location & File Naming**: Resolved document creation failure in Android Storage Access Framework (`DocumentsContract.createDocument`) caused by invalid FAT32/SAF filename characters (`:`, `"`, `/`) in tweet captions. Twitter/X downloads now enforce safe `Twitter_@{author}_{statusId}.ext` (or `Twitter_{statusId}.ext`) filenames with character sanitization.
- **Frontend Storage Location Verification**: Hardened `verify_storage_location` in IPC to recognize both `SafBridge` and `AndroidSaf` aliases without falling back to dev-mock endpoints or throwing `TypeError: Failed to fetch` on mobile devices. Softened SAF permission validation to prevent valid persisted folder URIs from being aggressively cleared.
- **TikTok Vertical Format & Pre-Muxed Streams**: Fixed `"Produced media file not found"` by updating the format selector to use `-S "res:1080,ext:mp4:m4a"` with `bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best` fallback, eliminating height-filter rejection on vertical 9:16 (1080x1920) videos.
- **FFmpeg Auto-Transcode Fallback**: Added automatic FFmpeg remuxing/transcoding in `DownloaderBridge.kt` and `download.rs` so any non-MP4/non-MP3 container produced by yt-dlp (e.g. WebM, MKV) is reliably converted to standard H.264 MP4 or MP3.
- **Resilient Audio Extraction**: Added `--no-abort-on-error` to audio extraction arguments so missing/unsupported thumbnail formats do not cause MP3 downloads to abort.

## [0.3.0] - 2026-09-22

### Added
- **Twitter / X Video to MP3 & MP4**: Full support for `x.com`, `twitter.com`, and `t.co` short links. Extracts numeric status IDs, resolves metadata via oEmbed with `twitter.com` fallback, and downloads high-quality MP4 video or extracted MP3 audio.
- **TikTok Video to MP3 & MP4**: Direct support for standard desktop video links, mobile links (`/v/<id>.html`), and short links (`vm.tiktok.com`, `vt.tiktok.com`). Extracts video IDs, validates against profile/feed URLs, and generates MP4 video and MP3 audio downloads.
- **Official Brand SVG Assets**: Added official Simple Icons vector SVG components (`TwitterXIcon` and `TikTokIcon`) in `BrandIcons.tsx` and integrated them into the Converter view provider badge system.
- **Automatic Redirect Resolution**: Asynchronous HTTP HEAD redirect resolution for `t.co` and `vm.tiktok.com` links in both native Rust backend and development environments.
- **Non-Video Path Validation**: Added explicit URL guards to reject profile or feed URLs (e.g. `/@username` or `/home`) with clear, user-friendly guidance.


## [0.2.2] - 2026-09-21

### Added
- **Catalyst-Mobile SAF Storage System**: Upgraded storage architecture to match Catalyst Mobile's SAF implementation. Removed fixed directory presets in favor of explicit user folder selection via Android's native `ActivityResultContracts.OpenDocumentTree`.
- **Clean Path Formatting**: Implemented intuitive storage path formatting displaying `/internal/{folder}` for primary storage or `/sdcard/{folder}` for removable storage media.
- **Persistent Permission Caching**: Persisted selected SAF tree permissions across app restarts and device reboots via `localflux_saf_prefs`.
- **Enforced Destination Folder**: Added destination folder selection guard in the Converter view, requiring an active destination before queuing or starting media downloads.


## [0.2.1] - 2026-09-21

### Added
- **Direct Non-yt-dlp Spotify MP3 Pipeline**: Decoupled Spotify conversion completely from `yt-dlp` and YouTube search queries. Uses native multi-engine audio stream tunneling (SpotSaver API) with direct `audio/mpeg` streaming.
- **Native Android & Desktop Downloader**:
  - **Android**: Direct streaming via `HttpURLConnection` in `DownloaderBridge.kt`, local FFmpeg ID3 metadata tagging, MP3 frame header validation, and seamless SAF file streaming.
  - **Desktop**: Rust async download engine (`spotify_dl.rs`) via `reqwest` streaming, real-time progress events, and FFmpeg `-c copy` metadata tagging.

### Fixed
- **Produced Media File Not Found (0 Bytes)**: Resolved download failure caused by YouTube bot detection and failed `ytsearch1:` scraping for Spotify URLs.
- **Spotify URI Support (Issue #1 & #2)**: Normalized `spotify:(track|album|playlist|episode):<id>` into canonical `open.spotify.com` URLs in `registry.ts` before URL parsing.
- **Robust Metadata Resolution**: Multi-stage fallback chain (SpotSaver metadata API -> oEmbed -> Tauri IPC -> Client embed scraper) with explicit user-friendly error reporting.

## [0.2.0] - 2026-09-20

### Added
- **Spotify to MP3 Audio Conversion**: Complete support for Spotify single tracks, full albums, and playlists. Extracts public embed data directly with zero API keys or developer credentials.
- **Interactive Cyber-Minimalist Tracklist**: For Spotify albums and playlists, provides a responsive in-place tracklist featuring:
  - **SpotSaver Real-Time Filter**: Instant client-side search filtering across song titles and artist names.
  - **SpotMate 1-Click Downloads**: Direct 1-click download button on every track row.
  - **Multi-Track Selection**: Select All / Deselect All, individual checkboxes, and 30-second audio previews.
  - **Batch Queue Dock**: Sticky bottom bar to enqueue all selected tracks into the sequential download queue with 1 tap.
- **Audio Matching & ID3 Tagging**: Automatically pairs Spotify metadata with high-fidelity audio streams via local `ytsearch1:`, embedding cover art and ID3 metadata (`artist`, `title`, `album`) into clean `Artist - Title.mp3` files.
- **Sequential Queue Throttling**: Serializes batch jobs through a concurrency lock to avoid rate-limiting and IP throttling. On Android, requests are guarded by a native coroutine `Semaphore(1)`.
- **MP3 Audio-Only Locking**: Automatically hides the MP4 toggle for Spotify URLs and displays an "MP3 Audio Only" indicator to maintain format integrity.

## [0.1.10] - 2026-09-20

### Added
- **Live Storage Connection Status**: Added real-time visual connection badges (🟢 Storage Connected / 🟡 Verifying / 🔴 Permission Needed) across both Converter and Settings views with a 1-tap permission re-grant button.
- **Native SAF Accessibility Verification**: Added `verify_storage_location` IPC command and native `SafBridge.verifyStorageLocation` Android method checking persistent tree permissions and writable access via Android `DocumentFile.canWrite()`.

### Fixed
- **Default Download Location Persistence**: Fixed destination folder selection so picking any preset or custom folder in Converter or Settings immediately updates and persists the setting app-wide.
- **Rust Backend SAF URI Support**: Updated `verify_write_permission` and `check_available_space` in the Rust backend to recognize Android `content://` Storage Access Framework URIs without crashing POSIX `create_dir_all` calls.

## [0.1.9] - 2026-09-20

### Added
- **Tactile Cyber-Minimalist Redesign**: Complete visual overhaul built around deep OLED obsidian (`#030712`), frosted glass surfaces (`border-white/10`, `backdrop-blur-xl`), and restrained electric cyan accents (`#06b6d4`).
- **Responsive Adaptive Layout**: Replaced the fixed container with a fluid `max-w-5xl` layout featuring an ergonomic floating bottom dock on mobile phones (`<640px`) and integrated top-bar navigation pills on desktop and tablets (`>=768px`).
- **Official Brand SVG Registry**: Added verified vector SVGs for YouTube, Spotify, and Direct media sources in `BrandIcons.tsx`.
- **Instant Hero Converter**: Redesigned converter view featuring a 1-tap clipboard paste button, format selector pills (Audio vs Video), and quick SAF storage location chips.
- **Rich Telemetry Queue**: Monospace tabular numbers (`font-mono tabular-nums`) displaying real-time download speed (MB/s), ETA, and bytes downloaded with cancellation controls.
- **Media Library History Grid**: Responsive multi-column grid with All/Audio/Video filtering, file launch buttons, and output path badges.
- **Grouped Settings Architecture**: Responsive two-column configuration screen grouping storage directory management, concurrency limits, system diagnostics, updater status, and emergency cache cleanup.
- **Tactile Ergonomics**: Minimum 44x44px touch targets across all mobile buttons, active press scale physics (`active:scale-[0.98]`), and mobile zoom-prevention font sizes (`text-base sm:text-sm`).

## [0.1.8] - 2026-09-20

### Added
- **New App Logo & Brand Identity**: Redesigned the official LocalFlux brand logo with a modern, text-free electric cyan and indigo flux vortex mark featuring inward media vectors and a 100% transparent background.
- **Universal Multi-Platform PNG Icon Propagation**: Updated all 64 PNG app icon assets across the codebase (Android launcher mipmaps, adaptive foregrounds within safe-zone boundaries, round icons, desktop icons, Windows tiles, and iOS asset catalogs).
- **In-App Header Branding**: Updated `Header.tsx` to render the official transparent logo mark with ambient drop shadow.


## [0.1.7] - 2026-09-20

### Fixed
- **Android Real-Time Download Progress Delivery**: Fixed event listener dropped events in `safeListen` when running under the Tauri runtime on Android by unifying native Tauri events, DOM custom events, and direct bridge listeners. In-app download progress bar, speed, and ETA now update smoothly in real time in the Queue screen.
- **Download History Synchronization**: Automatically transitions completed Android downloads from the active queue to the History screen with the final output file path, 100% progress badge, and completion timestamp.
- **Orphaned Download Reconciliation**: Automatically detects and reconciles stuck downloads from prior app sessions during queue inspection, moving inactive items cleanly into History with a Retry option.
- **Native Bridge Hardening**: Added thread-safe `getActiveJobIds()` to `DownloaderBridge.kt` and wrapped WebView JavaScript evaluations in runtime error guards.

## [0.1.6] - 2026-09-20

### Added
- **Client-Side YouTube Metadata Resolution**: Extracted YouTube video IDs across standard, short, mobile, and music URLs directly in the frontend, fetching real video titles and artist/channel names via YouTube's official oEmbed API with deterministic HQ thumbnail (`https://i.ytimg.com/vi/<id>/hqdefault.jpg`) fallback.
- **Persistent Queue & History Synchronization**: Implemented local storage persistence in `downloadStore` with deep merging of partial progress events, preserving real titles, artist names, thumbnails, format, and dates across background updates and app restarts.
- **Rich Media Cards**: Rendered real thumbnails, titles, and artist/channel names across Converter preview, Active Downloads Queue, and Download History cards with clean responsive fallbacks.
- **Updated App Icon Assets**: Integrated official branding app icons and SVG favicon across Android mipmap directories and web index.

## [0.1.5] - 2026-09-20

### Added
- **Native Android System Bar Framing (Catalyst-Mobile Architecture)**: Implemented native root window insets framing on `findViewById(android.R.id.content)` via `ViewCompat.setOnApplyWindowInsetsListener`. The Android OS automatically handles padding for the top status bar, camera cutouts, and bottom navigation bar (both gesture pill and 3-button navigation).
- **OLED Dark System Bars**: Configured solid black status and navigation bars (`Color.BLACK` / `@android:color/black`) with high-contrast system icons via `WindowInsetsControllerCompat`.
- **Responsive Viewport & Keyboard Resizing**: Added `interactive-widget=resizes-content` to the viewport metadata to ensure smooth layout adjustments when the virtual keyboard is toggled.
- **Safe Area Classes**: Integrated `.safe-top` and `.safe-bottom` zero-padding rules in `index.css` to prevent double-padding while maintaining semantic layout structure.

## [0.1.4] - 2026-09-20

### Fixed
- **Zero Cold-Start Freeze (ANR Prevention)**: Migrated native engine extraction (`youtubedl-android` and FFmpeg) from the UI thread to background `Dispatchers.IO` with thread-safe queue synchronization. App UI opens instantly on device.
- **R8 / Minification Crash Prevention**: Disabled R8 minification (`isMinifyEnabled = false`) and reinforced keep rules, preserving all JNI symbols, Jackson JSON models, and `@JavascriptInterface` bridge endpoints.
- **Android 14+ Foreground Service Protection**: Configured `FOREGROUND_SERVICE_TYPE_DATA_SYNC` on `DownloadService` and wrapped service lifecycle in `Throwable` guards to eliminate `targetSdk 36` crashes.

### Changed
- **Catalyst-Mobile Build Architecture**: Integrated Gradle release signing directly into `build.gradle.kts`, added NDK LLD linker acceleration for Rust, enabled parallel Gradle daemon caching, and automated `dist-apk/` historical pruning.
- **Version-Scoped Release Publishing**: Aligned release publisher to strictly target `LocalFlux-v<version>.apk` and `LocalFlux-release.apk`.

## [0.1.3] - 2026-09-20

### Fixed
- **Mobile Standalone Asset Isolation**: Separated local development server configuration (`npm run dev`) from the standalone mobile APK build.
- **Embedded Production Assets**: Android builds now strictly use embedded production assets (`tauri.android.conf.json`), completely eliminating the `Failed to request http://localhost:1420/` network error on Android devices.
- **Cache Invalidation for Configs**: Updated local APK build cache hashing to include Tauri configuration files, ensuring fresh native library builds on config changes.

## [0.1.2] - 2026-09-20

### Added
- **Embedded Native Android Engine**: Bundled `youtubedl-android:0.18.1` with native Python and FFmpeg binaries into the APK, enabling 100% on-device downloads with zero terminal or prerequisite setup.
- **Removable SD Card SAF Support**: Enabled custom directory selection for external SD cards and arbitrary tree URIs via Android `DocumentsContract` document streaming.
- **Friendly Storage Path Labels**: Added automatic path formatting to display human-readable labels (`SD Card > Videos`, `Internal Storage > Music`) in Settings and Converter UI.
- **In-App Engine Updates**: Added automated startup check and manual "Check for yt-dlp Engine Update" action in Settings.
- **Background Foreground Service**: Implemented Android `DownloadService` with real-time status bar notifications and battery optimization guards.
- **Universal Mobile Playback (H.264 / AAC + Faststart)**: Enforced hardware-compatible AVC/AAC formats with ffmpeg `-movflags +faststart` (`moov` atom upfront) for instant, error-free playback in Google Photos, Gallery, and VLC.
- **Container Header Validation**: Pre-commit header checks (`ftyp` atom check for MP4, ID3/MPEG sync for MP3) ensure non-corrupted media files before delivery.

## [0.1.1] - 2026-09-19

### Added
- **Custom Download Location Selection**: Users can now select custom destination directories using Android Storage Access Framework (SAF) folder picker with persistable permissions.
- **Storage Quick Presets**: Added 1-tap quick presets for `Downloads`, `Music`, and `Movies` folders across Android and desktop.
- **Per-Download Location Override**: Added a Save Location selector card directly on the Converter screen to override the destination directory on the fly.
- **Automatic Collision Avoidance**: Duplicate filenames in the destination folder automatically receive a numbered suffix (e.g., `Song (1).mp3`) to prevent accidental overwriting.
- **In-App Version Indicator**: Version number is dynamically read from `tauri.conf.json` and displayed in the app header, settings, and update dialog.
- **Catalyst-Mobile Release Pipeline**: Added zero-config release automation and `/release` skill.

## [0.1.0] - 2026-09-19

### Added
- Initial release of LocalFlux.
- Purely local Android & Desktop media converter and downloader.
- Multi-provider support (YouTube, Spotify metadata, Direct URLs).
- Process group supervision and cancellation tokens in Rust.
- Android Storage Access Framework (SAF) integration.
- Mobile-first React user interface.
