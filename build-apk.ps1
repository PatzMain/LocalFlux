<#
.SYNOPSIS
    Fast Local Android Build Pipeline for LocalFlux
.DESCRIPTION
    Builds, optimizes, and signs LocalFlux APK locally in ~45-60s with smart Rust input caching.
.PARAMETER SkipFrontend
    Skip compiling frontend TypeScript/Vite bundle.
.PARAMETER SkipRust
    Skip recompiling native Rust static/shared library.
.PARAMETER SkipSign
    Skip APK zipalign and apksigner signing.
.PARAMETER Publish
    Automatically invoke node ./scripts/publish-release.mjs after build succeeds.
.PARAMETER ForceRust
    Force recompilation of Rust library even if input hash has not changed.
#>
[CmdletBinding()]
param(
    [switch]$SkipFrontend,
    [switch]$SkipRust,
    [switch]$SkipSign,
    [switch]$Publish,
    [switch]$ForceRust
)

$ErrorActionPreference = "Stop"
$StartTime = Get-Date

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = $ScriptDir
$CacheDir = Join-Path $ProjectRoot ".cache"
$DistApkDir = Join-Path $ProjectRoot "dist-apk"
$SrcTauriDir = Join-Path $ProjectRoot "src-tauri"
$AndroidProjectDir = Join-Path $SrcTauriDir "gen\android"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "         LocalFlux 100% Local Release Pipeline             " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# ---------------------------------------------------------------------------
# 1. Auto-detect Environment (JAVA_HOME, ANDROID_HOME, NDK_HOME, Build Tools)
# ---------------------------------------------------------------------------
Write-Host "[1/5] Resolving build toolchain..." -ForegroundColor Yellow

# JAVA_HOME
if (-not $env:JAVA_HOME -or -not (Test-Path $env:JAVA_HOME)) {
    $candidateJdks = @(
        "C:\Program Files\Microsoft\jdk-17*",
        "C:\Program Files\Eclipse Adoptium\jdk-17*",
        "C:\Program Files\Java\jdk-17*",
        "C:\Program Files\Android\Android Studio\jbr"
    )
    foreach ($pattern in $candidateJdks) {
        $found = Get-Item $pattern -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found -and (Test-Path $found.FullName)) {
            $env:JAVA_HOME = $found.FullName
            break
        }
    }
}
if (-not $env:JAVA_HOME -or -not (Test-Path $env:JAVA_HOME)) {
    Write-Error "JAVA_HOME (JDK 17+) could not be resolved. Please set JAVA_HOME."
}
Write-Host "  -> JAVA_HOME: $env:JAVA_HOME" -ForegroundColor Gray

# ANDROID_HOME
if (-not $env:ANDROID_HOME -or -not (Test-Path $env:ANDROID_HOME)) {
    if ($env:ANDROID_SDK_ROOT -and (Test-Path $env:ANDROID_SDK_ROOT)) {
        $env:ANDROID_HOME = $env:ANDROID_SDK_ROOT
    } elseif (Test-Path "$env:LOCALAPPDATA\Android\Sdk") {
        $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
    }
}
if (-not $env:ANDROID_HOME -or -not (Test-Path $env:ANDROID_HOME)) {
    Write-Error "ANDROID_HOME could not be resolved. Please set ANDROID_HOME or ANDROID_SDK_ROOT."
}
Write-Host "  -> ANDROID_HOME: $env:ANDROID_HOME" -ForegroundColor Gray

# NDK_HOME
if (-not $env:NDK_HOME -or -not (Test-Path $env:NDK_HOME)) {
    $ndkDir = Join-Path $env:ANDROID_HOME "ndk"
    if (Test-Path $ndkDir) {
        $highestNdk = Get-ChildItem $ndkDir | Sort-Object Name -Descending | Select-Object -First 1
        if ($highestNdk) {
            $env:NDK_HOME = $highestNdk.FullName
            $env:ANDROID_NDK_HOME = $highestNdk.FullName
        }
    }
}
if ($env:NDK_HOME) {
    Write-Host "  -> NDK_HOME: $env:NDK_HOME" -ForegroundColor Gray
}

