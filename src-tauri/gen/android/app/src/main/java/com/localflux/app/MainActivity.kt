package com.localflux.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import kotlinx.coroutines.launch

class MainActivity : TauriActivity() {
  companion object {
    const val REQUEST_CODE_OPEN_DOCUMENT_TREE = 4201

    init {
      try {
        System.loadLibrary("localflux_lib")
      } catch (e: UnsatisfiedLinkError) {
        // Handled dynamically by Tauri runtime
      }
    }

    @JvmStatic
    external fun nativeEmergencyCleanup()
  }

  private var safBridge: SafBridge? = null
  private var downloaderBridge: DownloaderBridge? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    try {
      startService(Intent(this, MediaCleanupSentinelService::class.java))
    } catch (e: Throwable) {
      android.util.Log.w("LocalFlux", "Failed to start MediaCleanupSentinelService", e)
    }

    // Asynchronous non-blocking engine extraction & initialization on Dispatchers.IO
    DownloaderBridge.markInitializing()
    val appContext = applicationContext
    kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch {
      try {
        android.util.Log.i("LocalFlux", "Starting background engine initialization (yt-dlp & FFmpeg)...")
        com.yausername.youtubedl_android.YoutubeDL.getInstance().init(appContext)
        com.yausername.ffmpeg.FFmpeg.getInstance().init(appContext)
        DownloaderBridge.markReady()
        android.util.Log.i("LocalFlux", "Engine initialization completed successfully.")

        // Background yt-dlp update check only after successful init
        try {
          com.yausername.youtubedl_android.YoutubeDL.getInstance().updateYoutubeDL(
            appContext,
            com.yausername.youtubedl_android.YoutubeDL.UpdateChannel._STABLE
          )
        } catch (updateEx: Throwable) {
          android.util.Log.w("LocalFlux", "Background yt-dlp update check skipped or failed", updateEx)
        }
      } catch (t: Throwable) {
        val errMsg = t.message ?: t.toString()
        android.util.Log.e("LocalFlux", "Failed to initialize YoutubeDL / FFmpeg engine: $errMsg", t)
        DownloaderBridge.markFailed(errMsg)
      }
    }
  }

  override fun onWebViewCreate(webView: android.webkit.WebView) {
    super.onWebViewCreate(webView)
    try {
      val bridge = SafBridge(this, webView)
      safBridge = bridge
      webView.addJavascriptInterface(bridge, "SafBridge")
      webView.addJavascriptInterface(bridge, "AndroidSaf")

      val dlBridge = DownloaderBridge(this, webView)
      downloaderBridge = dlBridge
      webView.addJavascriptInterface(dlBridge, "DownloaderBridge")
    } catch (t: Throwable) {
      android.util.Log.e("LocalFlux", "Failed to register JavaScript interfaces", t)
    }
  }

  fun launchOpenDocumentTree() {
    runOnUiThread {
      try {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
          addFlags(
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
            Intent.FLAG_GRANT_READ_URI_PERMISSION or
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION
          )
        }
        @Suppress("DEPRECATION")
        startActivityForResult(intent, REQUEST_CODE_OPEN_DOCUMENT_TREE)
      } catch (e: Exception) {
        e.printStackTrace()
        safBridge?.onDirectorySelectionCancelled("Failed to launch folder picker: ${e.message}")
      }
    }
  }

  @Deprecated("Deprecated in Java")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode == REQUEST_CODE_OPEN_DOCUMENT_TREE) {
      if (resultCode == android.app.Activity.RESULT_OK && data?.data != null) {
        val treeUri: Uri = data.data!!
        val takeFlags: Int = (data.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION))
        try {
          contentResolver.takePersistableUriPermission(treeUri, takeFlags)
        } catch (e: Exception) {
          e.printStackTrace()
        }
        safBridge?.onDirectorySelected(treeUri)
      } else {
        safBridge?.onDirectorySelectionCancelled(null)
      }
    }
  }

  override fun onDestroy() {
    try {
      nativeEmergencyCleanup()
    } catch (e: Throwable) {
      e.printStackTrace()
    }
    super.onDestroy()
  }
}
