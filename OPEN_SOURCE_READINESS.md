# Open-source readiness

Reviewed on **2026-10-01**. The current working source has been hardened and checked; the existing repository history and public binary distribution still have unresolved requirements.

## Source and credentials

- The public working-tree scan found no recognized credentials, private configuration/key files, or direct project environment-variable reads.
- `.env` files, keystores, signing configuration, local build paths, downloaded binaries and build outputs are ignored. Vite does not load `.env` files and has no environment-variable prefix for client exposure.
- Application credentials are optional and memory-only. Release publishing obtains credentials through Git Credential Manager. Signing credentials belong only in the ignored Android `signing.properties` file.
- Upstream compiler/Tauri/Wry metadata is generated into ignored `.cache/android-build.toml`; Cargo supplies these values to build subprocesses. These are build-only paths and identifiers, not application configuration or secrets. The operating system and toolchains still have their standard environment behavior.

`npm run security:source` checks public working files. `npm run security:history` additionally checks all reachable Git history. These are high-confidence pattern checks, not proof that arbitrary credentials or all vulnerabilities have been found. `npm run security:checks` exercises the scanner itself.

## Publication blockers

1. **Historical signing passwords.** Two old versions of `src-tauri/gen/android/app/build.gradle.kts` contain hardcoded signing passwords. Their Git blob IDs are `958cc3acebf598c1bf978d520248d968c7807b11` and `da67ba5e71f638ff737b4a3f0d44491f00c31ce9`. No private key/keystore file was found in reachable history by this scan. Change any reused passwords before publication. If a signing key was exposed elsewhere, assess signing-key migration separately; preserve the current key for installed-app compatibility until that plan is established. [GitHub's credential-removal guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).
2. **Public history.** Do not make the existing repository public with those historical credentials. Publish a checked, history-free source snapshot into a new repository, or back up and rewrite every affected branch/tag before publication. Removing values from the working tree does not clean existing Git objects. No history rewrite or remote publication was performed by this audit.
3. **Source license and native redistribution.** The project does not yet contain a selected source license. The Android wrapper declares GPL-3.0, and the inspected FFmpeg build enables GPL/version3 components. Select compatible source terms and assemble the exact native dependency license texts, corresponding sources and build/patch instructions before public binary distribution. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) records the verified provenance and outstanding source details; upstream links alone do not complete that package.
4. **Linux GLib advisory.** OSV reports [RUSTSEC-2024-0429](https://rustsec.org/advisories/RUSTSEC-2024-0429.html), also identified as GHSA-wrw7-89jp-8q8g, for locked `glib 0.18.5`. It is an iterator unsoundness issue; patched versions start at 0.20.0. The older GLib version comes through Tauri's Linux GTK dependencies, so it is not part of the Android/Windows dependency graph. The application source does not directly use the affected iterator, but transitive reachability has not been proven safe. A compatible upstream dependency migration or reviewed backport is required for a clean Linux audit; do not silently suppress it.
5. **Maintenance notices.** OSV reports unmaintained `proc-macro-error 1.0.4` and five `unic-* 0.9.0` packages through the GTK/urlpattern dependency chains. These are maintenance notices rather than six additional known exploitable vulnerabilities. They remain visible in `npm run security:rust` and require upstream migration or a documented maintenance plan.

## Applied security controls

Provider requests validate HTTP(S) URLs and provider identity. Media subprocess arguments terminate URL option parsing, disable yt-dlp user configuration/plugins and quote postprocessor metadata. Local conversions restrict FFmpeg protocols. Provider text is React-escaped; the WebView is restricted to the app origin and uses a content security policy.

Android job identifiers cannot traverse scratch paths, and scratch exports cannot read arbitrary private files. Updates use trusted HTTPS destinations, remove credentials before crossing the GitHub API trust boundary, cap downloads, and verify package identity and the installed signing certificate before installation. Backups and release cleartext traffic are disabled. The browser development API accepts only same-origin loopback requests and validates file/process inputs.

Executable setup downloads are verified against upstream yt-dlp SHA-256 sums and promoted atomically. Maintainer-supplied existing/PATH binaries remain trusted executable inputs. APK/native engine provenance and media-parser vulnerabilities need ongoing review.

## Verification

The frontend production build and TypeScript checks passed. Full frontend tests passed (178 tests), focused Rust tests passed (16 tests), isolated Android security tests passed (6 tests), and scanner tests passed (5 tests). The npm advisory audit reported zero advisories. The Rust OSV audit remains intentionally failing on the seven distinct upstream advisories described above (eight returned IDs because the GLib issue has an alias).

An unsigned optimized Android release build is being verified. See [APP_SIZE.md](APP_SIZE.md) for the measured baseline and final result. Device smoke tests for downloads, conversion, cancellation, SAF export and signed update installation remain necessary before a public release.
