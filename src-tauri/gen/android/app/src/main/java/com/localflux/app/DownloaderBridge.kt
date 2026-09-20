package com.localflux.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import com.yausername.youtubedl_android.YoutubeDLResponse
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

class DownloaderBridge(
    private val context: Context,
    private val webView: WebView
) {
    companion object {
        private val downloadSemaphore = Semaphore(1)

        @Volatile
        var isReady: Boolean = false
            private set

        @Volatile
        var isInitializing: Boolean = false
            private set

        @Volatile
        var initError: String? = null
            private set

        val initDeferred = CompletableDeferred<Boolean>()

        fun markInitializing() {
            isInitializing = true
            isReady = false
            initError = null
        }

        fun markReady() {
            isReady = true
            isInitializing = false
            initError = null
            if (!initDeferred.isCompleted) {
                initDeferred.complete(true)
            }
        }

        fun markFailed(error: String) {
            isReady = false
            isInitializing = false
            initError = error
            if (!initDeferred.isCompleted) {
                initDeferred.complete(false)
            }
        }
    }

    private val scope = CoroutineScope(Dispatchers.Main)
    private val activeJobIds = mutableSetOf<String>()

    @JavascriptInterface
    fun getActiveJobIds(): String {
        return synchronized(activeJobIds) {
            val arr = org.json.JSONArray()
            for (id in activeJobIds) {
                arr.put(id)
            }
            arr.toString()
        }
    }

    @JavascriptInterface
    fun checkEngineStatus(): String {
        return try {
            val json = JSONObject()
            if (!isReady && isInitializing) {
                json.put("initialized", false)
                json.put("initializing", true)
                json.put("version", "Initializing...")
                json.put("ytdlp_available", true)
                json.put("ffmpeg_available", true)
                json.put("platform", "Android (Bundled youtubedl-android)")
                return json.toString()
            }
            if (initError != null) {
                json.put("initialized", false)
                json.put("initializing", false)
                json.put("error", initError)
                json.put("ytdlp_available", false)
                json.put("ffmpeg_available", false)
                json.put("platform", "Android (Bundled youtubedl-android)")
                return json.toString()
            }
            val version = YoutubeDL.getInstance().version(context) ?: "Bundled"
            json.put("initialized", true)
            json.put("initializing", false)
            json.put("version", version)
            json.put("ytdlp_available", true)
            json.put("ffmpeg_available", true)
            json.put("platform", "Android (Bundled youtubedl-android)")
            json.toString()
        } catch (t: Throwable) {
            val json = JSONObject()
            json.put("initialized", false)
            json.put("initializing", false)
            json.put("error", t.message ?: "Failed to inspect engine")
            json.put("ytdlp_available", false)
            json.put("ffmpeg_available", false)
            json.toString()
        }
    }

    @JavascriptInterface
    fun updateEngine(): String {
        return try {
            if (!isReady) {
                val json = JSONObject()
                json.put("success", false)
                json.put("error", initError ?: "Engine is still initializing. Please wait.")
                return json.toString()
            }
            val status = YoutubeDL.getInstance().updateYoutubeDL(context, YoutubeDL.UpdateChannel._STABLE)
            val newVer = YoutubeDL.getInstance().version(context) ?: "Updated"
            val json = JSONObject()
            json.put("success", true)
            json.put("status", status?.name ?: "DONE")
            json.put("version", newVer)
            json.toString()
        } catch (t: Throwable) {
            val json = JSONObject()
            json.put("success", false)
            json.put("error", t.message ?: "Engine update failed")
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
        return startDownloadWithMeta(url, format, quality, outputDirStr, jobId, null)
    }

    @JavascriptInterface
    fun startDownloadWithMeta(
        url: String,
        format: String,
        quality: String,
        outputDirStr: String?,
        jobId: String,
        metaJson: String?
    ): String {
        synchronized(activeJobIds) {
            activeJobIds.add(jobId)
        }

        var isSpotify = false
        var spotifyTitle: String? = null
        var spotifyArtist: String? = null
        var spotifyAlbum: String? = null

        if (!metaJson.isNullOrBlank()) {
            try {
                val metaObj = JSONObject(metaJson)
                if (metaObj.optString("provider") == "spotify") {
                    isSpotify = true
                }
                spotifyTitle = metaObj.optString("title").takeIf { it.isNotBlank() }
                spotifyArtist = metaObj.optString("author").takeIf { it.isNotBlank() }
                spotifyAlbum = metaObj.optString("album").takeIf { it.isNotBlank() }
            } catch (_: Exception) {}
        }
        if (url.contains("open.spotify.com")) {
            isSpotify = true
        }

        scope.launch(Dispatchers.IO) {
            downloadSemaphore.withPermit {
                // Verify job wasn't cancelled while waiting in queue
                val stillActive = synchronized(activeJobIds) { activeJobIds.contains(jobId) }
                if (!stillActive) {
                    emitEventToFrontend(jobId, "cancelled", 0f, "Cancelled", "0s", 0, 0, null, "Cancelled by user")
                    return@withPermit
                }

                var finalOutputPath = ""
                try {
                    // If engine is still initializing in background, await readiness (up to 25s)
                    if (!isReady && isInitializing) {
                        emitEventToFrontend(jobId, "downloading", 2f, "Initializing engine...", "--:--", 0, 0, null)
                        withTimeoutOrNull(25_000L) {
                            initDeferred.await()
                        }
                    }

                    if (!isReady) {
                        val errMsg = initError ?: "Media engine initialization failed or timed out. Please check storage and restart."
                        emitEventToFrontend(jobId, "failed", 0f, "Failed", "0s", 0, 0, null, errMsg)
                        return@withPermit
                    }

                    // Temporary working dir for atomicity
                    val cacheDir = File(context.cacheDir, "localflux_scratch_$jobId")
                    if (!cacheDir.exists()) cacheDir.mkdirs()

                    val targetUrl = if (isSpotify) {
                        if (!spotifyArtist.isNullOrBlank() && !spotifyTitle.isNullOrBlank()) {
                            "ytsearch1:$spotifyArtist - $spotifyTitle Official Audio"
                        } else if (!spotifyTitle.isNullOrBlank()) {
                            "ytsearch1:$spotifyTitle Official Audio"
                        } else {
                            "ytsearch1:${url.trim()}"
                        }
                    } else {
                        url.trim()
                    }

                    val outputPattern = if (isSpotify) {
                        val cleanName = if (!spotifyArtist.isNullOrBlank() && !spotifyTitle.isNullOrBlank()) {
                            "$spotifyArtist - $spotifyTitle".replace(Regex("[^a-zA-Z0-9._ -]"), "_")
                        } else if (!spotifyTitle.isNullOrBlank()) {
                            spotifyTitle.replace(Regex("[^a-zA-Z0-9._ -]"), "_")
                        } else {
                            "spotify_$jobId"
                        }
                        "${cacheDir.absolutePath}/$cleanName.%(ext)s"
                    } else {
                        "${cacheDir.absolutePath}/%(title)s.%(ext)s"
                    }

                    val request = YoutubeDLRequest(targetUrl)
                    request.addOption("--no-playlist")
                    request.addOption("--no-warnings")
                    request.addOption("-o", outputPattern)

                    if (isSpotify || format.equals("mp3", ignoreCase = true)) {
                        request.addOption("-x")
                        request.addOption("--audio-format", "mp3")
                        request.addOption("--add-metadata")
                        request.addOption("--embed-thumbnail")
                        when (quality.lowercase()) {
                            "medium" -> request.addOption("--audio-quality", "4")
                            "low" -> request.addOption("--audio-quality", "8")
                            else -> request.addOption("--audio-quality", "0")
                        }
                        if (isSpotify) {
                            if (!spotifyTitle.isNullOrBlank()) {
                                request.addOption("--postprocessor-args", "ffmpeg:-metadata title=\"${spotifyTitle.replace("\"", "\\\"")}\"")
                            }
                            if (!spotifyArtist.isNullOrBlank()) {
                                request.addOption("--postprocessor-args", "ffmpeg:-metadata artist=\"${spotifyArtist.replace("\"", "\\\"")}\"")
                            }
                            if (!spotifyAlbum.isNullOrBlank()) {
                                request.addOption("--postprocessor-args", "ffmpeg:-metadata album=\"${spotifyAlbum.replace("\"", "\\\"")}\"")
                            }
                        }
                    } else {
                        request.addOption("--merge-output-format", "mp4")
                        // Prioritize H.264 (avc1) video and AAC (mp4a) audio for universal hardware acceleration across all Android devices
                        val formatStr = when (quality.lowercase()) {
                            "high" -> "bestvideo[height<=1080][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a][acodec^=mp4a]/best[height<=1080][ext=mp4][vcodec^=avc1]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best"
                            "medium" -> "bestvideo[height<=720][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a][acodec^=mp4a]/best[height<=720][ext=mp4][vcodec^=avc1]/bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best"
                            "low" -> "bestvideo[height<=480][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a][acodec^=mp4a]/best[height<=480][ext=mp4][vcodec^=avc1]/bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480][ext=mp4]/best"
                            else -> "bestvideo[ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a][acodec^=mp4a]/best[ext=mp4][vcodec^=avc1]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best"
                        }
                        request.addOption("-f", formatStr)
                        request.addOption("--postprocessor-args", "ffmpeg:-movflags +faststart")
                    }

                    // Notify start
                    val displayLabel = if (isSpotify && !spotifyTitle.isNullOrBlank()) {
                        if (!spotifyArtist.isNullOrBlank()) "$spotifyArtist - $spotifyTitle" else spotifyTitle
                    } else {
                        url
                    }
                    updateForegroundService(displayLabel, "Downloading media...", 5)
                    emitEventToFrontend(jobId, "downloading", 5f, "0 MB/s", "--:--", 0, 0, null)

                    // Execute via bundled engine
                    val response: YoutubeDLResponse = YoutubeDL.getInstance().execute(request, jobId) { progress, etaInSeconds, line ->
                        val speed = parseSpeedFromLine(line)
                        val etaStr = if (etaInSeconds > 0) "${etaInSeconds}s" else "--:--"
                        updateForegroundService(displayLabel, "Downloading: ${progress.toInt()}% ($speed)", progress.toInt())
                        emitEventToFrontend(jobId, "downloading", progress, speed, etaStr, 0, 0, null)
                    }

                    // Relocate produced file to target directory
                    val producedFile = cacheDir.listFiles()?.firstOrNull {
                        if (isSpotify || format.equals("mp3", ignoreCase = true)) it.name.endsWith(".mp3", ignoreCase = true)
                        else it.name.endsWith(".mp4", ignoreCase = true)
                    }

                    if (producedFile == null || !producedFile.exists() || producedFile.length() == 0L) {
                        throw IllegalStateException("Produced media file not found or is 0 bytes")
                    }

                    // Verify basic container header validity
                    val isValid = if (isSpotify || format.equals("mp3", ignoreCase = true)) {
                        isMp3HeaderValid(producedFile)
                    } else {
                        isMp4HeaderValid(producedFile)
                    }
                    if (!isValid) {
                        throw IllegalStateException("Produced file failed media container validity check")
                    }

                    // Write to target destination: SD Card SAF URI or Standard Filesystem
                    val isSaf = outputDirStr?.startsWith("content://") == true
                    if (isSaf && outputDirStr != null) {
                        val treeUri = Uri.parse(outputDirStr)
                        val mimeType = if (isSpotify || format.equals("mp3", ignoreCase = true)) "audio/mpeg" else "video/mp4"

                        val docId = DocumentsContract.getTreeDocumentId(treeUri)
                        val parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)

                        val newDocUri = DocumentsContract.createDocument(
                            context.contentResolver,
                            parentDocUri,
                            mimeType,
                            producedFile.name
                        ) ?: throw IOException("Failed to create document in SAF folder: $outputDirStr")

                        context.contentResolver.openOutputStream(newDocUri)?.use { output ->
                            producedFile.inputStream().use { input ->
                                input.copyTo(output)
                            }
                        } ?: throw IOException("Failed to open output stream for SAF document")

                        finalOutputPath = newDocUri.toString()
                        emitEventToFrontend(jobId, "completed", 100f, "Done", "0s", producedFile.length(), producedFile.length(), finalOutputPath)
                    } else {
                        // Standard filesystem path (e.g. Internal Storage preset)
                        val targetDir = if (!outputDirStr.isNullOrBlank()) {
                            File(outputDirStr)
                        } else {
                            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                        }
                        if (!targetDir.exists()) {
                            targetDir.mkdirs()
                        }

                        val destFile = resolveUniqueFile(targetDir, producedFile.name)
                        producedFile.copyTo(destFile, overwrite = true)
                        finalOutputPath = destFile.absolutePath

                        try {
                            val mediaScanIntent = Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE)
                            mediaScanIntent.data = Uri.fromFile(destFile)
                            context.sendBroadcast(mediaScanIntent)
                        } catch (_: Exception) {}

                        emitEventToFrontend(jobId, "completed", 100f, "Done", "0s", destFile.length(), destFile.length(), finalOutputPath)
                    }

                } catch (t: Throwable) {
                    val isCancelled = !activeJobIds.contains(jobId) || t.message?.contains("destroy", ignoreCase = true) == true
                    if (isCancelled) {
                        emitEventToFrontend(jobId, "cancelled", 0f, "Cancelled", "0s", 0, 0, null, "Cancelled by user")
                    } else {
                        emitEventToFrontend(jobId, "failed", 0f, "Failed", "0s", 0, 0, null, t.message ?: "Download failed")
                    }
                } finally {
                    synchronized(activeJobIds) {
                        activeJobIds.remove(jobId)
                    }
                    stopForegroundService()
                    try {
                        File(context.cacheDir, "localflux_scratch_$jobId").deleteRecursively()
                    } catch (_: Throwable) {}
                }
            }
        }

        val resJson = JSONObject()
        resJson.put("id", jobId)
        resJson.put("status", "queued")
        return resJson.toString()
    }

    @JavascriptInterface
    fun cancelDownload(jobId: String): Boolean {
        synchronized(activeJobIds) {
            activeJobIds.remove(jobId)
        }
        return try {
            YoutubeDL.getInstance().destroyProcessById(jobId)
            stopForegroundService()
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun resolveUniqueFile(dir: File, fileName: String): File {
        var file = File(dir, fileName)
        if (!file.exists()) return file
        val dotIdx = fileName.lastIndexOf('.')
        val baseName = if (dotIdx > 0) fileName.substring(0, dotIdx) else fileName
        val ext = if (dotIdx > 0) fileName.substring(dotIdx) else ""
        var count = 1
        while (file.exists()) {
            file = File(dir, "$baseName ($count)$ext")
            count++
        }
        return file
    }

    private fun isMp4HeaderValid(file: File): Boolean {
        if (file.length() < 16) return false
        return try {
            FileInputStream(file).use { input ->
                val buf = ByteArray(12)
                val read = input.read(buf)
                if (read < 8) return false
                val type = String(buf, 4, 4, Charsets.US_ASCII)
                type == "ftyp"
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun isMp3HeaderValid(file: File): Boolean {
        if (file.length() < 10) return false
        return try {
            FileInputStream(file).use { input ->
                val buf = ByteArray(4)
                val read = input.read(buf)
                if (read < 3) return false
                // Check ID3 tag ("ID3") or MPEG frame sync (0xFF, upper 3 bits 0xE0)
                val isId3 = buf[0] == 'I'.code.toByte() && buf[1] == 'D'.code.toByte() && buf[2] == '3'.code.toByte()
                val isSync = (buf[0].toInt() and 0xFF == 0xFF) && ((buf[1].toInt() and 0xE0) == 0xE0)
                isId3 || isSync
            }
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
        if (status.equals("completed", ignoreCase = true)) {
            val isoDate = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.format(java.util.Date())
            payload.put("completed_at", isoDate)
        }

        scope.launch(Dispatchers.Main) {
            try {
                val jsonStr = payload.toString()
                val js = "try { if (window.__onAndroidDownloadUpdate) { window.__onAndroidDownloadUpdate($jsonStr); } } catch(e) { console.error('[DownloaderBridge] update error', e); }"
                webView.evaluateJavascript(js, null)
            } catch (t: Throwable) {
                android.util.Log.e("LocalFlux", "Failed to evaluate Javascript download update", t)
            }
        }
    }
}
