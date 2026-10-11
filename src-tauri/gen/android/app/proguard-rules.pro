# LocalFlux Production ProGuard & R8 Optimization Rules

# Preserve stack traces and line numbers for crash diagnostics
-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Keep native JNI methods across all packages
-keepclasseswithmembernames class * {
    native <methods>;
}

# Preserve WebView JavaScript Interfaces for bridge communication
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep LocalFlux App Bridges and Activities
-keep class com.localflux.app.MainActivity { *; }
-keep class com.localflux.app.SafBridge { *; }
-keep class com.localflux.app.DownloaderBridge { *; }

# Keep youtubedl-android, FFmpeg, and Common packages
-keep class com.yausername.youtubedl_android.** { *; }
-keepclassmembers class com.yausername.youtubedl_android.** { *; }

-keep class com.yausername.ffmpeg.** { *; }
-keepclassmembers class com.yausername.ffmpeg.** { *; }

-keep class com.yausername.youtubedl_common.** { *; }
-keepclassmembers class com.yausername.youtubedl_common.** { *; }

# Keep Jackson ObjectMapper serialization / deserialization models for yt-dlp metadata
-keep class com.yausername.youtubedl_android.mapper.** { *; }
-keepclassmembers class com.yausername.youtubedl_android.mapper.** { *; }
-keepclassmembers class * {
    @com.fasterxml.jackson.annotation.* <fields>;
    @com.fasterxml.jackson.annotation.* <methods>;
}
-dontwarn com.fasterxml.jackson.databind.**
-dontwarn javax.xml.stream.**
-dontwarn javax.xml.bind.**

# Keep standard enum methods for Kotlin/Java enums (e.g. UpdateChannel, UpdateStatus)
-keepclassmembers enum * {
    public static **[] values();
    public static ** valueOf(java.lang.String);
}
