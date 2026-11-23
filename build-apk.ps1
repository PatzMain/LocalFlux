[CmdletBinding()]
param(
    [switch]$SkipFrontend,
    [switch]$SkipRust,
    [switch]$SkipSign,
    [switch]$Publish,
    [switch]$CheckType,
    [switch]$ForceRust,
    [switch]$IncludeArmv7
)

$ErrorActionPreference = 'Stop'
$totalSw = [System.Diagnostics.Stopwatch]::StartNew()

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "   Building LocalFlux APK (Android)       " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

# Helper to execute native tools with strict exit code checking and timing telemetry
function Invoke-NativeCommand {
    param(
        [string]$Description,
        [scriptblock]$Command
    )
    Write-Host "`n$Description" -ForegroundColor Yellow
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    & $Command
    $exitCode = $LASTEXITCODE
    $sw.Stop()
    if ($exitCode -ne 0) {
        throw "$Description failed with exit code $exitCode (after $([math]::Round($sw.Elapsed.TotalSeconds, 2))s)"
    }
    Write-Host "  Completed in $([math]::Round($sw.Elapsed.TotalSeconds, 2))s" -ForegroundColor DarkGray
}

# Auto-detect JAVA_HOME if not already set or invalid
if (-not $env:JAVA_HOME -or -not (Test-Path "$env:JAVA_HOME\bin\javac.exe")) {
    $javaCandidates = @(
        "C:\Program Files\Microsoft\jdk-17.0.20.8-hotspot",
        "C:\Program Files\Eclipse Adoptium\jdk-17.0.10.7-hotspot",
        "C:\Program Files\Java\jdk-17"
    )
    foreach ($c in $javaCandidates) {
        if (Test-Path "$c\bin\javac.exe") {
            $env:JAVA_HOME = $c
            break
        }
    }
}

# Auto-detect ANDROID_HOME if not set or invalid
if (-not $env:ANDROID_HOME -or -not (Test-Path $env:ANDROID_HOME)) {
    if ($env:LOCALAPPDATA -and (Test-Path "$env:LOCALAPPDATA\Android\Sdk")) {
        $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
    } elseif (Test-Path "C:\Users\Patz\AppData\Local\Android\Sdk") {
        $env:ANDROID_HOME = "C:\Users\Patz\AppData\Local\Android\Sdk"
    }
}

# Auto-detect NDK_HOME if not set or invalid
if (-not $env:NDK_HOME -or -not (Test-Path $env:NDK_HOME)) {
    if (Test-Path "$env:ANDROID_HOME\ndk\26.3.11579264") {
        $env:NDK_HOME = "$env:ANDROID_HOME\ndk\26.3.11579264"
    } elseif (Test-Path "$env:ANDROID_HOME\ndk") {
        $latestNdk = Get-ChildItem "$env:ANDROID_HOME\ndk" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
        if ($latestNdk) {
            $env:NDK_HOME = $latestNdk.FullName
        }
    }
}

$ndkBin = "$env:NDK_HOME\toolchains\llvm\prebuilt\windows-x86_64\bin"
$env:PATH = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\cmdline-tools\latest\bin;$env:PATH"

# Auto-detect sccache for Rust compilation caching
if (Get-Command "sccache" -ErrorAction SilentlyContinue) {
    $env:RUSTC_WRAPPER = "sccache"
    Write-Host "  Using sccache for Rust compilation acceleration" -ForegroundColor Green
}

# NDK compiler toolchain for Rust aarch64 with LLD linker acceleration
$env:CC_aarch64_linux_android = "$ndkBin\aarch64-linux-android24-clang.cmd"
$env:CXX_aarch64_linux_android = "$ndkBin\aarch64-linux-android24-clang++.cmd"
$env:AR_aarch64_linux_android = "$ndkBin\llvm-ar.exe"
$env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = "$ndkBin\aarch64-linux-android24-clang.cmd"
# Android 15/16 16KB page size alignment + LLD linker acceleration
$env:CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS = "-C link-arg=-fuse-ld=lld -C link-arg=-Wl,-z,max-page-size=16384"

