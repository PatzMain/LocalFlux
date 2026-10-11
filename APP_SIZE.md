# APK size

The existing LocalFlux v0.5.0 ARM64 release APK measured **69,003,959 bytes (69.00 MB / 65.81 MiB)** before this optimization pass. The numbers below count compressed bytes inside that APK, rather than extracted size on a device.

| Component | APK payload |
| --- | ---: |
| FFmpeg runtime and launchers | 35.66 MB |
| Python runtime and launcher | 14.05 MB |
| Rust library, including the embedded frontend | 8.76 MB |
| Android resources, including yt-dlp | 5.09 MB |
| Java/Kotlin bytecode | 4.85 MB |
| Other native libraries | 0.43 MB |
| Other entries and ZIP/signing/alignment overhead | 0.16 MB |

The original APK already contains only `arm64-v8a`; removing more CPU architectures cannot reduce it. FFmpeg and Python account for approximately 72% of its download bytes. They provide local conversion and downloads without sending media to a hosted service. Their archives are already compressed, so recompressing them offers little benefit.

## Optimizations

- Release builds enable R8 code shrinking and Android resource shrinking. JNI entry points, JavaScript bridge methods and yt-dlp reflection models remain protected by keep rules.
- Rust release builds optimize for size, use thin link-time optimization and one code generation unit, and strip symbols. Panic unwinding remains enabled for emergency subprocess cleanup.
- Unused Tauri filesystem and shell plugins were removed; direct Rust commands continue to provide the operations the app uses. Tokio includes only the features used by the application.
- The frontend no longer ships a redundant 2 MB SVG consisting of a base64 copy of the existing app icon. The PNG app branding remains available.
- Android native libraries continue to use compressed legacy packaging, which the bundled Python/FFmpeg executable launchers require. Disabling native extraction would break those launchers.

The size reporter measures the result of a completed build. It does not assume a fixed percentage saving from compiler settings.

## Measure a release

```powershell
node scripts/apk-size.mjs dist-apk/LocalFlux-release.apk
node scripts/apk-size.mjs dist-apk/LocalFlux-v0.5.0-unsigned.apk --baseline dist-apk/LocalFlux-release.apk
node scripts/apk-size.mjs dist-apk/LocalFlux-v0.5.0-unsigned.apk --baseline dist-apk/LocalFlux-release.apk --json
```

Every `build-apk.ps1` run prints a component breakdown. Pass `-SizeBaseline path/to/previous.apk` to compare a new APK with a preserved older APK. Keep the baseline under a different filename when making a signed build, because signed builds replace `LocalFlux-release.apk`.

The reporter uses Node's standard library and reads ZIP metadata without extracting the APK. Its JSON includes exact byte counts, ABIs, the ten largest archive entries and optional differences from a baseline. APK download size differs from installed size: Android extracts native launchers, and the library then unpacks FFmpeg and Python into app-private storage.

## Build configuration

SDK, JDK and NDK paths come from explicit script arguments or ignored `build.local.json`. Signing keys and credentials come from ignored `app/signing.properties`. No `.env` file or application configuration/credentials supplied through environment variables are required.

Tauri, Wry and the Rust native compiler require internal metadata during compilation. The script creates an ignored `.cache/android-build.toml` and passes it with Cargo's `--config` argument. Cargo scopes the NDK compiler paths, Android package/library name and generated source directories to its build subprocesses. The script never changes host environment variables; no machine-specific toolchain paths are committed. These upstream build variables are not application settings or secrets.

The normal release command also runs Android's release checks. `-SkipSign` deliberately creates an unsigned release without reading private signing properties; it is useful for local compilation and size measurement, and cannot be combined with `-Publish`.

## Further reductions

Larger reductions require rebuilding FFmpeg with a narrower set of codecs and filters, or changing distribution to obtain engines separately. Removing libraries from the existing FFmpeg archive can break dynamic dependencies and media support. A smaller custom build should specify supported formats and verify conversion, merge, thumbnail, metadata and download workflows before replacing the upstream engine. Separate engine downloads would also require integrity verification and change first-run/offline behavior.