# Locate Build Tools (zipalign, apksigner)
$buildToolsDir = Join-Path $env:ANDROID_HOME "build-tools"
if (-not (Test-Path $buildToolsDir)) {
    Write-Error "Android build-tools directory not found in $buildToolsDir."
}
$latestBuildTools = Get-ChildItem $buildToolsDir | Sort-Object Name -Descending | Select-Object -First 1
if (-not $latestBuildTools) {
    Write-Error "No Android build-tools version found under $buildToolsDir."
}
$BuildToolsPath = $latestBuildTools.FullName
$ZipAlign = Join-Path $BuildToolsPath "zipalign.exe"
$ApkSigner = Join-Path $BuildToolsPath "apksigner.bat"

if (-not (Test-Path $ZipAlign)) {
    Write-Error "zipalign.exe not found in $BuildToolsPath."
}
if (-not (Test-Path $ApkSigner)) {
    Write-Error "apksigner.bat not found in $BuildToolsPath."
}
Write-Host "  -> Build-Tools: $BuildToolsPath" -ForegroundColor Gray

# Read Project Version & Name from package.json
$pkgJsonPath = Join-Path $ProjectRoot "package.json"
$pkgJson = Get-Content $pkgJsonPath -Raw | ConvertFrom-Json
$AppVersion = $pkgJson.version
$AppName = "LocalFlux"
Write-Host "  -> Target: $AppName v$AppVersion (arm64-v8a)" -ForegroundColor Gray

# ---------------------------------------------------------------------------
# 2. Frontend Build (tsc & vite)
# ---------------------------------------------------------------------------
Write-Host "`n[2/5] Frontend compilation..." -ForegroundColor Yellow
$DistDir = Join-Path $ProjectRoot "dist"
if ($SkipFrontend) {
    Write-Host "  -> -SkipFrontend flag specified: bypassing frontend compilation." -ForegroundColor Green
} else {
    Write-Host "  -> Running npm run build (tsc + vite)..." -ForegroundColor Cyan
    $npmCmd = if (Get-Command "npm.cmd" -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }
    & cmd.exe /c "$npmCmd run build"
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Frontend compilation failed with exit code $LASTEXITCODE"
    }
    Write-Host "  -> Frontend build completed." -ForegroundColor Green
}

# ---------------------------------------------------------------------------
# 3. Smart Rust Input Hash Stamp & Native Compilation
# ---------------------------------------------------------------------------
Write-Host "`n[3/5] Inspecting Rust & frontend inputs & hash stamp..." -ForegroundColor Yellow

if (-not (Test-Path $CacheDir)) {
    New-Item -ItemType Directory -Path $CacheDir -Force | Out-Null
}
$StampFile = Join-Path $CacheDir "rust-build-stamp.sha"
$TargetSo = Join-Path $AndroidProjectDir "app\src\main\jniLibs\arm64-v8a\liblocalflux_lib.so"
$ReleaseCargoSo = Join-Path $SrcTauriDir "target\aarch64-linux-android\release\liblocalflux_lib.so"

# Compute hash of src-tauri/src/, Cargo.toml, Cargo.lock, and dist/
$hasher = [System.Security.Cryptography.SHA256]::Create()
$allRustFiles = Get-ChildItem -Path (Join-Path $SrcTauriDir "src") -Recurse -File | Sort-Object FullName
$cargoTomlFile = Join-Path $SrcTauriDir "Cargo.toml"
$cargoLockFile = Join-Path $SrcTauriDir "Cargo.lock"

$hashFiles = @()
$tauriConfFile = Join-Path $SrcTauriDir "tauri.conf.json"
$tauriAndroidConfFile = Join-Path $SrcTauriDir "tauri.android.conf.json"
if (Test-Path $cargoTomlFile) { $hashFiles += (Get-Item $cargoTomlFile) }
if (Test-Path $cargoLockFile) { $hashFiles += (Get-Item $cargoLockFile) }
if (Test-Path $tauriConfFile) { $hashFiles += (Get-Item $tauriConfFile) }
if (Test-Path $tauriAndroidConfFile) { $hashFiles += (Get-Item $tauriAndroidConfFile) }
$hashFiles += $allRustFiles
if (Test-Path $DistDir) {
    $hashFiles += (Get-ChildItem -Path $DistDir -Recurse -File | Sort-Object FullName)
}