if ($IncludeArmv7) {
    $env:CC_armv7_linux_androideabi = "$ndkBin\armv7a-linux-androideabi24-clang.cmd"
    $env:CXX_armv7_linux_androideabi = "$ndkBin\armv7a-linux-androideabi24-clang++.cmd"
    $env:AR_armv7_linux_androideabi = "$ndkBin\llvm-ar.exe"
    $env:CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER = "$ndkBin\armv7a-linux-androideabi24-clang.cmd"
    $env:CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_RUSTFLAGS = "-C link-arg=-fuse-ld=lld"
}

$root = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }

# 1. Build Vite frontend
if (-not $SkipFrontend) {
    Set-Location "$root"
    Invoke-NativeCommand "[1/4] Compiling React/TypeScript Frontend..." {
        if ($CheckType) {
            cmd.exe /c npm run build
        } else {
            if (Test-Path "$root\node_modules\.bin\vite.cmd") {
                cmd.exe /c ".\node_modules\.bin\vite.cmd build"
            } else {
                cmd.exe /c npx vite build
            }
        }
    }
} else {
    Write-Host "`n[1/4] Skipping Frontend build (-SkipFrontend active)" -ForegroundColor DarkGray
}

# 2. Compile native Rust backend library
$soSource = "$root\src-tauri\target\aarch64-linux-android\release\liblocalflux_lib.so"
$jniDest = "$root\src-tauri\gen\android\app\src\main\jniLibs\arm64-v8a"
$cacheDir = "$root\.cache"
$stampFile = "$cacheDir\rust-build-stamp.sha"

