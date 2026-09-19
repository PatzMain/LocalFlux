# Changelog

All notable changes to the LocalFlux project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
