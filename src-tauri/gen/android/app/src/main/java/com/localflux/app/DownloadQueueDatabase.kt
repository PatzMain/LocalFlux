package com.localflux.app

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject

/** Durable source of truth. No downloader may run until admission commits. */
internal class DownloadQueueDatabase(context: Context, name: String = "download-queue.db") :
    SQLiteOpenHelper(context.applicationContext, name, null, 1) {
    companion object {
        private const val ACTIVE = "status IN ('queued','resolving','downloading','converting')"
        fun now(): String = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US)
            .apply { timeZone = java.util.TimeZone.getTimeZone("UTC") }.format(java.util.Date())

        fun validate(request: JSONObject) {
            require(DownloadSecurity.isSafeJobId(request.getString("id"))) { "Invalid download job ID" }
            DownloadSecurity.mediaHost(request.getString("url"))
            require(request.getString("format") in setOf("mp3", "mp4")) { "Unsupported output format" }
            require(request.getString("quality") in setOf("best", "high", "medium", "low")) { "Unsupported output quality" }
        }

        fun job(request: JSONObject): JSONObject = JSONObject().apply {
            put("id", request.getString("id"))
            put("source_url", request.getString("url"))
            put("provider", request.optString("provider", "unknown"))
            put("title", request.optString("title", "LocalFlux Media"))
            for (key in listOf("author", "album", "thumbnail", "output_dir", "keep_partial")) {
                if (request.has(key)) put(key, request.get(key))
            }
            put("requested_format", request.getString("format"))
            put("quality", request.getString("quality"))
            put("status", "queued")
            put("_revision", 0)
            put("progress", 0)
            put("downloaded_bytes", 0)
            put("total_bytes", 0)
            put("speed", "0 B/s")
            put("eta", "--:--")
            put("created_at", now())
        }
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.execSQL("PRAGMA synchronous=FULL")
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE jobs (sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, status TEXT NOT NULL, request TEXT NOT NULL, payload TEXT NOT NULL, export TEXT)")
        db.execSQL("CREATE INDEX jobs_status_sequence ON jobs(status, sequence)")
        db.execSQL("CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    @Synchronized fun enqueue(requests: JSONArray): JSONArray {
        // Validate the entire batch before changing anything.
        val entries = (0 until requests.length()).map { requests.getJSONObject(it).also(::validate) }
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (request in entries) {
                val id = request.getString("id")
                val existing = get(id)
                if (existing == null) {
                    val payload = job(request)
                    db.insertOrThrow("jobs", null, ContentValues().apply {
                        put("id", id); put("status", "queued")
                        put("request", request.toString()); put("payload", payload.toString())
                    })
                } else {
                    require(existing.getString("source_url") == request.getString("url")) { "Job ID already belongs to another song" }
                    require(existing.getString("requested_format") == request.getString("format") &&
                        existing.getString("quality") == request.getString("quality")) { "Job ID already has different download options" }
                }
            }
            val saved = JSONArray().apply { entries.forEach { put(get(it.getString("id"))) } }
            db.setTransactionSuccessful()
            return saved
        } finally { db.endTransaction() }
    }

    @Synchronized fun get(id: String): JSONObject? = readableDatabase.rawQuery(
        "SELECT payload FROM jobs WHERE id=?", arrayOf(id)
    ).use { if (it.moveToFirst()) JSONObject(it.getString(0)) else null }

    @Synchronized fun jobs(activeOnly: Boolean = false): JSONArray = JSONArray().apply {
        readableDatabase.rawQuery("SELECT payload FROM jobs ${if (activeOnly) "WHERE $ACTIVE" else ""} ORDER BY sequence ${if (activeOnly) "ASC" else "DESC"}", null).use {
            while (it.moveToNext()) put(JSONObject(it.getString(0)))
        }
    }

    @Synchronized fun activeCount(): Int = readableDatabase.rawQuery(
        "SELECT COUNT(*) FROM jobs WHERE $ACTIVE", null
    ).use { it.moveToFirst(); it.getInt(0) }

    @Synchronized fun next(): JSONObject? = readableDatabase.rawQuery(
        "SELECT request FROM jobs WHERE status='queued' ORDER BY sequence LIMIT 1", null
    ).use { if (it.moveToFirst()) JSONObject(it.getString(0)) else null }

    @Synchronized fun update(update: JSONObject): JSONObject? {
        val id = update.getString("id")
        val payload = get(id) ?: return null
        // Delayed progress or completion cannot resurrect cancelled/completed jobs.
        if (payload.getString("status") in setOf("cancelled", "completed", "failed") &&
            update.optString("status") != payload.getString("status")) return null
        update.keys().forEach { payload.put(it, update.get(it)) }
        payload.put("_revision", payload.optLong("_revision", 0) + 1)
        if (payload.getString("status") in setOf("completed", "failed", "cancelled")) {
            payload.put("completed_at", payload.optString("completed_at").ifBlank { now() })
        }
        writableDatabase.update("jobs", ContentValues().apply {
            put("status", payload.getString("status")); put("payload", payload.toString())
        }, "id=?", arrayOf(id))
        return payload
    }

    @Synchronized fun recover() {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val jobs = jobs(true)
            for (i in 0 until jobs.length()) {
                val payload = jobs.getJSONObject(i)
                payload.put("status", "queued").put("progress", 0).put("speed", "0 B/s").put("eta", "--:--")
                update(payload)
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    @Synchronized fun recordExport(id: String, export: JSONObject?) {
        writableDatabase.update("jobs", ContentValues().apply {
            if (export == null) putNull("export") else put("export", export.toString())
        }, "id=?", arrayOf(id))
    }

    @Synchronized fun exports(): List<Pair<String, JSONObject>> = buildList {
        readableDatabase.rawQuery("SELECT id, export FROM jobs WHERE export IS NOT NULL AND $ACTIVE", null).use {
            while (it.moveToNext()) add(it.getString(0) to JSONObject(it.getString(1)))
        }
    }

    @Synchronized fun clearHistory(id: String?) {
        writableDatabase.delete("jobs", "NOT ($ACTIVE)${if (id != null) " AND id=?" else ""}", id?.let { arrayOf(it) })
    }

    @Synchronized fun migrate(legacy: JSONArray) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val done = db.rawQuery("SELECT value FROM metadata WHERE key='legacy_migrated'", null).use { it.moveToFirst() }
            if (!done) {
                for (i in 0 until legacy.length()) {
                    val old = legacy.optJSONObject(i) ?: continue
                    val id = old.optString("id")
                    if (!DownloadSecurity.isSafeJobId(id) || get(id) != null) continue
                    val request = runCatching { JSONObject().apply {
                        put("id", id); put("url", old.getString("source_url"))
                        put("format", old.getString("requested_format")); put("quality", old.getString("quality"))
                        for (key in listOf("provider", "title", "author", "album", "thumbnail", "output_dir", "keep_partial")) {
                            if (old.has(key)) put(key, old.get(key))
                        }
                    } }.getOrNull() ?: continue
                    // Skip malformed individual legacy records without discarding valid history.
                    if (runCatching { validate(request) }.isFailure) continue
                    if (old.optString("status") !in setOf("completed", "cancelled", "failed")) {
                        old.put("status", "queued").put("progress", 0)
                    }
                    db.insertOrThrow("jobs", null, ContentValues().apply {
                        put("id", id); put("status", old.getString("status"))
                        put("request", request.toString()); put("payload", old.toString())
                    })
                }
                db.execSQL("INSERT INTO metadata(key,value) VALUES ('legacy_migrated','1')")
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    @Synchronized fun fillMissingDestinations(destination: String) {
        val jobs = jobs(true)
        for (i in 0 until jobs.length()) {
            val id = jobs.getJSONObject(i).getString("id")
            val request = readableDatabase.rawQuery("SELECT request FROM jobs WHERE id=?", arrayOf(id)).use {
                it.moveToFirst(); JSONObject(it.getString(0))
            }
            if (request.optString("output_dir").isBlank()) {
                require(destination.isNotBlank()) { "Select a destination folder before resuming restored songs" }
                request.put("output_dir", destination)
                writableDatabase.update("jobs", ContentValues().apply { put("request", request.toString()) }, "id=?", arrayOf(id))
                update(JSONObject().put("id", id).put("output_dir", destination))
            }
        }
    }

    @Synchronized fun repairDestinations(destination: String, validate: (String) -> Unit) {
        val requests = buildList<JSONObject> {
            readableDatabase.rawQuery("SELECT request FROM jobs WHERE $ACTIVE", null).use {
                while (it.moveToNext()) add(JSONObject(it.getString(0)))
            }
        }
        val invalid = requests.filter { it.optString("output_dir").isBlank() || runCatching { validate(it.optString("output_dir")) }.isFailure }
        if (invalid.isEmpty()) return
        require(destination.isNotBlank()) { "Select a destination folder before resuming restored songs" }
        validate(destination)
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (request in invalid) {
                request.put("output_dir", destination)
                val id = request.getString("id")
                db.update("jobs", ContentValues().apply { put("request", request.toString()) }, "id=?", arrayOf(id))
                update(JSONObject().put("id", id).put("output_dir", destination))
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }
}
