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
   - Stage and commit: `git commit -m "chore(release): bump version to v<version>"`.

3. **Assemble Local Signed APK**:
   - Run `powershell -ExecutionPolicy Bypass -File .\build-apk.ps1` (or `cmd.exe /c npm run build:apk`).
   - **Background Task Monitoring**:
     - When the build command runs in the background, **NEVER poll or loop on `manage_task`**.
     - Rely on the reactive task completion notification, or use the `schedule` tool if a reminder or liveness check is specifically needed.
   - Verify the signed APK output in `dist-apk/LocalFlux-v<version>.apk`.

4. **Publish Release (`npm run release`)**:
   - **No GitHub Workflows**: All CI workflows have been decommissioned. No cloud runners exist.
   - **Order of Operations**:
     1. Remind the user to run `git push origin main` to push the commit to GitHub.
     2. Run `npm run release` (or `node ./scripts/publish-release.mjs`) to upload `LocalFlux-v<version>.apk` and `LocalFlux-release.apk` with streaming progress and SHA-256 checksums.
     3. All app users will automatically receive the update prompt in-app.
