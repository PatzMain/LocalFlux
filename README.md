# LocalFlux

An Android and desktop media downloader and converter built with Tauri, Rust, React and TypeScript. Media conversion runs on the device using FFmpeg; metadata and downloads contact the source providers. Android packages also include Python and yt-dlp.

## Development

Android batches are committed to SQLite before downloading. One foreground-service worker processes the saved queue, including while switching apps or locking the screen where Android permits. After process death, open Queue and tap **Resume remaining songs**. Completed and cancelled jobs remain in history. Restored legacy jobs require a valid destination folder. Queue, history and Spotify playlists show 50 rows per page; selection spans all pages. Local diagnostics are available in Settings and exclude titles, media URLs and clipboard contents.

Install Node.js 22+, stable Rust, and the native prerequisites for your platform described in [Tauri's documentation](https://v2.tauri.app/start/prerequisites/).

```sh
npm ci
npm run dev
npm run build
npm run test:unit
cargo test --manifest-path src-tauri/Cargo.toml
```

The browser development server binds to `127.0.0.1:1420`. Its file and process API accepts only same-origin loopback requests. For desktop downloads, put trusted `yt-dlp`, `ffmpeg` and `ffprobe` binaries in `src-tauri/binaries/`, or install them as system commands. `npm run setup:binaries` can download yt-dlp from its upstream release; inspect upstream provenance before distributing executables.

## Android release builds

Install JDK 17, Android SDK 36, an Android NDK and the Rust `aarch64-linux-android` target. The application does not read configuration or credentials from environment variables, and Vite does not load `.env` files or expose host variables. SDK/JDK/NDK paths can be passed as PowerShell arguments or supplied in an ignored `build.local.json` file at the repository root:

```json
{
  "androidSdk": "C:/Android/Sdk",
  "jdk": "C:/Java/jdk-17",
  "ndk": "C:/Android/Sdk/ndk/26.3.11579264"
}
```

Default discovery checks the Windows local app-data SDK and the installed `java` command. Gradle receives SDK paths through an ignored `local.properties` file and runs directly through the selected Java executable. Cargo receives its Android linker and the compiler/Tauri/Wry build metadata through an ignored, generated `.cache/android-build.toml` supplied with `--config`. Cargo passes that build metadata to upstream tools as process-local variables; it contains no credentials and does not change the host environment. Toolchains still use their standard operating-system environment internally.

For a signed APK, create `src-tauri/gen/android/app/signing.properties` locally:

```properties
storeFile=C:/PrivateKeys/localflux-release.jks
storePassword=<your-private-store-password>
keyAlias=<your-key-alias>
keyPassword=<your-private-key-password>
```

Never commit this file or the keystore. There are no default passwords or automatic key selection. Protect the release key, keep a backup, and preserve its signing certificate for updates. The updater rejects APKs with a different package name or signing certificate.

```powershell
./build-apk.ps1
# Local verification without signing credentials:
./build-apk.ps1 -SkipSign
```

Unsigned APKs are labeled `-unsigned` and cannot replace an installed signed release. Publishing is explicit via `npm run release` and uses Git Credential Manager, without token environment variables. Builds run TypeScript checks, R8/resource shrinking, and Gradle release checks. The build helper preserves older APKs.

## Security checks

```sh
npm run security:source
npm run security:checks
npm run security:history
npm audit
npm run security:rust
```

The source scan reports high-confidence credential patterns, private filenames and project environment reads without printing secret values. It covers public working files and optionally all reachable Git history; it is not a substitute for a full secret scanner or independent security review. The Rust audit queries OSV using exact locked crates.io versions and fails if it finds advisories, including maintenance notices. See [SECURITY.md](SECURITY.md) and [OPEN_SOURCE_READINESS.md](OPEN_SOURCE_READINESS.md) for remaining release requirements.

## Package size and licensing

`npm run apk:size -- path/to/app.apk --baseline path/to/previous.apk` reports the actual packaged bytes by component. See [APP_SIZE.md](APP_SIZE.md) for measurements and the optimization settings.

The project source license still needs to be selected. The bundled Android wrapper and FFmpeg build include GPL components. Review [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) before publishing source or distributing APKs.
