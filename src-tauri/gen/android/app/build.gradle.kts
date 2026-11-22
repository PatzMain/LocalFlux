import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    // id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val unsignedRelease = project.findProperty("unsignedRelease")?.toString() == "true"
val signingProperties = Properties().apply {
    val propFile = file("signing.properties")
    if (!unsignedRelease && propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}
val includeArmv7 = project.findProperty("includeArmv7")?.toString() == "true"

android {
    compileSdk = 36
    namespace = "com.localflux.app"
    val dynamicVersionCode = (project.findProperty("versionCode")?.toString() ?: tauriProperties.getProperty("tauri.android.versionCode", "1")).toInt()
    val dynamicVersionName = project.findProperty("versionName")?.toString() ?: tauriProperties.getProperty("tauri.android.versionName", "1.0")

    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "com.localflux.app"
        minSdk = 24
        targetSdk = 36
        versionCode = dynamicVersionCode
        versionName = dynamicVersionName
        ndk {
            abiFilters.add("arm64-v8a")
            if (includeArmv7) {
                abiFilters.add("armeabi-v7a")
            }
        }
    }
    signingConfigs {
        create("release") {
            val signingFields = listOf("storeFile", "storePassword", "keyAlias", "keyPassword")
            val hasSigningProps = signingFields.all { !signingProperties.getProperty(it).isNullOrBlank() }

            if (hasSigningProps) {
                val propKeystore = file(signingProperties.getProperty("storeFile"))
                if (propKeystore.exists()) {
                    storeFile = propKeystore
                    storePassword = signingProperties.getProperty("storePassword")
                    keyAlias = signingProperties.getProperty("keyAlias")
                    keyPassword = signingProperties.getProperty("keyPassword")
                }
            } else if (!unsignedRelease) {
                val customKeystorePath = System.getenv("KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
                val envStorePass = System.getenv("KEYSTORE_PASSWORD")?.takeIf { it.isNotBlank() }
                val envKeyAlias = System.getenv("KEY_ALIAS")?.takeIf { it.isNotBlank() }
                val envKeyPass = System.getenv("KEY_PASSWORD")?.takeIf { it.isNotBlank() }
                val keystoreFile = when {
                    !customKeystorePath.isNullOrEmpty() -> file(customKeystorePath)
                    file("localflux-release.jks").exists() -> file("localflux-release.jks")
                    file("../../../../.keystore/release.keystore").exists() -> file("../../../../.keystore/release.keystore")
                    else -> file("localflux-release.jks")
                }
                if (keystoreFile.exists() && envStorePass != null && envKeyAlias != null && envKeyPass != null) {
                    storeFile = keystoreFile
                    storePassword = envStorePass
                    keyAlias = envKeyAlias
                    keyPassword = envKeyPass
                }
            }
            // V2 + V3 schemes support Android 7.0 (API 24) through Android 16 (API 36)
            enableV1Signing = false
            enableV2Signing = true
            enableV3Signing = true
            enableV4Signing = false
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            manifestPlaceholders["usesCleartextTraffic"] = "false"
            if (!unsignedRelease && signingConfigs.getByName("release").storeFile?.exists() == true) {
                signingConfig = signingConfigs.getByName("release")
            }
            isDebuggable = false
            // Keep R8 disabled to preserve youtubedl-android, FFmpeg, JNI & WebView JS bridge stability across all Android versions
            isMinifyEnabled = false
            proguardFiles(
                *fileTree(".") { include("**/*.pro") }
                    .plus(getDefaultProguardFile("proguard-android-optimize.txt"))
                    .toList().toTypedArray()
            )
        }
    }
    kotlinOptions {
        jvmTarget = "1.8"
    }
    buildFeatures {
        buildConfig = true
    }
    testOptions {
        unitTests.isIncludeAndroidResources = true
    }
    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
    packaging {
        jniLibs {
            // Required on Android 10–16 so libffmpeg.so and libpython.so are extracted to nativeLibraryDir (W^X compliant)
            useLegacyPackaging = true
        }
    }
}

dependencies {
    val youtubedlAndroid = "0.18.1"
    implementation("io.github.junkfood02.youtubedl-android:library:$youtubedlAndroid")
    implementation("io.github.junkfood02.youtubedl-android:ffmpeg:$youtubedlAndroid")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.documentfile:documentfile:1.0.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.16.1")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = "tauri.build.gradle.kts")
