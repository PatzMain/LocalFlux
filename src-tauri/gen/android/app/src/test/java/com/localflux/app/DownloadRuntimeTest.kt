package com.localflux.app

import android.content.Context
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
class DownloadRuntimeTest {
    private lateinit var context: Context
    private lateinit var runtime: DownloadRuntime
    private lateinit var owner: DownloadService
    private lateinit var destination: File
    private val name = "runtime-test.db"

    @Before fun setup() {
        context = RuntimeEnvironment.getApplication()
        context.deleteDatabase(name)
        destination = File(context.filesDir, "music").apply { mkdirs() }
        owner = Robolectric.buildService(DownloadService::class.java).get()
    }
    @After fun cleanup() {
        if (::runtime.isInitialized) {
            runtime.scope.cancel()
            runtime.database.close()
        }
        context.deleteDatabase(name)
    }

    private fun batch(count: Int, folder: String = destination.absolutePath): JSONArray = JSONArray().apply {
        repeat(count) { put(JSONObject().put("id", "job-$it").put("url", "https://open.spotify.com/track/track$it")
            .put("provider", "spotify").put("format", "mp3").put("quality", "best").put("output_dir", folder)) }
    }

    private suspend fun settle() {
        withTimeout(20_000) {
            while (runtime.scope.coroutineContext[Job]!!.children.any { it.isActive }) delay(10)
        }
    }

    @Test fun controlled100SongBatchUsesExactlyOneWorkerAndContinuesPastNetworkFailure() = runBlocking {
        val concurrent = AtomicInteger()
        val peak = AtomicInteger()
        val processed = mutableListOf<String>()
        runtime = DownloadRuntime(context, name) { request ->
            val active = concurrent.incrementAndGet()
            peak.updateAndGet { maxOf(it, active) }
            val id = request.getString("id")
            try {
                processed.add(id)
                runtime.update(JSONObject().put("id", id).put("status", "downloading"))
                delay(1)
                if (id == "job-40") throw IOException("Simulated network loss")
                runtime.update(JSONObject().put("id", id).put("status", "completed").put("progress", 100))
            } finally { concurrent.decrementAndGet() }
        }
        runtime.database.enqueue(batch(100))
        runtime.launchWorker(owner)
        runtime.launchWorker(owner)
        settle()
        assertEquals(1, peak.get())
        assertEquals((0 until 100).map { "job-$it" }, processed)
        assertEquals(0, runtime.database.activeCount())
        assertEquals("failed", runtime.database.get("job-40")!!.getString("status"))
        assertEquals("completed", runtime.database.get("job-99")!!.getString("status"))
    }

    @Test fun timeoutPreservesWholeUnfinishedQueueAndRequiresResume() = runBlocking {
        val started = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        runtime = DownloadRuntime(context, name) { request ->
            runtime.update(JSONObject().put("id", request.getString("id")).put("status", "downloading"))
            started.complete(Unit)
            release.await()
            runtime.update(JSONObject().put("id", request.getString("id")).put("status", "completed"))
        }
        runtime.database.enqueue(batch(100))
        runtime.launchWorker(owner)
        withTimeout(10_000) { started.await() }
        runtime.stop(owner, "foreground_timeout")
        release.complete(Unit)
        settle()
        assertEquals(100, runtime.database.activeCount())
        assertEquals("queued", runtime.database.get("job-0")!!.getString("status"))
        assertTrue(runtime.snapshot().getBoolean("needs_resume"))
    }

    @Test fun revokedFolderPausesWithoutFailingEverySongAndCanBeRepaired() = runBlocking {
        runtime = DownloadRuntime(context, name) { request ->
            runtime.update(JSONObject().put("id", request.getString("id")).put("status", "completed"))
        }
        runtime.database.enqueue(batch(100, "content://unavailable/tree/music"))
        runtime.launchWorker(owner)
        settle()
        assertEquals(100, runtime.database.activeCount())
        assertTrue(runtime.snapshot().getBoolean("needs_resume"))
        assertTrue(runtime.snapshot().getString("error").contains("revoked"))
        runtime.database.repairDestinations(destination.absolutePath, runtime::validateDestination)
        runtime.launchWorker(owner)
        settle()
        assertEquals(0, runtime.database.activeCount())
    }

