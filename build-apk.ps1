[CmdletBinding()]
param(
    [switch]$SkipFrontend,
    [switch]$SkipRust,
    [switch]$SkipSign,
    [switch]$Publish,
    [switch]$CheckType,
    [switch]$ForceRust,
    [string]$BuildConfig = 'build.local.json',
    [string]$AndroidSdk,
    [string]$Jdk,
    [string]$Ndk,
    [string]$SizeBaseline
)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$originalLocation = Get-Location

function Invoke-NativeCommand {
    param([string]$Description, [scriptblock]$Command)
    Write-Host "`n$Description" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "$Description failed (exit $LASTEXITCODE)" }
}

try {
    Set-Location -LiteralPath $root
    if ($SizeBaseline) { $SizeBaseline = (Resolve-Path -LiteralPath $SizeBaseline).Path }
    $configPath = Join-Path $root $BuildConfig
    $config = if (Test-Path -LiteralPath $configPath) { Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json } else { $null }
    if (-not $AndroidSdk) { $AndroidSdk = $config.androidSdk }
    if (-not $Jdk) { $Jdk = $config.jdk }
    if (-not $Ndk) { $Ndk = $config.ndk }
    if (-not $AndroidSdk) {
        $AndroidSdk = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Android/Sdk'
    }
    if (-not $Jdk) {
        $javaCommand = Get-Command java.exe -ErrorAction SilentlyContinue
        if ($javaCommand) { $Jdk = Split-Path (Split-Path $javaCommand.Source -Parent) -Parent }
    }
    if (-not $Jdk) { throw 'JDK not found. Pass -Jdk or set jdk in build.local.json.' }
    if (-not $Ndk) {
        $candidate = Get-ChildItem -LiteralPath (Join-Path $AndroidSdk 'ndk') -Directory | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
        if ($candidate) { $Ndk = $candidate.FullName }
    }
    if (-not $Ndk) { throw 'Android NDK not found. Pass -Ndk or set ndk in build.local.json.' }
    $javaExe = Join-Path $Jdk 'bin/java.exe'
    $ndkBin = Join-Path $Ndk 'toolchains/llvm/prebuilt/windows-x86_64/bin'
    $linker = Join-Path $ndkBin 'aarch64-linux-android24-clang.cmd'
    foreach ($required in @($javaExe, $linker, $AndroidSdk)) {
        if (-not (Test-Path -LiteralPath $required)) { throw "Missing build tool: $required. Set paths in build.local.json or pass -AndroidSdk, -Jdk and -Ndk." }
    }
    if ($Publish -and $SkipSign) { throw 'Publishing requires signature verification; remove -SkipSign.' }
    $androidDir = Join-Path $root 'src-tauri/gen/android'
    $appDir = Join-Path $androidDir 'app'
    if (-not $SkipSign -and -not (Test-Path -LiteralPath (Join-Path $appDir 'signing.properties'))) {
        throw 'Signed builds require an ignored app/signing.properties file. See README.md. Use -SkipSign for an unsigned local APK.'
    }

    # SDK discovery through Gradle's local configuration, never host variables.
    $sdkPath = $AndroidSdk.Replace('\', '/').Replace(':', '\:')
    Set-Content -LiteralPath (Join-Path $androidDir 'local.properties') -Value "sdk.dir=$sdkPath" -Encoding ASCII
    if (-not $SkipFrontend) {
        Invoke-NativeCommand 'Building frontend and checking TypeScript' { & npm.cmd run build }
    }

    $nativeLib = Join-Path $root 'src-tauri/target/aarch64-linux-android/release/liblocalflux_lib.so'
    if (-not $SkipRust) {
        # Cargo supplies build-only metadata to upstream Tauri/Wry/cc code.
        # Paths come from arguments/local JSON; no host variables are modified.
        $cargoLinker = $linker.Replace('\', '/')
        $cargoTarget = (Join-Path $root 'src-tauri/target').Replace('\', '/')
        $generatedKotlin = Join-Path $appDir 'src/main/java/com/localflux/app/generated'
        New-Item -ItemType Directory -Path $generatedKotlin -Force | Out-Null
        $cargoConfigLines = @(
            "target.aarch64-linux-android.linker=`"$cargoLinker`"",
            "build.target-dir=`"$cargoTarget`""
        )
        $buildMetadata = [ordered]@{
            CC_aarch64_linux_android = $cargoLinker
            CXX_aarch64_linux_android = (Join-Path $ndkBin 'aarch64-linux-android24-clang++.cmd').Replace('\', '/')
            AR_aarch64_linux_android = (Join-Path $ndkBin 'llvm-ar.exe').Replace('\', '/')
            TAURI_ANDROID_PROJECT_PATH = $androidDir.Replace('\', '/')
            WRY_ANDROID_PACKAGE = 'com.localflux.app'
            WRY_ANDROID_LIBRARY = 'localflux_lib'
            WRY_ANDROID_KOTLIN_FILES_OUT_DIR = $generatedKotlin.Replace('\', '/')
        }
        foreach ($metadata in $buildMetadata.GetEnumerator()) {
            $cargoConfigLines += "env.$($metadata.Key) = { value = `"$($metadata.Value)`", force = true }"
        }
        # Passing TOML strings as native arguments drops embedded quotes under
        # Windows PowerShell 5.1. A generated, ignored config works on 5.1 and 7.
        $cargoConfigDir = Join-Path $root '.cache'
        New-Item -ItemType Directory -Path $cargoConfigDir -Force | Out-Null
        $cargoConfigPath = Join-Path $cargoConfigDir 'android-build.toml'
        [IO.File]::WriteAllText($cargoConfigPath, ($cargoConfigLines -join "`n"), [Text.UTF8Encoding]::new($false))
        $cargoArgs = @(
            'build', '--locked', '--manifest-path', (Join-Path $root 'src-tauri/Cargo.toml'),
            '--package', 'localflux', '--target', 'aarch64-linux-android', '--lib', '--release',
            '--config', $cargoConfigPath
        )
        Invoke-NativeCommand 'Building optimized Android Rust library' {
            & cargo @cargoArgs
        }
    }
    if (-not (Test-Path -LiteralPath $nativeLib)) { throw 'Native library missing; build Rust first.' }
    $jniDir = Join-Path $appDir 'src/main/jniLibs/arm64-v8a'
    New-Item -ItemType Directory -Path $jniDir -Force | Out-Null
    Copy-Item -LiteralPath $nativeLib -Destination (Join-Path $jniDir 'liblocalflux_lib.so') -Force

    $package = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
    $version = $package.version
    $parts = $version.Split('.')
    $versionCode = [int]$parts[0] * 10000 + [int]$parts[1] * 100 + [int]$parts[2].Split('-')[0]
    Set-Content -LiteralPath (Join-Path $appDir 'tauri.properties') -Encoding ASCII -Value @(
        "tauri.android.versionName=$version",
        "tauri.android.versionCode=$versionCode"
    )
    Set-Location -LiteralPath $androidDir
    $wrapper = Join-Path $androidDir 'gradle/wrapper/gradle-wrapper.jar'
    $gradleArgs = @(
        "-Dorg.gradle.java.home=$Jdk", '-classpath', $wrapper, 'org.gradle.wrapper.GradleWrapperMain',
        ':app:assembleRelease', '--build-cache', "-PversionName=$version", "-PversionCode=$versionCode"
    )
    if ($SkipSign) { $gradleArgs += '-PunsignedRelease=true' }
    Invoke-NativeCommand 'Assembling release APK with R8, resource shrinking and release checks' {
        & $javaExe @gradleArgs
    }
    # Select this task's output explicitly; stale split/signed/debug artifacts
    # elsewhere under outputs must never become a release candidate.
    $apkName = if ($SkipSign) { 'app-release-unsigned.apk' } else { 'app-release.apk' }
    $apkPath = Join-Path $appDir "build/outputs/apk/release/$apkName"
    $apk = Get-Item -LiteralPath $apkPath -ErrorAction SilentlyContinue
    if (-not $apk) { throw 'No release APK was generated.' }
    if (-not $SkipSign) {
        $buildTools = Get-ChildItem -LiteralPath (Join-Path $AndroidSdk 'build-tools') -Directory | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
        $signerJar = Join-Path $buildTools.FullName 'lib/apksigner.jar'
        $zipalign = Join-Path $buildTools.FullName 'zipalign.exe'
        Invoke-NativeCommand 'Verifying release signature' { & $javaExe -jar $signerJar verify --verbose $apk.FullName }
        Invoke-NativeCommand 'Verifying APK alignment' { & $zipalign -c 4 $apk.FullName }
    }
    $outDir = Join-Path $root 'dist-apk'
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
    $suffix = if ($SkipSign) { '-unsigned' } else { '' }
    $targetApk = Join-Path $outDir "LocalFlux-v$version$suffix.apk"
    Copy-Item -LiteralPath $apk.FullName -Destination $targetApk -Force
    if (-not $SkipSign) { Copy-Item -LiteralPath $apk.FullName -Destination (Join-Path $outDir 'LocalFlux-release.apk') -Force }
    $sizeMb = [math]::Round((Get-Item -LiteralPath $targetApk).Length / 1000000, 2)
    Write-Host "APK: $targetApk ($sizeMb MB)" -ForegroundColor Green
    $sizeArgs = @((Join-Path $root 'scripts/apk-size.mjs'), $targetApk)
    if ($SizeBaseline) { $sizeArgs += @('--baseline', $SizeBaseline) }
    Invoke-NativeCommand 'Reporting packaged size' { & node @sizeArgs }
    if ($Publish) {
        Set-Location -LiteralPath $root
        Invoke-NativeCommand 'Publishing verified release' { & node (Join-Path $root 'scripts/publish-release.mjs') }
    }
} finally {
    Set-Location -LiteralPath $originalLocation.Path
}
