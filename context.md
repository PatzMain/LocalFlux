# LocalFlux - Context

## Project Overview
LocalFlux is a 100% purely local Android and desktop media converter and downloader built with Tauri 2, Rust, React, TypeScript, and Vite.

## Architecture
- **Frontend**: React 18 / 19, TypeScript, Vite, Tailwind CSS / Vanilla CSS, Lucide icons, Zustand state management.
- **Provider System**: Extensible `MediaProvider` interface (`canHandle`, `resolve`, `download`), decoupled from UI and Download Manager.
- **Backend**: Tauri 2 (Rust).
  - Native process supervision (safe argv spawning, process group management, cancellation tokens).
  - Storage management (SAF integration, atomic move/copy, path sanitization).
  - Android lifecycle integration (`onTaskRemoved` detection and kill propagation).
  - Purely local execution: NO remote server, NO remote conversion.
- **Supported Providers**:
  - `YouTube`: Local yt-dlp + FFmpeg extraction & transcoding (MP3 audio / MP4 video).
  - `Spotify`: Adapter for metadata resolution & informational notice (no stream ripping/catalog download).
  - `Direct`: Generic provider for user-authorized direct media URLs.

## Development & Build Environment
- Node / npm: Node 20+, npm 12+ (Invoke via `cmd /c` on Windows).
- Rust: 1.97+, Android targets installed (`aarch64-linux-android`, `armv7-linux-androideabi`, `i686-linux-android`, `x86_64-linux-android`).
- Android SDK: `C:\Users\Patz\AppData\Local\Android\Sdk`.
- Java: OpenJDK 17 (`C:\Program Files\Microsoft\jdk-17.0.20.8-hotspot`).
- Tauri: Tauri 2 (`@tauri-apps/cli` 2.x).
