package com.localflux.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import com.yausername.youtubedl_android.YoutubeDLResponse
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

class DownloaderBridge(
    private val context: Context,
    private val webView: WebView
) {
    private val scope = CoroutineScope(Dispatchers.Main)
    private val activeJobIds = mutableSetOf<String>()

    @JavascriptInterface
    fun checkEngineStatus(): String {
        return try {
            val version = YoutubeDL.getInstance().version(context) ?: "Unknown"
            val json = JSONObject()
            json.put("initialized", true)
            json.put("version", version)
            json.put("ytdlp_available", true)
            json.put("ffmpeg_available", true)
            json.put("platform", "Android (Bundled youtubedl-android)")
            json.toString()
        } catch (e: Exception) {
            val json = JSONObject()
            json.put("initialized", false)
            json.put("error", e.message ?: "Failed to inspect engine")
            json.put("ytdlp_available", false)
            json.put("ffmpeg_available", false)
            json.toString()
        }
    }

    @JavascriptInterface
    fun updateEngine(): String {
        return try {
            val status = YoutubeDL.getInstance().updateYoutubeDL(context, YoutubeDL.UpdateChannel._STABLE)
            val newVer = YoutubeDL.getInstance().version(context) ?: "Updated"
            val json = JSONObject()
            json.put("success", true)
            json.put("status", status?.name ?: "DONE")
            json.put("version", newVer)
            json.toString()
        } catch (e: Exception) {
            val json = JSONObject()
            json.put("success", false)
            json.put("error", e.message ?: "Engine update failed")
            json.toString()
        }
    }

    @JavascriptInterface
    fun startDownload(
        url: String,
        format: String,
        quality: String,
        outputDirStr: String?,
        jobId: String
    ): String {
        activeJobIds.add(jobId)

        scope.launch(Dispatchers.IO) {
            var finalOutputPath = ""
            try {
                // Determine target directory
                val targetDir = if (!outputDirStr.isNullOrBlank()) {
                    File(outputDirStr)
                } else {
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                }
                if (!targetDir.exists()) {
                    targetDir.mkdirs()
                }

                // Temporary working dir for atomicity
                val cacheDir = File(context.cacheDir, "localflux_scratch_$jobId")
                if (!cacheDir.exists()) cacheDir.mkdirs()

                val request = YoutubeDLRequest(url.trim())
                request.addOption("--no-playlist")
                request.addOption("--no-warnings")
                request.addOption("-o", "${cacheDir.absolutePath}/%(title)s.%(ext)s")

                if (format.equals("mp3", ignoreCase = true)) {
                    request.addOption("-x")
                    request.addOption("--audio-format", "mp3")
                    when (quality.lowercase()) {
                        "medium" -> request.addOption("--audio-quality", "4")
                        "low" -> request.addOption("--audio-quality", "8")
                        else -> request.addOption("--audio-quality", "0")
                    }
                } else {
                    request.addOption("--merge-output-format", "mp4")
                    val formatStr = when (quality.lowercase()) {
                        "high" -> "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best"
                        "medium" -> "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best"
                        "low" -> "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best"
                        else -> "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best"
                    }
                    request.addOption("-f", formatStr)
                }

                // Notify start
                updateForegroundService(url, "Downloading media...", 5)
                emitEventToFrontend(jobId, "downloading", 5f, "0 MB/s", "--:--", 0, 0, null)

                // Execute via bundled engine
                val response: YoutubeDLResponse = YoutubeDL.getInstance().execute(request, jobId) { progress, etaInSeconds, line ->
                    val speed = parseSpeedFromLine(line)
                    val etaStr = if (etaInSeconds > 0) "${etaInSeconds}s" else "--:--"
                    updateForegroundService(url, "Downloading: ${progress.toInt()}% ($speed)", progress.toInt())
                    emitEventToFrontend(jobId, "downloading", progress, speed, etaStr, 0, 0, null)
                }

                // Relocate produced file to target directory
                val producedFile = cacheDir.listFiles()?.firstOrNull {
                    if (format.equals("mp3", ignoreCase = true)) it.name.endsWith(".mp3", ignoreCase = true)
                    else it.name.endsWith(".mp4", ignoreCase = true)
                }

                if (producedFile != null && producedFile.exists() && producedFile.length() > 0) {
                    val destFile = File(targetDir, producedFile.name)
                    producedFile.copyTo(destFile, overwrite = true)
                    producedFile.delete()
                    finalOutputPath = destFile.absolutePath

                    // Trigger Android Media Scanner so file appears immediately in user's Gallery / Music Player
                    try {
                        val mediaScanIntent = Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE)
                        mediaScanIntent.data = Uri.fromFile(destFile)
                        context.sendBroadcast(mediaScanIntent)
                    } catch (_: Exception) {}

                    emitEventToFrontend(jobId, "completed", 100f, "Done", "0s", destFile.length(), destFile.length(), finalOutputPath)
                } else {
                    throw IllegalStateException("Produced media file not found or is 0 bytes")
                }

            } catch (e: Exception) {
                val isCancelled = !activeJobIds.contains(jobId) || e.message?.contains("destroy", ignoreCase = true) == true
                if (isCancelled) {
                    emitEventToFrontend(jobId, "cancelled", 0f, "Cancelled", "0s", 0, 0, null, "Cancelled by user")
                } else {
                    emitEventToFrontend(jobId, "failed", 0f, "Failed", "0s", 0, 0, null, e.message ?: "Download failed")
                }
            } finally {
                activeJobIds.remove(jobId)
                stopForegroundService()
                try {
                    File(context.cacheDir, "localflux_scratch_$jobId").deleteRecursively()
                } catch (_: Exception) {}
            }
        }

        val resJson = JSONObject()
        resJson.put("id", jobId)
        resJson.put("status", "queued")
        return resJson.toString()
    }

    @JavascriptInterface
    fun cancelDownload(jobId: String): Boolean {
        activeJobIds.remove(jobId)
        return try {
            YoutubeDL.getInstance().destroyProcessById(jobId)
            stopForegroundService()
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun updateForegroundService(title: String, status: String, progress: Int) {
        try {
            val intent = Intent(context, DownloadService::class.java).apply {
                action = DownloadService.ACTION_UPDATE_PROGRESS
                putExtra(DownloadService.EXTRA_TITLE, title)
                putExtra(DownloadService.EXTRA_STATUS, status)
                putExtra(DownloadService.EXTRA_PROGRESS, progress)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        } catch (_: Exception) {}
    }

    private fun stopForegroundService() {
        try {
            val intent = Intent(context, DownloadService::class.java).apply {
                action = DownloadService.ACTION_STOP_DOWNLOAD
            }
            context.startService(intent)
        } catch (_: Exception) {}
    }

    private fun parseSpeedFromLine(line: String?): String {
        if (line == null) return "0 MB/s"
        val match = Regex("""at\s+([0-9.]+[A-Za-z/]+)""").find(line)
        return match?.groupValues?.get(1) ?: "0 MB/s"
    }

    private fun emitEventToFrontend(
        jobId: String,
        status: String,
        progress: Float,
        speed: String,
        eta: String,
        downloaded: Long,
        total: Long,
        outputPath: String?,
        error: String? = null
    ) {
        val payload = JSONObject()
        payload.put("id", jobId)
        payload.put("status", status)
        payload.put("progress", progress.toDouble())
        payload.put("speed", speed)
        payload.put("eta", eta)
        payload.put("downloaded_bytes", downloaded)
        payload.put("total_bytes", total)
        if (outputPath != null) payload.put("output_path", outputPath)
        if (error != null) payload.put("error", error)

        scope.launch(Dispatchers.Main) {
            val js = "if (window.__onAndroidDownloadUpdate) { window.__onAndroidDownloadUpdate(${payload.toString()}); }"
            webView.evaluateJavascript(js, null)
        }
    }
}
