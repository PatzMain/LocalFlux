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
    } catch (e: Exception) {
      e.printStackTrace()
    }

    try {
      com.yausername.youtubedl_android.YoutubeDL.getInstance().init(this)
      com.yausername.youtubedl_android.FFmpeg.getInstance().init(this)

      // Background engine update check
      kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch {
        try {
          com.yausername.youtubedl_android.YoutubeDL.getInstance().updateYoutubeDL(this@MainActivity, com.yausername.youtubedl_android.YoutubeDL.UpdateChannel._STABLE)
        } catch (_: Exception) {}
      }
    } catch (e: Exception) {
      android.util.Log.e("LocalFlux", "Failed to initialize YoutubeDL / FFmpeg engine", e)
    }
  }

  override fun onWebViewCreate(webView: android.webkit.WebView) {
    super.onWebViewCreate(webView)
    try {
      val bridge = SafBridge(this, webView)
      safBridge = bridge
      webView.addJavascriptInterface(bridge, "SafBridge")

      val dlBridge = DownloaderBridge(this, webView)
      downloaderBridge = dlBridge
      webView.addJavascriptInterface(dlBridge, "DownloaderBridge")
    } catch (e: Exception) {
      e.printStackTrace()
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
