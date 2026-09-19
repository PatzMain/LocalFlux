package com.localflux.app

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class SafBridge(
    private val activity: Activity,
    private val webView: WebView
) {

    @JavascriptInterface
    fun canInstallPackages(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activity.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    @JavascriptInterface
    fun openInstallPermissionSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                    data = Uri.parse("package:${activity.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(intent)
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }

    @JavascriptInterface
    fun installApk(filePath: String): Boolean {
        val file = File(filePath)
        if (!file.exists()) {
            notifyJsUpdateProgress(0, 0, 0, false, "APK file not found at: $filePath", null)
            return false
        }

        return try {
            val authority = "${activity.packageName}.fileprovider"
            val apkUri = FileProvider.getUriForFile(activity, authority, file)

            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
            true
        } catch (e: Exception) {
            e.printStackTrace()
            notifyJsUpdateProgress(0, 0, 0, false, "Failed to launch installer: ${e.message}", null)
            false
        }
    }

    @JavascriptInterface
    fun downloadApk(downloadUrl: String, authHeader: String?, fileName: String) {
        Thread {
            executeDownload(downloadUrl, authHeader, fileName)
        }.start()
    }

    private fun executeDownload(downloadUrl: String, authHeader: String?, fileName: String) {
        var connection: HttpURLConnection? = null
        try {
            var currentUrl = downloadUrl
            var currentAuth = authHeader
            var redirects = 0
            val maxRedirects = 5

            while (redirects < maxRedirects) {
                val urlObj = URL(currentUrl)
                connection = urlObj.openConnection() as HttpURLConnection
                connection.instanceFollowRedirects = false

                // CRITICAL S3 STRIP RULE:
                // Amazon S3 presigned asset URLs reject requests with custom Authorization headers with HTTP 400.
                // If redirected to amazonaws.com or github-production-release-asset, strip Authorization header.
                val isS3 = currentUrl.contains("amazonaws.com", ignoreCase = true) ||
                        currentUrl.contains("github-production-release-asset", ignoreCase = true)

                if (!currentAuth.isNullOrBlank() && !isS3) {
                    connection.setRequestProperty("Authorization", currentAuth)
                }
                connection.setRequestProperty("User-Agent", "LocalFlux-Android-Updater")
                connection.setRequestProperty("Accept", "application/octet-stream")
                connection.connectTimeout = 15000
                connection.readTimeout = 30000

                val status = connection.responseCode
                if (status == HttpURLConnection.HTTP_MOVED_TEMP ||
                    status == HttpURLConnection.HTTP_MOVED_PERM ||
                    status == 307 || status == 308
                ) {
                    val location = connection.getHeaderField("Location")
                    connection.disconnect()
                    if (location.isNullOrBlank()) {
                        throw IOException("Redirect response missing Location header (HTTP $status)")
                    }
                    currentUrl = location
                    redirects++
                    continue
                }

                if (status !in 200..299) {
                    throw IOException("HTTP request failed with status code $status")
                }

                break
            }

            if (connection == null) {
                throw IOException("Unable to establish connection to $downloadUrl")
            }

            val totalBytes = connection.contentLengthLong
            val cleanName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val actualFileName = if (cleanName.endsWith(".apk", ignoreCase = true)) cleanName else "$cleanName.apk"

            val updatesDir = File(activity.cacheDir, "updates")
            if (!updatesDir.exists()) {
                updatesDir.mkdirs()
            }
            val destinationFile = File(updatesDir, actualFileName)

            connection.inputStream.use { input ->
                FileOutputStream(destinationFile).use { output ->
                    val buffer = ByteArray(32 * 1024)
                    var bytesRead: Int
                    var totalRead: Long = 0
                    var lastReportTime: Long = 0

                    while (input.read(buffer).also { bytesRead = it } != -1) {
                        output.write(buffer, 0, bytesRead)
                        totalRead += bytesRead

                        val now = System.currentTimeMillis()
                        if (now - lastReportTime > 250 || totalRead == totalBytes) {
                            lastReportTime = now
                            val percent = if (totalBytes > 0) {
                                ((totalRead.toDouble() / totalBytes) * 100).toInt().coerceIn(0, 100)
                            } else {
                                0
                            }
                            notifyJsUpdateProgress(totalRead, totalBytes, percent, false, null, null)
                        }
                    }
                }
            }

            // Successfully finished
            notifyJsUpdateProgress(totalBytes, totalBytes, 100, true, null, destinationFile.absolutePath)

        } catch (e: Throwable) {
            e.printStackTrace()
            notifyJsUpdateProgress(0, 0, 0, false, e.message ?: "Unknown download error", null)
        } finally {
            connection?.disconnect()
        }
    }

    private fun notifyJsUpdateProgress(
        bytes: Long,
        totalBytes: Long,
        percent: Int,
        finished: Boolean,
        error: String?,
        path: String?
    ) {
        activity.runOnUiThread {
            val errorJs = if (error != null) "\"${escapeJs(error)}\"" else "null"
            val pathJs = if (path != null) "\"${escapeJs(path)}\"" else "null"

            // Direct callback function on window
            val script = "window.onApkDownloadProgress && window.onApkDownloadProgress($bytes, $totalBytes, $percent, $finished, $errorJs, $pathJs);"
            webView.evaluateJavascript(script, null)

            // CustomEvent dispatch
            val eventScript = """
                (function() {
                    try {
                        window.dispatchEvent(new CustomEvent('localflux-apk-download-progress', {
                            detail: {
                                bytes: $bytes,
                                totalBytes: $totalBytes,
                                percent: $percent,
                                finished: $finished,
                                error: $errorJs,
                                path: $pathJs
                            }
                        }));
                    } catch (e) {
                        console.error('Error dispatching update progress event', e);
                    }
                })();
            """.trimIndent()
            webView.evaluateJavascript(eventScript, null)
        }
    }

    private fun escapeJs(str: String): String {
        return str.replace("\\", "\\\\")
            .replace("\"", "\\\"")
            .replace("\n", "\\n")
            .replace("\r", "\\r")
    }
}
