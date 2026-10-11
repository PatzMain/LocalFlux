package com.localflux.app

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class SafBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    @Volatile
    private var isCancelled = false

    @Volatile
    private var activeConnection: HttpURLConnection? = null

    @Volatile
    private var downloadThread: Thread? = null

    @JavascriptInterface
    fun canInstallPackages(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activity.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    @JavascriptInterface
    fun pickDirectory() {
        activity.runOnUiThread {
            (activity as? MainActivity)?.launchOpenDocumentTree()
        }
    }

    @JavascriptInterface
    fun getPersistedDirectoryUri(): String {
        val prefs = activity.getSharedPreferences("localflux_saf_prefs", android.content.Context.MODE_PRIVATE)
        val uriString = prefs.getString("persisted_tree_uri", null)
        val result = JSONObject()
        if (uriString != null) {
            val isValid = isPermissionValid(uriString)
            if (isValid) {
                val uri = Uri.parse(uriString)
                val displayPath = formatDisplayPath(uri)
                result.put("uri", uriString)
                result.put("displayPath", displayPath)
                result.put("isValid", true)
            } else {
                prefs.edit().remove("persisted_tree_uri").apply()
                result.put("uri", JSONObject.NULL)
                result.put("displayPath", JSONObject.NULL)
                result.put("isValid", false)
            }
        } else {
            result.put("uri", JSONObject.NULL)
            result.put("displayPath", JSONObject.NULL)
            result.put("isValid", false)
        }
        return result.toString()
    }

    @JavascriptInterface
    fun clearPersistedDirectoryUri(): Boolean {
        return try {
            val prefs = activity.getSharedPreferences("localflux_saf_prefs", android.content.Context.MODE_PRIVATE)
            prefs.edit().remove("persisted_tree_uri").apply()
            true
        } catch (e: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun isPermissionValid(uriString: String?): Boolean {
        if (uriString.isNullOrBlank()) return false
        return try {
            val trimmed = uriString.trim()
            val targetUri = Uri.parse(trimmed)
            val persisted = activity.contentResolver.persistedUriPermissions
            persisted.any {
                it.isWritePermission && (
                    it.uri == targetUri ||
                    it.uri.toString() == trimmed ||
                    it.uri.toString().trimEnd('/') == trimmed.trimEnd('/') ||
                    Uri.decode(it.uri.toString()) == Uri.decode(trimmed)
                )
            }
        } catch (e: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun verifyStorageLocation(pathOrUri: String?): String {
        val json = JSONObject()
        val target = pathOrUri?.trim()
        if (target.isNullOrEmpty()) {
            json.put("accessible", false)
            json.put("writable", false)
            json.put("is_saf", false)
            json.put("display_name", "No folder selected")
            json.put("error", "No storage path specified")
            return json.toString()
        }

        try {
            if (target.startsWith("content://")) {
                val uri = Uri.parse(target)
                val hasPersistedPermission = isPermissionValid(target)
                val docFile = try {
                    androidx.documentfile.provider.DocumentFile.fromTreeUri(activity, uri)
                } catch (_: Exception) {
                    null
                }
                val canWrite = docFile != null && docFile.exists() && docFile.canWrite()

                json.put("accessible", hasPersistedPermission || canWrite)
                json.put("writable", canWrite || hasPersistedPermission)
                json.put("is_saf", true)
                json.put("display_name", formatDisplayPath(uri))
                json.put("error", if (canWrite || hasPersistedPermission) null else "Storage permission revoked or unavailable")
                return json.toString()
            }

            // Standard filesystem directory
            val file = File(target)
            if (!file.exists()) {
                file.mkdirs()
            }
            val canWrite = file.exists() && file.canWrite()
            val folderName = file.name.ifEmpty { target }
            json.put("accessible", file.exists())
            json.put("writable", canWrite)
            json.put("is_saf", false)
            json.put("display_name", if (folderName.startsWith("/")) folderName else "/internal/$folderName")
            json.put("error", if (canWrite) null else "Directory is not writable")
            return json.toString()
        } catch (t: Throwable) {
            json.put("accessible", false)
            json.put("writable", false)
            json.put("is_saf", target.startsWith("content://"))
            json.put("error", t.message ?: "Verification failed")
            return json.toString()
        }
    }

    fun onDirectorySelected(treeUri: Uri) {
        val displayPath = formatDisplayPath(treeUri)
        val uriStr = treeUri.toString()
        activity.runOnUiThread {
            val pathJs = JSONObject.quote(displayPath)
            val uriJs = JSONObject.quote(uriStr)

            val script = "window.onDirectorySelected && window.onDirectorySelected($pathJs, $uriJs);"
            webView.evaluateJavascript(script, null)

            val eventScript = """
                (function() {
                    try {
                        var detailObj = { path: $pathJs, displayPath: $pathJs, uri: $uriJs, cancelled: false };
                        window.dispatchEvent(new CustomEvent('localflux-directory-selected', { detail: detailObj }));
                        window.dispatchEvent(new CustomEvent('safDirectorySelected', { detail: detailObj }));
                    } catch (e) {
                        console.error('Error dispatching directory selected event', e);
                    }
                })();
            """.trimIndent()
            webView.evaluateJavascript(eventScript, null)
        }
    }

    fun onDirectorySelectionCancelled(error: String? = null) {
        activity.runOnUiThread {
            val errorJs = if (error != null) JSONObject.quote(error) else "null"
            val script = "window.onDirectorySelectionCancelled && window.onDirectorySelectionCancelled($errorJs);"
            webView.evaluateJavascript(script, null)

            val eventScript = """
                (function() {
                    try {
                        var detailObj = { cancelled: true, error: $errorJs };
                        window.dispatchEvent(new CustomEvent('localflux-directory-selected', { detail: detailObj }));
                        window.dispatchEvent(new CustomEvent('safDirectorySelected', { detail: detailObj }));
                    } catch (e) {
                        console.error('Error dispatching directory cancelled event', e);
                    }
                })();
            """.trimIndent()
            webView.evaluateJavascript(eventScript, null)
        }
    }

    fun formatDisplayPath(uri: Uri): String {
        val path = uri.path ?: return uri.toString()
        val decoded = Uri.decode(path)
        return if (decoded.contains(":")) {
            val parts = decoded.split(":")
            val volume = parts[0].substringAfterLast("/")
            val relative = if (parts.size > 1) parts[1].trim('/') else ""
            val folderName = if (relative.isNotEmpty()) relative.substringAfterLast('/') else ""
            if (volume.equals("primary", ignoreCase = true)) {
                if (folderName.isEmpty()) "/internal" else "/internal/$folderName"
            } else {
                if (folderName.isEmpty()) "/sdcard" else "/sdcard/$folderName"
            }
        } else {
            val name = decoded.substringAfterLast('/').trim('/')
            if (name.isEmpty()) "/internal" else "/internal/$name"
        }
    }

    @JavascriptInterface
    fun exportToSaf(sourceFilePath: String, destinationUriOrPath: String, fileName: String, mimeType: String): String {
        require(UpdateSecurity.isSafeFileName(fileName)) { "Invalid output filename" }
        val src = File(sourceFilePath).canonicalFile
        require(DownloadSecurity.isScratchMediaFile(src, activity.cacheDir)) { "Invalid media export source" }

        if (destinationUriOrPath.startsWith("content://")) {
            val treeUri = Uri.parse(destinationUriOrPath)
            val docId = android.provider.DocumentsContract.getTreeDocumentId(treeUri)
            val parentDocUri = android.provider.DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)

            val newDocUri = android.provider.DocumentsContract.createDocument(
                activity.contentResolver,
                parentDocUri,
                mimeType,
                fileName
            ) ?: throw IOException("Failed to create document in SAF folder")

            activity.contentResolver.openOutputStream(newDocUri)?.use { out ->
                src.inputStream().use { input ->
                    input.copyTo(out)
                }
            } ?: throw IOException("Failed to open output stream for SAF document")

            return newDocUri.toString()
        } else {
            val dir = File(destinationUriOrPath)
            if (!dir.exists()) {
                dir.mkdirs()
            }

            var targetFile = File(dir, fileName)
            var counter = 1
            val dotIdx = fileName.lastIndexOf('.')
            val baseName = if (dotIdx > 0) fileName.substring(0, dotIdx) else fileName
            val ext = if (dotIdx > 0) fileName.substring(dotIdx) else ""

            while (targetFile.exists()) {
                targetFile = File(dir, "$baseName ($counter)$ext")
                counter++
            }

            src.copyTo(targetFile, overwrite = false)
            return targetFile.absolutePath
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
    fun cancelDownload() {
        isCancelled = true
        try {
            activeConnection?.disconnect()
        } catch (e: Throwable) {
            e.printStackTrace()
        }
        try {
            downloadThread?.interrupt()
        } catch (e: Throwable) {
            e.printStackTrace()
        }
        notifyJsUpdateProgress(0, 0, 0, false, "Download cancelled", null)
    }

    @JavascriptInterface
    fun cancelApkDownload(): Boolean {
        cancelDownload()
        return true
    }

    @JavascriptInterface
    fun installApk(filePath: String): Boolean {
        val file = File(filePath).canonicalFile
        val updatesDir = File(activity.cacheDir, "updates").canonicalFile
        if (file.parentFile != updatesDir || !file.isFile || !file.name.endsWith(".apk", true)) {
            notifyJsUpdateProgress(0, 0, 0, false, "APK file not found at: $filePath", null)
            return false
        }

        // Only install our own package signed by the installed app's certificate.
        try {
            @Suppress("DEPRECATION")
            val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
            @Suppress("DEPRECATION")
            val installed = activity.packageManager.getPackageInfo(activity.packageName, flags)
            val archive = activity.packageManager.getPackageArchiveInfo(file.absolutePath, flags)
                ?: throw IOException("Invalid APK archive")
            require(archive.packageName == activity.packageName) { "Update package does not match this app" }
            @Suppress("DEPRECATION")
            val currentSigners = if (Build.VERSION.SDK_INT >= 28) installed.signingInfo?.apkContentsSigners else installed.signatures
            @Suppress("DEPRECATION")
            val updateSigners = if (Build.VERSION.SDK_INT >= 28) archive.signingInfo?.apkContentsSigners else archive.signatures
            require(!currentSigners.isNullOrEmpty() && !updateSigners.isNullOrEmpty() &&
                currentSigners.toSet() == updateSigners.toSet()) { "Update signing certificate does not match this app" }
        } catch (e: Exception) {
            notifyJsUpdateProgress(0, 0, 0, false, e.message ?: "Update verification failed", null)
            return false
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !canInstallPackages()) {
            openInstallPermissionSettings()
            notifyJsUpdateProgress(0, 0, 0, false, "Unknown app sources permission required", null)
            return false
        }

        return try {
            val authority = "${activity.packageName}.fileprovider"
            val apkUri = FileProvider.getUriForFile(activity, authority, file)

            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }

            // Grant read permission to all candidate package installer activities
            val resInfoList = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                activity.packageManager.queryIntentActivities(
                    intent,
                    PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong())
                )
            } else {
                @Suppress("DEPRECATION")
                activity.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
            }

            for (resolveInfo in resInfoList) {
                val packageName = resolveInfo.activityInfo.packageName
                activity.grantUriPermission(packageName, apkUri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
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
        isCancelled = false
        val thread = Thread {
            executeDownload(downloadUrl, authHeader, fileName)
        }
        downloadThread = thread
        thread.start()
    }

    private fun executeDownload(downloadUrl: String, authHeader: String?, fileName: String) {
        var connection: HttpURLConnection? = null
        var destinationFile: File? = null
        try {
            var currentUrl = downloadUrl
            var currentAuth = authHeader
            var redirects = 0
            val maxRedirects = 5
            val maxApkBytes = 256L * 1024 * 1024

            while (redirects < maxRedirects) {
                if (isCancelled) return

                val urlObj = URL(currentUrl)
                require(UpdateSecurity.isTrustedUrl(urlObj)) { "Untrusted update download URL" }
                connection = urlObj.openConnection() as HttpURLConnection
                activeConnection = connection
                connection.instanceFollowRedirects = false

                // CRITICAL S3 STRIP RULE:
                // Amazon S3 presigned asset URLs reject requests with custom Authorization headers with HTTP 400.
                // If redirected to amazonaws.com or github-production-release-asset, strip Authorization header permanently.
                if (!UpdateSecurity.mayAuthenticate(urlObj)) {
                    currentAuth = null
                }

                if (!currentAuth.isNullOrBlank()) {
                    connection.setRequestProperty("Authorization", currentAuth)
                    connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
                }
                connection.setRequestProperty("User-Agent", "LocalFlux-Android-Updater")
                connection.setRequestProperty("Accept", "application/octet-stream")
                connection.connectTimeout = 15000
                connection.readTimeout = 30000

                val status = connection.responseCode
                if (status == HttpURLConnection.HTTP_MOVED_TEMP ||
                    status == HttpURLConnection.HTTP_MOVED_PERM ||
                    status == 303 || status == 307 || status == 308
                ) {
                    val location = connection.getHeaderField("Location")
                    connection.disconnect()
                    activeConnection = null
                    if (location.isNullOrBlank()) {
                        throw IOException("Redirect response missing Location header (HTTP $status)")
                    }
                    // Handle both relative and absolute redirect URLs
                    currentUrl = URL(URL(currentUrl), location.trim()).toString()
                    redirects++
                    if (redirects >= maxRedirects) throw IOException("Too many update redirects")
                    continue
                }

                if (status !in 200..299) {
                    throw IOException("HTTP request failed with status code $status")
                }

                break
            }

            if (isCancelled) return

            if (connection == null) {
                throw IOException("Unable to establish connection to $downloadUrl")
            }

            val totalBytes = connection.contentLengthLong
            if (totalBytes > maxApkBytes) throw IOException("Update exceeds maximum download size")
            val cleanName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val actualFileName = if (cleanName.endsWith(".apk", ignoreCase = true)) cleanName else "$cleanName.apk"

            val updatesDir = File(activity.cacheDir, "updates")
            if (!updatesDir.exists()) {
                updatesDir.mkdirs()
            }
            destinationFile = File(updatesDir, actualFileName)

            connection.inputStream.use { input ->
                FileOutputStream(destinationFile).use { output ->
                    val buffer = ByteArray(32 * 1024)
                    var bytesRead: Int
                    var totalRead: Long = 0
                    var lastReportTime: Long = 0

                    while (input.read(buffer).also { bytesRead = it } != -1) {
                        if (isCancelled) {
                            output.flush()
                            if (destinationFile.exists()) destinationFile.delete()
                            return
                        }

                        output.write(buffer, 0, bytesRead)
                        totalRead += bytesRead
                        if (totalRead > maxApkBytes) throw IOException("Update exceeds maximum download size")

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
                    if (totalBytes >= 0 && totalRead != totalBytes) throw IOException("Incomplete update download")
                }
            }

            if (isCancelled) {
                if (destinationFile.exists()) destinationFile.delete()
                return
            }

            // Successfully finished
            notifyJsUpdateProgress(totalBytes, totalBytes, 100, true, null, destinationFile.absolutePath)

        } catch (e: Throwable) {
            destinationFile?.let { if (it.exists()) it.delete() }
            if (isCancelled) {
                try {
                    destinationFile?.let { if (it.exists()) it.delete() }
                } catch (_: Throwable) {}
                return
            }
            e.printStackTrace()
            notifyJsUpdateProgress(0, 0, 0, false, e.message ?: "Unknown download error", null)
        } finally {
            try {
                connection?.disconnect()
            } catch (_: Throwable) {}
            activeConnection = null
            downloadThread = null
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
            val errorJs = if (error != null) JSONObject.quote(error) else "null"
            val pathJs = if (path != null) JSONObject.quote(path) else "null"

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
}
