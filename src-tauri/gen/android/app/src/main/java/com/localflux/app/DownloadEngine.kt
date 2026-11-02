package com.localflux.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import com.yausername.youtubedl_android.YoutubeDLResponse
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

internal class DownloadEngine(
    private val context: Context,
    private val runtime: DownloadRuntime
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

        @Volatile var initDeferred = CompletableDeferred<Boolean>()
            private set

        fun ensureInitialized(context: Context) {
            synchronized(this) {
                if (isReady || isInitializing) return
                markInitializing()
            }
            kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.IO).launch {
                try {
                    YoutubeDL.getInstance().init(context.applicationContext)
                    com.yausername.ffmpeg.FFmpeg.getInstance().init(context.applicationContext)
                    markReady()
                } catch (failure: Exception) {
                    markFailed("Media engine initialization failed (${failure.javaClass.simpleName})")
                }
            }
        }

        fun markInitializing() {
            if (initDeferred.isCompleted) initDeferred = CompletableDeferred()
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

    @Volatile private var ffmpegProcess: Process? = null
    @Volatile private var activeConnection: java.net.HttpURLConnection? = null
    @Volatile private var runningJobId: String? = null
    private val activeJobIds = mutableSetOf<String>()

    fun getActiveJobIds(): String {
        return synchronized(activeJobIds) {
            val arr = org.json.JSONArray()
            for (id in activeJobIds) {
                arr.put(id)
            }
            arr.toString()
        }
    }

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
        } catch (t: Exception) {
            val json = JSONObject()
            json.put("initialized", false)
            json.put("initializing", false)
            json.put("error", t.message ?: "Failed to inspect engine")
            json.put("ytdlp_available", false)
            json.put("ffmpeg_available", false)
            json.toString()
        }
    }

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
        } catch (t: Exception) {
            val json = JSONObject()
            json.put("success", false)
            json.put("error", t.message ?: "Engine update failed")
            json.toString()
        }
    }

    suspend fun execute(request: JSONObject) {
        runDownload(request.getString("url"), request.getString("format"), request.getString("quality"),
            request.optString("output_dir"), request.getString("id"), request.toString())
    }

    private suspend fun runDownload(
        url: String,
        format: String,
        quality: String,
        outputDirStr: String?,
        jobId: String,
        metaJson: String?
    ): String {
        require(DownloadSecurity.isSafeJobId(jobId)) { "Invalid download job ID" }
        require(format.lowercase() in setOf("mp3", "mp4")) { "Unsupported output format" }
        require(quality.lowercase() in setOf("best", "high", "medium", "low")) { "Unsupported output quality" }
        if (runtime.isStopping()) return ""
        val mediaHost = DownloadSecurity.mediaHost(url)
        if (runtime.database.get(jobId)?.optString("status") == "cancelled") return ""
        synchronized(activeJobIds) {
            require(activeJobIds.add(jobId)) { "Download job already exists" }
        }

        var isSpotify = false
        var spotifyTitle: String? = null
        var spotifyArtist: String? = null
        var spotifyAlbum: String? = null
        var mediaThumbnail: String? = null

        var isTwitter = false
        var twitterAuthor: String? = null
        var twitterStatusId: String? = null

        var isTikTok = false
        var tikTokTitle: String? = null

        var isTwitch = false
        var twitchTitle: String? = null
        var twitchAuthor: String? = null

        var keepPartial = true

        if (!metaJson.isNullOrBlank()) {
            try {
                val metaObj = JSONObject(metaJson)
                if (metaObj.has("keep_partial")) {
                    keepPartial = metaObj.optBoolean("keep_partial", true)
                }
                val provider = metaObj.optString("provider")
                if (provider == "spotify") {
                    isSpotify = true
                } else if (provider == "twitter_x" || provider == "twitter") {
                    isTwitter = true
                } else if (provider == "tiktok") {
                    isTikTok = true
                } else if (provider == "twitch") {
                    isTwitch = true
                }
                spotifyTitle = metaObj.optString("title").takeIf { it.isNotBlank() }
                val rawAuthor = metaObj.optString("author").takeIf { it.isNotBlank() }
                spotifyArtist = if (rawAuthor != null && !rawAuthor.equals("spotify", ignoreCase = true)) rawAuthor else null
                spotifyAlbum = metaObj.optString("album").takeIf { it.isNotBlank() }
                mediaThumbnail = metaObj.optString("thumbnail").takeIf { it.isNotBlank() }
                twitterAuthor = metaObj.optString("author").takeIf { it.isNotBlank() }
                tikTokTitle = metaObj.optString("title").takeIf { it.isNotBlank() }
                twitchTitle = metaObj.optString("title").takeIf { it.isNotBlank() }
                twitchAuthor = metaObj.optString("author").takeIf { it.isNotBlank() }
            } catch (_: Exception) {}
        }
        if (mediaHost == "open.spotify.com") {
            isSpotify = true
        }
        if (DownloadSecurity.belongsTo(mediaHost, "twitter.com") || DownloadSecurity.belongsTo(mediaHost, "x.com") || DownloadSecurity.belongsTo(mediaHost, "t.co")) {
            isTwitter = true
        }
        if (DownloadSecurity.belongsTo(mediaHost, "tiktok.com")) {
            isTikTok = true
        }
        if (DownloadSecurity.belongsTo(mediaHost, "twitch.tv")) {
            isTwitch = true
        }
        if (isTwitter) {
            val statusMatch = Regex("""/status(?:es)?/(\d{5,25})""").find(url)
            twitterStatusId = statusMatch?.groupValues?.get(1)
        }

        downloadSemaphore.withPermit {
            runningJobId = jobId
                // Verify job wasn't cancelled while waiting in queue
            val stillActive = synchronized(activeJobIds) { activeJobIds.contains(jobId) } &&
                runtime.database.get(jobId)?.optString("status") != "cancelled"
                if (!stillActive || runtime.isStopping()) {
                    synchronized(activeJobIds) { activeJobIds.remove(jobId) }
                    runningJobId = null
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

                    if (runtime.isStopping()) return@withPermit
                    // Temporary working dir for atomicity
                    val cacheDir = DownloadSecurity.scratchDirectory(context.cacheDir, jobId)
                    if (!cacheDir.exists() && !cacheDir.mkdirs()) throw IOException("Failed to create download scratch directory")

                    val displayLabel = if (isSpotify && !spotifyTitle.isNullOrBlank()) {
                        if (!spotifyArtist.isNullOrBlank()) "$spotifyArtist - $spotifyTitle" else spotifyTitle
                    } else if (isTwitter) {
                        val authStr = if (!twitterAuthor.isNullOrBlank()) "@$twitterAuthor" else "Post"
                        val idStr = twitterStatusId ?: jobId.take(8)
                        "Twitter/X: $authStr ($idStr)"
                    } else if (isTikTok) {
                        val tStr = tikTokTitle ?: "TikTok Video"
                        "TikTok: $tStr"
                    } else if (isTwitch) {
                        val tStr = twitchTitle ?: "Twitch Broadcast"
                        val aStr = if (!twitchAuthor.isNullOrBlank()) "@$twitchAuthor" else "Streamer"
                        "Twitch: $aStr - $tStr"
                    } else {
                        url
                    }
                    updateForegroundService(displayLabel, "Downloading media...", 5)
                    emitEventToFrontend(jobId, "downloading", 5f, "0 MB/s", "--:--", 0, 0, null)

                    val producedFile = if (isSpotify) {
                        downloadSpotifyDirect(
                            jobId = jobId,
                            spotifyTitle = spotifyTitle ?: "",
                            spotifyArtist = spotifyArtist ?: "",
                            spotifyAlbum = spotifyAlbum,
                            thumbnailUrl = mediaThumbnail,
                            cacheDir = cacheDir,
                            displayLabel = displayLabel
                        )
                    } else if (isTwitch) {
                        downloadTwitchDirect(
                            jobId = jobId,
                            url = url,
                            twitchTitle = twitchTitle ?: "Twitch Broadcast",
                            twitchAuthor = twitchAuthor ?: "Twitch Streamer",
                            format = format,
                            quality = quality,
                            cacheDir = cacheDir,
                            displayLabel = displayLabel
                        )
                    } else {
                        val targetUrl = url.trim()
                        val outputPattern = "${cacheDir.absolutePath}/%(title)s.%(ext)s"

                        val request = YoutubeDLRequest(targetUrl)
                        request.addOption("--ignore-config")
                        request.addOption("--no-plugin-dirs")
                        request.addOption("--no-playlist")
                        request.addOption("--no-warnings")
                        request.addOption("-o", outputPattern)

                        if (format.equals("mp3", ignoreCase = true)) {
                            request.addOption("-x")
                            request.addOption("--audio-format", "mp3")
                            request.addOption("--embed-thumbnail")
                            request.addOption("--add-metadata")
                            request.addOption("--convert-thumbnails", "jpg")
                            request.addOption("--no-abort-on-error")
                            when (quality.lowercase()) {
                                "medium" -> request.addOption("--audio-quality", "4")
                                "low" -> request.addOption("--audio-quality", "8")
                                else -> request.addOption("--audio-quality", "0")
                            }
                        } else {
                            request.addOption("--merge-output-format", "mp4")
                            if (isTikTok || isTwitter || quality.equals("best", ignoreCase = true)) {
                                request.addOption("-S", "ext:mp4:m4a")
                                request.addOption("-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best")
                            } else {
                                when (quality.lowercase()) {
                                    "high" -> {
                                        request.addOption("-S", "res:1080,ext:mp4:m4a")
                                        request.addOption("-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best")
                                    }
                                    "medium" -> {
                                        request.addOption("-S", "res:720,ext:mp4:m4a")
                                        request.addOption("-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best")
                                    }
                                    "low" -> {
                                        request.addOption("-S", "res:480,ext:mp4:m4a")
                                        request.addOption("-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best")
                                    }
                                    else -> {
                                        request.addOption("-S", "ext:mp4:m4a")
                                        request.addOption("-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best")
                                    }
                                }
                            }
                            request.addOption("--postprocessor-args", "ffmpeg:-movflags +faststart")
                        }

                        var fileMatch: File? = null
                        try {
                            // Execute via bundled engine
                            val response: YoutubeDLResponse = YoutubeDL.getInstance().execute(request, jobId) { progress, etaInSeconds, line ->
                                val speed = parseSpeedFromLine(line)
                                val etaStr = if (etaInSeconds > 0) "${etaInSeconds}s" else "--:--"
                                updateForegroundService(displayLabel, "Downloading: ${progress.toInt()}% ($speed)", progress.toInt())
                                emitEventToFrontend(jobId, "downloading", progress, speed, etaStr, 0, 0, null)
                            }

                            fileMatch = cacheDir.listFiles()?.firstOrNull {
                                if (format.equals("mp3", ignoreCase = true)) it.name.endsWith(".mp3", ignoreCase = true)
                                else it.name.endsWith(".mp4", ignoreCase = true)
                            }

                            // Fallback: If target format wasn't produced directly by yt-dlp, inspect any valid media container and auto-transcode via FFmpeg
                            if (fileMatch == null || !fileMatch.exists() || fileMatch.length() == 0L) {
                                val candidate = cacheDir.listFiles()?.firstOrNull { f ->
                                    f.isFile && f.length() > 0L && !f.name.endsWith(".part", ignoreCase = true) && !f.name.endsWith(".ytdl", ignoreCase = true)
                                }
                                if (candidate != null) {
                                    val targetExt = if (format.equals("mp3", ignoreCase = true)) "mp3" else "mp4"
                                    val convertedFile = File(cacheDir, "${candidate.nameWithoutExtension}_converted.$targetExt")
                                    try {
                                        val cmd = if (format.equals("mp3", ignoreCase = true)) {
                                            listOf("-y", "-i", candidate.absolutePath, "-vn", "-c:a", "libmp3lame", "-q:a", "2", convertedFile.absolutePath)
                                        } else {
                                            listOf("-y", "-i", candidate.absolutePath, "-c:v", "libx264", "-c:a", "aac", "-movflags", "+faststart", convertedFile.absolutePath)
                                        }
                                        val transcodeOk = runFFmpeg(cmd)
                                        if (transcodeOk && convertedFile.exists() && convertedFile.length() > 0L) {
                                            fileMatch = convertedFile
                                        } else if (candidate.extension.equals(targetExt, ignoreCase = true)) {
                                            fileMatch = candidate
                                        }
                                    } catch (ffEx: Throwable) {
                                        runtime.diagnostics.record("ffmpeg_fallback_error", jobId, ffEx)
                                    }
                                }
                            }
                        } catch (ytEx: Throwable) {
                            runtime.diagnostics.record("ytdlp_error", jobId, ytEx)
                        }

                        // Direct fallback if yt-dlp failed on TikTok or Twitter
                        if (fileMatch == null || !fileMatch.exists() || fileMatch.length() == 0L) {
                            if (isTikTok) {
                                android.util.Log.i("LocalFlux", "yt-dlp failed for TikTok; initiating direct TikWM stream")
                                fileMatch = downloadTikTokDirect(jobId, targetUrl, format, cacheDir, displayLabel)
                            } else if (isTwitter) {
                                android.util.Log.i("LocalFlux", "yt-dlp failed for Twitter; initiating direct Twitter stream")
                                fileMatch = downloadTwitterDirect(jobId, targetUrl, twitterStatusId, format, cacheDir, displayLabel)
                            }
                        }

                        fileMatch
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

                    // Resolve final clean filename (e.g. Twitter_@author_statusId.ext for Twitter/X)
                    val targetExt = if (format.equals("mp3", ignoreCase = true)) ".mp3" else ".mp4"
                    val finalFileName = if (isTwitter) {
                        val cleanAuth = twitterAuthor?.replace(Regex("[^a-zA-Z0-9_]"), "")?.takeIf { it.isNotEmpty() }
                        val cleanId = twitterStatusId ?: Regex("""\d{5,25}""").find(url)?.value ?: jobId.take(8)
                        val base = if (cleanAuth != null) "Twitter_@${cleanAuth}_${cleanId}" else "Twitter_${cleanId}"
                        sanitizeFilename("$base$targetExt")
                    } else {
                        sanitizeFilename(producedFile.name)
                    }

                    val isAudio = isSpotify || format.equals("mp3", ignoreCase = true)
                    if (synchronized(activeJobIds) { !activeJobIds.contains(jobId) }) throw kotlinx.coroutines.CancellationException("Cancelled by user")
                    finalOutputPath = saveFileToDestination(producedFile, finalFileName, outputDirStr, isAudio)
                    val finishedStatus = if (synchronized(activeJobIds) { activeJobIds.contains(jobId) }) "completed" else "cancelled"
                    emitEventToFrontend(jobId, finishedStatus, 100f, "Done", "0s", producedFile.length(), producedFile.length(), finalOutputPath)
                    if (!runtime.isStopping()) runtime.database.recordExport(jobId, null)

                } catch (t: Exception) {
                    val isCancelled = synchronized(activeJobIds) { !activeJobIds.contains(jobId) } || t.message?.contains("destroy", ignoreCase = true) == true
                    if (runtime.isStopping()) return@withPermit
                    if (isCancelled) {
                        var partialOutputPath: String? = null
                        if (keepPartial) {
                            try {
                                val scratchDir = DownloadSecurity.scratchDirectory(context.cacheDir, jobId)
                                val baseTitle = when {
                                    isSpotify && spotifyTitle != null -> if (spotifyArtist != null) "$spotifyArtist - $spotifyTitle" else spotifyTitle
                                    isTwitter && twitterAuthor != null -> "Twitter_@${twitterAuthor}_${jobId.take(8)}"
                                    isTikTok && tikTokTitle != null -> tikTokTitle
                                    isTwitch && twitchTitle != null -> if (twitchAuthor != null) "$twitchAuthor - $twitchTitle" else twitchTitle
                                    else -> "Media_${jobId.take(8)}"
                                }
                                partialOutputPath = salvagePartialMedia(
                                    jobId = jobId,
                                    scratchDir = scratchDir,
                                    format = format,
                                    baseTitle = baseTitle,
                                    outputDirStr = outputDirStr,
                                    isSpotify = isSpotify,
                                    spotifyTitle = spotifyTitle,
                                    spotifyArtist = spotifyArtist,
                                    spotifyAlbum = spotifyAlbum
                                )
                            } catch (e: Exception) {
                                runtime.diagnostics.record("partial_salvage_error", jobId, e)
                            }
                        }

                        if (partialOutputPath != null) {
                            emitEventToFrontend(jobId, "cancelled", 100f, "Partial Saved", "0s", 0, 0, partialOutputPath, "Cancelled by user (Partial saved)")
                        } else {
                            emitEventToFrontend(jobId, "cancelled", 0f, "Cancelled", "0s", 0, 0, null, "Cancelled by user")
                        }
                    } else {
                        emitEventToFrontend(jobId, "failed", 0f, "Failed", "0s", 0, 0, null, t.message ?: "Download failed")
                    }
                } finally {
                    synchronized(activeJobIds) {
                        activeJobIds.remove(jobId)
                    }
                    runningJobId = null
                    try {
                        DownloadSecurity.scratchDirectory(context.cacheDir, jobId).deleteRecursively()
                    } catch (_: Throwable) {}
                }
        }

        val resJson = JSONObject()
        resJson.put("id", jobId)
        resJson.put("status", "queued")
        return resJson.toString()
    }

    private fun saveFileToDestination(
        sourceFile: File,
        fileName: String,
        outputDirStr: String?,
        isAudio: Boolean,
        allowCancelled: Boolean = false
    ): String {
        require(DownloadSecurity.isScratchMediaFile(sourceFile, context.cacheDir)) { "Invalid media export source" }
        val safeFileName = sanitizeFilename(fileName)
        val exportingJob = runningJobId
        val digest = DownloadRuntime.hash(sourceFile.inputStream())
        fun record(path: String) {
            if (exportingJob != null) runtime.database.recordExport(exportingJob,
                JSONObject().put("path", path).put("sha256", digest))
        }
        fun copy(output: java.io.OutputStream) {
            sourceFile.inputStream().use { input ->
                val buffer = ByteArray(32 * 1024)
                while (true) {
                    if (runtime.isStopping() || (!allowCancelled && exportingJob != null &&
                        synchronized(activeJobIds) { !activeJobIds.contains(exportingJob) })) {
                        throw kotlinx.coroutines.CancellationException("Export interrupted")
                    }
                    val count = input.read(buffer)
                    if (count < 0) break
                    output.write(buffer, 0, count)
                }
                output.flush()
            }
        }
        val isSaf = outputDirStr?.startsWith("content://") == true
        if (isSaf && outputDirStr != null) {
            val treeUri = Uri.parse(outputDirStr)
            val mimeType = if (isAudio) "audio/mpeg" else "video/mp4"

            val docId = DocumentsContract.getTreeDocumentId(treeUri)
            val parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)

            val newDocUri = DocumentsContract.createDocument(
                context.contentResolver,
                parentDocUri,
                mimeType,
                safeFileName
            ) ?: throw IOException("Failed to create document '$safeFileName' in SAF folder: $outputDirStr")

            try {
                record(newDocUri.toString())
                context.contentResolver.openOutputStream(newDocUri)?.use(::copy)
                    ?: throw IOException("Failed to open output stream for SAF document")
            } catch (failure: Exception) {
                if (!runtime.isStopping()) {
                    val removed = runCatching { DocumentsContract.deleteDocument(context.contentResolver, newDocUri) }.getOrDefault(false)
                    if (removed && exportingJob != null) runtime.database.recordExport(exportingJob, null)
                }
                throw failure
            }

            return newDocUri.toString()
        } else {
            val targetDir = if (!outputDirStr.isNullOrBlank()) {
                File(outputDirStr)
            } else {
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            }
            if (!targetDir.exists()) {
                targetDir.mkdirs()
            }

            val destFile = resolveUniqueFile(targetDir, safeFileName)
            try {
                record(destFile.absolutePath)
                destFile.outputStream().use(::copy)
            } catch (failure: Exception) {
                if (!runtime.isStopping() && (!destFile.exists() || destFile.delete()) && exportingJob != null)
                    runtime.database.recordExport(exportingJob, null)
                throw failure
            }

            try {
                val mediaScanIntent = Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE)
                mediaScanIntent.data = Uri.fromFile(destFile)
                context.sendBroadcast(mediaScanIntent)
            } catch (_: Exception) {}

            return destFile.absolutePath
        }
    }

    private fun salvagePartialMedia(
        jobId: String,
        scratchDir: File,
        format: String,
        baseTitle: String,
        outputDirStr: String?,
        isSpotify: Boolean,
        spotifyTitle: String?,
        spotifyArtist: String?,
        spotifyAlbum: String?
    ): String? {
        if (!scratchDir.exists()) return null

        val files = scratchDir.listFiles() ?: return null
        val candidates = files.filter { file ->
            file.isFile && file.length() >= 1_000_000L && (
                file.name.endsWith(".part", ignoreCase = true) ||
                file.name.endsWith(".ts", ignoreCase = true) ||
                file.name.endsWith(".mp4", ignoreCase = true) ||
                file.name.endsWith(".m4a", ignoreCase = true) ||
                file.name.endsWith(".webm", ignoreCase = true) ||
                file.name.endsWith(".mp3", ignoreCase = true) ||
                file.name.contains(jobId)
            )
        }.sortedByDescending { it.length() }

        if (candidates.isEmpty()) return null
        val bestCandidate = candidates.first()

        val isAudio = isSpotify || format.equals("mp3", ignoreCase = true)
        val ext = if (isAudio) ".mp3" else ".mp4"
        val cleanBase = sanitizeFilename(baseTitle)
        val partialTargetName = "[Partial] $cleanBase$ext"
        val salvagedScratchFile = File(scratchDir, "salvaged_partial_$jobId$ext")

        val ffArgs = if (isAudio) {
            listOf(
                "-y",
                "-err_detect", "ignore_err",
                "-i", bestCandidate.absolutePath,
                "-vn",
                "-c:a", "libmp3lame",
                "-b:a", "192k",
                salvagedScratchFile.absolutePath
            )
        } else {
            listOf(
                "-y",
                "-err_detect", "ignore_err",
                "-i", bestCandidate.absolutePath,
                "-c", "copy",
                "-movflags", "+faststart",
                salvagedScratchFile.absolutePath
            )
        }

        val success = try {
            runFFmpeg(ffArgs) && salvagedScratchFile.exists() && salvagedScratchFile.length() > 0
        } catch (e: Exception) {
            runtime.diagnostics.record("ffmpeg_salvage_error", jobId, e)
            false
        }

        val finalSource = if (success) salvagedScratchFile else bestCandidate

        if (isSpotify && isAudio && finalSource.exists() && spotifyTitle != null) {
            try {
                tagMp3(finalSource, spotifyTitle, spotifyArtist ?: "Unknown Artist", spotifyAlbum)
            } catch (_: Exception) {}
        }

        return try {
            saveFileToDestination(finalSource, partialTargetName, outputDirStr, isAudio, allowCancelled = true)
        } catch (e: Exception) {
            runtime.diagnostics.record("partial_export_error", jobId, e)
            null
        }
    }

    fun cancelDownload(jobId: String): Boolean {
        if (!DownloadSecurity.isSafeJobId(jobId)) return false
        synchronized(activeJobIds) {
            activeJobIds.remove(jobId)
        }
        return try {
            if (runningJobId == jobId) {
                activeConnection?.disconnect()
                YoutubeDL.getInstance().destroyProcessById(jobId)
                ffmpegProcess?.let(::terminateProcess)
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    fun interrupt(jobId: String) {
        activeConnection?.disconnect()
        synchronized(activeJobIds) { activeJobIds.remove(jobId) }
        ffmpegProcess?.let(::terminateProcess)
        runCatching { YoutubeDL.getInstance().destroyProcessById(jobId) }
    }

    private fun downloadTikTokDirect(
        jobId: String,
        url: String,
        format: String,
        cacheDir: File,
        displayLabel: String
    ): File {
        val queryTikWM: () -> JSONObject = {
            withHttpConnection("https://www.tikwm.com/api/") { conn ->
            conn.requestMethod = "POST"
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
            conn.connectTimeout = 12000
            conn.readTimeout = 12000
            conn.doOutput = true

            val encodedUrl = java.net.URLEncoder.encode(url, "UTF-8")
            val body = "url=$encodedUrl&hd=1"
            conn.outputStream.use { os ->
                os.write(body.toByteArray(Charsets.UTF_8))
            }

            if (conn.responseCode !in 200..299) {
                throw IOException("TikWM API returned HTTP ${conn.responseCode}")
            }

            val resp = readMetadata(conn)
            JSONObject(resp)
            }
        }

        var json = queryTikWM()
        if (json.optInt("code", -1) == -1 && json.optString("msg", "").contains("limit", ignoreCase = true)) {
            Thread.sleep(1100)
            json = queryTikWM()
        }

        if (json.optInt("code", -1) != 0) {
            throw IOException(json.optString("msg", "TikWM extraction failed"))
        }

        val data = json.getJSONObject("data")
        val isMp3 = format.equals("mp3", ignoreCase = true)
        val streamUrl = if (isMp3 && data.has("music") && data.optString("music").isNotBlank()) {
            data.getString("music")
        } else {
            val hd = data.optString("hdplay")
            if (hd.isNotBlank()) hd else data.getString("play")
        }

        val title = data.optString("title").ifBlank { "tiktok_${jobId.take(8)}" }
        val safeName = sanitizeFilename(title)
        val ext = if (isMp3) "mp3" else "mp4"
        val rawFile = File(cacheDir, "raw_${jobId}.$ext")

        streamHttpFile(streamUrl, rawFile, jobId, displayLabel)

        if (rawFile.exists() && rawFile.length() > 0L) {
            if (isMp3 && !isMp3HeaderValid(rawFile)) {
                val converted = File(cacheDir, "${safeName}.mp3")
                val cmd = listOf("-y", "-i", rawFile.absolutePath, "-vn", "-c:a", "libmp3lame", "-q:a", "2", converted.absolutePath)
                if (runFFmpeg(cmd) && converted.exists() && converted.length() > 0L) {
                    rawFile.delete()
                    return converted
                }
            }
            val finalFile = File(cacheDir, "$safeName.$ext")
            if (rawFile.renameTo(finalFile)) {
                return finalFile
            }
            rawFile.copyTo(finalFile, overwrite = true)
            rawFile.delete()
            return finalFile
        }

        throw IllegalStateException("Direct TikTok download produced 0 bytes")
    }

    private fun downloadTwitterDirect(
        jobId: String,
        url: String,
        statusId: String?,
        format: String,
        cacheDir: File,
        displayLabel: String
    ): File {
        val cleanId = statusId ?: Regex("""\d{5,25}""").find(url)?.value
            ?: throw IllegalArgumentException("Could not extract status ID for Twitter download")

        var streamUrl: String? = null
        try {
            withHttpConnection("https://api.fxtwitter.com/i/status/$cleanId") { fxConn ->
            fxConn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
            fxConn.connectTimeout = 10000
            fxConn.readTimeout = 10000
            if (fxConn.responseCode in 200..299) {
                val resp = readMetadata(fxConn)
                val json = JSONObject(resp)
                val tweet = json.optJSONObject("tweet")
                val media = tweet?.optJSONObject("media")
                val videos = media?.optJSONArray("videos")
                if (videos != null && videos.length() > 0) {
                    val firstVid = videos.getJSONObject(0)
                    val formats = firstVid.optJSONArray("formats")
                    if (formats != null && formats.length() > 0) {
                        var maxBitrate = -1
                        var bestUrl: String? = null
                        for (i in 0 until formats.length()) {
                            val f = formats.getJSONObject(i)
                            val br = f.optInt("bitrate", 0)
                            val fUrl = f.optString("url")
                            if (fUrl.isNotBlank() && (f.optString("container") == "mp4" || fUrl.contains(".mp4"))) {
                                if (br >= maxBitrate) {
                                    maxBitrate = br
                                    bestUrl = fUrl
                                }
                            }
                        }
                        streamUrl = bestUrl ?: firstVid.optString("url")
                    } else {
                        streamUrl = firstVid.optString("url")
                    }
                }
            }
            }
        } catch (fxErr: Exception) {
            runtime.diagnostics.record("twitter_api_error", jobId, fxErr)
        }

        // VxTwitter API fallback
        if (streamUrl.isNullOrBlank()) {
            try {
                withHttpConnection("https://api.vxtwitter.com/Twitter/status/$cleanId") { vxConn ->
                vxConn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
                vxConn.connectTimeout = 10000
                vxConn.readTimeout = 10000
                if (vxConn.responseCode in 200..299) {
                    val resp = readMetadata(vxConn)
                    val json = JSONObject(resp)
                    val mediaList = json.optJSONArray("media_extended")
                    if (mediaList != null) {
                        for (i in 0 until mediaList.length()) {
                            val m = mediaList.getJSONObject(i)
                            val mType = m.optString("type")
                            if (mType == "video" || mType == "gif") {
                                val u = m.optString("url")
                                if (u.isNotBlank()) {
                                    streamUrl = u
                                    break
                                }
                            }
                        }
                    }
                }
                }
            } catch (vxErr: Exception) {
                runtime.diagnostics.record("twitter_fallback_error", jobId, vxErr)
            }
        }

        if (streamUrl.isNullOrBlank()) {
            streamUrl = "https://d.fxtwitter.com/i/status/$cleanId.mp4"
        }

        val isMp3 = format.equals("mp3", ignoreCase = true)
        val rawFile = File(cacheDir, "raw_${jobId}.mp4")
        streamHttpFile(requireNotNull(streamUrl) { "No media stream was resolved" }, rawFile, jobId, displayLabel)

        if (rawFile.exists() && rawFile.length() > 0L) {
            if (isMp3) {
                val converted = File(cacheDir, "Twitter_${cleanId}.mp3")
                val cmd = listOf("-y", "-i", rawFile.absolutePath, "-vn", "-c:a", "libmp3lame", "-q:a", "2", converted.absolutePath)
                if (runFFmpeg(cmd) && converted.exists() && converted.length() > 0L) {
                    rawFile.delete()
                    return converted
                }
            }
            val finalFile = File(cacheDir, "Twitter_${cleanId}.mp4")
            if (rawFile.renameTo(finalFile)) {
                return finalFile
            }
            rawFile.copyTo(finalFile, overwrite = true)
            rawFile.delete()
            return finalFile
        }

        throw IllegalStateException("Direct Twitter download produced 0 bytes")
    }

    private fun downloadTwitchDirect(
        jobId: String,
        url: String,
        twitchTitle: String,
        twitchAuthor: String,
        format: String,
        quality: String,
        cacheDir: File,
        displayLabel: String
    ): File {
        val isMp3 = format.equals("mp3", ignoreCase = true)
        val ext = if (isMp3) "mp3" else "mp4"

        // 1. Resolve direct stream URL (HLS playlist for VOD, or direct MP4 for Clip)
        val streamUrl = resolveTwitchStreamUrl(url, isMp3, quality)

        // 2. Prepare output file names
        val safeTitle = sanitizeFilename(twitchTitle)
        val safeAuthor = sanitizeFilename(twitchAuthor)
        val cleanName = if (safeAuthor.isNotBlank()) "Twitch_${safeAuthor}_${safeTitle}.$ext" else "Twitch_${safeTitle}.$ext"
        val targetFile = File(cacheDir, cleanName)

        val isHls = streamUrl.contains(".m3u8", ignoreCase = true)

        if (isHls) {
            // HLS Stream (VOD): Download segments via native HTTP into local raw.ts, then remux or transcode locally
            val rawFile = File(cacheDir, "raw_${jobId}.ts")
            try {
                downloadHlsStream(streamUrl, rawFile, jobId, displayLabel)

                if (!rawFile.exists() || rawFile.length() == 0L) {
                    throw IllegalStateException("Twitch HLS download produced 0 bytes")
                }

                updateForegroundService(displayLabel, if (isMp3) "Converting to MP3..." else "Finalizing MP4 video...", 92)
                emitEventToFrontend(jobId, "downloading", 92f, "Processing", "--:--", rawFile.length(), rawFile.length(), null)

                val ffArgs = if (isMp3) {
                    listOf(
                        "-y",
                        "-i", rawFile.absolutePath,
                        "-vn",
                        "-c:a", "libmp3lame",
                        "-q:a", "2",
                        "-metadata", "title=$twitchTitle",
                        "-metadata", "artist=$twitchAuthor",
                        targetFile.absolutePath
                    )
                } else {
                    listOf(
                        "-y",
                        "-i", rawFile.absolutePath,
                        "-c", "copy",
                        "-movflags", "+faststart",
                        targetFile.absolutePath
                    )
                }

                val success = runFFmpeg(ffArgs)
                if (success && targetFile.exists() && targetFile.length() > 0L) {
                    rawFile.delete()
                    return targetFile
                }

                // Fallback for MP4: If FFmpeg stream copy failed, rename raw TS as playable fallback
                if (!isMp3 && rawFile.exists() && rawFile.length() > 0L) {
                    val fallbackFile = File(cacheDir, if (safeAuthor.isNotBlank()) "Twitch_${safeAuthor}_${safeTitle}.ts" else "Twitch_${safeTitle}.ts")
                    if (rawFile.renameTo(fallbackFile)) {
                        return fallbackFile
                    }
                }

                throw IllegalStateException("Failed to remux Twitch HLS stream into $ext")
            } finally {
                if (rawFile.exists()) {
                    rawFile.delete()
                }
            }
        } else {
            // Direct MP4 URL (Clip): Stream directly via HTTP, then convert or finalize
            val rawFile = File(cacheDir, "raw_${jobId}.mp4")
            try {
                streamHttpFile(streamUrl, rawFile, jobId, displayLabel)

                if (!rawFile.exists() || rawFile.length() == 0L) {
                    throw IllegalStateException("Twitch clip download produced 0 bytes")
                }

                if (isMp3) {
                    updateForegroundService(displayLabel, "Converting to MP3...", 92)
                    emitEventToFrontend(jobId, "downloading", 92f, "Processing", "--:--", rawFile.length(), rawFile.length(), null)
                    val ffArgs = listOf(
                        "-y",
                        "-i", rawFile.absolutePath,
                        "-vn",
                        "-c:a", "libmp3lame",
                        "-q:a", "2",
                        "-metadata", "title=$twitchTitle",
                        "-metadata", "artist=$twitchAuthor",
                        targetFile.absolutePath
                    )
                    if (runFFmpeg(ffArgs) && targetFile.exists() && targetFile.length() > 0L) {
                        rawFile.delete()
                        return targetFile
                    }
                    throw IllegalStateException("Failed to convert Twitch clip to MP3")
                } else {
                    // Remux MP4 with faststart
                    val ffArgs = listOf(
                        "-y",
                        "-i", rawFile.absolutePath,
                        "-c", "copy",
                        "-movflags", "+faststart",
                        targetFile.absolutePath
                    )
                    if (runFFmpeg(ffArgs) && targetFile.exists() && targetFile.length() > 0L) {
                        rawFile.delete()
                        return targetFile
                    }
                    if (rawFile.renameTo(targetFile)) {
                        return targetFile
                    }
                    rawFile.copyTo(targetFile, overwrite = true)
                    rawFile.delete()
                    return targetFile
                }
            } finally {
                if (rawFile.exists()) {
                    rawFile.delete()
                }
            }
        }
    }

    private fun downloadHlsStream(
        playlistUrl: String,
        targetRawFile: File,
        jobId: String,
        displayLabel: String
    ) {
        val text = withHttpConnection(playlistUrl) { conn ->
        conn.connectTimeout = 15000
        conn.readTimeout = 15000
        conn.instanceFollowRedirects = true
        conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")

        if (conn.responseCode !in 200..299) {
            throw IOException("Failed to load HLS variant playlist (HTTP ${conn.responseCode})")
        }

            readMetadata(conn, 4 * 1024 * 1024)
        }
        val baseUrl = playlistUrl.substringBeforeLast('/') + "/"
        val chunkUrls = ArrayList<String>()

        for (line in text.lines()) {
            val trimmed = line.trim()
            if (trimmed.isNotEmpty() && !trimmed.startsWith("#")) {
                val fullUrl = if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                    trimmed
                } else {
                    baseUrl + trimmed
                }
                chunkUrls.add(fullUrl)
            }
        }

        if (chunkUrls.isEmpty()) {
            throw IllegalStateException("No media segments found in HLS playlist")
        }

        val totalChunks = chunkUrls.size
        var downloadedBytes = 0L
        var lastEmitTime = System.currentTimeMillis()
        val startTime = System.currentTimeMillis()

        targetRawFile.parentFile?.mkdirs()
        if (targetRawFile.exists()) targetRawFile.delete()

        targetRawFile.outputStream().use { fos ->
            val buffer = ByteArray(64 * 1024)
            for ((index, chunkUrl) in chunkUrls.withIndex()) {
                val stillActive = synchronized(activeJobIds) { activeJobIds.contains(jobId) }
                if (!stillActive) {
                    throw InterruptedException("Download cancelled by user")
                }

                var chunkRetries = 3
                var chunkSuccess = false
                while (chunkRetries > 0 && !chunkSuccess) {
                    try {
                        withHttpConnection(chunkUrl) { cConn ->
                        cConn.connectTimeout = 12000
                        cConn.readTimeout = 15000
                        cConn.instanceFollowRedirects = true
                        cConn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")

                        if (cConn.responseCode in 200..299) {
                            cConn.inputStream.use { cis ->
                                var read: Int
                                while (cis.read(buffer).also { read = it } != -1) {
                                    if (runtime.isStopping() || synchronized(activeJobIds) { !activeJobIds.contains(jobId) })
                                        throw kotlinx.coroutines.CancellationException("Download interrupted")
                                    fos.write(buffer, 0, read)
                                    downloadedBytes += read
                                }
                            }
                            chunkSuccess = true
                        } else {
                            throw IOException("HTTP ${cConn.responseCode} downloading segment $index")
                        }
                        }
                    } catch (ce: Exception) {
                        if (runtime.isStopping() || synchronized(activeJobIds) { !activeJobIds.contains(jobId) }) throw ce
                        chunkRetries--
                        if (chunkRetries == 0) throw ce
                        Thread.sleep(300)
                    }
                }

                val now = System.currentTimeMillis()
                if (now - lastEmitTime >= 500 || index == totalChunks - 1) {
                    val pct = (((index + 1).toFloat() / totalChunks.toFloat()) * 90f).coerceAtMost(90f)
                    val elapsedSec = ((now - startTime) / 1000.0).coerceAtLeast(0.001)
                    val speedBps = downloadedBytes / elapsedSec
                    val speedStr = if (speedBps > 1024 * 1024) {
                        String.format(java.util.Locale.US, "%.1f MB/s", speedBps / (1024.0 * 1024.0))
                    } else {
                        String.format(java.util.Locale.US, "%.0f KB/s", speedBps / 1024.0)
                    }
                    val estTotalBytes = (downloadedBytes / (index + 1)) * totalChunks
                    val remBytes = (estTotalBytes - downloadedBytes).coerceAtLeast(0)
                    val etaSec = if (speedBps > 0) (remBytes / speedBps).toLong() else 0L
                    val etaStr = String.format(java.util.Locale.US, "%02d:%02d", etaSec / 60, etaSec % 60)

                    updateForegroundService(displayLabel, "Downloading: ${pct.toInt()}% ($speedStr)", pct.toInt())
                    emitEventToFrontend(jobId, "downloading", pct, speedStr, etaStr, downloadedBytes, estTotalBytes, null)
                    lastEmitTime = now
                }
            }
            fos.flush()
        }
    }

    private fun resolveTwitchStreamUrl(url: String, isAudio: Boolean, quality: String): String {
        val vodMatch = Regex("""(?i)(?:twitch\.tv/(?:(?:[^/?#]+)/v(?:ideo)?|videos)/|player\.twitch\.tv/\?.*?\bvideo=v?|twitch\.tv/[^/?#]+/schedule\?.*?\bvodID=)(\d+)""").find(url)
        if (vodMatch != null) {
            val vodId = vodMatch.groupValues[1]
            val tokenPayload = JSONObject().apply {
                put("operationName", "PlaybackAccessToken")
                put("query", "query PlaybackAccessToken(\$vodID: ID!, \$playerType: String!) { videoPlaybackAccessToken(id: \$vodID, params: {platform: \"web\", playerBackend: \"mediaplayer\", playerType: \$playerType}) { value signature } }")
                put("variables", JSONObject().apply {
                    put("vodID", vodId)
                    put("playerType", "embed")
                })
            }

            val jsonObj = withHttpConnection("https://gql.twitch.tv/gql") { conn ->
            conn.requestMethod = "POST"
            conn.setRequestProperty("Client-ID", "kimne78kx3ncx6brgo4mv6wki5h1ko")
            conn.setRequestProperty("Content-Type", "application/json")
            conn.connectTimeout = 12000
            conn.readTimeout = 12000
            conn.doOutput = true

            conn.outputStream.use { os ->
                os.write(tokenPayload.toString().toByteArray(Charsets.UTF_8))
            }

                JSONObject(readMetadata(conn))
            }
            val tokObj = jsonObj.optJSONObject("data")?.optJSONObject("videoPlaybackAccessToken")
                ?: throw IllegalStateException("Failed to get Twitch VOD playback access token")

            val token = tokObj.getString("value")
            val sig = tokObj.getString("signature")

            val usherUrl = "https://usher.ttvnw.net/vod/v2/$vodId.m3u8?sig=$sig&token=${java.net.URLEncoder.encode(token, "UTF-8")}&allow_source=true&allow_audio_only=true&include_unavailable=true&platform=web&player_backend=mediaplayer&playlist_include_framerate=true&supported_codecs=av1,h265,h264"
            val m3u8Text = withHttpConnection(usherUrl) { usherConn ->
            usherConn.connectTimeout = 12000
            usherConn.readTimeout = 12000

            if (usherConn.responseCode == 403) {
                throw IllegalStateException("This Twitch VOD is subscriber-only or restricted.")
            }

                readMetadata(usherConn, 4 * 1024 * 1024)
            }
            val lines = m3u8Text.lines()
            var selectedUrl: String? = null
            var firstUrl: String? = null

            for (i in lines.indices) {
                val line = lines[i].trim()
                if (line.startsWith("http")) {
                    if (firstUrl == null) firstUrl = line
                    val prevLine = lines.getOrNull(i - 1) ?: ""
                    if (isAudio && prevLine.contains("audio", ignoreCase = true)) {
                        selectedUrl = line
                        break
                    }
                    if (!isAudio && quality.isNotBlank() && quality != "best" && prevLine.contains(quality, ignoreCase = true)) {
                        selectedUrl = line
                        break
                    }
                }
            }

            return selectedUrl ?: firstUrl ?: throw IllegalStateException("No streams found in Twitch VOD playlist")
        }

        // Clip resolution
        val clipMatch = Regex("""(?i)(?:clips\.twitch\.tv/|(?:(?:www\.|m\.|go\.)?twitch\.tv/(?:[^/?#]+/)?clip/))([a-zA-Z0-9_-]+)""").find(url)
        if (clipMatch != null) {
            val slug = clipMatch.groupValues[1]
            val clipPayload = JSONObject().apply {
                put("operationName", "VideoAccessToken_Clip")
                put("variables", JSONObject().apply { put("slug", slug) })
                put("extensions", JSONObject().apply {
                    put("persistedQuery", JSONObject().apply {
                        put("version", 1)
                        put("sha256Hash", "36b89d2507fce29e5ca551df756d27c1cfe079e2609642b4390aa4c35796eb11")
                    })
                })
            }

            val clipObj = withHttpConnection("https://gql.twitch.tv/gql") { conn ->
            conn.requestMethod = "POST"
            conn.setRequestProperty("Client-ID", "kimne78kx3ncx6brgo4mv6wki5h1ko")
            conn.setRequestProperty("Content-Type", "application/json")
            conn.connectTimeout = 12000
            conn.readTimeout = 12000
            conn.doOutput = true

            conn.outputStream.use { os ->
                os.write(clipPayload.toString().toByteArray(Charsets.UTF_8))
            }

                JSONObject(readMetadata(conn)).optJSONObject("data")?.optJSONObject("clip")
                ?: throw IllegalStateException("Twitch clip not found: $slug")
            }

            val tokenObj = clipObj.optJSONObject("playbackAccessToken")
                ?: throw IllegalStateException("Missing clip playback token")
            val token = tokenObj.getString("value")
            val sig = tokenObj.getString("signature")

            val qualities = clipObj.optJSONArray("videoQualities")
                ?: throw IllegalStateException("Missing clip video qualities")
            val sourceUrl = qualities.optJSONObject(0)?.optString("sourceURL")
                ?: throw IllegalStateException("Missing clip source URL")

            return "$sourceUrl?sig=$sig&token=${java.net.URLEncoder.encode(token, "UTF-8")}"
        }

        throw IllegalArgumentException("Unsupported Twitch URL: $url")
    }

    private fun downloadSpotifyDirect(
        jobId: String,
        spotifyTitle: String,
        spotifyArtist: String,
        spotifyAlbum: String?,
        thumbnailUrl: String?,
        cacheDir: File,
        displayLabel: String
    ): File {
        val cleanTitle = spotifyTitle.trim()
        val rawArtist = spotifyArtist.trim()
        val cleanArtist = if (rawArtist.equals("spotify", ignoreCase = true)) "" else rawArtist
        if (cleanTitle.isEmpty()) {
            throw IllegalArgumentException("Cannot download Spotify track: Track title is missing")
        }

        // 1. Resolve direct download URL via SpotSaver API
        val directUrl = resolveSpotifyStreamUrl(cleanTitle, cleanArtist)

        // 2. Stream into raw scratch file preserving full Unicode in filename
        val baseName = if (cleanArtist.isNotBlank() && cleanTitle.isNotBlank()) {
            "$cleanArtist - $cleanTitle"
        } else {
            cleanTitle
        }
        val cleanName = sanitizeFilename("$baseName.mp3").removeSuffix(".mp3")
        val rawFile = File(cacheDir, "raw_${jobId}.mp3")
        val finalFile = File(cacheDir, "$cleanName.mp3")

        streamHttpFile(directUrl, rawFile, jobId, displayLabel)

        // 3. Download cover image if present
        var coverFile: File? = null
        if (!thumbnailUrl.isNullOrBlank()) {
            try {
                val candidateCover = File(cacheDir, "cover_${jobId}.jpg")
                withHttpConnection(thumbnailUrl) { imgConn ->
                    imgConn.connectTimeout = 10000
                    imgConn.readTimeout = 10000
                    if (imgConn.responseCode in 200..299) {
                        candidateCover.outputStream().use { os ->
                            imgConn.inputStream.copyTo(os)
                        }
                    }
                }
                if (candidateCover.exists() && candidateCover.length() > 0L) {
                    coverFile = candidateCover
                }
            } catch (t: Throwable) {
                runtime.diagnostics.record("cover_art_error", jobId, t)
            }
        }

        // 4. Tag with MP3 metadata and cover artwork if available, then finalize file
        if (rawFile.exists() && rawFile.length() > 0L) {
            tagMp3(rawFile, cleanTitle, cleanArtist, spotifyAlbum, coverFile)
            if (rawFile.renameTo(finalFile)) {
                return finalFile
            }
            rawFile.copyTo(finalFile, overwrite = true)
            rawFile.delete()
            return finalFile
        }

        throw IllegalStateException("Produced Spotify media file not found or is 0 bytes")
    }

    private fun resolveSpotifyStreamUrl(title: String, artist: String): String {
        // Step 1: POST https://spotsaver.net/api/get-id/
        val getIdConn = java.net.URL("https://spotsaver.net/api/get-id/").openConnection() as java.net.HttpURLConnection
        activeConnection = getIdConn
        try {
        getIdConn.requestMethod = "POST"
        getIdConn.setRequestProperty("Content-Type", "application/json")
        getIdConn.setRequestProperty("Referer", "https://spotsaver.net/results/")
        getIdConn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
        getIdConn.connectTimeout = 12000
        getIdConn.readTimeout = 12000
        getIdConn.doOutput = true

        val getIdBody = JSONObject().apply {
            put("title", title)
            if (artist.isNotBlank() && !artist.equals("spotify", ignoreCase = true)) {
                put("artist", artist)
            }
        }.toString()

        getIdConn.outputStream.use { os ->
            os.write(getIdBody.toByteArray(Charsets.UTF_8))
        }

        if (getIdConn.responseCode !in 200..299) {
            throw IOException("SpotSaver get-id failed with HTTP ${getIdConn.responseCode}")
        }

        val getIdResp = readMetadata(getIdConn)
        val getIdJson = JSONObject(getIdResp)
        val videoId = getIdJson.optString("videoId")
        if (videoId.isNullOrBlank()) {
            throw IOException("Could not locate audio match for '${if (artist.isNotBlank()) "$artist - " else ""}$title'")
        }

        // Step 2: POST https://spotsaver.net/api/download/
        val dlConn = java.net.URL("https://spotsaver.net/api/download/").openConnection() as java.net.HttpURLConnection
        activeConnection = dlConn
        try {
        dlConn.requestMethod = "POST"
        dlConn.setRequestProperty("Content-Type", "application/json")
        dlConn.setRequestProperty("Referer", "https://spotsaver.net/results/")
        dlConn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
        dlConn.connectTimeout = 12000
        dlConn.readTimeout = 12000
        dlConn.doOutput = true

        val dlBody = JSONObject().apply {
            put("videoId", videoId)
            put("format", "mp3")
            put("title", if (artist.isNotBlank() && !artist.equals("spotify", ignoreCase = true)) "$artist - $title" else title)
        }.toString()

        dlConn.outputStream.use { os ->
            os.write(dlBody.toByteArray(Charsets.UTF_8))
        }

        if (dlConn.responseCode !in 200..299) {
            throw IOException("SpotSaver download request failed with HTTP ${dlConn.responseCode}")
        }

        val dlResp = readMetadata(dlConn)
        val dlJson = JSONObject(dlResp)
        val downloadUrl = dlJson.optString("downloadUrl").ifBlank {
            dlJson.optString("url").ifBlank {
                dlJson.optString("mediaUrl")
            }
        }

        if (downloadUrl.isNullOrBlank()) {
            throw IOException("SpotSaver did not return a valid MP3 download stream URL")
        }

        return downloadUrl
        } finally { dlConn.disconnect(); if (activeConnection === dlConn) activeConnection = null }
        } finally { getIdConn.disconnect(); if (activeConnection === getIdConn) activeConnection = null }
    }

    private fun streamHttpFile(streamUrl: String, destFile: File, jobId: String, displayLabel: String) {
        var currentUrl = streamUrl
        var hops = 0
        var conn: java.net.HttpURLConnection
        var openedConnection: java.net.HttpURLConnection? = null
        try {
        while (true) {
            val u = java.net.URL(currentUrl)
            DownloadSecurity.mediaHost(currentUrl)
            conn = u.openConnection() as java.net.HttpURLConnection
            openedConnection = conn
            activeConnection = conn
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
            conn.connectTimeout = 15000
            conn.readTimeout = 60000
            conn.connect()

            val code = conn.responseCode
            if (code in 300..399) {
                val loc = conn.getHeaderField("Location") ?: throw IOException("Redirect status $code without Location header")
                currentUrl = if (loc.startsWith("http://") || loc.startsWith("https://")) {
                    loc
                } else {
                    java.net.URL(u, loc).toString()
                }
                hops++
                conn.disconnect()
                if (hops > 5) {
                    throw IOException("Too many redirects: $hops")
                }
                continue
            }
            if (code !in 200..299) {
                throw IOException("Media stream failed with HTTP $code")
            }
            val cType = conn.contentType?.lowercase() ?: ""
            if (cType.contains("text/html") || cType.contains("application/xhtml+xml")) {
                conn.disconnect()
                throw IOException("Server returned web page instead of media stream ($cType)")
            }
            break
        }

        val totalBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            conn.contentLengthLong
        } else {
            conn.contentLength.toLong()
        }

        var downloadedBytes = 0L
        val startTime = System.currentTimeMillis()
        var lastEmitTime = startTime

        conn.inputStream.use { input ->
            destFile.outputStream().use { output ->
                val buffer = ByteArray(32 * 1024)
                var bytesRead: Int
                while (input.read(buffer).also { bytesRead = it } != -1) {
                    synchronized(activeJobIds) {
                        if (!activeJobIds.contains(jobId)) {
                            throw kotlinx.coroutines.CancellationException("Download cancelled by user")
                        }
                    }

                    output.write(buffer, 0, bytesRead)
                    downloadedBytes += bytesRead

                    val now = System.currentTimeMillis()
                    if (now - lastEmitTime >= 500 || (totalBytes > 0 && downloadedBytes >= totalBytes)) {
                        val elapsedSecs = (now - startTime) / 1000.0
                        val speedBps = if (elapsedSecs > 0) downloadedBytes / elapsedSecs else 0.0
                        val speedStr = if (speedBps >= 1024.0 * 1024.0) {
                            String.format(java.util.Locale.US, "%.1f MB/s", speedBps / (1024.0 * 1024.0))
                        } else {
                            String.format(java.util.Locale.US, "%.0f KB/s", speedBps / 1024.0)
                        }

                        val pct = if (totalBytes > 0) {
                            ((downloadedBytes.toFloat() / totalBytes.toFloat()) * 98f).coerceAtMost(98f)
                        } else {
                            50f
                        }

                        val etaStr = if (totalBytes > 0 && speedBps > 0) {
                            val rem = (totalBytes - downloadedBytes).coerceAtLeast(0)
                            val etaSec = (rem / speedBps).toLong()
                            String.format(java.util.Locale.US, "%02d:%02d", etaSec / 60, etaSec % 60)
                        } else {
                            "--:--"
                        }

                        updateForegroundService(displayLabel, "Downloading: ${pct.toInt()}% ($speedStr)", pct.toInt())
                        emitEventToFrontend(jobId, "downloading", pct, speedStr, etaStr, downloadedBytes, totalBytes, null)
                        lastEmitTime = now
                    }
                }
                output.flush()
            }
        }
        } finally { openedConnection?.disconnect(); if (activeConnection === openedConnection) activeConnection = null }
    }

    private fun tagMp3(
        file: File,
        title: String,
        artist: String,
        album: String?,
        coverFile: File? = null
    ) {
        try {
            if (!file.exists() || file.length() == 0L) return
            val cleanTitle = title.trim()
            val cleanArtist = if (artist.equals("spotify", ignoreCase = true)) "" else artist.trim()
            val cleanAlbum = (album ?: "").trim()

            // Tag with FFmpeg preserving complete UTF-8 Unicode ID3v2.3 tags and optional cover art
            val taggedFile = File(file.parentFile, "tagged_${file.name}")
            val cmd = ArrayList<String>()
            cmd.add("-y")
            cmd.add("-i")
            cmd.add(file.absolutePath)
            val hasValidCover = coverFile != null && coverFile.exists() && coverFile.length() > 0L
            if (hasValidCover) {
                cmd.add("-i")
                cmd.add(coverFile!!.absolutePath)
                cmd.add("-map")
                cmd.add("0:a")
                cmd.add("-map")
                cmd.add("1:v")
                cmd.add("-c:a")
                cmd.add("copy")
                cmd.add("-c:v")
                cmd.add("copy")
                cmd.add("-id3v2_version")
                cmd.add("3")
                cmd.add("-metadata:s:v")
                cmd.add("title=Album cover")
                cmd.add("-metadata:s:v")
                cmd.add("comment=Cover (front)")
            } else {
                cmd.add("-codec")
                cmd.add("copy")
                cmd.add("-id3v2_version")
                cmd.add("3")
            }
            if (cleanTitle.isNotEmpty()) {
                cmd.add("-metadata")
                cmd.add("title=$cleanTitle")
            }
            if (cleanArtist.isNotEmpty()) {
                cmd.add("-metadata")
                cmd.add("artist=$cleanArtist")
            }
            if (cleanAlbum.isNotEmpty()) {
                cmd.add("-metadata")
                cmd.add("album=$cleanAlbum")
            }
            cmd.add(taggedFile.absolutePath)

            if (runFFmpeg(cmd) && taggedFile.exists() && taggedFile.length() > 0L) {
                if (taggedFile.renameTo(file)) {
                    return
                }
                taggedFile.copyTo(file, overwrite = true)
                taggedFile.delete()
                return
            }
        } catch (t: Exception) {
            runtime.diagnostics.record("tagging_error", runningJobId, t)
        }
    }

    private fun sanitizeFilename(name: String, maxLen: Int = 100): String {
        val clean = name.replace(Regex("""[\\/:*?"<>|\x00-\x1f\x7f]+"""), "_")
            .trim()
            .trimStart('.', '_')
            .replace(Regex("""_+"""), "_")
        val dotIdx = clean.lastIndexOf('.')
        if (dotIdx > 0) {
            val base = clean.substring(0, dotIdx).take(maxLen)
            val ext = clean.substring(dotIdx)
            return if (base.isEmpty()) "media$ext" else "$base$ext"
        }
        return clean.take(maxLen).ifEmpty { "media" }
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

    private fun <T> withHttpConnection(url: String, block: (java.net.HttpURLConnection) -> T): T =
        withHttpConnection(java.net.URL(url).openConnection() as java.net.HttpURLConnection, block)

    internal fun <T> withHttpConnection(connection: java.net.HttpURLConnection, block: (java.net.HttpURLConnection) -> T): T {
        activeConnection = connection
        try {
            return block(connection)
        } finally {
            connection.disconnect()
            if (activeConnection === connection) activeConnection = null
        }
    }

    internal fun readMetadata(connection: java.net.HttpURLConnection, maxCharacters: Int = 1024 * 1024): String = connection.inputStream.bufferedReader().use { reader ->
        val text = StringBuilder()
        val buffer = CharArray(4096)
        while (true) {
            val count = reader.read(buffer)
            if (count < 0) break
            if (text.length + count > maxCharacters) throw IOException("Metadata response is too large")
            text.append(buffer, 0, count)
        }
        text.toString()
    }

    private fun terminateProcess(process: Process) {
        if (Build.VERSION.SDK_INT >= 26) process.destroyForcibly() else process.destroy()
    }

    private fun runFFmpeg(args: List<String>): Boolean {
        var process: Process? = null
        var drain: Thread? = null
        return try {
            val nativeLibDir = context.applicationInfo.nativeLibraryDir
            val executable = File(nativeLibDir, "libffmpeg.so")
            if (!executable.exists() || runtime.isStopping()) return false
            val builder = ProcessBuilder(listOf(executable.absolutePath, "-nostdin", "-protocol_whitelist", "file,pipe") + args)
                .redirectErrorStream(true)
            val existing = builder.environment()["LD_LIBRARY_PATH"].orEmpty()
            builder.environment()["LD_LIBRARY_PATH"] = if (existing.isBlank()) nativeLibDir else "$nativeLibDir:$existing"
            val running = builder.start()
            process = running
            ffmpegProcess = running
            // Drain fixed-size chunks; no unbounded per-line or per-process logs.
            drain = Thread {
                runCatching {
                    running.inputStream.use { input ->
                        val buffer = ByteArray(4096)
                        while (input.read(buffer) != -1) { /* Output intentionally discarded. */ }
                    }
                }
            }.apply { isDaemon = true; start() }
            val deadline = System.nanoTime() + java.util.concurrent.TimeUnit.MINUTES.toNanos(10)
            var exit: Int
            while (true) {
                if (runtime.isStopping() || System.nanoTime() >= deadline) {
                    terminateProcess(running)
                    throw IOException("Media processing interrupted or timed out")
                }
                val finished = try { exit = running.exitValue(); true } catch (_: IllegalThreadStateException) { exit = -1; false }
                if (finished) break
                Thread.sleep(100)
            }
            if (exit != 0) runtime.diagnostics.record("ffmpeg_exit_$exit", runningJobId)
            exit == 0
        } catch (failure: Exception) {
            runtime.diagnostics.record("ffmpeg_error", runningJobId, failure)
            false
        } finally {
            process?.let { running ->
                runCatching { terminateProcess(running) }
                runCatching { running.inputStream.close() }
                runCatching { running.outputStream.close() }
                runCatching { running.errorStream.close() }
                if (ffmpegProcess === running) ffmpegProcess = null
            }
            runCatching { drain?.join(2000) }
        }
    }

    private fun updateForegroundService(title: String, status: String, progress: Int) {
        runtime.progress(title, status, progress)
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

        runtime.update(payload)
    }
}