$concatenatedBytes = [System.Collections.Generic.List[byte]]::new()
foreach ($file in $hashFiles) {
    $bytes = [System.IO.File]::ReadAllBytes($file.FullName)
    $concatenatedBytes.AddRange($bytes)
}
$currentRustHash = [System.BitConverter]::ToString($hasher.ComputeHash($concatenatedBytes.ToArray())) -replace '-'

$previousRustHash = ""
if (Test-Path $StampFile) {
    $previousRustHash = (Get-Content $StampFile -Raw).Trim()
}

# Ensure jniLibs dir exists
$targetJniDir = Join-Path $AndroidProjectDir "app\src\main\jniLibs\arm64-v8a"
if (-not (Test-Path $targetJniDir)) {
    New-Item -ItemType Directory -Path $targetJniDir -Force | Out-Null
}

# If release cargo .so exists, ensure it is copied to TargetSo if missing or newer
if (Test-Path $ReleaseCargoSo) {
    if ((-not (Test-Path $TargetSo)) -or ((Get-Item $ReleaseCargoSo).LastWriteTime -gt (Get-Item $TargetSo).LastWriteTime)) {
        Copy-Item -Path $ReleaseCargoSo -Destination $TargetSo -Force
        Write-Host "  -> Synced native library from $ReleaseCargoSo to $TargetSo" -ForegroundColor Gray
    }
}

$rustSoExists = (Test-Path $TargetSo)
$sourcesUnchanged = ($currentRustHash -eq $previousRustHash)

$shouldRebuildRust = $true
if ($SkipRust) {
    Write-Host "  -> -SkipRust flag specified: bypassing Rust compilation." -ForegroundColor Green
    $shouldRebuildRust = $false
} elseif ($ForceRust) {
    Write-Host "  -> -ForceRust flag specified: forcing Rust recompilation." -ForegroundColor Yellow
    $shouldRebuildRust = $true
} elseif ($sourcesUnchanged -and $rustSoExists) {
    Write-Host "  -> Inputs hash unchanged ($($currentRustHash.Substring(0, 12))...) and native .so exists." -ForegroundColor Green
    Write-Host "  -> Bypassing cargo build to save 30-45s!" -ForegroundColor Green
    $shouldRebuildRust = $false
} else {
    Write-Host "  -> Inputs modified or .so missing. Compilation required." -ForegroundColor Yellow
}

if ($shouldRebuildRust) {
    Write-Host "  -> Compiling Rust library for aarch64-linux-android with custom-protocol..." -ForegroundColor Cyan
    Push-Location $SrcTauriDir
    try {
        $env:TAURI_ENV_TARGET_TRIPLE = "aarch64-linux-android"
        $env:TAURI_CONFIG = '{"build":{"devUrl":null,"frontendDist":"../dist"}}'
        & cargo build --target aarch64-linux-android --release --features custom-protocol
        if ($LASTEXITCODE -ne 0) {
            Write-Error "cargo build failed with exit code $LASTEXITCODE"
        }
    } finally {
        Remove-Item env:TAURI_ENV_TARGET_TRIPLE -ErrorAction SilentlyContinue
        Remove-Item env:TAURI_CONFIG -ErrorAction SilentlyContinue
        Pop-Location
    }

    if (Test-Path $ReleaseCargoSo) {
        Copy-Item -Path $ReleaseCargoSo -Destination $TargetSo -Force
        Write-Host "  -> Copied fresh .so to $TargetSo" -ForegroundColor Gray
    }
    Set-Content -Path $StampFile -Value $currentRustHash -Force
}

