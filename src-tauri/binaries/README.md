# LocalFlux Native Binaries Directory

This directory houses native media-processing binaries and wrappers (`yt-dlp` and `ffmpeg`) utilized by LocalFlux.

## Architectural Specification

In accordance with LocalFlux's zero-remote, 100% on-device architecture:
1. All video extraction, audio conversion, and stream multiplexing execute locally on the target hardware.
2. Binaries are isolated, sandboxed, and replaceable/updatable without altering the frontend or provider interfaces.

## Android ABI Strategy (`arm64-v8a`)

Android 10+ (API level 29+) enforces W^X (noexec) memory protection on writable application directories (`/data/data/<pkg>/files/`). To execute native media utilities on Android without root or Termux:

1. **JNI Library Packaging (`lib*.so`)**:
   - Binaries are compiled for `aarch64-linux-android` (arm64-v8a) and packaged in `src-tauri/gen/android/app/src/main/jniLibs/arm64-v8a/` as `libffmpeg.so` and `libytdlp.so`.
   - The Android package manager unpacks these into the application's `nativeLibraryDir` (`/data/app/.../lib/arm64/`) with native executable (`+x`) permissions.
2. **Runtime Discovery**:
   - `src-tauri/src/media/binaries.rs` probes `nativeLibraryDir`, `/data/data/com.localflux.app/lib/`, and `/data/data/com.localflux.app/files/bin/` sequentially before falling back to system path.
3. **Environment Override**:
   - For development, testing, and sideloading custom builds, the environment variable `LOCALFLUX_BIN_DIR` can point directly to any directory containing the target executables.

## Desktop Strategy (Windows / macOS / Linux)

For desktop development and desktop releases:
- Place `yt-dlp.exe` (or `yt-dlp`) and `ffmpeg.exe` (or `ffmpeg`) inside this folder (`src-tauri/binaries/`), or ensure they are present on the system `PATH`.
- LocalFlux automatically discovers them upon startup.
