package com.localflux.app

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class DownloaderBridge(
    context: Context,
    webView: WebView
) {
    private val appContext: Context = context.applicationContext
    private val webViewRef = WeakReference(webView)

    private data class QueuedJob(
        val jobId: String,
        val url: String,
        val format: String,
        val quality: String,
        val outputDirStr: String?,
        val metaJson: String?
    )

    companion object {
        private const val TAG = "LocalFlux"
        private const val USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        private const val HTTP_BUFFER_SIZE = 128 * 1024
        private const val SAF_BUFFER_SIZE = 256 * 1024
        private const val MAX_COVER_BYTES = 8L * 1024L * 1024L
        private const val MAX_CONCURRENT_JOBS = 2
        private const val HLS_PARALLEL_WORKERS = 4
        private const val JS_EMIT_THROTTLE_MS = 400L

        // Serialize heavy native processes (yt-dlp Python & FFmpeg) to keep peak RAM low
        private val heavyProcessSemaphore = Semaphore(1)

        // Shared process-wide queue & workers so batch downloads survive cleanly
        private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        private val mainHandler by lazy { Handler(Looper.getMainLooper()) }
        private val initStarted = AtomicBoolean(false)

        @Volatile
        var isFfmpegReady: Boolean = false
            private set

        @Volatile
        var isReady: Boolean = false
            private set

        @Volatile
        var isInitializing: Boolean = false
            private set

        @Volatile
        var initError: String? = null
            private set

        @Volatile
        var ffmpegDeferred = CompletableDeferred<Boolean>()
            private set

        @Volatile
        var initDeferred = CompletableDeferred<Boolean>()
            private set

        fun markInitializing() {
            isInitializing = true
            isReady = false
            initError = null
        }

        fun markFfmpegReady() {
            isFfmpegReady = true
            val d = ffmpegDeferred
            if (!d.isCompleted) d.complete(true)
        }

        fun markReady() {
            isReady = true
            isInitializing = false
            initError = null
            val d = initDeferred
            if (!d.isCompleted) d.complete(true)
        }

        fun markFailed(error: String) {
            isReady = false
            isInitializing = false
            initError = error
            val fd = ffmpegDeferred
            if (!fd.isCompleted) fd.complete(isFfmpegReady)
            val id = initDeferred
            if (!id.isCompleted) id.complete(false)
            // Allow subsequent downloads or manual retries to re-attempt initialization
            initStarted.set(false)
        }

        /**
         * Initializes FFmpeg first (fast, ~300ms) and YoutubeDL second (heavier),
         * so direct HTTP converters (Spotify/TikTok/Twitter/Twitch/Direct) never block on Python extraction.
         */
        fun initEnginesAsync(context: Context) {
            if (isReady) return
            if (!initStarted.compareAndSet(false, true)) return
            val appCtx = context.applicationContext
            if (!isFfmpegReady && ffmpegDeferred.isCompleted) {
                ffmpegDeferred = CompletableDeferred()
            }
            if (!isReady && initDeferred.isCompleted) {
                initDeferred = CompletableDeferred()
            }
            markInitializing()

            ioScope.launch {
                // Sweep stale scratch folders from previous crashed runs
                sweepStaleScratchDirs(appCtx.cacheDir)

                if (!isFfmpegReady) {
                    try {
                        android.util.Log.i(TAG, "Initializing FFmpeg engine...")
                        FFmpeg.getInstance().init(appCtx)
                        markFfmpegReady()
                        android.util.Log.i(TAG, "FFmpeg engine ready.")
                    } catch (t: Throwable) {
                        android.util.Log.e(TAG, "FFmpeg init failed: ${t.message}", t)
                        val fd = ffmpegDeferred
                        if (!fd.isCompleted) fd.complete(false)
                    }
                }

                try {
                    android.util.Log.i(TAG, "Initializing YoutubeDL engine...")
                    YoutubeDL.getInstance().init(appCtx)
                    markReady()
                    android.util.Log.i(TAG, "YoutubeDL engine ready.")

                    // Deferred low-priority yt-dlp update check so startup downloads stay fast & low-RAM
                    delay(15_000L)
                    if (!DownloadService.isRunning) {
                        try {
                            YoutubeDL.getInstance().updateYoutubeDL(appCtx, YoutubeDL.UpdateChannel._STABLE)
                        } catch (updateEx: Throwable) {
                            android.util.Log.w(TAG, "Background yt-dlp update skipped: ${updateEx.message}")
                        }
                    }
                } catch (t: Throwable) {
                    val errMsg = t.message ?: t.toString()
                    android.util.Log.e(TAG, "YoutubeDL init failed: $errMsg", t)
                    markFailed(errMsg)
                }
            }
        }

        private fun sweepStaleScratchDirs(cacheDir: File) {
            try {
                val cutoff = System.currentTimeMillis() - 30 * 60 * 1000L
                cacheDir.listFiles()?.forEach { f ->
                    if (f.isDirectory && f.name.startsWith("localflux_scratch_") && f.lastModified() < cutoff) {
                        f.deleteRecursively()
                    }
                }
            } catch (_: Throwable) {}
        }

        internal fun buildFfmpegLibraryPath(
            nativeLibDir: String?,
            noBackupFilesDir: File?,
            existingLdLibraryPath: String?
        ): String {
            val parts = LinkedHashSet<String>()
            if (noBackupFilesDir != null) {
                val baseDir = File(noBackupFilesDir, "youtubedl-android/packages")
                parts.add(File(baseDir, "ffmpeg/usr/lib").absolutePath)
                parts.add(File(baseDir, "python/usr/lib").absolutePath)
            }
            if (!nativeLibDir.isNullOrBlank()) {
                parts.add(nativeLibDir.trim())
            }
            if (!existingLdLibraryPath.isNullOrBlank()) {
                existingLdLibraryPath.split(':').forEach { segment ->
                    val trimmed = segment.trim()
                    if (trimmed.isNotEmpty()) parts.add(trimmed)
                }
            }
            return parts.joinToString(":")
        }

        internal fun alternateSpotifyCdnUrl(imageUrl: String): String? {
            val trimmed = imageUrl.trim()
            val cdnMatch = Regex("""^https?://image-cdn-[a-z0-9-]+\.spotifycdn\.com/image/([a-f0-9]+.*)$""", RegexOption.IGNORE_CASE)
                .find(trimmed)
            if (cdnMatch != null) {
                return "https://i.scdn.co/image/${cdnMatch.groupValues[1]}"
            }
            val scdnMatch = Regex("""^https?://i\.scdn\.co/image/([a-f0-9]+.*)$""", RegexOption.IGNORE_CASE)
                .find(trimmed)
            if (scdnMatch != null) {
                return "https://image-cdn-ak.spotifycdn.com/image/${scdnMatch.groupValues[1]}"
            }
            return null
        }

        internal fun buildCopyCoverArtFfmpegArgs(
            inputMp3: String,
            outputMp3: String,
            title: String,
            artist: String,
            album: String?,
            coverPath: String
        ): List<String> {
            val cmd = ArrayList<String>(20)
            cmd.add("-y")
            cmd.add("-i")
            cmd.add(inputMp3)
            cmd.add("-i")
            cmd.add(coverPath)
            cmd.add("-map")
            cmd.add("0:a:0")
            cmd.add("-map")
            cmd.add("1:v:0")
            cmd.add("-c:a")
            cmd.add("copy")
            cmd.add("-c:v")
            cmd.add("copy")
            cmd.add("-disposition:v:0")
            cmd.add("attached_pic")
            cmd.add("-metadata:s:v")
            cmd.add("title=Album cover")
            cmd.add("-metadata:s:v")
            cmd.add("comment=Cover (front)")
            cmd.add("-id3v2_version")
            cmd.add("3")
            cmd.add("-write_id3v1")
            cmd.add("1")

            val cleanTitle = title.trim()
            val cleanArtist = if (artist.equals("spotify", ignoreCase = true)) "" else artist.trim()
            val cleanAlbum = (album ?: "").trim()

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
            cmd.add(outputMp3)
            return cmd
        }

        internal fun buildCoverArtFfmpegArgs(
            inputMp3: String,
            outputMp3: String,
            title: String,
            artist: String,
            album: String?,
            coverPath: String?
        ): List<String> {
            val cmd = ArrayList<String>(24)
            cmd.add("-y")
            cmd.add("-i")
            cmd.add(inputMp3)

            if (!coverPath.isNullOrBlank()) {
                cmd.add("-i")
                cmd.add(coverPath)
                cmd.add("-map")
                cmd.add("0:a:0")
                cmd.add("-map")
                cmd.add("1:v:0")
                cmd.add("-c:a")
                cmd.add("copy")
                // Normalize any input image (WebP/PNG/AVIF/JPEG) to <=600x600 baseline JPEG for universal Android & desktop player support
                cmd.add("-c:v")
                cmd.add("mjpeg")
                cmd.add("-vf")
                cmd.add("scale='min(600,iw)':'min(600,ih)':force_original_aspect_ratio=decrease")
                cmd.add("-pix_fmt")
                cmd.add("yuvj420p")
                cmd.add("-q:v")
                cmd.add("3")
                cmd.add("-disposition:v:0")
                cmd.add("attached_pic")
                cmd.add("-metadata:s:v")
                cmd.add("title=Album cover")
                cmd.add("-metadata:s:v")
                cmd.add("comment=Cover (front)")
            } else {
                cmd.add("-c:a")
                cmd.add("copy")
            }

            cmd.add("-id3v2_version")
            cmd.add("3")
            cmd.add("-write_id3v1")
            cmd.add("1")

            val cleanTitle = title.trim()
            val cleanArtist = if (artist.equals("spotify", ignoreCase = true)) "" else artist.trim()
            val cleanAlbum = (album ?: "").trim()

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
            cmd.add(outputMp3)
            return cmd
        }

        internal fun extractYouTubeVideoId(url: String): String? {
            val patterns = listOf(
                Regex("""[?&]v=([a-zA-Z0-9_-]{11})"""),
                Regex("""youtu\.be/([a-zA-Z0-9_-]{11})"""),
                Regex("""youtube\.com/(?:shorts|embed|live|v)/([a-zA-Z0-9_-]{11})""")
            )
            for (p in patterns) {
                val m = p.find(url)
                if (m != null) return m.groupValues[1]
            }
            return null
        }

        internal fun isDirectMediaUrl(url: String): Boolean {
            return try {
                val path = URL(url).path.lowercase(Locale.US)
                path.endsWith(".mp4") || path.endsWith(".mp3") || path.endsWith(".m4a") ||
                    path.endsWith(".webm") || path.endsWith(".wav") || path.endsWith(".flac") ||
                    path.endsWith(".ogg") || path.endsWith(".aac") || path.endsWith(".opus") ||
                    path.endsWith(".mkv") || path.endsWith(".mov")
            } catch (_: Exception) {
                false
            }
        }

        internal fun sanitizeFilename(name: String, maxLen: Int = 100): String {
            val clean = name.replace(Regex("""[\\/:*?"<>|\r\n\t]+"""), "_")
                .trim()
                .replace(Regex("""_+"""), "_")
            val dotIdx = clean.lastIndexOf('.')
            if (dotIdx >= 0 && dotIdx < clean.length - 1) {
                val base = clean.substring(0, dotIdx).trimStart('.', '_').take(maxLen).trimEnd('_', '.', ' ')
                val ext = clean.substring(dotIdx)
                return if (base.isEmpty()) "media$ext" else "$base$ext"
            }
            return clean.trimStart('.', '_').take(maxLen).trimEnd('_', '.', ' ').ifEmpty { "media" }
        }
    }

    private val activeJobIds = ConcurrentHashMap.newKeySet<String>()
    private val activeProcesses = ConcurrentHashMap<String, Process>()
    private val lastEmitTimes = ConcurrentHashMap<String, Long>()
    private val pendingQueue = ConcurrentLinkedQueue<QueuedJob>()
    private val runningWorkers = AtomicInteger(0)
    private val batchTotal = AtomicInteger(0)
    private val batchDone = AtomicInteger(0)

    @Volatile
    private var maxConcurrentJobs: Int = MAX_CONCURRENT_JOBS

    internal fun pendingCount(): Int = pendingQueue.size
    internal fun activeCount(): Int = activeJobIds.size
    internal fun currentWorkerCount(): Int = runningWorkers.get()

    @JavascriptInterface
    fun setMaxConcurrentJobs(limit: Int): Int {
        val clamped = limit.coerceIn(1, 3)
        maxConcurrentJobs = clamped
        if (pendingQueue.isNotEmpty()) {
            spawnWorkersIfNeeded()
        }
        return clamped
    }

    @JavascriptInterface
    fun getMaxConcurrentJobs(): Int = maxConcurrentJobs

    @JavascriptInterface
    fun emergencyCleanup(): Boolean {
        cancelAllDownloads()
        try {
            appContext.cacheDir.listFiles()?.forEach { f ->
                if (f.isDirectory && f.name.startsWith("localflux_scratch_")) {
                    f.deleteRecursively()
                }
            }
        } catch (t: Throwable) {
            android.util.Log.w(TAG, "Emergency cache cleanup warning: ${t.message}")
        }
        return true
    }

    fun detach() {
        webViewRef.clear()
    }

    @JavascriptInterface
    fun readClipboard(): String {
        val result = JSONObject()
        return try {
            var clipText: String? = null
            if (Looper.myLooper() == Looper.getMainLooper()) {
                clipText = ClipboardAccess.readPlainText(appContext)
            } else {
                val latch = java.util.concurrent.CountDownLatch(1)
                mainHandler.post {
                    try {
                        clipText = ClipboardAccess.readPlainText(appContext)
                    } finally {
                        latch.countDown()
                    }
                }
                latch.await(1500, java.util.concurrent.TimeUnit.MILLISECONDS)
            }
            result.put("text", clipText ?: "")
            result.put("ok", true)
            result.toString()
        } catch (t: Throwable) {
            result.put("text", "")
            result.put("ok", false)
            result.put("error", t.message ?: "Unable to read clipboard")
            result.toString()
        }
    }

    @JavascriptInterface
    fun getActiveJobIds(): String {
        val arr = JSONArray()
        for (id in activeJobIds) {
            arr.put(id)
        }
        return arr.toString()
    }

    @JavascriptInterface
    fun checkEngineStatus(): String {
        return try {
            val json = JSONObject()
            if (!isReady && isInitializing) {
                json.put("initialized", isFfmpegReady)
                json.put("initializing", true)
                json.put("version", if (isFfmpegReady) "FFmpeg Ready (Loading yt-dlp...)" else "Initializing...")
                json.put("ytdlp_available", true)
                json.put("ffmpeg_available", true)
                json.put("platform", "Android (LocalFlux Native + Bundled Engine)")
                return json.toString()
            }
            if (initError != null && !isFfmpegReady) {
                json.put("initialized", false)
                json.put("initializing", false)
                json.put("error", initError)
                json.put("ytdlp_available", false)
                json.put("ffmpeg_available", false)
                json.put("platform", "Android (LocalFlux Native + Bundled Engine)")
                return json.toString()
            }
            val version = try {
                YoutubeDL.getInstance().version(appContext) ?: "Bundled"
            } catch (_: Throwable) {
                "Bundled"
            }
            json.put("initialized", true)
            json.put("initializing", false)
            json.put("version", version)
            json.put("ytdlp_available", isReady)
            json.put("ffmpeg_available", isFfmpegReady)
            json.put("platform", "Android (LocalFlux Native + Bundled Engine)")
            json.toString()
        } catch (t: Throwable) {
            JSONObject().apply {
                put("initialized", false)
                put("initializing", false)
                put("error", t.message ?: "Failed to inspect engine")
                put("ytdlp_available", false)
                put("ffmpeg_available", false)
            }.toString()
        }
    }

    @JavascriptInterface
    fun updateEngine(): String {
        return try {
            if (!isReady) {
                return JSONObject().apply {
                    put("success", false)
                    put("error", initError ?: "Engine is still initializing. Please wait.")
                }.toString()
            }
            val status = YoutubeDL.getInstance().updateYoutubeDL(appContext, YoutubeDL.UpdateChannel._STABLE)
            val newVer = YoutubeDL.getInstance().version(appContext) ?: "Updated"
            JSONObject().apply {
                put("success", true)
                put("status", status?.name ?: "DONE")
                put("version", newVer)
            }.toString()
        } catch (t: Throwable) {
            JSONObject().apply {
                put("success", false)
                put("error", t.message ?: "Engine update failed")
            }.toString()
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
        if (activeJobIds.isEmpty()) {
            batchTotal.set(0)
            batchDone.set(0)
        }
        activeJobIds.add(jobId)
        batchTotal.incrementAndGet()
        pendingQueue.offer(QueuedJob(jobId, url, format, quality, outputDirStr, metaJson))

        // Promote foreground service immediately while app is foregrounded
        updateBatchNotification("LocalFlux", "Queued download...", 0, forceNotify = true)
        spawnWorkersIfNeeded()

        return JSONObject().apply {
            put("id", jobId)
            put("status", "queued")
        }.toString()
    }

    @JavascriptInterface
    fun cancelDownload(jobId: String): Boolean {
        activeJobIds.remove(jobId)
        // Remove if still pending in FIFO queue
        val removedFromPending = pendingQueue.removeIf { it.jobId == jobId }
        if (removedFromPending) {
            batchDone.incrementAndGet()
            emitEventToFrontend(jobId, "cancelled", 0f, "Cancelled", "0s", 0, 0, null, "Cancelled by user", force = true)
            maybeStopForegroundService()
        }
        try {
            activeProcesses.remove(jobId)?.destroyForcibly()
        } catch (_: Throwable) {}
        return try {
            YoutubeDL.getInstance().destroyProcessById(jobId)
            true
        } catch (_: Throwable) {
            true
        }
    }

    @JavascriptInterface
    fun cancelAllDownloads(): Boolean {
        val allIds = activeJobIds.toList()
        activeJobIds.clear()
        val drained = ArrayList<QueuedJob>()
        while (true) {
            val next = pendingQueue.poll() ?: break
            drained.add(next)
        }
        for (q in drained) {
            emitEventToFrontend(q.jobId, "cancelled", 0f, "Cancelled", "0s", 0, 0, null, "Cancelled by user", force = true)
        }
        for (id in allIds) {
            try {
                activeProcesses.remove(id)?.destroyForcibly()
            } catch (_: Throwable) {}
            try {
                YoutubeDL.getInstance().destroyProcessById(id)
            } catch (_: Throwable) {}
        }
        batchTotal.set(0)
        batchDone.set(0)
        DownloadService.stopIfRunning(appContext)
        return true
    }

    private fun spawnWorkersIfNeeded() {
        val limit = maxConcurrentJobs.coerceIn(1, 3)
        while (runningWorkers.get() < limit && pendingQueue.isNotEmpty()) {
            val current = runningWorkers.get()
            if (current >= limit) return
            if (runningWorkers.compareAndSet(current, current + 1)) {
                ioScope.launch {
                    try {
                        while (true) {
                            val job = pendingQueue.poll() ?: break
                            executeQueuedJob(job)
                        }
                    } finally {
                        runningWorkers.decrementAndGet()
                        if (pendingQueue.isNotEmpty()) {
                            spawnWorkersIfNeeded()
                        } else {
                            maybeStopForegroundService()
                        }
                    }
                }
            }
        }
    }

    private fun maybeStopForegroundService() {
        if (activeJobIds.isEmpty() && pendingQueue.isEmpty() && runningWorkers.get() == 0) {
            batchTotal.set(0)
            batchDone.set(0)
            DownloadService.stopIfRunning(appContext)
        }
    }

    private fun updateBatchNotification(title: String, status: String, progress: Int, forceNotify: Boolean = false) {
        val total = batchTotal.get()
        val completed = batchDone.get().coerceAtLeast(0).coerceAtMost(total.coerceAtLeast(0))
        val displayTitle = if (total > 1) {
            val currentNum = (completed + 1).coerceAtMost(total)
            "($currentNum/$total) $title"
        } else {
            title
        }
        DownloadService.startOrUpdate(appContext, displayTitle, status, progress, forceNotify)
    }

    private suspend fun executeQueuedJob(job: QueuedJob) {
        val jobId = job.jobId
        val url = job.url.trim()
        val format = job.format
        val quality = job.quality
        val outputDirStr = job.outputDirStr
        val metaJson = job.metaJson

        if (!activeJobIds.contains(jobId)) {
            emitEventToFrontend(jobId, "cancelled", 0f, "Cancelled", "0s", 0, 0, null, "Cancelled by user", force = true)
            batchDone.incrementAndGet()
            return
        }

        var isSpotify = false
        var spotifyTitle: String? = null
        var spotifyArtist: String? = null
        var spotifyAlbum: String? = null
        var mediaThumbnail: String? = null
        var mediaTitle: String? = null
        var mediaAuthor: String? = null

        var isTwitter = false
        var twitterAuthor: String? = null
        var twitterStatusId: String? = null

        var isTikTok = false
        var tikTokTitle: String? = null

        var isTwitch = false
        var twitchTitle: String? = null
        var twitchAuthor: String? = null

        var isDirect = false
        var keepPartial = true

        if (!metaJson.isNullOrBlank()) {
            try {
                val metaObj = JSONObject(metaJson)
                if (metaObj.has("keep_partial")) {
                    keepPartial = metaObj.optBoolean("keep_partial", true)
                }
                when (metaObj.optString("provider").lowercase(Locale.US)) {
                    "spotify" -> isSpotify = true
                    "twitter_x", "twitter" -> isTwitter = true
                    "tiktok" -> isTikTok = true
                    "twitch" -> isTwitch = true
                    "direct" -> isDirect = true
                }
                mediaTitle = metaObj.optString("title").takeIf { it.isNotBlank() }
                val rawAuthor = metaObj.optString("author").takeIf { it.isNotBlank() }
                val cleanAuthor = if (rawAuthor != null && !rawAuthor.equals("spotify", ignoreCase = true)) rawAuthor else null
                mediaAuthor = cleanAuthor
                mediaThumbnail = metaObj.optString("thumbnail").takeIf { it.isNotBlank() }

                spotifyTitle = mediaTitle
                spotifyArtist = cleanAuthor
                spotifyAlbum = metaObj.optString("album").takeIf { it.isNotBlank() }
                twitterAuthor = rawAuthor
                tikTokTitle = mediaTitle
                twitchTitle = mediaTitle
                twitchAuthor = rawAuthor
            } catch (_: Exception) {}
        }

        val lowerUrl = url.lowercase(Locale.US)
        if (lowerUrl.contains("spotify.com") || lowerUrl.startsWith("spotify:")) isSpotify = true
        if (lowerUrl.contains("twitter.com") || lowerUrl.contains("x.com") || lowerUrl.contains("t.co") ||
            lowerUrl.contains("fxtwitter.com") || lowerUrl.contains("vxtwitter.com")) isTwitter = true
        if (lowerUrl.contains("tiktok.com")) isTikTok = true
        if (lowerUrl.contains("twitch.tv")) isTwitch = true
        if (!isSpotify && !isTwitter && !isTikTok && !isTwitch && isDirectMediaUrl(url)) isDirect = true

        if (isTwitter) {
            twitterStatusId = Regex("""/status(?:es)?/(\d{5,25})""").find(url)?.groupValues?.get(1)
        }

        val isAudio = isSpotify || format.equals("mp3", ignoreCase = true)
        val cacheDir = File(appContext.cacheDir, "localflux_scratch_$jobId")

        try {
            // Ensure engines are initialized (direct/HTTP providers only need FFmpeg, which takes ~300ms!)
            initEnginesAsync(appContext)
            val needsYtDlpImmediately = !isSpotify && !isTwitch && !isTikTok && !isTwitter && !isDirect
            if (!isFfmpegReady) {
                emitEventToFrontend(jobId, "downloading", 1f, "Initializing...", "--:--", 0, 0, null, force = true)
                withTimeoutOrNull(15_000L) { ffmpegDeferred.await() }
            }
            if (needsYtDlpImmediately && !isReady) {
                emitEventToFrontend(jobId, "downloading", 2f, "Loading engine...", "--:--", 0, 0, null, force = true)
                withTimeoutOrNull(25_000L) { initDeferred.await() }
                if (!isReady) {
                    throw IllegalStateException(initError ?: "Media engine initialization timed out. Please retry.")
                }
            }

            if (!cacheDir.exists()) cacheDir.mkdirs()

            val displayLabel = when {
                isSpotify && !spotifyTitle.isNullOrBlank() ->
                    if (!spotifyArtist.isNullOrBlank()) "$spotifyArtist - $spotifyTitle" else spotifyTitle
                isTwitter -> {
                    val authStr = if (!twitterAuthor.isNullOrBlank()) "@${twitterAuthor.removePrefix("@")}" else "Post"
                    val idStr = twitterStatusId ?: jobId.take(8)
                    "Twitter/X: $authStr ($idStr)"
                }
                isTikTok -> "TikTok: ${tikTokTitle ?: "Video"}"
                isTwitch -> {
                    val aStr = if (!twitchAuthor.isNullOrBlank()) "@$twitchAuthor" else "Streamer"
                    "Twitch: $aStr - ${twitchTitle ?: "Broadcast"}"
                }
                !mediaTitle.isNullOrBlank() -> mediaTitle
                else -> url
            }

            updateBatchNotification(displayLabel, "Starting download...", 3, forceNotify = true)
            emitEventToFrontend(jobId, "downloading", 3f, "0 MB/s", "--:--", 0, 0, null, force = true)

            val producedFile: File? = when {
                isSpotify -> downloadSpotifyDirect(
                    jobId = jobId,
                    spotifyUrl = url,
                    spotifyTitle = spotifyTitle ?: "",
                    spotifyArtist = spotifyArtist ?: "",
                    spotifyAlbum = spotifyAlbum,
                    thumbnailUrl = mediaThumbnail,
                    cacheDir = cacheDir,
                    displayLabel = displayLabel
                )
                isTwitch -> downloadTwitchDirect(
                    jobId = jobId,
                    url = url,
                    twitchTitle = twitchTitle ?: "Twitch Broadcast",
                    twitchAuthor = twitchAuthor ?: "Twitch Streamer",
                    thumbnailUrl = mediaThumbnail,
                    format = format,
                    quality = quality,
                    cacheDir = cacheDir,
                    displayLabel = displayLabel
                )
                isDirect -> downloadDirectMediaFile(
                    jobId = jobId,
                    url = url,
                    format = format,
                    title = mediaTitle,
                    artist = mediaAuthor,
                    thumbnailUrl = mediaThumbnail,
                    cacheDir = cacheDir,
                    displayLabel = displayLabel
                )
                isTikTok -> {
                    // Direct TikWM FIRST (saves ~100MB RAM & ~6s Python startup); yt-dlp fallback if TikWM fails
                    val direct = try {
                        downloadTikTokDirect(jobId, url, format, mediaThumbnail, cacheDir, displayLabel)
                    } catch (e: Throwable) {
                        if (!activeJobIds.contains(jobId)) throw e
                        android.util.Log.w(TAG, "Direct TikWM failed (${e.message}), falling back to yt-dlp")
                        null
                    }
                    direct ?: downloadWithYtDlp(
                        jobId = jobId,
                        targetUrl = url,
                        format = format,
                        quality = quality,
                        isTikTok = true,
                        isTwitter = false,
                        title = tikTokTitle,
                        artist = mediaAuthor,
                        thumbnailUrl = mediaThumbnail,
                        cacheDir = cacheDir,
                        displayLabel = displayLabel
                    )
                }
                isTwitter -> {
                    // Direct FxTwitter/VxTwitter FIRST (low RAM & fast); yt-dlp fallback if APIs fail
                    val direct = try {
                        downloadTwitterDirect(jobId, url, twitterStatusId, format, quality, twitterAuthor, mediaThumbnail, cacheDir, displayLabel)
                    } catch (e: Throwable) {
                        if (!activeJobIds.contains(jobId)) throw e
                        android.util.Log.w(TAG, "Direct Twitter API failed (${e.message}), falling back to yt-dlp")
                        null
                    }
                    direct ?: downloadWithYtDlp(
                        jobId = jobId,
                        targetUrl = url,
                        format = format,
                        quality = quality,
                        isTikTok = false,
                        isTwitter = true,
                        title = mediaTitle,
                        artist = twitterAuthor,
                        thumbnailUrl = mediaThumbnail,
                        cacheDir = cacheDir,
                        displayLabel = displayLabel
                    )
                }
                else -> {
                    // YouTube & generic yt-dlp providers
                    val ytThumb = mediaThumbnail ?: extractYouTubeVideoId(url)?.let { "https://i.ytimg.com/vi/$it/hqdefault.jpg" }
                    downloadWithYtDlp(
                        jobId = jobId,
                        targetUrl = url,
                        format = format,
                        quality = quality,
                        isTikTok = false,
                        isTwitter = false,
                        title = mediaTitle,
                        artist = mediaAuthor,
                        thumbnailUrl = ytThumb,
                        cacheDir = cacheDir,
                        displayLabel = displayLabel
                    )
                }
            }

            if (!activeJobIds.contains(jobId)) {
                throw kotlinx.coroutines.CancellationException("Download cancelled by user")
            }

            if (producedFile == null || !producedFile.exists() || producedFile.length() == 0L) {
                throw IllegalStateException("Produced media file not found or is 0 bytes")
            }

            val isValid = if (isAudio) isMp3HeaderValid(producedFile) else isMp4HeaderValid(producedFile)
            if (!isValid) {
                throw IllegalStateException("Produced file failed media container validity check")
            }

            val targetExt = if (isAudio) ".mp3" else ".mp4"
            val finalFileName = if (isTwitter) {
                val cleanAuth = twitterAuthor?.replace(Regex("[^a-zA-Z0-9_]"), "")?.takeIf { it.isNotEmpty() }
                val cleanId = twitterStatusId ?: Regex("""\d{5,25}""").find(url)?.value ?: jobId.take(8)
                val base = if (cleanAuth != null) "Twitter_@${cleanAuth}_${cleanId}" else "Twitter_${cleanId}"
                sanitizeFilename("$base$targetExt")
            } else {
                sanitizeFilename(producedFile.name)
            }

            val finalOutputPath = saveFileToDestination(producedFile, finalFileName, outputDirStr, isAudio)
            val finalSize = producedFile.length()
            emitEventToFrontend(jobId, "completed", 100f, "Done", "0s", finalSize, finalSize, finalOutputPath, force = true)
        } catch (t: Throwable) {
            val isCancelled = !activeJobIds.contains(jobId) ||
                t is kotlinx.coroutines.CancellationException ||
                t is InterruptedException ||
                t.message?.contains("destroy", ignoreCase = true) == true

            if (isCancelled) {
                var partialOutputPath: String? = null
                if (keepPartial) {
                    try {
                        val baseTitle = when {
                            isSpotify && spotifyTitle != null -> if (spotifyArtist != null) "$spotifyArtist - $spotifyTitle" else spotifyTitle
                            isTwitter && twitterAuthor != null -> "Twitter_@${twitterAuthor}_${jobId.take(8)}"
                            isTikTok && tikTokTitle != null -> tikTokTitle
                            isTwitch && twitchTitle != null -> if (twitchAuthor != null) "$twitchAuthor - $twitchTitle" else twitchTitle
                            !mediaTitle.isNullOrBlank() -> mediaTitle
                            else -> "Media_${jobId.take(8)}"
                        }
                        partialOutputPath = salvagePartialMedia(
                            jobId = jobId,
                            scratchDir = cacheDir,
                            format = format,
                            baseTitle = baseTitle,
                            outputDirStr = outputDirStr,
                            isSpotify = isSpotify,
                            spotifyTitle = spotifyTitle,
                            spotifyArtist = spotifyArtist,
                            spotifyAlbum = spotifyAlbum,
                            thumbnailUrl = mediaThumbnail
                        )
                    } catch (e: Throwable) {
                        android.util.Log.e(TAG, "Partial salvage failed for $jobId: ${e.message}")
                    }
                }
                if (partialOutputPath != null) {
                    emitEventToFrontend(jobId, "cancelled", 100f, "Partial Saved", "0s", 0, 0, partialOutputPath, "Cancelled by user (Partial saved)", force = true)
                } else {
                    emitEventToFrontend(jobId, "cancelled", 0f, "Cancelled", "0s", 0, 0, null, "Cancelled by user", force = true)
                }
            } else {
                emitEventToFrontend(jobId, "failed", 0f, "Failed", "0s", 0, 0, null, t.message ?: "Download failed", force = true)
            }
        } finally {
            activeJobIds.remove(jobId)
            activeProcesses.remove(jobId)
            lastEmitTimes.remove(jobId)
            batchDone.incrementAndGet()
            try {
                cacheDir.deleteRecursively()
            } catch (_: Throwable) {}
        }
    }

    private suspend fun downloadWithYtDlp(
        jobId: String,
        targetUrl: String,
        format: String,
        quality: String,
        isTikTok: Boolean,
        isTwitter: Boolean,
        title: String?,
        artist: String?,
        thumbnailUrl: String?,
        cacheDir: File,
        displayLabel: String
    ): File? {
        if (!isReady) {
            withTimeoutOrNull(25_000L) { initDeferred.await() }
            if (!isReady) {
                throw IllegalStateException(initError ?: "yt-dlp engine is unavailable")
            }
        }

        val isMp3 = format.equals("mp3", ignoreCase = true)
        val outputPattern = "${cacheDir.absolutePath}/%(title).90s.%(ext)s"

        val request = YoutubeDLRequest(targetUrl)
        request.addOption("--no-playlist")
        request.addOption("--no-warnings")
        request.addOption("--no-mtime")
        request.addOption("--concurrent-fragments", "4")
        request.addOption("--http-chunk-size", "10M")
        request.addOption("--buffer-size", "64K")
        request.addOption("--socket-timeout", "15")
        request.addOption("--retries", "3")
        request.addOption("--fragment-retries", "3")
        request.addOption("-o", outputPattern)

        if (isMp3) {
            request.addOption("-x")
            request.addOption("--audio-format", "mp3")
            request.addOption("--add-metadata")
            request.addOption("--embed-thumbnail")
            request.addOption("--convert-thumbnails", "jpg")
            request.addOption("--no-abort-on-error")
            when (quality.lowercase(Locale.US)) {
                "medium" -> request.addOption("--audio-quality", "4")
                "low" -> request.addOption("--audio-quality", "8")
                else -> request.addOption("--audio-quality", "0")
            }
        } else {
            request.addOption("--merge-output-format", "mp4")
            // Prefer H.264/AAC MP4 for flawless playback across Android 10–16 Gallery & Google Photos
            val h264Selector = "bv*[vcodec^=avc1][ext=mp4]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b/best"
            if (isTikTok || isTwitter || quality.equals("best", ignoreCase = true)) {
                request.addOption("-S", "vcodec:h264,ext:mp4:m4a")
                request.addOption("-f", h264Selector)
            } else {
                when (quality.lowercase(Locale.US)) {
                    "high" -> {
                        request.addOption("-S", "res:1080,vcodec:h264,ext:mp4:m4a")
                        request.addOption("-f", h264Selector)
                    }
                    "medium" -> {
                        request.addOption("-S", "res:720,vcodec:h264,ext:mp4:m4a")
                        request.addOption("-f", h264Selector)
                    }
                    "low" -> {
                        request.addOption("-S", "res:480,vcodec:h264,ext:mp4:m4a")
                        request.addOption("-f", h264Selector)
                    }
                    else -> {
                        request.addOption("-S", "vcodec:h264,ext:mp4:m4a")
                        request.addOption("-f", h264Selector)
                    }
                }
            }
            request.addOption("--postprocessor-args", "ffmpeg:-movflags +faststart")
        }

        // Download cover artwork concurrently for MP3 so embedding is guaranteed even if yt-dlp lacks mutagen
        val coverFile: File? = if (isMp3 && !thumbnailUrl.isNullOrBlank()) {
            downloadCoverImage(thumbnailUrl, File(cacheDir, "cover_${jobId}.img"))
        } else null

        var fileMatch: File? = null
        heavyProcessSemaphore.withPermit {
            if (!activeJobIds.contains(jobId)) {
                throw kotlinx.coroutines.CancellationException("Download cancelled by user")
            }
            YoutubeDL.getInstance().execute(request, jobId) { progress, etaInSeconds, line ->
                val safePct = progress.coerceIn(0f, 99f)
                val speed = parseSpeedFromLine(line)
                val etaStr = if (etaInSeconds > 0) "${etaInSeconds}s" else "--:--"
                updateBatchNotification(displayLabel, "Downloading: ${safePct.toInt()}% ($speed)", safePct.toInt())
                emitEventToFrontend(jobId, "downloading", safePct, speed, etaStr, 0, 0, null)
            }

            fileMatch = cacheDir.listFiles()?.firstOrNull {
                it.isFile && it.length() > 0L && !it.name.startsWith("cover_") &&
                    (if (isMp3) it.name.endsWith(".mp3", ignoreCase = true) else it.name.endsWith(".mp4", ignoreCase = true))
            }

            if (fileMatch == null) {
                val candidate = cacheDir.listFiles()?.firstOrNull { f ->
                    f.isFile && f.length() > 0L &&
                        !f.name.startsWith("cover_") &&
                        !f.name.endsWith(".part", ignoreCase = true) &&
                        !f.name.endsWith(".ytdl", ignoreCase = true) &&
                        !f.name.endsWith(".jpg", ignoreCase = true) &&
                        !f.name.endsWith(".webp", ignoreCase = true) &&
                        !f.name.endsWith(".png", ignoreCase = true)
                }
                if (candidate != null) {
                    val targetExt = if (isMp3) "mp3" else "mp4"
                    val convertedFile = File(cacheDir, "${candidate.nameWithoutExtension}.$targetExt")
                    val cmd = if (isMp3) {
                        listOf("-y", "-i", candidate.absolutePath, "-vn", "-c:a", "libmp3lame", "-q:a", "2", convertedFile.absolutePath)
                    } else {
                        listOf("-y", "-i", candidate.absolutePath, "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-movflags", "+faststart", convertedFile.absolutePath)
                    }
                    if (runFFmpeg(jobId, cmd) && convertedFile.exists() && convertedFile.length() > 0L) {
                        candidate.delete()
                        fileMatch = convertedFile
                    } else if (candidate.extension.equals(targetExt, ignoreCase = true)) {
                        fileMatch = candidate
                    }
                }
            }

            // Guaranteed MP3 cover artwork + UTF-8 ID3v2.3 metadata pass via local FFmpeg
            val matched = fileMatch
            if (isMp3 && matched != null && matched.exists()) {
                val effectiveTitle = title?.takeIf { it.isNotBlank() } ?: matched.nameWithoutExtension
                val effectiveArtist = artist?.takeIf { it.isNotBlank() } ?: ""
                if (coverFile != null || effectiveTitle.isNotBlank() || effectiveArtist.isNotBlank()) {
                    emitEventToFrontend(jobId, "converting", 96f, "Tagging cover...", "0s", matched.length(), matched.length(), null, force = true)
                    tagMp3(jobId, matched, effectiveTitle, effectiveArtist, null, coverFile)
                }
            }
        }

        coverFile?.delete()
        return fileMatch
    }

    private suspend fun downloadDirectMediaFile(
        jobId: String,
        url: String,
        format: String,
        title: String?,
        artist: String?,
        thumbnailUrl: String?,
        cacheDir: File,
        displayLabel: String
    ): File {
        val urlPath = try { URL(url).path } catch (_: Exception) { "" }
        val srcExt = urlPath.substringAfterLast('.', "").lowercase(Locale.US).takeIf { it.length in 2..5 } ?: "mp4"
        val baseTitle = title?.takeIf { it.isNotBlank() }
            ?: urlPath.substringAfterLast('/').substringBeforeLast('.').takeIf { it.isNotBlank() }
            ?: "media_${jobId.take(8)}"
        val safeBase = sanitizeFilename(baseTitle)
        val rawFile = File(cacheDir, "raw_${jobId}.$srcExt")
        val wantMp3 = format.equals("mp3", ignoreCase = true)

        streamHttpFile(url, rawFile, jobId, displayLabel)
        if (!rawFile.exists() || rawFile.length() == 0L) {
            throw IllegalStateException("Direct media download produced 0 bytes")
        }

        val targetExt = if (wantMp3) "mp3" else "mp4"
        val finalFile = File(cacheDir, "$safeBase.$targetExt")

        if (wantMp3) {
            val coverFile = thumbnailUrl?.let { downloadCoverImage(it, File(cacheDir, "cover_${jobId}.img")) }
            try {
                heavyProcessSemaphore.withPermit {
                    if (!srcExt.equals("mp3", ignoreCase = true) || !isMp3HeaderValid(rawFile)) {
                        emitEventToFrontend(jobId, "converting", 93f, "Converting MP3...", "0s", rawFile.length(), rawFile.length(), null, force = true)
                        val cmd = listOf("-y", "-i", rawFile.absolutePath, "-vn", "-c:a", "libmp3lame", "-q:a", "2", finalFile.absolutePath)
                        if (!runFFmpeg(jobId, cmd) || !finalFile.exists() || finalFile.length() == 0L) {
                            throw IllegalStateException("Failed to convert direct media to MP3")
                        }
                        rawFile.delete()
                    } else {
                        moveOrCopy(rawFile, finalFile)
                    }
                    if (!title.isNullOrBlank() || !artist.isNullOrBlank() || coverFile != null) {
                        tagMp3(jobId, finalFile, title ?: safeBase, artist ?: "", null, coverFile)
                    }
                }
            } finally {
                coverFile?.delete()
            }
            return finalFile
        }

        if (srcExt.equals("mp4", ignoreCase = true) && isMp4HeaderValid(rawFile)) {
            moveOrCopy(rawFile, finalFile)
            return finalFile
        }

        heavyProcessSemaphore.withPermit {
            emitEventToFrontend(jobId, "converting", 93f, "Finalizing MP4...", "0s", rawFile.length(), rawFile.length(), null, force = true)
            val copyCmd = listOf("-y", "-i", rawFile.absolutePath, "-c", "copy", "-movflags", "+faststart", finalFile.absolutePath)
            if (runFFmpeg(jobId, copyCmd) && finalFile.exists() && finalFile.length() > 0L) {
                rawFile.delete()
                return finalFile
            }
            val transcodeCmd = listOf("-y", "-i", rawFile.absolutePath, "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-movflags", "+faststart", finalFile.absolutePath)
            if (runFFmpeg(jobId, transcodeCmd) && finalFile.exists() && finalFile.length() > 0L) {
                rawFile.delete()
                return finalFile
            }
        }
        moveOrCopy(rawFile, finalFile)
        return finalFile
    }

    private suspend fun downloadSpotifyDirect(
        jobId: String,
        spotifyUrl: String,
        spotifyTitle: String,
        spotifyArtist: String,
        spotifyAlbum: String?,
        thumbnailUrl: String?,
        cacheDir: File,
        displayLabel: String
    ): File = coroutineScope {
        var cleanTitle = spotifyTitle.trim()
        val rawArtist = spotifyArtist.trim()
        val cleanArtist = if (rawArtist.equals("spotify", ignoreCase = true)) "" else rawArtist
        var resolvedThumb = thumbnailUrl?.takeIf { it.isNotBlank() }

        // Recover title & thumbnail via Spotify oEmbed if invoked without pre-resolved metadata (e.g. batch queue)
        if (cleanTitle.isEmpty() && spotifyUrl.contains("spotify.com", ignoreCase = true)) {
            val oembed = fetchSpotifyOEmbed(spotifyUrl)
            if (oembed != null) {
                cleanTitle = oembed.first.trim()
                if (resolvedThumb.isNullOrBlank()) resolvedThumb = oembed.second
            }
        }
        if (cleanTitle.isEmpty()) {
            throw IllegalArgumentException("Cannot download Spotify track: Track title is missing")
        }

        // Fetch cover art concurrently while downloading audio (zero latency penalty!)
        val coverDeferred = async(Dispatchers.IO) {
            val effectiveThumb = resolvedThumb ?: fetchSpotifyOEmbed(spotifyUrl)?.second
            if (!effectiveThumb.isNullOrBlank()) {
                downloadCoverImage(effectiveThumb, File(cacheDir, "cover_${jobId}.jpg"))
            } else null
        }

        val baseName = if (cleanArtist.isNotBlank()) "$cleanArtist - $cleanTitle" else cleanTitle
        val cleanName = sanitizeFilename("$baseName.mp3").removeSuffix(".mp3")
        val rawFile = File(cacheDir, "raw_${jobId}.mp3")
        val finalFile = File(cacheDir, "$cleanName.mp3")

        var downloadedOk = false
        var spotSaverError: Throwable? = null
        try {
            val directUrl = resolveSpotifyStreamUrl(cleanTitle, cleanArtist)
            streamHttpFile(directUrl, rawFile, jobId, displayLabel)
            downloadedOk = rawFile.exists() && rawFile.length() > 0L && isMp3HeaderValid(rawFile)
        } catch (e: Throwable) {
            if (!activeJobIds.contains(jobId)) {
                coverDeferred.cancel()
                throw e
            }
            spotSaverError = e
            android.util.Log.w(TAG, "SpotSaver failed (${e.message}), attempting yt-dlp audio search fallback")
        }

        // Resilient fallback: if SpotSaver is down or rate-limited, use bundled yt-dlp ytsearch1
        if (!downloadedOk) {
            if (!isReady) {
                withTimeoutOrNull(25_000L) { initDeferred.await() }
            }
            if (!isReady) {
                coverDeferred.cancel()
                throw (spotSaverError ?: IllegalStateException("SpotSaver failed and yt-dlp fallback is unavailable"))
            }
            val searchQuery = if (cleanArtist.isNotBlank()) "ytsearch1:$cleanArtist - $cleanTitle audio" else "ytsearch1:$cleanTitle audio"
            val ytFallback = downloadWithYtDlp(
                jobId = jobId,
                targetUrl = searchQuery,
                format = "mp3",
                quality = "best",
                isTikTok = false,
                isTwitter = false,
                title = cleanTitle,
                artist = cleanArtist,
                thumbnailUrl = null, // We embed exact Spotify cover art below
                cacheDir = cacheDir,
                displayLabel = displayLabel
            )
            if (ytFallback == null || !ytFallback.exists() || ytFallback.length() == 0L) {
                coverDeferred.cancel()
                throw (spotSaverError ?: IllegalStateException("Spotify audio extraction failed across all engines"))
            }
            moveOrCopy(ytFallback, rawFile)
        }

        val coverFile = try { coverDeferred.await() } catch (_: Throwable) { null }
        try {
            if (rawFile.exists() && rawFile.length() > 0L) {
                emitEventToFrontend(jobId, "converting", 96f, "Embedding artwork...", "0s", rawFile.length(), rawFile.length(), null, force = true)
                heavyProcessSemaphore.withPermit {
                    tagMp3(jobId, rawFile, cleanTitle, cleanArtist, spotifyAlbum, coverFile)
                }
                moveOrCopy(rawFile, finalFile)
                return@coroutineScope finalFile
            }
            throw IllegalStateException("Produced Spotify media file not found or is 0 bytes")
        } finally {
            coverFile?.delete()
        }
    }

    private fun fetchSpotifyOEmbed(spotifyUrl: String): Pair<String, String?>? {
        if (!spotifyUrl.contains("spotify.com", ignoreCase = true)) return null
        val oembedUrl = "https://open.spotify.com/oembed?url=${URLEncoder.encode(spotifyUrl, "UTF-8")}"
        return try {
            withHttpConnection(oembedUrl, connectTimeoutMs = 8000, readTimeoutMs = 8000) { conn ->
                if (conn.responseCode in 200..299) {
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val obj = JSONObject(body)
                    val title = obj.optString("title", "")
                    val thumb = obj.optString("thumbnail_url").takeIf { it.isNotBlank() }
                    title to thumb
                } else null
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun resolveSpotifyStreamUrl(title: String, artist: String): String {
        var lastErr: Exception? = null
        for (attempt in 1..2) {
            try {
                val getIdBody = JSONObject().apply {
                    put("title", title)
                    if (artist.isNotBlank() && !artist.equals("spotify", ignoreCase = true)) {
                        put("artist", artist)
                    }
                }.toString()

                val videoId = withHttpConnection("https://spotsaver.net/api/get-id/", method = "POST", connectTimeoutMs = 12000, readTimeoutMs = 12000) { conn ->
                    conn.setRequestProperty("Content-Type", "application/json")
                    conn.setRequestProperty("Referer", "https://spotsaver.net/results/")
                    conn.doOutput = true
                    conn.outputStream.use { it.write(getIdBody.toByteArray(Charsets.UTF_8)) }
                    if (conn.responseCode !in 200..299) {
                        throw IOException("SpotSaver get-id returned HTTP ${conn.responseCode}")
                    }
                    val resp = conn.inputStream.bufferedReader().use { it.readText() }
                    JSONObject(resp).optString("videoId")
                }

                if (videoId.isNullOrBlank()) {
                    throw IOException("Could not locate audio match for '${if (artist.isNotBlank()) "$artist - " else ""}$title'")
                }

                val dlBody = JSONObject().apply {
                    put("videoId", videoId)
                    put("format", "mp3")
                    put("title", if (artist.isNotBlank() && !artist.equals("spotify", ignoreCase = true)) "$artist - $title" else title)
                }.toString()

                val downloadUrl = withHttpConnection("https://spotsaver.net/api/download/", method = "POST", connectTimeoutMs = 12000, readTimeoutMs = 15000) { conn ->
                    conn.setRequestProperty("Content-Type", "application/json")
                    conn.setRequestProperty("Referer", "https://spotsaver.net/results/")
                    conn.doOutput = true
                    conn.outputStream.use { it.write(dlBody.toByteArray(Charsets.UTF_8)) }
                    if (conn.responseCode !in 200..299) {
                        throw IOException("SpotSaver download returned HTTP ${conn.responseCode}")
                    }
                    val resp = conn.inputStream.bufferedReader().use { it.readText() }
                    val json = JSONObject(resp)
                    json.optString("downloadUrl").ifBlank {
                        json.optString("url").ifBlank { json.optString("mediaUrl") }
                    }
                }

                if (downloadUrl.isNullOrBlank()) {
                    throw IOException("SpotSaver returned empty download URL")
                }
                return downloadUrl
            } catch (e: Exception) {
                lastErr = e
                if (attempt < 2) Thread.sleep(600)
            }
        }
        throw (lastErr ?: IOException("SpotSaver resolution failed"))
    }

    private suspend fun downloadTikTokDirect(
        jobId: String,
        url: String,
        format: String,
        passedThumbnail: String?,
        cacheDir: File,
        displayLabel: String
    ): File = coroutineScope {
        val queryTikWM: () -> JSONObject = {
            withHttpConnection("https://www.tikwm.com/api/", method = "POST", connectTimeoutMs = 12000, readTimeoutMs = 12000) { conn ->
                conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                conn.doOutput = true
                val body = "url=${URLEncoder.encode(url, "UTF-8")}&hd=1"
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                if (conn.responseCode !in 200..299) {
                    throw IOException("TikWM API returned HTTP ${conn.responseCode}")
                }
                JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
            }
        }

        var json = queryTikWM()
        if (json.optInt("code", -1) == -1 && json.optString("msg", "").contains("limit", ignoreCase = true)) {
            delay(1150)
            json = queryTikWM()
        }
        if (json.optInt("code", -1) != 0) {
            throw IOException(json.optString("msg", "TikWM extraction failed"))
        }

        val data = json.getJSONObject("data")
        val isMp3 = format.equals("mp3", ignoreCase = true)
        val streamUrl = if (isMp3 && data.optString("music").isNotBlank()) {
            data.getString("music")
        } else {
            data.optString("hdplay").ifBlank { data.optString("play") }
        }
        if (streamUrl.isBlank()) throw IOException("TikWM returned empty media stream")

        val title = data.optString("title").ifBlank { "tiktok_${jobId.take(8)}" }
        val author = data.optJSONObject("author")?.optString("nickname")?.takeIf { it.isNotBlank() } ?: ""
        val coverUrl = passedThumbnail?.takeIf { it.isNotBlank() }
            ?: data.optString("origin_cover").ifBlank { data.optString("cover") }.takeIf { it.isNotBlank() }

        val coverDeferred = if (isMp3 && !coverUrl.isNullOrBlank()) {
            async(Dispatchers.IO) { downloadCoverImage(coverUrl, File(cacheDir, "cover_${jobId}.img")) }
        } else null

        val safeName = sanitizeFilename(title)
        val ext = if (isMp3) "mp3" else "mp4"
        val rawFile = File(cacheDir, "raw_${jobId}.$ext")

        streamHttpFile(streamUrl, rawFile, jobId, displayLabel)

        val coverFile = try { coverDeferred?.await() } catch (_: Throwable) { null }
        try {
            if (rawFile.exists() && rawFile.length() > 0L) {
                val finalFile = File(cacheDir, "$safeName.$ext")
                if (isMp3) {
                    heavyProcessSemaphore.withPermit {
                        if (!isMp3HeaderValid(rawFile)) {
                            val cmd = listOf("-y", "-i", rawFile.absolutePath, "-vn", "-c:a", "libmp3lame", "-q:a", "2", finalFile.absolutePath)
                            if (runFFmpeg(jobId, cmd) && finalFile.exists() && finalFile.length() > 0L) {
                                rawFile.delete()
                            } else {
                                moveOrCopy(rawFile, finalFile)
                            }
                        } else {
                            moveOrCopy(rawFile, finalFile)
                        }
                        tagMp3(jobId, finalFile, title, author, null, coverFile)
                    }
                    return@coroutineScope finalFile
                }
                moveOrCopy(rawFile, finalFile)
                return@coroutineScope finalFile
            }
            throw IllegalStateException("Direct TikTok download produced 0 bytes")
        } finally {
            coverFile?.delete()
        }
    }

    private suspend fun downloadTwitterDirect(
        jobId: String,
        url: String,
        statusId: String?,
        format: String,
        quality: String,
        passedAuthor: String?,
        passedThumbnail: String?,
        cacheDir: File,
        displayLabel: String
    ): File = coroutineScope {
        val cleanId = statusId ?: Regex("""\d{5,25}""").find(url)?.value
            ?: throw IllegalArgumentException("Could not extract status ID for Twitter download")

        var streamUrl: String? = null
        var discoveredThumb: String? = passedThumbnail
        var discoveredTitle: String? = null
        var discoveredAuthor: String? = passedAuthor

        // 1. FxTwitter API
        try {
            withHttpConnection("https://api.fxtwitter.com/i/status/$cleanId", connectTimeoutMs = 10000, readTimeoutMs = 10000) { fxConn ->
                if (fxConn.responseCode in 200..299) {
                    val json = JSONObject(fxConn.inputStream.bufferedReader().use { it.readText() })
                    val tweet = json.optJSONObject("tweet")
                    discoveredTitle = tweet?.optString("text")?.takeIf { it.isNotBlank() }?.take(90)
                    if (discoveredAuthor.isNullOrBlank()) {
                        discoveredAuthor = tweet?.optJSONObject("author")?.optString("screen_name")?.takeIf { it.isNotBlank() }
                    }
                    val videos = tweet?.optJSONObject("media")?.optJSONArray("videos")
                    if (videos != null && videos.length() > 0) {
                        val firstVid = videos.getJSONObject(0)
                        if (discoveredThumb.isNullOrBlank()) {
                            discoveredThumb = firstVid.optString("thumbnail_url").takeIf { it.isNotBlank() }
                        }
                        val formats = firstVid.optJSONArray("formats")
                        if (formats != null && formats.length() > 0) {
                            val mp4Variants = ArrayList<Pair<Int, String>>()
                            for (i in 0 until formats.length()) {
                                val f = formats.getJSONObject(i)
                                val fUrl = f.optString("url")
                                if (fUrl.isNotBlank() && (f.optString("container") == "mp4" || fUrl.contains(".mp4"))) {
                                    mp4Variants.add(f.optInt("bitrate", 0) to fUrl)
                                }
                            }
                            mp4Variants.sortByDescending { it.first }
                            streamUrl = when (quality.lowercase(Locale.US)) {
                                "low" -> mp4Variants.lastOrNull()?.second
                                "medium" -> mp4Variants.getOrNull(mp4Variants.size / 2)?.second
                                else -> mp4Variants.firstOrNull()?.second
                            } ?: firstVid.optString("url")
                        } else {
                            streamUrl = firstVid.optString("url")
                        }
                    }
                }
            }
        } catch (fxErr: Throwable) {
            android.util.Log.w(TAG, "FxTwitter API error: ${fxErr.message}")
        }

        // 2. VxTwitter API fallback
        if (streamUrl.isNullOrBlank()) {
            try {
                withHttpConnection("https://api.vxtwitter.com/Twitter/status/$cleanId", connectTimeoutMs = 10000, readTimeoutMs = 10000) { vxConn ->
                    if (vxConn.responseCode in 200..299) {
                        val json = JSONObject(vxConn.inputStream.bufferedReader().use { it.readText() })
                        if (discoveredTitle.isNullOrBlank()) {
                            discoveredTitle = json.optString("text").takeIf { it.isNotBlank() }?.take(90)
                        }
                        if (discoveredAuthor.isNullOrBlank()) {
                            discoveredAuthor = json.optString("user_screen_name").takeIf { it.isNotBlank() }
                        }
                        val mediaList = json.optJSONArray("media_extended")
                        if (mediaList != null) {
                            for (i in 0 until mediaList.length()) {
                                val m = mediaList.getJSONObject(i)
                                val mType = m.optString("type")
                                if (mType == "video" || mType == "gif") {
                                    val u = m.optString("url")
                                    if (u.isNotBlank()) {
                                        streamUrl = u
                                        if (discoveredThumb.isNullOrBlank()) {
                                            discoveredThumb = m.optString("thumbnail_url").takeIf { it.isNotBlank() }
                                        }
                                        break
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (vxErr: Throwable) {
                android.util.Log.w(TAG, "VxTwitter API error: ${vxErr.message}")
            }
        }

        val resolvedStream = streamUrl?.takeIf { it.isNotBlank() }
            ?: throw IOException("Twitter/X direct stream unavailable")

        val isMp3 = format.equals("mp3", ignoreCase = true)
        val coverDeferred = if (isMp3 && !discoveredThumb.isNullOrBlank()) {
            async(Dispatchers.IO) { downloadCoverImage(discoveredThumb!!, File(cacheDir, "cover_${jobId}.img")) }
        } else null

        val rawFile = File(cacheDir, "raw_${jobId}.mp4")
        streamHttpFile(resolvedStream, rawFile, jobId, displayLabel)

        val coverFile = try { coverDeferred?.await() } catch (_: Throwable) { null }
        try {
            if (rawFile.exists() && rawFile.length() > 0L) {
                if (isMp3) {
                    val converted = File(cacheDir, "Twitter_${cleanId}.mp3")
                    heavyProcessSemaphore.withPermit {
                        val cmd = listOf("-y", "-i", rawFile.absolutePath, "-vn", "-c:a", "libmp3lame", "-q:a", "2", converted.absolutePath)
                        if (!runFFmpeg(jobId, cmd) || !converted.exists() || converted.length() == 0L) {
                            throw IllegalStateException("Failed to extract MP3 from Twitter video")
                        }
                        rawFile.delete()
                        tagMp3(jobId, converted, discoveredTitle ?: "Twitter Post $cleanId", discoveredAuthor ?: "", null, coverFile)
                    }
                    return@coroutineScope converted
                }
                val finalFile = File(cacheDir, "Twitter_${cleanId}.mp4")
                moveOrCopy(rawFile, finalFile)
                return@coroutineScope finalFile
            }
            throw IllegalStateException("Direct Twitter download produced 0 bytes")
        } finally {
            coverFile?.delete()
        }
    }

    private suspend fun downloadTwitchDirect(
        jobId: String,
        url: String,
        twitchTitle: String,
        twitchAuthor: String,
        thumbnailUrl: String?,
        format: String,
        quality: String,
        cacheDir: File,
        displayLabel: String
    ): File = coroutineScope {
        val isMp3 = format.equals("mp3", ignoreCase = true)
        val ext = if (isMp3) "mp3" else "mp4"

        val streamUrl = resolveTwitchStreamUrl(url, isMp3, quality)
        val safeTitle = sanitizeFilename(twitchTitle)
        val safeAuthor = sanitizeFilename(twitchAuthor)
        val cleanName = if (safeAuthor.isNotBlank()) "Twitch_${safeAuthor}_${safeTitle}.$ext" else "Twitch_${safeTitle}.$ext"
        val targetFile = File(cacheDir, cleanName)
        val isHls = streamUrl.contains(".m3u8", ignoreCase = true)

        val coverDeferred = if (isMp3 && !thumbnailUrl.isNullOrBlank()) {
            async(Dispatchers.IO) { downloadCoverImage(thumbnailUrl, File(cacheDir, "cover_${jobId}.img")) }
        } else null

        if (isHls) {
            val rawFile = File(cacheDir, "raw_${jobId}.ts")
            val coverFile: File?
            try {
                downloadHlsStreamParallel(streamUrl, rawFile, jobId, displayLabel, cacheDir)
                if (!rawFile.exists() || rawFile.length() == 0L) {
                    throw IllegalStateException("Twitch HLS download produced 0 bytes")
                }

                updateBatchNotification(displayLabel, if (isMp3) "Converting to MP3..." else "Finalizing MP4...", 92, forceNotify = true)
                emitEventToFrontend(jobId, "converting", 92f, "Processing", "--:--", rawFile.length(), rawFile.length(), null, force = true)

                coverFile = try { coverDeferred?.await() } catch (_: Throwable) { null }
                try {
                    heavyProcessSemaphore.withPermit {
                        val ffArgs = if (isMp3) {
                            listOf("-y", "-i", rawFile.absolutePath, "-vn", "-c:a", "libmp3lame", "-q:a", "2", targetFile.absolutePath)
                        } else {
                            listOf("-y", "-i", rawFile.absolutePath, "-c", "copy", "-movflags", "+faststart", targetFile.absolutePath)
                        }
                        val ok = runFFmpeg(jobId, ffArgs) && targetFile.exists() && targetFile.length() > 0L
                        if (ok) {
                            rawFile.delete()
                            if (isMp3) {
                                tagMp3(jobId, targetFile, twitchTitle, twitchAuthor, null, coverFile)
                            }
                            return@coroutineScope targetFile
                        }
                    }
                    if (!isMp3 && rawFile.exists() && rawFile.length() > 0L) {
                        val fallbackFile = File(cacheDir, if (safeAuthor.isNotBlank()) "Twitch_${safeAuthor}_${safeTitle}.ts" else "Twitch_${safeTitle}.ts")
                        moveOrCopy(rawFile, fallbackFile)
                        return@coroutineScope fallbackFile
                    }
                    throw IllegalStateException("Failed to remux Twitch HLS stream into $ext")
                } finally {
                    coverFile?.delete()
                }
            } finally {
                if (rawFile.exists()) rawFile.delete()
            }
        } else {
            val rawFile = File(cacheDir, "raw_${jobId}.mp4")
            try {
                streamHttpFile(streamUrl, rawFile, jobId, displayLabel)
                if (!rawFile.exists() || rawFile.length() == 0L) {
                    throw IllegalStateException("Twitch clip download produced 0 bytes")
                }

                val coverFile = try { coverDeferred?.await() } catch (_: Throwable) { null }
                try {
                    if (isMp3) {
                        updateBatchNotification(displayLabel, "Converting to MP3...", 92, forceNotify = true)
                        emitEventToFrontend(jobId, "converting", 92f, "Processing", "--:--", rawFile.length(), rawFile.length(), null, force = true)
                        heavyProcessSemaphore.withPermit {
                            val ffArgs = listOf("-y", "-i", rawFile.absolutePath, "-vn", "-c:a", "libmp3lame", "-q:a", "2", targetFile.absolutePath)
                            if (runFFmpeg(jobId, ffArgs) && targetFile.exists() && targetFile.length() > 0L) {
                                rawFile.delete()
                                tagMp3(jobId, targetFile, twitchTitle, twitchAuthor, null, coverFile)
                                return@coroutineScope targetFile
                            }
                        }
                        throw IllegalStateException("Failed to convert Twitch clip to MP3")
                    } else {
                        heavyProcessSemaphore.withPermit {
                            val ffArgs = listOf("-y", "-i", rawFile.absolutePath, "-c", "copy", "-movflags", "+faststart", targetFile.absolutePath)
                            if (runFFmpeg(jobId, ffArgs) && targetFile.exists() && targetFile.length() > 0L) {
                                rawFile.delete()
                                return@coroutineScope targetFile
                            }
                        }
                        moveOrCopy(rawFile, targetFile)
                        return@coroutineScope targetFile
                    }
                } finally {
                    coverFile?.delete()
                }
            } finally {
                if (rawFile.exists()) rawFile.delete()
            }
        }
    }

    /**
     * 4-worker sliding-window parallel HLS segment downloader.
     * Downloads up to 4 segments concurrently to small scratch chunk files, appends in strict order,
     * and deletes each chunk file immediately to keep RAM & cache tiny while multiplying throughput 3x–5x.
     */
    private suspend fun downloadHlsStreamParallel(
        playlistUrl: String,
        targetRawFile: File,
        jobId: String,
        displayLabel: String,
        cacheDir: File
    ) = coroutineScope {
        val text = withHttpConnection(playlistUrl, connectTimeoutMs = 15000, readTimeoutMs = 15000) { conn ->
            if (conn.responseCode !in 200..299) {
                throw IOException("Failed to load HLS variant playlist (HTTP ${conn.responseCode})")
            }
            conn.inputStream.bufferedReader().use { it.readText() }
        }

        val playlistBase = URL(playlistUrl)
        val chunkUrls = ArrayList<String>()
        for (line in text.lines()) {
            val trimmed = line.trim()
            if (trimmed.isNotEmpty() && !trimmed.startsWith("#")) {
                val fullUrl = if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                    trimmed
                } else {
                    URL(playlistBase, trimmed).toString()
                }
                chunkUrls.add(fullUrl)
            }
        }
        if (chunkUrls.isEmpty()) throw IllegalStateException("No media segments found in HLS playlist")

        val totalChunks = chunkUrls.size
        var downloadedBytes = 0L
        var lastEmitTime = SystemClock.elapsedRealtime()
        val startTime = SystemClock.elapsedRealtime()

        targetRawFile.parentFile?.mkdirs()
        if (targetRawFile.exists()) targetRawFile.delete()

        val copyBuf = ByteArray(HTTP_BUFFER_SIZE)
        BufferedOutputStream(FileOutputStream(targetRawFile), HTTP_BUFFER_SIZE).use { fos ->
            var cursor = 0
            while (cursor < totalChunks) {
                if (!activeJobIds.contains(jobId)) {
                    throw kotlinx.coroutines.CancellationException("Download cancelled by user")
                }

                val windowEnd = (cursor + HLS_PARALLEL_WORKERS).coerceAtMost(totalChunks)
                val batchDeferreds = (cursor until windowEnd).map { segIdx ->
                    async(Dispatchers.IO) {
                        val segFile = File(cacheDir, "seg_${jobId}_$segIdx.ts")
                        downloadSingleHlsSegment(chunkUrls[segIdx], segFile, jobId, segIdx)
                        segIdx to segFile
                    }
                }

                val completedSegments = try {
                    batchDeferreds.awaitAll().sortedBy { it.first }
                } catch (t: Throwable) {
                    // Clean up any partial window files on failure/cancel
                    for (segIdx in cursor until windowEnd) {
                        File(cacheDir, "seg_${jobId}_$segIdx.ts").delete()
                    }
                    throw t
                }

                for ((_, segFile) in completedSegments) {
                    try {
                        FileInputStream(segFile).use { fis ->
                            var r: Int
                            while (fis.read(copyBuf).also { r = it } != -1) {
                                fos.write(copyBuf, 0, r)
                                downloadedBytes += r
                            }
                        }
                    } finally {
                        segFile.delete()
                    }
                }

                cursor = windowEnd
                val now = SystemClock.elapsedRealtime()
                if (now - lastEmitTime >= JS_EMIT_THROTTLE_MS || cursor == totalChunks) {
                    val pct = ((cursor.toFloat() / totalChunks.toFloat()) * 90f).coerceAtMost(90f)
                    val elapsedSec = ((now - startTime) / 1000.0).coerceAtLeast(0.001)
                    val speedBps = downloadedBytes / elapsedSec
                    val speedStr = formatSpeed(speedBps)
                    val estTotalBytes = (downloadedBytes / cursor.coerceAtLeast(1)) * totalChunks
                    val remBytes = (estTotalBytes - downloadedBytes).coerceAtLeast(0)
                    val etaSec = if (speedBps > 0) (remBytes / speedBps).toLong() else 0L
                    val etaStr = String.format(Locale.US, "%02d:%02d", etaSec / 60, etaSec % 60)

                    updateBatchNotification(displayLabel, "Downloading: ${pct.toInt()}% ($speedStr)", pct.toInt())
                    emitEventToFrontend(jobId, "downloading", pct, speedStr, etaStr, downloadedBytes, estTotalBytes, null)
                    lastEmitTime = now
                }
            }
            fos.flush()
        }
    }

    private fun downloadSingleHlsSegment(chunkUrl: String, outFile: File, jobId: String, segIdx: Int) {
        var retries = 3
        val buf = ByteArray(64 * 1024)
        while (retries > 0) {
            if (!activeJobIds.contains(jobId)) {
                throw kotlinx.coroutines.CancellationException("Download cancelled by user")
            }
            try {
                withHttpConnection(chunkUrl, connectTimeoutMs = 12000, readTimeoutMs = 15000) { cConn ->
                    if (cConn.responseCode !in 200..299) {
                        throw IOException("HTTP ${cConn.responseCode} on HLS segment $segIdx")
                    }
                    cConn.inputStream.use { cis ->
                        FileOutputStream(outFile).use { fos ->
                            var read: Int
                            while (cis.read(buf).also { read = it } != -1) {
                                if (!activeJobIds.contains(jobId)) {
                                    throw kotlinx.coroutines.CancellationException("Download cancelled by user")
                                }
                                fos.write(buf, 0, read)
                            }
                        }
                    }
                }
                return
            } catch (ce: kotlinx.coroutines.CancellationException) {
                outFile.delete()
                throw ce
            } catch (e: Exception) {
                retries--
                outFile.delete()
                if (retries == 0) throw e
                Thread.sleep(250)
            }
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
            }.toString()

            val tokResp = withHttpConnection("https://gql.twitch.tv/gql", method = "POST", connectTimeoutMs = 12000, readTimeoutMs = 12000) { conn ->
                conn.setRequestProperty("Client-ID", "kimne78kx3ncx6brgo4mv6wki5h1ko")
                conn.setRequestProperty("Content-Type", "application/json")
                conn.doOutput = true
                conn.outputStream.use { it.write(tokenPayload.toByteArray(Charsets.UTF_8)) }
                conn.inputStream.bufferedReader().use { it.readText() }
            }

            val tokObj = JSONObject(tokResp).optJSONObject("data")?.optJSONObject("videoPlaybackAccessToken")
                ?: throw IllegalStateException("Failed to get Twitch VOD playback access token")
            val token = tokObj.getString("value")
            val sig = tokObj.getString("signature")

            val usherUrl = "https://usher.ttvnw.net/vod/v2/$vodId.m3u8?sig=$sig&token=${URLEncoder.encode(token, "UTF-8")}&allow_source=true&allow_audio_only=true&include_unavailable=true&platform=web&player_backend=mediaplayer&playlist_include_framerate=true&supported_codecs=av1,h265,h264"
            val m3u8Text = withHttpConnection(usherUrl, connectTimeoutMs = 12000, readTimeoutMs = 12000) { usherConn ->
                if (usherConn.responseCode == 403) {
                    throw IllegalStateException("This Twitch VOD is subscriber-only or restricted.")
                }
                if (usherConn.responseCode !in 200..299) {
                    throw IOException("Twitch Usher returned HTTP ${usherConn.responseCode}")
                }
                usherConn.inputStream.bufferedReader().use { it.readText() }
            }

            val lines = m3u8Text.lines()
            var selectedUrl: String? = null
            var firstUrl: String? = null
            val targetResHint = when (quality.lowercase(Locale.US)) {
                "high" -> "1080"
                "medium" -> "720"
                "low" -> "480"
                else -> quality
            }

            for (i in lines.indices) {
                val line = lines[i].trim()
                if (line.startsWith("http")) {
                    if (firstUrl == null) firstUrl = line
                    val prevLine = lines.getOrNull(i - 1) ?: ""
                    if (isAudio && prevLine.contains("audio", ignoreCase = true)) {
                        selectedUrl = line
                        break
                    }
                    if (!isAudio && targetResHint.isNotBlank() && targetResHint != "best" && prevLine.contains(targetResHint, ignoreCase = true)) {
                        selectedUrl = line
                        break
                    }
                }
            }
            return selectedUrl ?: firstUrl ?: throw IllegalStateException("No streams found in Twitch VOD playlist")
        }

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
            }.toString()

            val resp = withHttpConnection("https://gql.twitch.tv/gql", method = "POST", connectTimeoutMs = 12000, readTimeoutMs = 12000) { conn ->
                conn.setRequestProperty("Client-ID", "kimne78kx3ncx6brgo4mv6wki5h1ko")
                conn.setRequestProperty("Content-Type", "application/json")
                conn.doOutput = true
                conn.outputStream.use { it.write(clipPayload.toByteArray(Charsets.UTF_8)) }
                conn.inputStream.bufferedReader().use { it.readText() }
            }

            val clipObj = JSONObject(resp).optJSONObject("data")?.optJSONObject("clip")
                ?: throw IllegalStateException("Twitch clip not found: $slug")
            val tokenObj = clipObj.optJSONObject("playbackAccessToken")
                ?: throw IllegalStateException("Missing clip playback token")
            val token = tokenObj.getString("value")
            val sig = tokenObj.getString("signature")
            val qualities = clipObj.optJSONArray("videoQualities")
                ?: throw IllegalStateException("Missing clip video qualities")

            val targetQuality = when (quality.lowercase(Locale.US)) {
                "high" -> "1080"
                "medium" -> "720"
                "low" -> "480"
                else -> quality.removeSuffix("p")
            }
            var chosenUrl: String? = null
            if (targetQuality.isNotBlank() && targetQuality != "best") {
                for (i in 0 until qualities.length()) {
                    val qObj = qualities.optJSONObject(i)
                    if (qObj?.optString("quality") == targetQuality) {
                        chosenUrl = qObj.optString("sourceURL").takeIf { it.isNotBlank() }
                        break
                    }
                }
            }
            val sourceUrl = chosenUrl ?: qualities.optJSONObject(0)?.optString("sourceURL")
                ?: throw IllegalStateException("Missing clip source URL")
            return "$sourceUrl?sig=$sig&token=${URLEncoder.encode(token, "UTF-8")}"
        }

        throw IllegalArgumentException("Unsupported Twitch URL: $url")
    }

    private fun downloadCoverImage(imageUrl: String, destFile: File): File? {
        val candidates = ArrayList<String>(2)
        val trimmed = imageUrl.trim()
        if (trimmed.isNotEmpty()) {
            candidates.add(trimmed)
            alternateSpotifyCdnUrl(trimmed)?.let { candidates.add(it) }
        }

        for (candidateUrl in candidates) {
            val downloaded = downloadCoverImageSingle(candidateUrl, destFile)
            if (downloaded != null) return downloaded
        }
        return null
    }

    private fun downloadCoverImageSingle(imageUrl: String, destFile: File): File? {
        return try {
            var currentUrl = imageUrl.trim()
            var hops = 0
            while (hops <= 4) {
                var nextRedirect: String? = null
                val ok = withHttpConnection(currentUrl, connectTimeoutMs = 8000, readTimeoutMs = 10000, followRedirects = false) { conn ->
                    val code = conn.responseCode
                    if (code in 300..399) {
                        val loc = conn.getHeaderField("Location")
                        if (!loc.isNullOrBlank()) {
                            nextRedirect = if (loc.startsWith("http://") || loc.startsWith("https://")) loc else URL(URL(currentUrl), loc).toString()
                        }
                        return@withHttpConnection false
                    }
                    if (code !in 200..299) return@withHttpConnection false
                    val contentType = conn.contentType?.lowercase(Locale.US) ?: ""
                    if (contentType.contains("text/html") || contentType.contains("application/json")) return@withHttpConnection false

                    var total = 0L
                    val buf = ByteArray(16 * 1024)
                    conn.inputStream.use { input ->
                        FileOutputStream(destFile).use { out ->
                            var read: Int
                            while (input.read(buf).also { read = it } != -1) {
                                total += read
                                if (total > MAX_COVER_BYTES) {
                                    throw IOException("Cover image exceeds size limit")
                                }
                                out.write(buf, 0, read)
                            }
                        }
                    }
                    total > 128L
                }
                if (ok && destFile.exists() && destFile.length() > 128L) {
                    return destFile
                }
                if (nextRedirect != null) {
                    currentUrl = nextRedirect!!
                    hops++
                    continue
                }
                break
            }
            destFile.delete()
            null
        } catch (t: Throwable) {
            android.util.Log.w(TAG, "Cover art download skipped ($imageUrl): ${t.message}")
            destFile.delete()
            null
        }
    }

    private fun streamHttpFile(streamUrl: String, destFile: File, jobId: String, displayLabel: String) {
        var currentUrl = streamUrl
        var hops = 0
        var conn: HttpURLConnection? = null
        try {
            while (true) {
                val u = URL(currentUrl)
                val nextConn = u.openConnection() as HttpURLConnection
                nextConn.instanceFollowRedirects = false
                nextConn.setRequestProperty("User-Agent", USER_AGENT)
                nextConn.setRequestProperty("Connection", "keep-alive")
                nextConn.connectTimeout = 15000
                nextConn.readTimeout = 45000
                nextConn.connect()

                val code = nextConn.responseCode
                if (code in 300..399) {
                    val loc = nextConn.getHeaderField("Location")
                    nextConn.disconnect()
                    if (loc.isNullOrBlank()) throw IOException("Redirect status $code without Location header")
                    currentUrl = if (loc.startsWith("http://") || loc.startsWith("https://")) loc else URL(u, loc).toString()
                    hops++
                    if (hops > 5) throw IOException("Too many redirects: $hops")
                    continue
                }
                if (code !in 200..299) {
                    nextConn.disconnect()
                    throw IOException("Media stream failed with HTTP $code")
                }
                val cType = nextConn.contentType?.lowercase(Locale.US) ?: ""
                if (cType.contains("text/html") || cType.contains("application/xhtml+xml")) {
                    nextConn.disconnect()
                    throw IOException("Server returned web page instead of media stream ($cType)")
                }
                conn = nextConn
                break
            }

            val activeConn = conn ?: throw IOException("Connection could not be opened")
            val totalBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                activeConn.contentLengthLong
            } else {
                activeConn.contentLength.toLong()
            }

            var downloadedBytes = 0L
            val startTime = SystemClock.elapsedRealtime()
            var lastEmitTime = startTime

            BufferedInputStream(activeConn.inputStream, HTTP_BUFFER_SIZE).use { input ->
                BufferedOutputStream(FileOutputStream(destFile), HTTP_BUFFER_SIZE).use { output ->
                    val buffer = ByteArray(HTTP_BUFFER_SIZE)
                    var bytesRead: Int
                    while (input.read(buffer).also { bytesRead = it } != -1) {
                        if (!activeJobIds.contains(jobId)) {
                            throw kotlinx.coroutines.CancellationException("Download cancelled by user")
                        }

                        output.write(buffer, 0, bytesRead)
                        downloadedBytes += bytesRead

                        val now = SystemClock.elapsedRealtime()
                        if (now - lastEmitTime >= JS_EMIT_THROTTLE_MS || (totalBytes > 0 && downloadedBytes >= totalBytes)) {
                            val elapsedSecs = ((now - startTime) / 1000.0).coerceAtLeast(0.001)
                            val speedBps = downloadedBytes / elapsedSecs
                            val speedStr = formatSpeed(speedBps)
                            val pct = if (totalBytes > 0) {
                                ((downloadedBytes.toFloat() / totalBytes.toFloat()) * 94f).coerceAtMost(94f)
                            } else {
                                50f
                            }
                            val etaStr = if (totalBytes > 0 && speedBps > 0) {
                                val rem = (totalBytes - downloadedBytes).coerceAtLeast(0)
                                val etaSec = (rem / speedBps).toLong()
                                String.format(Locale.US, "%02d:%02d", etaSec / 60, etaSec % 60)
                            } else {
                                "--:--"
                            }
                            updateBatchNotification(displayLabel, "Downloading: ${pct.toInt()}% ($speedStr)", pct.toInt())
                            emitEventToFrontend(jobId, "downloading", pct, speedStr, etaStr, downloadedBytes, totalBytes, null)
                            lastEmitTime = now
                        }
                    }
                    output.flush()
                }
            }
        } finally {
            try {
                conn?.disconnect()
            } catch (_: Throwable) {}
        }
    }

    private inline fun <T> withHttpConnection(
        urlStr: String,
        method: String = "GET",
        connectTimeoutMs: Int = 12000,
        readTimeoutMs: Int = 15000,
        followRedirects: Boolean = true,
        block: (HttpURLConnection) -> T
    ): T {
        val conn = URL(urlStr).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.instanceFollowRedirects = followRedirects
            conn.connectTimeout = connectTimeoutMs
            conn.readTimeout = readTimeoutMs
            conn.setRequestProperty("User-Agent", USER_AGENT)
            conn.setRequestProperty("Connection", "keep-alive")
            return block(conn)
        } finally {
            try {
                conn.disconnect()
            } catch (_: Throwable) {}
        }
    }

    private fun tagMp3(
        jobId: String,
        file: File,
        title: String,
        artist: String,
        album: String?,
        coverFile: File? = null
    ) {
        try {
            if (!file.exists() || file.length() == 0L) return
            val hasValidCover = coverFile != null && coverFile.exists() && coverFile.length() > 128L
            val taggedFile = File(file.parentFile, "tagged_${file.name}")

            if (hasValidCover) {
                val argsWithCover = buildCoverArtFfmpegArgs(
                    inputMp3 = file.absolutePath,
                    outputMp3 = taggedFile.absolutePath,
                    title = title,
                    artist = artist,
                    album = album,
                    coverPath = coverFile!!.absolutePath
                )
                if (runFFmpeg(jobId, argsWithCover) && taggedFile.exists() && taggedFile.length() > 0L) {
                    moveOrCopy(taggedFile, file)
                    return
                }
                taggedFile.delete()
                android.util.Log.w(TAG, "FFmpeg normalized cover art embed failed for $jobId; retrying lossless stream copy")

                val copyCoverArgs = buildCopyCoverArtFfmpegArgs(
                    inputMp3 = file.absolutePath,
                    outputMp3 = taggedFile.absolutePath,
                    title = title,
                    artist = artist,
                    album = album,
                    coverPath = coverFile.absolutePath
                )
                if (runFFmpeg(jobId, copyCoverArgs) && taggedFile.exists() && taggedFile.length() > 0L) {
                    moveOrCopy(taggedFile, file)
                    return
                }
                taggedFile.delete()
                android.util.Log.w(TAG, "FFmpeg stream-copy cover art embed failed for $jobId; retrying text-only ID3v2.3 tags")
            }

            // Fallback: text-only UTF-8 ID3v2.3 tagging so download always succeeds with title & artist
            val textOnlyArgs = buildCoverArtFfmpegArgs(
                inputMp3 = file.absolutePath,
                outputMp3 = taggedFile.absolutePath,
                title = title,
                artist = artist,
                album = album,
                coverPath = null
            )
            if (runFFmpeg(jobId, textOnlyArgs) && taggedFile.exists() && taggedFile.length() > 0L) {
                moveOrCopy(taggedFile, file)
            } else {
                taggedFile.delete()
            }
        } catch (t: Throwable) {
            android.util.Log.w(TAG, "FFmpeg ID3 tagging failed: ${t.message}")
        }
    }

    /**
     * Android 10–16 (API 29–36) compliant destination exporter.
     * - Primary: SAF content:// tree URI with 256 KB buffered stream.
     * - Fallback on Android 10+ (API 29+): MediaStore.Downloads (avoids Scoped Storage EACCES).
     * - Legacy / writable custom path: direct file copy + MediaScannerConnection.scanFile().
     */
    private fun saveFileToDestination(
        sourceFile: File,
        fileName: String,
        outputDirStr: String?,
        isAudio: Boolean
    ): String {
        val safeFileName = sanitizeFilename(fileName)
        val mimeType = if (isAudio) "audio/mpeg" else "video/mp4"
        val isSaf = outputDirStr?.startsWith("content://") == true

        if (isSaf && outputDirStr != null) {
            val treeUri = Uri.parse(outputDirStr)
            val docId = DocumentsContract.getTreeDocumentId(treeUri)
            val parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)

            val newDocUri = DocumentsContract.createDocument(
                appContext.contentResolver,
                parentDocUri,
                mimeType,
                safeFileName
            ) ?: throw IOException("Failed to create document '$safeFileName' in SAF folder")

            appContext.contentResolver.openOutputStream(newDocUri)?.use { output ->
                FileInputStream(sourceFile).use { input ->
                    input.copyTo(output, bufferSize = SAF_BUFFER_SIZE)
                }
            } ?: throw IOException("Failed to open output stream for SAF document")

            return newDocUri.toString()
        }

        // Android 10+ (API 29+) MediaStore.Downloads fallback when no SAF URI is configured
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && outputDirStr.isNullOrBlank()) {
            return saveViaMediaStoreDownloads(sourceFile, safeFileName, mimeType)
        }

        // Direct filesystem path (or Android 9 and below)
        val targetDir = if (!outputDirStr.isNullOrBlank()) {
            File(outputDirStr)
        } else {
            @Suppress("DEPRECATION")
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        }

        try {
            if (!targetDir.exists()) targetDir.mkdirs()
            val destFile = resolveUniqueFile(targetDir, safeFileName)
            FileInputStream(sourceFile).use { input ->
                BufferedOutputStream(FileOutputStream(destFile), SAF_BUFFER_SIZE).use { output ->
                    input.copyTo(output, bufferSize = SAF_BUFFER_SIZE)
                }
            }
            MediaScannerConnection.scanFile(appContext, arrayOf(destFile.absolutePath), arrayOf(mimeType), null)
            return destFile.absolutePath
        } catch (e: IOException) {
            // If direct write was denied by Android 10–16 Scoped Storage, fall back seamlessly to MediaStore.Downloads
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                return saveViaMediaStoreDownloads(sourceFile, safeFileName, mimeType)
            }
            throw e
        }
    }

    private fun saveViaMediaStoreDownloads(sourceFile: File, safeFileName: String, mimeType: String): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            throw IOException("MediaStore.Downloads requires Android 10+")
        }
        val resolver = appContext.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, safeFileName)
            put(MediaStore.Downloads.MIME_TYPE, mimeType)
            put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/LocalFlux")
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw IOException("Failed to create MediaStore.Downloads entry for $safeFileName")
        try {
            resolver.openOutputStream(uri)?.use { output ->
                FileInputStream(sourceFile).use { input ->
                    input.copyTo(output, bufferSize = SAF_BUFFER_SIZE)
                }
            } ?: throw IOException("Failed to open MediaStore output stream")

            values.clear()
            values.put(MediaStore.Downloads.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
            return uri.toString()
        } catch (t: Throwable) {
            try { resolver.delete(uri, null, null) } catch (_: Throwable) {}
            throw t
        }
    }

    private suspend fun salvagePartialMedia(
        jobId: String,
        scratchDir: File,
        format: String,
        baseTitle: String,
        outputDirStr: String?,
        isSpotify: Boolean,
        spotifyTitle: String?,
        spotifyArtist: String?,
        spotifyAlbum: String?,
        thumbnailUrl: String?
    ): String? {
        if (!scratchDir.exists()) return null
        val files = scratchDir.listFiles() ?: return null
        val candidates = files.filter { file ->
            file.isFile && file.length() >= 1_000_000L && !file.name.startsWith("cover_") && (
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
            listOf("-y", "-err_detect", "ignore_err", "-i", bestCandidate.absolutePath, "-vn", "-c:a", "libmp3lame", "-b:a", "192k", salvagedScratchFile.absolutePath)
        } else {
            listOf("-y", "-err_detect", "ignore_err", "-i", bestCandidate.absolutePath, "-c", "copy", "-movflags", "+faststart", salvagedScratchFile.absolutePath)
        }

        val success = heavyProcessSemaphore.withPermit {
            runFFmpeg("salvage_$jobId", ffArgs) && salvagedScratchFile.exists() && salvagedScratchFile.length() > 0L
        }
        val finalSource = if (success) salvagedScratchFile else bestCandidate

        if (isSpotify && isAudio && finalSource.exists() && spotifyTitle != null) {
            val cover = thumbnailUrl?.let { downloadCoverImage(it, File(scratchDir, "cover_salvage_$jobId.img")) }
            try {
                heavyProcessSemaphore.withPermit {
                    tagMp3("salvage_$jobId", finalSource, spotifyTitle, spotifyArtist ?: "", spotifyAlbum, cover)
                }
            } finally {
                cover?.delete()
            }
        }

        return try {
            saveFileToDestination(finalSource, partialTargetName, outputDirStr, isAudio)
        } catch (e: Throwable) {
            android.util.Log.w(TAG, "Failed saving partial media: ${e.message}")
            null
        }
    }

    /**
     * Low-RAM FFmpeg subprocess runner with bounded 20-line circular log buffer
     * (prevents multi-MB StringBuilder heap accumulation on long VODs).
     */
    private fun runFFmpeg(jobId: String, args: List<String>): Boolean {
        var proc: Process? = null
        return try {
            val nativeLibDir = appContext.applicationInfo.nativeLibraryDir
            val ffmpegBin = File(nativeLibDir, "libffmpeg.so")
            if (!ffmpegBin.exists()) {
                android.util.Log.w(TAG, "libffmpeg.so not found at ${ffmpegBin.absolutePath}")
                return false
            }
            val cmd = ArrayList<String>(args.size + 1)
            cmd.add(ffmpegBin.absolutePath)
            cmd.addAll(args)

            val pb = ProcessBuilder(cmd)
            val env = pb.environment()
            val existingLd = env["LD_LIBRARY_PATH"] ?: ""
            env["LD_LIBRARY_PATH"] = buildFfmpegLibraryPath(
                nativeLibDir = nativeLibDir,
                noBackupFilesDir = appContext.noBackupFilesDir,
                existingLdLibraryPath = existingLd
            )
            pb.redirectErrorStream(true)

            proc = pb.start()
            activeProcesses[jobId] = proc

            val tailLines = ArrayDeque<String>(21)
            val drainThread = Thread {
                try {
                    proc.inputStream.bufferedReader().useLines { lines ->
                        lines.forEach { line ->
                            synchronized(tailLines) {
                                if (tailLines.size >= 20) tailLines.removeFirst()
                                tailLines.addLast(line)
                            }
                        }
                    }
                } catch (_: Exception) {}
            }
            drainThread.isDaemon = true
            drainThread.start()

            val exitCode = proc.waitFor()
            drainThread.join(1500)
            if (exitCode != 0) {
                val tailSnapshot = synchronized(tailLines) { tailLines.joinToString("\n") }
                android.util.Log.w(TAG, "FFmpeg exited $exitCode:\n$tailSnapshot")
            }
            exitCode == 0
        } catch (t: Throwable) {
            android.util.Log.w(TAG, "runFFmpeg error: ${t.message}")
            false
        } finally {
            activeProcesses.remove(jobId)
            try { proc?.destroy() } catch (_: Throwable) {}
        }
    }

    private fun moveOrCopy(src: File, dst: File) {
        if (src.absolutePath == dst.absolutePath) return
        if (dst.exists()) dst.delete()
        if (src.renameTo(dst)) return
        FileInputStream(src).use { input ->
            BufferedOutputStream(FileOutputStream(dst), SAF_BUFFER_SIZE).use { output ->
                input.copyTo(output, bufferSize = SAF_BUFFER_SIZE)
            }
        }
        src.delete()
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
                if (input.read(buf) < 8) return false
                String(buf, 4, 4, Charsets.US_ASCII) == "ftyp"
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
                if (input.read(buf) < 3) return false
                val isId3 = buf[0] == 'I'.code.toByte() && buf[1] == 'D'.code.toByte() && buf[2] == '3'.code.toByte()
                val isSync = (buf[0].toInt() and 0xFF == 0xFF) && ((buf[1].toInt() and 0xE0) == 0xE0)
                isId3 || isSync
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun formatSpeed(speedBps: Double): String {
        return if (speedBps >= 1024.0 * 1024.0) {
            String.format(Locale.US, "%.1f MB/s", speedBps / (1024.0 * 1024.0))
        } else {
            String.format(Locale.US, "%.0f KB/s", speedBps / 1024.0)
        }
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
        error: String? = null,
        force: Boolean = false
    ) {
        val now = SystemClock.elapsedRealtime()
        if (!force && status == "downloading") {
            val prev = lastEmitTimes[jobId] ?: 0L
            if (now - prev < JS_EMIT_THROTTLE_MS) return
        }
        lastEmitTimes[jobId] = now

        val payload = JSONObject().apply {
            put("id", jobId)
            put("status", status)
            put("progress", progress.toDouble())
            put("speed", speed)
            put("eta", eta)
            put("downloaded_bytes", downloaded)
            put("total_bytes", total)
            if (outputPath != null) put("output_path", outputPath)
            if (error != null) put("error", error)
            if (status.equals("completed", ignoreCase = true)) {
                val isoDate = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }.format(Date())
                put("completed_at", isoDate)
            }
        }

        val jsonStr = payload.toString()
        val js = "try{window.__onAndroidDownloadUpdate&&window.__onAndroidDownloadUpdate($jsonStr);}catch(e){}"
        mainHandler.post {
            try {
                webViewRef.get()?.evaluateJavascript(js, null)
            } catch (_: Throwable) {}
        }
    }
}
