package com.localflux.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
class DownloadQueueDatabaseTest {
    private lateinit var context: Context
    private lateinit var queue: DownloadQueueDatabase
    private val name = "queue-test.db"
    @Before fun open() {
        context = RuntimeEnvironment.getApplication()
        context.deleteDatabase(name)
        queue = DownloadQueueDatabase(context, name)
    }
    @After fun close() { queue.close(); context.deleteDatabase(name) }
    private fun request(index: Int) = JSONObject().apply {
        put("id", "job-$index"); put("url", "https://open.spotify.com/track/track$index")
        put("provider", "spotify"); put("title", "Song $index"); put("author", "Artist")
        put("album", "Album"); put("format", "mp3"); put("quality", "best")
        put("output_dir", "/music"); put("keep_partial", false)
    }
    private fun batch(count: Int) = JSONArray().apply { repeat(count) { put(request(it)) } }

    @Test fun batchesOf51_100_500AreDurableAndIdempotent() {
        for (count in listOf(51, 100, 500)) {
            val requests = batch(count)
            assertEquals(count, queue.enqueue(requests).length())
            assertEquals(count, queue.enqueue(requests).length())
            queue.close()
            queue = DownloadQueueDatabase(context, name)
            assertEquals(count, queue.jobs(true).length())
            assertEquals("job-0", queue.next()!!.getString("id"))
            assertEquals("Album", queue.next()!!.getString("album"))
            assertFalse(queue.next()!!.getBoolean("keep_partial"))
        }
    }

    @Test fun malformedBatchDoesNotPartiallyCommit() {
        val requests = batch(100)
        requests.getJSONObject(80).put("url", "file:///private.mp3")
        assertTrue(runCatching { queue.enqueue(requests) }.isFailure)
        assertEquals(0, queue.jobs().length())
    }

    @Test fun databaseErrorRollsBackWholeAdmission() {
        queue.writableDatabase.execSQL("CREATE TRIGGER reject_job BEFORE INSERT ON jobs WHEN NEW.id='job-50' BEGIN SELECT RAISE(ABORT, 'simulated storage full'); END")
        assertTrue(runCatching { queue.enqueue(batch(100)) }.isFailure)
        assertEquals(0, queue.jobs().length())
    }

    @Test fun failedMigrationDoesNotSetCompletionMarkerOrLoseLegacyRecords() {
        val legacy = JSONArray().apply { repeat(51) { put(DownloadQueueDatabase.job(batch(51).getJSONObject(it))) } }
        queue.writableDatabase.execSQL("CREATE TRIGGER reject_migration BEFORE INSERT ON jobs WHEN NEW.id='job-25' BEGIN SELECT RAISE(ABORT, 'simulated full disk'); END")
        assertTrue(runCatching { queue.migrate(legacy) }.isFailure)
        assertEquals(0, queue.jobs().length())
        queue.writableDatabase.execSQL("DROP TRIGGER reject_migration")
        queue.migrate(legacy)
        assertEquals(51, queue.jobs().length())
    }

    @Test fun recoveryRetainsCompletedAndCancelledJobsAndRestoresOthersInOrder() {
        queue.enqueue(batch(100))
        queue.update(JSONObject().put("id", "job-0").put("status", "completed").put("output_path", "/music/song.mp3"))
        queue.update(JSONObject().put("id", "job-1").put("status", "cancelled"))
        queue.update(JSONObject().put("id", "job-2").put("status", "downloading").put("progress", 35))
        queue.close()
        queue = DownloadQueueDatabase(context, name)
        queue.recover()
        assertEquals(98, queue.jobs(true).length())
        assertEquals("job-2", queue.next()!!.getString("id"))
        assertEquals("queued", queue.get("job-2")!!.getString("status"))
        assertEquals("/music/song.mp3", queue.get("job-0")!!.getString("output_path"))
        assertEquals("cancelled", queue.get("job-1")!!.getString("status"))
    }

    @Test fun lateProgressCannotResurrectTerminalJobs() {
        queue.enqueue(batch(3))
        for ((index, status) in listOf("completed", "cancelled", "failed").withIndex()) {
            queue.update(JSONObject().put("id", "job-$index").put("status", status))
            assertNull(queue.update(JSONObject().put("id", "job-$index").put("status", "downloading")))
            assertEquals(status, queue.get("job-$index")!!.getString("status"))
        }
    }

    @Test fun oneFailureDoesNotBlockRemainingSongs() {
        queue.enqueue(batch(51))
        var processed = 0
        while (true) {
            val next = queue.next() ?: break
            queue.update(JSONObject().put("id", next.getString("id")).put("status", if (processed == 4) "failed" else "completed"))
            processed++
        }
        assertEquals(51, processed)
        assertEquals(0, queue.jobs(true).length())
    }

    @Test fun migrationIsCommittedOnceAndPreservesHistory() {
        val legacy = DownloadQueueDatabase.job(request(0)).put("status", "completed").put("output_path", "/music/song.mp3")
        val pending = DownloadQueueDatabase.job(request(1)).put("status", "downloading").apply { remove("output_dir") }
        queue.migrate(JSONArray().put(legacy).put(pending))
        queue.clearHistory("job-0")
        queue.migrate(JSONArray().put(legacy).put(pending))
        assertEquals(1, queue.jobs().length())
        assertEquals("queued", queue.get("job-1")!!.getString("status"))
        assertTrue(runCatching { queue.fillMissingDestinations("") }.isFailure)
        queue.fillMissingDestinations("/restored")
        assertEquals("/restored", queue.next()!!.getString("output_dir"))
    }

    @Test fun exportIdentitySurvivesDatabaseReopen() {
        queue.enqueue(batch(1))
        queue.recordExport("job-0", JSONObject().put("path", "content://test/output").put("sha256", "digest"))
        queue.close()
        queue = DownloadQueueDatabase(context, name)
        assertEquals("digest", queue.exports().single().second.getString("sha256"))
    }

    @Test fun clearingHistoryNeverDeletesPendingQueue() {
        queue.enqueue(batch(100))
        queue.update(JSONObject().put("id", "job-0").put("status", "failed"))
        queue.clearHistory(null)
        assertEquals(99, queue.jobs().length())
        assertEquals(99, queue.jobs(true).length())
    }
}
