package com.localflux.app

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29, 34])
class StartupAndLoadTest {

    private lateinit var context: Context

    @Before
    fun setUp() {
        context = RuntimeEnvironment.getApplication()
    }

    /**
     * Regression guard for the exact startup crash:
     * ClassNotFoundException: app.tauri.shell.ShellPlugin / FsPlugin / DialogPlugin.
     * Every Tauri Android plugin initialized in src-tauri/src/lib.rs MUST be on the app classpath.
     */
    @Test
    fun startup_allTauriAndroidPluginClassesArePresentOnClasspath() {
        val requiredClasses = listOf(
            "app.tauri.shell.ShellPlugin",
            "com.plugin.fs.FsPlugin",
            "app.tauri.dialog.DialogPlugin",
            "app.tauri.plugin.PluginManager",
            "com.localflux.app.MainActivity",
            "com.localflux.app.DownloaderBridge",
            "com.localflux.app.SafBridge",
            "com.localflux.app.DownloadService",
            "com.localflux.app.MediaCleanupSentinelService"
        )

        for (className in requiredClasses) {
            val clazz = Class.forName(className)
            assertNotNull("Expected startup class to load: $className", clazz)
        }
    }

    @Test
    fun safBridge_formatsDisplayPathsVerifiesStorageAndAvoidsCollisions() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val webView = WebView(activity)
        val saf = SafBridge(activity, webView)

        assertEquals(
            "/internal/Downloads",
            saf.formatDisplayPath(Uri.parse("content://com.android.externalstorage.documents/tree/primary%3ADownloads"))
        )
        assertEquals(
            "/sdcard/Music",
            saf.formatDisplayPath(Uri.parse("content://com.android.externalstorage.documents/tree/9876-5432%3AMusic"))
        )

        // Empty path verification
        val emptyCheck = JSONObject(saf.verifyStorageLocation(""))
        assertFalse(emptyCheck.getBoolean("writable"))
        assertEquals("No folder selected", emptyCheck.getString("display_name"))

