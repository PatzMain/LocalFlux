package com.localflux.app

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import java.io.File

/** Local, bounded, deliberately excludes URLs, titles and exception messages. */
internal class DownloadDiagnostics(private val context: Context) {
    private val file get() = File(context.filesDir, "download-diagnostics.log")
    @Synchronized fun record(event: String, jobId: String? = null, failure: Throwable? = null) {
        runCatching {
            if (file.length() > 128 * 1024) file.writeText(file.readText().takeLast(64 * 1024))
            val runtime = Runtime.getRuntime()
            val used = runtime.totalMemory() - runtime.freeMemory()
            file.appendText("${System.currentTimeMillis()} event=$event id=${jobId.orEmpty()} heap=$used error=${failure?.javaClass?.simpleName.orEmpty()}\n")
        }
    }
    fun recordPreviousExit() {
        if (Build.VERSION.SDK_INT >= 30) runCatching {
            val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            manager.getHistoricalProcessExitReasons(context.packageName, 0, 1).firstOrNull()?.let {
                record("previous_exit_reason_${it.reason}_pss_${it.pss}")
            }
        }
    }
    @Synchronized fun read(): String = if (file.exists()) file.readText().takeLast(128 * 1024) else ""
}
