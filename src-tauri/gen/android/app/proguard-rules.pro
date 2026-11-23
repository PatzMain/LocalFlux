# LocalFlux ProGuard / R8 Preservation Rules

# Keep JavascriptInterface annotations and methods
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep all LocalFlux App classes, Bridges, Services, and Activities
-keep class com.localflux.app.** { *; }
-keepclassmembers class com.localflux.app.** { *; }

# Keep JNI native methods
-keepclasseswithmembernames class * {
    native <methods>;
}

# Keep youtubedl-android, FFmpeg, Jackson, and Common packages
-keep class com.yausername.youtubedl_android.** { *; }
-keep class com.yausername.ffmpeg.** { *; }
-keep class com.yausername.common.** { *; }
-keep class com.fasterxml.jackson.** { *; }
-dontwarn com.yausername.**
-dontwarn com.fasterxml.jackson.**

# Keep Tauri Android bindings & plugin classes (shell, fs, dialog)
-keep class app.tauri.** { *; }
-keep class com.plugin.fs.** { *; }
-dontwarn app.tauri.**
-dontwarn com.plugin.fs.**

# Keep Kotlin Coroutines and metadata
-keep class kotlinx.coroutines.** { *; }
-dontwarn kotlinx.coroutines.**

# Keep JSON & Serialization Models
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keepclassmembers enum * {
    public static **[] values();
    public static ** valueOf(java.lang.String);
}
