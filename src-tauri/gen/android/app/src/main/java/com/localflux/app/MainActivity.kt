package com.localflux.app

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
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

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      window.attributes.layoutInDisplayCutoutMode =
        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
    }
    window.statusBarColor = android.graphics.Color.BLACK
    window.navigationBarColor = android.graphics.Color.BLACK

    WindowCompat.setDecorFitsSystemWindows(window, false)

    super.onCreate(savedInstanceState)
    configureSystemBars()

    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { v, insets ->
      val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      val bars = insets.getInsets(types)
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.Builder(insets)
        .setInsets(types, androidx.core.graphics.Insets.NONE)
        .build()
    }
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
        val takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        try {
          contentResolver.takePersistableUriPermission(treeUri, takeFlags)
        } catch (e: Exception) {
          android.util.Log.w("LocalFlux", "Failed to take persistable URI permission for $treeUri", e)
        }
        try {
          val prefs = getSharedPreferences("localflux_storage", android.content.Context.MODE_PRIVATE)
          prefs.edit().putString("last_saf_tree_uri", treeUri.toString()).apply()
        } catch (e: Exception) {
          android.util.Log.w("LocalFlux", "Failed to cache last SAF tree URI", e)
        }
        safBridge?.onDirectorySelected(treeUri)
      } else {
        safBridge?.onDirectorySelectionCancelled(null)
      }
    }
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      configureSystemBars()
    }
  }

  override fun onResume() {
    super.onResume()
    configureSystemBars()
  }

  private fun configureSystemBars() {
    WindowCompat.getInsetsController(window, window.decorView).let { controller ->
      controller.show(WindowInsetsCompat.Type.systemBars())
      controller.isAppearanceLightStatusBars = false
      controller.isAppearanceLightNavigationBars = false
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
