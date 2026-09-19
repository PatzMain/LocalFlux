---
name: release
description: Update application version, record patch notes, assemble local signed APK, and publish release via npm run release.
---

# /release

When this command is executed:

1. **Preflight Git Check**:
   - Check `git status`. If there are unstaged or uncommitted code changes, stage and commit them logically before proceeding.

2. **Version Update & Changelog**:
   - Determine target version (e.g. bump patch/minor/major) across:
     - `package.json`
     - `src-tauri/Cargo.toml`
     - `src-tauri/tauri.conf.json`
   - Record latest release notes in `CHANGELOG.md`.
   - Run `node ./scripts/bump-version.mjs <patch|minor|major>` to synchronize all configs atomically.
   - Stage and commit: `git commit -m "chore(release): bump version to v<version>"`.

3. **Assemble Local Signed APK & Publish (`npm run release`)**:
   - **No GitHub Workflows**: All cloud GitHub Actions CI release workflows have been decommissioned. Releases compile and publish 100% locally.
   - **Order of Operations**:
     1. Remind the user to run `git push` to push the commit to GitHub.
     2. Run `npm run release` (which runs `powershell -ExecutionPolicy Bypass -File .\build-apk.ps1 -Publish`).
     3. **Background Task Monitoring**:
        - When the build command runs in the background, **NEVER poll or loop on `manage_task`**.
        - Rely on the reactive task completion notification, or use the `schedule` tool if a reminder or liveness check is specifically needed.
     4. The command compiles the web assets, builds native Android binaries, signs the APK with `.keystore/release.keystore` (v2 & v3 schemes), and immediately executes `node ./scripts/publish-release.mjs` to upload `LocalFlux-v<version>.apk` and `LocalFlux-release.apk` with streaming telemetry and SHA-256 checksums.
     5. All app users will automatically receive the update prompt in-app via the in-app updater.
