package com.localflux.app

import android.app.Activity
import android.content.Context
import android.webkit.JavascriptInterface
import android.webkit.WebView
import kotlinx.coroutines.launch
import org.json.JSONObject

/** Asynchronous WebView facade. Queue ownership never follows Activity lifetime. */
class DownloaderBridge(context: Context, private val webView: WebView) {
    private val runtime = DownloadRuntime.get(context.applicationContext)
    init { runtime.attach(webView) }

    @JavascriptInterface
    fun request(requestId: String, operation: String, arguments: String) {
        if (!DownloadSecurity.isSafeJobId(requestId)) return
        if (operation == "read_clipboard") {
            webView.post {
                try {
                    val activity = webView.context as? Activity
                    val hasFocus = webView.hasWindowFocus() || activity?.hasWindowFocus() == true
                    check(hasFocus) { "Open the app before pasting" }
                    runtime.reply(requestId, ClipboardAccess.read(webView.context))
                } catch (failure: Exception) {
                    runtime.reply(requestId, null, failure.message ?: "Clipboard access is unavailable. Touch and hold the link field to paste.")
                }
            }
            return
        }
        runtime.scope.launch {
            try {
                val result = runtime.request(operation, JSONObject(arguments))
                runtime.reply(requestId, result)
            } catch (failure: Exception) {
                runtime.diagnostics.record("bridge_request_failed", failure = failure)
                runtime.reply(requestId, null, failure.message ?: "Unable to update saved download queue")
            }
        }
    }

    @JavascriptInterface fun checkEngineStatus(): String = runtime.engine.checkEngineStatus()
    @JavascriptInterface fun updateEngine(): String = if (runtime.isDownloading())
        JSONObject().put("success", false).put("error", "Wait for the download queue to finish before updating the engine").toString()
        else runtime.engine.updateEngine()
    fun detach() { runtime.detach(webView) }
}