    @Test fun completedExportIsRecoveredAndIncompleteExportIsRemovedBeforeRetry() {
        runtime = DownloadRuntime(context, name)
        runtime.database.enqueue(batch(2))
        val complete = File(destination, "complete.mp3").apply { writeText("full media bytes") }
        val partial = File(destination, "partial.mp3").apply { writeText("truncated") }
        runtime.database.recordExport("job-0", JSONObject().put("path", complete.absolutePath).put("sha256", DownloadRuntime.hash(complete.inputStream())))
        runtime.database.recordExport("job-1", JSONObject().put("path", partial.absolutePath).put("sha256", "expected-other-hash"))
        runtime.prepare()
        assertEquals("completed", runtime.database.get("job-0")!!.getString("status"))
        assertEquals(complete.absolutePath, runtime.database.get("job-0")!!.getString("output_path"))
        assertTrue(complete.exists())
        assertFalse(partial.exists())
        assertEquals("queued", runtime.database.get("job-1")!!.getString("status"))
    }

    @Test fun progressIsThrottledButTerminalStateIsImmediate() {
        runtime = DownloadRuntime(context, name)
        runtime.database.enqueue(batch(1))
        repeat(100) { runtime.update(JSONObject().put("id", "job-0").put("status", "downloading").put("progress", it)) }
        assertEquals(1, runtime.database.get("job-0")!!.getLong("_revision"))
        runtime.update(JSONObject().put("id", "job-0").put("status", "completed").put("progress", 100))
        assertEquals("completed", runtime.database.get("job-0")!!.getString("status"))
        assertEquals(2, runtime.database.get("job-0")!!.getLong("_revision"))
    }

    @Test fun resumingInSameProcessReconcilesExportBeforeExecutingAnything() = runBlocking {
        val executed = mutableListOf<String>()
        runtime = DownloadRuntime(context, name) { request ->
            executed.add(request.getString("id"))
            runtime.update(JSONObject().put("id", request.getString("id")).put("status", "completed"))
        }
        runtime.prepare()
        runtime.database.enqueue(batch(2))
        val complete = File(destination, "resume-complete.mp3").apply { writeText("full exported media") }
        runtime.database.recordExport("job-0", JSONObject().put("path", complete.absolutePath).put("sha256", DownloadRuntime.hash(complete.inputStream())))
        runtime.launchWorker(owner)
        settle()
        assertEquals(listOf("job-1"), executed)
        assertEquals("completed", runtime.database.get("job-0")!!.getString("status"))
        assertTrue(complete.exists())
    }

    @Test fun cancelledPendingSongIsNeverExecutedAndBatchContinues() = runBlocking {
        val executed = mutableListOf<String>()
        runtime = DownloadRuntime(context, name) { request ->
            executed.add(request.getString("id"))
            runtime.update(JSONObject().put("id", request.getString("id")).put("status", "completed"))
        }
        runtime.database.enqueue(batch(51))
        runtime.request("cancel_download", JSONObject().put("jobId", "job-25"))
        runtime.launchWorker(owner)
        settle()
        assertEquals(50, executed.size)
        assertFalse(executed.contains("job-25"))
        assertEquals("cancelled", runtime.database.get("job-25")!!.getString("status"))
    }

    @Test fun diagnosticsStayBoundedAndExcludeExceptionMessages() {
        runtime = DownloadRuntime(context, name)
        repeat(3000) { runtime.diagnostics.record("test_event", "job-0", IOException("Private title https://private.example/song")) }
        val diagnostics = runtime.diagnostics.read()
        assertTrue(diagnostics.length <= 132 * 1024)
        assertFalse(diagnostics.contains("Private title"))
        assertFalse(diagnostics.contains("private.example"))
    }
}