if (-not $SkipRust) {
    # Compute change-detection stamp for Rust sources
    $filesToHash = @()
    $rustSrcDir = "$root\src-tauri\src"
    if (Test-Path $rustSrcDir) {
        $filesToHash += Get-ChildItem -Path $rustSrcDir -Recurse -File | Sort-Object FullName
    }
    $cargoToml = "$root\src-tauri\Cargo.toml"
    if (Test-Path $cargoToml) {
        $filesToHash += Get-Item $cargoToml
    }
    $cargoLock = "$root\src-tauri\Cargo.lock"
    if (Test-Path $cargoLock) {
        $filesToHash += Get-Item $cargoLock
    }
    $distDir = "$root\dist"
    if (Test-Path $distDir) {
        $filesToHash += Get-ChildItem -Path $distDir -Recurse -File | Sort-Object FullName
    }

    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    $hashStrings = @()
    foreach ($f in $filesToHash) {
        $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
        # Normalize Cargo.toml and Cargo.lock to strip crate version so routine releases reuse precompiled Rust binary
        if ($f.FullName -eq $cargoToml) {
            $content = [System.IO.File]::ReadAllText($f.FullName)
            $content = $content -replace '(?m)^\s*version\s*=\s*"[^"]+"\s*$', ''
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($content)
        } elseif ($f.FullName -eq $cargoLock) {
            $content = [System.IO.File]::ReadAllText($f.FullName)
            $content = $content -replace '(?m)(name\s*=\s*"localflux"\s*\r?\n\s*)version\s*=\s*"[^"]+"', '$1'
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($content)
        }
        $fileHash = [System.BitConverter]::ToString($sha256.ComputeHash($bytes)) -replace '-'
        $relPath = $f.FullName.Substring($root.Length).Replace('\', '/')
        $hashStrings += "$($relPath):$($fileHash)"
    }
    $combinedBytes = [System.Text.Encoding]::UTF8.GetBytes(($hashStrings -join "`n"))
    $currentStamp = ([System.BitConverter]::ToString($sha256.ComputeHash($combinedBytes)) -replace '-').ToLowerInvariant()

    $prevStamp = if (Test-Path $stampFile) { (Get-Content $stampFile -Raw).Trim() } else { $null }
    $canSkipRust = (-not $ForceRust) -and ($prevStamp -eq $currentStamp) -and (Test-Path $soSource)

    if ($canSkipRust) {
        Write-Host "`n[2/4] Rust native library is up to date, skipping recompilation." -ForegroundColor Green
    } else {
        Set-Location "$root\src-tauri"
        Invoke-NativeCommand "[2/4] Compiling Rust Native Library for Android (aarch64)..." {
            cargo build --package localflux --target aarch64-linux-android --features "custom-protocol" --lib --release
        }

        if (-not (Test-Path $cacheDir)) {
            New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
        }
        Set-Content -Path $stampFile -Value $currentStamp -NoNewline -Encoding ASCII
    }

    if (-not (Test-Path $jniDest)) {
        New-Item -ItemType Directory -Force -Path $jniDest | Out-Null
    }
    Copy-Item -Force $soSource "$jniDest\liblocalflux_lib.so"

    if ($IncludeArmv7) {
        Set-Location "$root\src-tauri"
        Invoke-NativeCommand "[2b/4] Compiling Rust Native Library for Android (armv7 32-bit)..." {
            cargo build --package localflux --target armv7-linux-androideabi --features "custom-protocol" --lib --release
        }
        $soArmv7 = "$root\src-tauri\target\armv7-linux-androideabi\release\liblocalflux_lib.so"
        $jniDestArmv7 = "$root\src-tauri\gen\android\app\src\main\jniLibs\armeabi-v7a"
        if (-not (Test-Path $jniDestArmv7)) {
            New-Item -ItemType Directory -Force -Path $jniDestArmv7 | Out-Null
        }
        Copy-Item -Force $soArmv7 "$jniDestArmv7\liblocalflux_lib.so"
    }
} else {
    Write-Host "`n[2/4] Skipping Rust compilation (-SkipRust active)" -ForegroundColor DarkGray
}

# Extract dynamic version from package.json
$pkgJson = Get-Content "$root\package.json" -Raw | ConvertFrom-Json
$version = $pkgJson.version

# Compute integer versionCode from semver (e.g. 0.1.3 -> 103)
$vParts = $version.Split('.')
$vMajor = [int]$vParts[0]
$vMinor = if ($vParts.Length -gt 1) { [int]$vParts[1] } else { 0 }
$vPatch = if ($vParts.Length -gt 2) { [int]$vParts[2].Split('-')[0] } else { 0 }
$versionCode = ($vMajor * 10000) + ($vMinor * 100) + $vPatch
if ($versionCode -le 0) { $versionCode = 1 }

# Synchronize tauri.properties for Android build
$tauriPropPath = "$root\src-tauri\gen\android\app\tauri.properties"
$tauriPropContent = @"
// THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.
tauri.android.versionName=$version
tauri.android.versionCode=$versionCode
"@
Set-Content -Path $tauriPropPath -Value $tauriPropContent -Encoding ASCII
Write-Host "`nTarget Version: $version (versionCode: $versionCode)" -ForegroundColor Cyan

# Synchronize tauri.settings.gradle and app/tauri.build.gradle.kts from Cargo.lock + Cargo registry
# Prevents ClassNotFoundException crashes on startup (e.g. ShellPlugin, FsPlugin, DialogPlugin)
$cargoLockPath = "$root\src-tauri\Cargo.lock"
$cargoHome = if ($env:CARGO_HOME -and (Test-Path $env:CARGO_HOME)) { $env:CARGO_HOME } else { Join-Path $env:USERPROFILE ".cargo" }
$registrySrcRoot = Join-Path $cargoHome "registry\src"
$registryIndexDirs = if (Test-Path $registrySrcRoot) {
    Get-ChildItem -Path $registrySrcRoot -Directory -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending
} else { @() }

if ((Test-Path $cargoLockPath) -and ($registryIndexDirs.Count -gt 0)) {
    $lockRaw = Get-Content $cargoLockPath -Raw
    $crateVersions = @{}
    foreach ($m in [regex]::Matches($lockRaw, 'name\s*=\s*"(tauri|tauri-plugin-[a-z0-9-]+)"\r?\nversion\s*=\s*"([^"]+)"')) {
        $cName = $m.Groups[1].Value
        $cVer = $m.Groups[2].Value
        if (-not $crateVersions.ContainsKey($cName)) {
            $crateVersions[$cName] = $cVer
        }
    }

    # Verify every .plugin(tauri_plugin_*::init()) in src-tauri/src/lib.rs is accounted for
    $libRsPath = "$root\src-tauri\src\lib.rs"
    $requiredPlugins = New-Object System.Collections.Generic.List[string]
    if (Test-Path $libRsPath) {
        $libRaw = Get-Content $libRsPath -Raw
        foreach ($pm in [regex]::Matches($libRaw, 'tauri_plugin_([a-z0-9_]+)::init\(')) {
            $pluginCrate = "tauri-plugin-" + ($pm.Groups[1].Value -replace '_', '-')
            if (-not $requiredPlugins.Contains($pluginCrate)) {
                $requiredPlugins.Add($pluginCrate)
            }
        }
    }

    $settingsLines = New-Object System.Collections.Generic.List[string]
    $settingsLines.Add("// THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.")
    $gradleDeps = New-Object System.Collections.Generic.List[string]
    $gradleDeps.Add("// THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.")
    $gradleDeps.Add("val implementation by configurations")
    $gradleDeps.Add("dependencies {")
    $gradleDeps.Add('  implementation("androidx.lifecycle:lifecycle-process:2.10.0")')

    function Resolve-CargoCrateDir([string]$crateName, [string]$crateVer) {
        foreach ($idxDir in $registryIndexDirs) {
            $candidate = Join-Path $idxDir.FullName "$crateName-$crateVer"
            if (Test-Path $candidate) { return $candidate }
        }
        return $null
    }

    if ($crateVersions.ContainsKey("tauri")) {
        $tauriDir = Resolve-CargoCrateDir "tauri" $crateVersions["tauri"]
        $tauriAndroidDir = if ($tauriDir) { Join-Path $tauriDir "mobile\android" } else { $null }
        if (-not $tauriAndroidDir -or -not (Test-Path $tauriAndroidDir)) {
            throw "Unable to locate tauri-android module for tauri-$($crateVersions['tauri']) in $registrySrcRoot"
        }
        $escaped = $tauriAndroidDir.Replace('\', '\\')
        $settingsLines.Add("include ':tauri-android'")
        $settingsLines.Add("project(':tauri-android').projectDir = new File(`"$escaped`")")
        $gradleDeps.Add('  implementation(project(":tauri-android"))')
    } else {
        throw "Could not resolve 'tauri' version from $cargoLockPath"
    }

    $syncedAndroidPlugins = New-Object System.Collections.Generic.List[string]
    $pluginCrates = $crateVersions.Keys | Where-Object { $_ -like "tauri-plugin-*" } | Sort-Object
    foreach ($pluginCrate in $pluginCrates) {
        $pDir = Resolve-CargoCrateDir $pluginCrate $crateVersions[$pluginCrate]
        $pAndroidDir = if ($pDir) { Join-Path $pDir "android" } else { $null }
        $hasGradleBuild = $pAndroidDir -and (
            (Test-Path (Join-Path $pAndroidDir "build.gradle.kts")) -or
            (Test-Path (Join-Path $pAndroidDir "build.gradle"))
        )
        if ($hasGradleBuild) {
            $escaped = $pAndroidDir.Replace('\', '\\')
            $settingsLines.Add("include ':$pluginCrate'")
            $settingsLines.Add("project(':$pluginCrate').projectDir = new File(`"$escaped`")")
            $gradleDeps.Add("  implementation(project(`":$pluginCrate`"))")
            $syncedAndroidPlugins.Add($pluginCrate)
        } elseif ($requiredPlugins.Contains($pluginCrate) -and $pAndroidDir -and (Test-Path $pAndroidDir)) {
            throw "Required Tauri Android plugin '$pluginCrate' has an android directory without a Gradle build file: $pAndroidDir"
        }
    }

    foreach ($reqPlugin in $requiredPlugins) {
        if (-not $crateVersions.ContainsKey($reqPlugin)) {
            throw "Plugin '$reqPlugin' is initialized in src-tauri/src/lib.rs but missing from src-tauri/Cargo.lock"
        }
        $pDir = Resolve-CargoCrateDir $reqPlugin $crateVersions[$reqPlugin]
        if ($pDir -and (Test-Path (Join-Path $pDir "android")) -and (-not $syncedAndroidPlugins.Contains($reqPlugin))) {
            throw "Required Tauri Android plugin '$reqPlugin' was not synced into tauri.settings.gradle!"
        }
    }

    $gradleDeps.Add("}")

    $tauriSettingsFile = "$root\src-tauri\gen\android\tauri.settings.gradle"
    $tauriBuildGradleFile = "$root\src-tauri\gen\android\app\tauri.build.gradle.kts"
    Set-Content -Path $tauriSettingsFile -Value ($settingsLines -join "`n") -Encoding ASCII
    Set-Content -Path $tauriBuildGradleFile -Value ($gradleDeps -join "`n") -Encoding ASCII
    Write-Host "  Synced Tauri Android Gradle plugins: $($pluginCrates -join ', ')" -ForegroundColor Green
} else {
    Write-Warning "Cargo.lock or Cargo registry not found; skipping automatic Tauri Android plugin sync."
}

# 3. Assemble Android Release APK via Gradle with build cache & parallel workers
Set-Location "$root\src-tauri\gen\android"
$gradleArgs = @(
    ":app:assembleRelease",
    "--build-cache",
    "--parallel",
    "--daemon",
    "-PversionName=$version",
    "-PversionCode=$versionCode",
    "-x", "lintVitalRelease",
    "-x", "lintVitalAnalyzeRelease",
    "-x", "checkReleaseDuplicateClasses",
    "-x", "checkReleaseAarMetadata"
)
if ($SkipSign) { $gradleArgs += "-PunsignedRelease=true" }
if ($IncludeArmv7) { $gradleArgs += "-PincludeArmv7=true" }

Invoke-NativeCommand "[3/4] Packaging Android Release APK with Gradle..." {
    & .\gradlew.bat @gradleArgs
}

# Copy output to dist-apk
$outDir = "$root\dist-apk"
if (-not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
}
$targetApk = "$outDir\LocalFlux-v$version.apk"
$releaseApk = "$root\src-tauri\gen\android\app\build\outputs\apk\release\app-release.apk"

if (-not (Test-Path $releaseApk)) {
    # Fallback checks across possible Gradle artifact output locations
    $candidates = @(
        "$root\src-tauri\gen\android\app\build\outputs\apk\release\app-release-unsigned.apk",
        "$root\src-tauri\gen\android\app\build\outputs\apk\arm64\release\app-arm64-release.apk",
        "$root\src-tauri\gen\android\app\build\outputs\apk\release\app-arm64-release.apk",
        "$root\src-tauri\gen\android\app\build\outputs\apk\release\app-arm64-v8a-release.apk"
    )
    foreach ($c in $candidates) {
        if (Test-Path $c) {
            $releaseApk = $c
            break
        }
    }
    if (-not (Test-Path $releaseApk)) {
        throw "Release APK was not generated at $releaseApk"
    }
}

# Prune older historical APKs to ensure dist-apk/ strictly contains only the latest release artifacts
Get-ChildItem -Path $outDir -Filter "*.apk" -File -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.FullName -ne $targetApk -and $_.FullName -ne "$outDir\LocalFlux-release.apk") {
        Write-Host "  -> Pruned stale historical build: $($_.Name)" -ForegroundColor DarkGray
        Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
    }
}

Copy-Item -Force $releaseApk $targetApk
Copy-Item -Force $releaseApk "$outDir\LocalFlux-release.apk"

# 4. Verify APK signature schemes and alignment
if (-not $SkipSign) {
    $buildTools = Get-ChildItem "$env:ANDROID_HOME\build-tools" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending
    $apksignerExe = $null
    foreach ($bt in $buildTools) {
        if (Test-Path "$($bt.FullName)\apksigner.bat") {
            $apksignerExe = "$($bt.FullName)\apksigner.bat"
            break
        }
    }

    if ($apksignerExe) {
        Invoke-NativeCommand "[4/4] Verifying APK Signatures & Alignment..." {
            & $apksignerExe verify --verbose "$targetApk"
        }
    } else {
        Write-Warning "apksigner.bat not found in $env:ANDROID_HOME\build-tools; skipping signature verification."
    }
} else {
    Write-Host "`n[4/4] Skipping APK signature verification (-SkipSign active)" -ForegroundColor DarkGray
}

$totalSw.Stop()
Set-Location "$root"
Write-Host "`n==========================================" -ForegroundColor Green
Write-Host " RELEASE BUILD SUCCESSFUL! ($([math]::Round($totalSw.Elapsed.TotalSeconds, 2))s total)" -ForegroundColor Green
Write-Host " APK Location: $targetApk" -ForegroundColor Green
Write-Host " Ready for Google Drive & Phone Installation" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green

if ($Publish) {
    Invoke-NativeCommand "[Auto-Publish] Publishing release to GitHub Releases via REST API..." {
        node "$root\scripts\publish-release.mjs"
    }
    Write-Host "`n🚀 Release published to GitHub Releases successfully!" -ForegroundColor Green
} else {
    Write-Host "`n👉 Tip: Run 'npm run release' or 'npm run release:publish' to upload directly to GitHub Releases in ~10s." -ForegroundColor DarkCyan
}