# ---------------------------------------------------------------------------
# 4. Gradle Assembly
# ---------------------------------------------------------------------------
Write-Host "`n[4/5] Assembling Android release APK via Gradle..." -ForegroundColor Yellow
Push-Location $AndroidProjectDir
try {
    $gradlew = Join-Path $AndroidProjectDir "gradlew.bat"
    & cmd.exe /c "`"$gradlew`" assembleArm64Release --no-daemon"
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Gradle assembly failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

$unsignedApkPath = Join-Path $AndroidProjectDir "app\build\outputs\apk\arm64\release\app-arm64-release-unsigned.apk"
if (-not (Test-Path $unsignedApkPath)) {
    Write-Error "Expected unsigned APK not found at $unsignedApkPath"
}
Write-Host "  -> Unsigned APK generated successfully." -ForegroundColor Green

# ---------------------------------------------------------------------------
# 5. Keystore Resolution, Zipalign & Apksigner Signing
# ---------------------------------------------------------------------------
Write-Host "`n[5/5] Aligning, signing & packaging release artifacts..." -ForegroundColor Yellow

if (-not (Test-Path $DistApkDir)) {
    New-Item -ItemType Directory -Path $DistApkDir -Force | Out-Null
}

$FinalVersionApk = Join-Path $DistApkDir "$AppName-v$AppVersion.apk"
$FinalReleaseApk = Join-Path $DistApkDir "$AppName-release.apk"

# Prune older historical APKs to ensure dist-apk/ only retains the latest release artifacts (Catalyst Mobile pattern)
Get-ChildItem -Path $DistApkDir -Filter "*.apk" -File -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.FullName -ne $FinalVersionApk -and $_.FullName -ne $FinalReleaseApk) {
        Write-Host "  -> Pruned stale historical build: $($_.Name)" -ForegroundColor DarkGray
        Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
    }
}

if ($SkipSign) {
    Write-Host "  -> -SkipSign flag specified: skipping alignment and signing." -ForegroundColor Yellow
    Copy-Item -Path $unsignedApkPath -Destination $FinalVersionApk -Force
    Copy-Item -Path $unsignedApkPath -Destination $FinalReleaseApk -Force
} else {
    # Resolve Keystore
    $KeystoreDir = Join-Path $ProjectRoot ".keystore"
    $ProjectKeystore = Join-Path $KeystoreDir "release.keystore"
    $DebugKeystore = Join-Path $env:USERPROFILE ".android\debug.keystore"
    
    $KeyPath = ""
    $KeyAlias = ""
    $KeyPass = ""

    if ($env:KEYSTORE_PATH -and (Test-Path $env:KEYSTORE_PATH)) {
        $KeyPath = $env:KEYSTORE_PATH
        $KeyAlias = if ($env:KEYSTORE_ALIAS) { $env:KEYSTORE_ALIAS } else { "localflux" }
        $KeyPass = if ($env:KEYSTORE_PASS) { $env:KEYSTORE_PASS } else { "localflux" }
        Write-Host "  -> Using user specified keystore: $KeyPath" -ForegroundColor Gray
    } elseif (Test-Path $ProjectKeystore) {
        $KeyPath = $ProjectKeystore
        $KeyAlias = "localflux"
        $KeyPass = "localflux"
        Write-Host "  -> Using existing local project release keystore: $KeyPath" -ForegroundColor Gray
    } else {
        # Auto-generate local project release keystore
        if (-not (Test-Path $KeystoreDir)) {
            New-Item -ItemType Directory -Path $KeystoreDir -Force | Out-Null
        }
        $KeyTool = Join-Path $env:JAVA_HOME "bin\keytool.exe"
        if (Test-Path $KeyTool) {
            $KeyPath = $ProjectKeystore
            $KeyAlias = "localflux"
            $KeyPass = "localflux"
            Write-Host "  -> Generating local project release keystore at $KeyPath..." -ForegroundColor Cyan
            & $KeyTool -genkeypair -v -keystore $KeyPath -alias $KeyAlias -keyalg RSA -keysize 2048 -validity 10000 -storepass $KeyPass -keypass $KeyPass -dname "CN=LocalFlux, OU=Release, O=LocalFlux, L=Local, ST=Local, C=US"
            if ($LASTEXITCODE -ne 0 -or -not (Test-Path $KeyPath)) {
                Write-Warning "keytool failed to generate release keystore. Attempting debug keystore fallback."
                $KeyPath = ""
            }
        }
        if ((-not $KeyPath -or -not (Test-Path $KeyPath)) -and (Test-Path $DebugKeystore)) {
            $KeyPath = $DebugKeystore
            $KeyAlias = "androiddebugkey"
            $KeyPass = "android"
            Write-Host "  -> Using developer debug keystore fallback: $KeyPath" -ForegroundColor Gray
        }
    }

    $alignedApkPath = Join-Path $AndroidProjectDir "app\build\outputs\apk\arm64\release\app-arm64-release-aligned.apk"
    $signedApkPath = Join-Path $AndroidProjectDir "app\build\outputs\apk\arm64\release\app-arm64-release-signed.apk"

    # Zipalign
    if (Test-Path $alignedApkPath) { Remove-Item $alignedApkPath -Force }
    Write-Host "  -> Executing zipalign..." -ForegroundColor Cyan
    & $ZipAlign -f -p 4 $unsignedApkPath $alignedApkPath
    if ($LASTEXITCODE -ne 0) {
        Write-Error "zipalign failed with exit code $LASTEXITCODE"
    }

    # Apksigner
    if (Test-Path $signedApkPath) { Remove-Item $signedApkPath -Force }
    Write-Host "  -> Executing apksigner..." -ForegroundColor Cyan
    & cmd.exe /c "`"$ApkSigner`" sign --ks `"$KeyPath`" --ks-key-alias `"$KeyAlias`" --ks-pass `"pass:$KeyPass`" --out `"$signedApkPath`" `"$alignedApkPath`""
    if ($LASTEXITCODE -ne 0) {
        Write-Error "apksigner sign failed with exit code $LASTEXITCODE"
    }

    # Verify Signature
    & cmd.exe /c "`"$ApkSigner`" verify --verbose `"$signedApkPath`""
    if ($LASTEXITCODE -ne 0) {
        Write-Error "apksigner verify failed with exit code $LASTEXITCODE"
    }

    Copy-Item -Path $signedApkPath -Destination $FinalVersionApk -Force
    Copy-Item -Path $signedApkPath -Destination $FinalReleaseApk -Force
}

