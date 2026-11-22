# Third-party notices and binary provenance

LocalFlux uses third-party software. This document records the main dependencies and an inspection of the bundled Android engines; it is not a complete license bundle or a replacement for corresponding source code.

## Android media engines

The Android build pins `io.github.junkfood02.youtubedl-android:library:0.18.1` and `io.github.junkfood02.youtubedl-android:ffmpeg:0.18.1`.

| Component | License/provenance | Source |
| --- | --- | --- |
| youtubedl-android wrapper and common module | Upstream project and Maven artifact metadata declare GPL-3.0 | [Tagged wrapper source](https://github.com/yausername/youtubedl-android/tree/0.18.1), [upstream license](https://github.com/yausername/youtubedl-android/blob/0.18.1/LICENSE) |
| Bundled FFmpeg | The inspected ARM64 binary identifies version 7.1.1 and was built with `--enable-gpl --enable-version3`, including x264/x265 | [FFmpeg source](https://ffmpeg.org/download.html), [upstream packaging instructions](https://github.com/yausername/youtubedl-android/blob/0.18.1/BUILD_FFMPEG.md), [FFmpeg licensing](https://ffmpeg.org/legal.html) |
| Bundled Python | CPython and its packaged native dependencies retain their individual licenses | [CPython source and license](https://github.com/python/cpython), [upstream packaging instructions](https://github.com/yausername/youtubedl-android/blob/0.18.1/BUILD_PYTHON.md) |
| Bundled yt-dlp | yt-dlp and bundled modules retain their individual licenses | [yt-dlp source and licensing](https://github.com/yt-dlp/yt-dlp#license), [lazy-extractor packaging](https://github.com/yausername/ytdlp-lazy) |
| Bundled QuickJS runtime | QuickJS and packaged dependencies retain their individual licenses | [QuickJS source and license](https://bellard.org/quickjs/) |

The FFmpeg archive inspected in the Maven AAR contains native dependencies such as libavcodec, libavfilter, libaom, libSvtAv1Enc, librav1e, libvpx, libx264, libx265, GLib and GnuTLS. The configure string uses Termux toolchain paths and a Termux prefix. This is evidence of the build environment, not proof that a current upstream recipe reproduces the exact binary. [Termux package recipes](https://github.com/termux/termux-packages/tree/master/packages) are a starting point for tracing patches and dependency sources.

The bundled FFmpeg configuration includes GPL components. Do not describe this particular binary as an LGPL-only build. Its size optimizations preserve the upstream engines rather than deleting their license metadata or native dependencies.

## Application dependencies

React, Zustand, Lucide, clsx and tailwind-merge are available from their respective upstream repositories under permissive licenses. Tauri and its Rust/Android dependencies, AndroidX, Kotlin, Jackson, Material Components and every transitive dependency retain their own copyright and license terms. `package-lock.json`, `src-tauri/Cargo.lock` and the Android Gradle dependency declarations identify the dependency versions used by the build; they do not include every required license notice.

## Public binary release preparation

Before distributing an APK, choose a LocalFlux source license compatible with the directly linked GPL-3.0 Android wrapper. Preserve the copyright notices and license texts for the exact dependencies shipped, and provide the corresponding source and build/patch instructions required by their licenses, including native transitive libraries. Upstream project links are useful provenance but do not by themselves establish a complete corresponding-source distribution for these prebuilt engines.

Publish source archives and notices alongside the binary release once the exact native source revisions and any Termux patches have been traced. Review [the wrapper's license](https://github.com/yausername/youtubedl-android/blob/0.18.1/LICENSE) and [FFmpeg's guidance](https://ffmpeg.org/legal.html) when assembling that release. This file intentionally records unresolved provenance rather than claiming that the current APK already has a complete redistribution package.
