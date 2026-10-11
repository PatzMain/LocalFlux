package com.localflux.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.webkit.WebView
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference
import java.security.MessageDigest

/** Process-scoped queue; the service owns execution, the Activity is only an observer. */
internal class DownloadRuntime(
    private val context: Context,
    databaseName: String = "download-queue.db",
    private val executeJob: (suspend (JSONObject) -> Unit)? = null
) {
    companion object {
        @Volatile private var instance: DownloadRuntime? = null
        fun get(context: Context): DownloadRuntime = instance ?: synchronized(this) {
            instance ?: DownloadRuntime(context.applicationContext).also { instance = it }
        }
        fun hash(input: java.io.InputStream): String = input.use {
            val digest = MessageDigest.getInstance("SHA-256")
            val buffer = ByteArray(32 * 1024)
            while (true) {
                val count = it.read(buffer)
                if (count < 0) break
                digest.update(buffer, 0, count)
            }
            digest.digest().joinToString("") { byte -> "%02x".format(byte) }
        }
    }
    val database = DownloadQueueDatabase(context, databaseName)
    val diagnostics = DownloadDiagnostics(context)
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineExceptionHandler { _, failure ->
        diagnostics.record("queue_operation_error", failure = failure)
        stopping = true
    })
    val engine = DownloadEngine(context, this)
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var observer = WeakReference<WebView>(null)
    @Volatile private var worker: Job? = null
    @Volatile private var stopping = false
    @Volatile private var currentJob: String? = null
    @Volatile private var service: DownloadService? = null
    private var prepared = false
    private val preparationLock = Any()
    private var resumeRequested = false
    @Volatile private var blockedReason: String? = null
    private val lastProgress = mutableMapOf<String, Pair<String, Long>>()

    fun prepare() = synchronized(preparationLock) {
        if (prepared) return
        database.recover()
        reconcileExports()
        diagnostics.recordPreviousExit()
        diagnostics.record("queue_open")
        prepared = true
    }

    fun attach(view: WebView) { observer = WeakReference(view) }
    fun detach(view: WebView) { if (observer.get() === view) observer.clear() }

    private fun javascript(script: String) {
        main.post { observer.get()?.let { view ->
            runCatching { view.evaluateJavascript(script, null) }
        } }
    }
    fun reply(id: String, result: Any?, error: String? = null) {
        val response = JSONObject().put("id", id)
        if (error == null) response.put("result", result ?: JSONObject.NULL) else response.put("error", error)
        javascript("window.__onAndroidQueueReply && window.__onAndroidQueueReply($response);")
    }

    fun snapshot(): JSONObject = JSONObject()
        .put("jobs", database.jobs())
        .put("needs_resume", (stopping || worker?.isActive != true) && database.activeCount() > 0)
        .put("error", blockedReason ?: JSONObject.NULL)

    private fun publishState() {
        scope.launch {
            val state = JSONObject().put("needs_resume", (stopping || worker?.isActive != true) && database.activeCount() > 0)
                .put("error", blockedReason ?: JSONObject.NULL)
            javascript("window.__onAndroidQueueState && window.__onAndroidQueueState($state);")
        }
    }

    suspend fun request(operation: String, args: JSONObject): Any {
        prepare()
        return when (operation) {
            "enqueue_batch" -> {
                val jobs = database.enqueue(args.getJSONArray("requests"))
                diagnostics.record("batch_committed_${jobs.length()}")
                if (args.optBoolean("start", true)) startService() else publishState()
                jobs
            }
            "get_queue_snapshot" -> snapshot()
            "get_active_jobs" -> database.jobs(true)
            "get_history" -> database.jobs()
            "migrate_downloads" -> { database.migrate(args.optJSONArray("jobs") ?: JSONArray()); publishState(); snapshot() }
            "resume_downloads" -> {
                database.repairDestinations(args.optString("output_dir"), ::validateDestination)
                startService(); true
            }
            "cancel_download" -> {
                val id = args.getString("jobId")
                val old = database.get(id)
                if (old != null && old.getString("status") !in setOf("completed", "failed", "cancelled")) {
                    val cancelled = database.update(JSONObject().put("id", id).put("status", "cancelled").put("error", "Cancelled by user"))
                    if (cancelled != null) javascript("window.__onAndroidDownloadUpdate && window.__onAndroidDownloadUpdate($cancelled);")
                    engine.cancelDownload(id)
                }
                publishState(); true
            }
            "clear_history" -> { database.clearHistory(args.optString("jobId").takeIf { it.isNotBlank() }); true }
            "get_download_diagnostics" -> diagnostics.read()
            "emergency_cleanup" -> {
                val owner = service
                if (owner != null) {
                    stop(owner, "manual_cleanup")
                    main.post { owner.finishQueue() }
                }
                true
            }
            else -> throw IllegalArgumentException("Unsupported Android queue operation")
        }
    }

    private fun startService() {
        try {
            val intent = Intent(context, DownloadService::class.java).setAction(DownloadService.ACTION_START_DOWNLOAD)
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
        } catch (failure: Exception) {
            // Admission remains durable even when Android refuses background execution.
            diagnostics.record("service_start_rejected", failure = failure)
            publishState()
        }
    }

    @Synchronized fun launchWorker(owner: DownloadService) {
        service = owner
        if (worker?.isActive == true) { if (stopping) resumeRequested = true; return }
        stopping = false
        blockedReason = null
        resumeRequested = false
        val task = scope.launch(start = CoroutineStart.LAZY) {
            try {
                prepare()
                // A timeout can interrupt an export without killing this process.
                reconcileExports()
                if (executeJob == null) {
                    DownloadEngine.ensureInitialized(context)
                    withTimeoutOrNull(25_000L) { DownloadEngine.initDeferred.await() }
                    if (!DownloadEngine.isReady) {
                        blockedReason = DownloadEngine.initError ?: "Media engine is still initializing. Try Resume remaining songs again."
                        stopping = true
                    }
                }
                diagnostics.record("worker_start")
                while (!stopping) {
                    val next = database.next() ?: break
                    val id = next.getString("id")
                    currentJob = id
                    try {
                        try {
                            require(next.optString("output_dir").isNotBlank()) { "Select a destination folder before resuming restored songs" }
                            validateDestination(next.getString("output_dir"))
                        } catch (unavailable: Exception) {
                            blockedReason = unavailable.message ?: "Download destination is unavailable"
                            stopping = true
                            diagnostics.record("queue_blocked", id, unavailable)
                            break
                        }
                        if (executeJob != null) executeJob.invoke(next) else engine.execute(next)
                    } catch (failure: Exception) {
                        diagnostics.record("job_error", id, failure)
                        if (!stopping) update(JSONObject().put("id", id).put("status", "failed")
                            .put("error", failure.message ?: "Download failed"))
                    } finally { currentJob = null }
                }
            } catch (failure: Exception) {
                diagnostics.record("worker_error", failure = failure)
                stopping = true
            } finally {
                if (stopping) runCatching { database.recover() }.onFailure { diagnostics.record("recovery_write_error", failure = it) }
                synchronized(this@DownloadRuntime) { worker = null }
                diagnostics.record("worker_stop")
                publishState()
                // A concurrent admission may arrive while the previous drain finishes.
                val more = !stopping && runCatching { database.next() != null }.getOrDefault(false)
                main.post {
                    synchronized(this@DownloadRuntime) {
                        val liveService = service
                        if (liveService != null && (resumeRequested || more)) launchWorker(liveService)
                        else if (worker?.isActive != true) owner.finishQueue()
                    }
                }
            }
        }
        worker = task
        task.start()
        publishState()
    }

    fun validateDestination(destination: String) {
        if (destination.startsWith("content://")) {
            val uri = Uri.parse(destination)
            require(context.contentResolver.persistedUriPermissions.any { it.uri == uri && it.isWritePermission }) {
                "Folder access was revoked. Select the destination folder again."
            }
        } else {
            val folder = File(destination)
            require((folder.exists() || folder.mkdirs()) && folder.isDirectory && folder.canWrite()) { "Destination folder is unavailable" }
        }
        require(context.cacheDir.usableSpace >= 8 * 1024 * 1024) { "Not enough free storage to download another song" }
    }

    /** Called before the OS timeout grace period expires; no blocking salvage work. */
    @Synchronized fun stop(owner: DownloadService, reason: String) {
        if (service !== owner) return
        stopping = true
        val interrupted = currentJob
        scope.launch {
            diagnostics.record(reason, interrupted)
            interrupted?.let { engine.interrupt(it) }
        }
        service = null
        publishState()
    }

    fun isStopping(): Boolean = stopping
    fun isDownloading(): Boolean = worker?.isActive == true

    fun update(payload: JSONObject) = synchronized(lastProgress) {
        if (stopping) return
        val id = payload.getString("id")
        val status = payload.getString("status")
        val now = android.os.SystemClock.elapsedRealtime()
        val previous = lastProgress[id]
        if (status in setOf("downloading", "converting") && previous != null && previous.first == status && now - previous.second < 500) return
        val saved = database.update(payload) ?: return
        if (previous?.first != status && status !in setOf("completed", "failed", "cancelled")) diagnostics.record("job_$status", id)
        lastProgress[id] = status to now
        if (status in setOf("completed", "failed", "cancelled")) {
            lastProgress.remove(id)
            diagnostics.record("job_$status", id)
        }
        javascript("window.__onAndroidDownloadUpdate && window.__onAndroidDownloadUpdate($saved);")
    }

    fun progress(title: String, status: String, progress: Int) {
        if (stopping) return
        val owner = service ?: return
        main.post { if (!stopping && service === owner) owner.showProgress(title, status, progress) }
    }

    private fun reconcileExports() {
        for ((id, export) in database.exports()) {
            val path = export.getString("path")
            val complete = runCatching {
                val input = if (path.startsWith("content://")) context.contentResolver.openInputStream(Uri.parse(path))
                    else File(path).takeIf { it.exists() }?.inputStream()
                input != null && hash(input) == export.getString("sha256")
            }.getOrDefault(false)
            if (complete) {
                val saved = database.update(JSONObject().put("id", id).put("status", "completed").put("progress", 100).put("output_path", path))
                if (saved != null) javascript("window.__onAndroidDownloadUpdate && window.__onAndroidDownloadUpdate($saved);")
                diagnostics.record("export_recovered", id)
            } else {
                val removed = runCatching {
                    if (path.startsWith("content://")) DocumentsContract.deleteDocument(context.contentResolver, Uri.parse(path))
                    else !File(path).exists() || File(path).delete()
                }.getOrDefault(false)
                // Never create a second output if we could not inspect/remove the first.
                if (!removed) {
                    val saved = database.update(JSONObject().put("id", id).put("status", "failed")
                        .put("error", "Cannot recover interrupted export. Restore folder access before retrying.").put("output_path", path))
                    if (saved != null) javascript("window.__onAndroidDownloadUpdate && window.__onAndroidDownloadUpdate($saved);")
                }
            }
            database.recordExport(id, null)
        }
    }
}