# ---------------------------------------------------------------------------
# Build Artifact Summary & Checksums
# ---------------------------------------------------------------------------
$EndTime = Get-Date
$Duration = [math]::Round(($EndTime - $StartTime).TotalSeconds, 1)

Write-Host "`n==========================================================" -ForegroundColor Green
Write-Host "           BUILD SUCCESSFUL (Duration: ${Duration}s)       " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green

$versionApkItem = Get-Item $FinalVersionApk
$releaseApkItem = Get-Item $FinalReleaseApk

$versionApkHash = (Get-FileHash -Path $FinalVersionApk -Algorithm SHA256).Hash.ToLower()
$releaseApkHash = (Get-FileHash -Path $FinalReleaseApk -Algorithm SHA256).Hash.ToLower()
$versionSizeMb = [math]::Round($versionApkItem.Length / 1MB, 2)

Write-Host "Artifacts written to dist-apk/:" -ForegroundColor White
Write-Host "  - $(Split-Path $FinalVersionApk -Leaf) (${versionSizeMb} MB)" -ForegroundColor Cyan
Write-Host "    SHA-256: $versionApkHash" -ForegroundColor Gray
Write-Host "  - $(Split-Path $FinalReleaseApk -Leaf) (${versionSizeMb} MB)" -ForegroundColor Cyan
Write-Host "    SHA-256: $releaseApkHash" -ForegroundColor Gray

# ---------------------------------------------------------------------------
# Publish hook
# ---------------------------------------------------------------------------
if ($Publish) {
    Write-Host "`n[Publish] Invoking release publisher (scripts/publish-release.mjs)..." -ForegroundColor Yellow
    $publisherScript = Join-Path $ProjectRoot "scripts\publish-release.mjs"
    & node $publisherScript
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Publish release script failed with exit code $LASTEXITCODE"
    }
}