        // Writable local directory verification + collision-safe exportToSaf
        val destDir = File(context.cacheDir, "saf_test_out_${System.nanoTime()}").apply { mkdirs() }
        val srcFile = File(context.cacheDir, "saf_test_src_${System.nanoTime()}.mp3").apply {
            writeBytes(byteArrayOf('I'.code.toByte(), 'D'.code.toByte(), '3'.code.toByte(), 0, 1, 2, 3, 4, 5, 6, 7, 8))
        }
        try {
            val dirCheck = JSONObject(saf.verifyStorageLocation(destDir.absolutePath))
            assertTrue(dirCheck.getBoolean("accessible"))
            assertTrue(dirCheck.getBoolean("writable"))

            val out1 = saf.exportToSaf(srcFile.absolutePath, destDir.absolutePath, "Song.mp3", "audio/mpeg")
            val out2 = saf.exportToSaf(srcFile.absolutePath, destDir.absolutePath, "Song.mp3", "audio/mpeg")
            assertTrue(File(out1).exists())
            assertTrue(File(out2).exists())
            assertTrue(out2.endsWith("Song (1).mp3"))
        } finally {
            destDir.deleteRecursively()
            srcFile.delete()
            saf.detach()
        }
    }

    @Test
    fun downloadService_buildsValidNotificationAndStopsCleanly() {
        DownloadService.ensureChannel(context)
        val notif = DownloadService.buildNotification(context, "(1/5) Test Track", "Downloading: 42%", 42)
        assertNotNull(notif)
        DownloadService.stopIfRunning(context)
        assertFalse(DownloadService.isRunning)
    }

    @Test
    fun downloaderBridge_lowLoadSingleAndPairOperations() {
        val webView = WebView(context)
        val bridge = DownloaderBridge(context, webView)

        try {
            // Clipboard bridge check
            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("url", "https://youtu.be/dQw4w9WgXcQ"))
            val clipJson = JSONObject(bridge.readClipboard())
            assertTrue(clipJson.getBoolean("ok"))
            assertEquals("https://youtu.be/dQw4w9WgXcQ", clipJson.getString("text"))

            // Concurrency clamping (low load = 1, max = 3)
            assertEquals(1, bridge.setMaxConcurrentJobs(0))
            assertEquals(1, bridge.getMaxConcurrentJobs())
            assertEquals(3, bridge.setMaxConcurrentJobs(10))
            assertEquals(3, bridge.getMaxConcurrentJobs())
            assertEquals(2, bridge.setMaxConcurrentJobs(2))

            // Engine status JSON always well-formed
            val statusJson = JSONObject(bridge.checkEngineStatus())
            assertTrue(statusJson.has("platform"))

            // Mark engine failed so jobs terminate immediately without spawning real binaries
            DownloaderBridge.markFailed("Simulated test mode")

            // Low load: enqueue 2 jobs, verify response and clean cancel
            val r1 = JSONObject(bridge.startDownloadWithMeta("https://youtu.be/dQw4w9WgXcQ", "mp4", "best", "", "low-1", null))
            val r2 = JSONObject(bridge.startDownloadWithMeta("https://youtu.be/dQw4w9WgXcQ", "mp3", "high", "", "low-2", null))
            assertEquals("low-1", r1.getString("id"))
            assertEquals("queued", r1.getString("status"))
            assertEquals("low-2", r2.getString("id"))

            assertTrue(bridge.cancelDownload("low-1"))
            assertTrue(bridge.cancelAllDownloads())
            assertEquals(0, JSONArray(bridge.getActiveJobIds()).length())
        } finally {
            bridge.emergencyCleanup()
            bridge.detach()
        }
    }

    @Test
    fun downloaderBridge_highLoad150JobsBurstCancelAllAndEmergencyScratchPurge() {
        val webView = WebView(context)
        val bridge = DownloaderBridge(context, webView)

        // Pre-seed 50 stale scratch dirs to test emergencyCleanup under high disk clutter
        val createdScratchDirs = (1..50).map { idx ->
            File(context.cacheDir, "localflux_scratch_stress_$idx").apply {
                mkdirs()
                File(this, "partial.tmp").writeBytes(ByteArray(2048))
            }
        }

        try {
            DownloaderBridge.markFailed("Simulated high-load test mode")
            assertEquals(2, bridge.setMaxConcurrentJobs(2))

            val totalJobs = 150
            val startNs = System.nanoTime()
            for (i in 1..totalJobs) {
                val meta = JSONObject().apply {
                    put("provider", "youtube")
                    put("title", "Stress Media #$i")
                    put("author", "Creator $i")
                    put("thumbnail", "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg")
                }.toString()
                val res = JSONObject(
                    bridge.startDownloadWithMeta(
                        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                        if (i % 2 == 0) "mp3" else "mp4",
                        "best",
                        "",
                        "high-$i",
                        meta
                    )
                )
                assertEquals("queued", res.getString("status"))
                // Worker count must ALWAYS remain strictly bounded by maxConcurrentJobs (2)
                assertTrue(
                    "Worker count ${bridge.currentWorkerCount()} exceeded limit 2",
                    bridge.currentWorkerCount() <= 2
                )
            }
            val enqueueMs = (System.nanoTime() - startNs) / 1_000_000L
            assertTrue("150-job enqueue took too long: ${enqueueMs}ms", enqueueMs < 5_000L)

            // Emergency cleanup must drain all 150 jobs AND purge all 50 scratch directories
            assertTrue(bridge.emergencyCleanup())
            assertEquals(0, bridge.activeCount())
            assertEquals(0, bridge.pendingCount())
            assertEquals(0, JSONArray(bridge.getActiveJobIds()).length())
            assertFalse(DownloadService.isRunning)

            for (dir in createdScratchDirs) {
                assertFalse("Scratch directory was not purged: ${dir.name}", dir.exists())
            }
        } finally {
            bridge.emergencyCleanup()
            createdScratchDirs.forEach { it.deleteRecursively() }
            bridge.detach()
        }
    }
}
