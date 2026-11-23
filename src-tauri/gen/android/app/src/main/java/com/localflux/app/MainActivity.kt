package com.localflux.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  companion object {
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
  private var notificationPermissionRequested = false

  private val notificationPermissionLauncher = registerForActivityResult(
    ActivityResultContracts.RequestPermission()
  ) { _ ->
    // Downloads continue cleanly regardless of notification grant status
  }

  private val openDocumentTreeLauncher = registerForActivityResult(
    ActivityResultContracts.OpenDocumentTree()
  ) { uri: Uri? ->
    if (uri != null) {
      val takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
      try {
        contentResolver.takePersistableUriPermission(uri, takeFlags)
      } catch (e: Exception) {
        android.util.Log.w("LocalFlux", "Failed to take persistable URI permission for $uri", e)
      }
      try {
        val prefs = getSharedPreferences("localflux_saf_prefs", android.content.Context.MODE_PRIVATE)
        prefs.edit().putString("persisted_tree_uri", uri.toString()).apply()
      } catch (e: Exception) {
        android.util.Log.w("LocalFlux", "Failed to persist SAF tree URI", e)
      }
      safBridge?.onDirectorySelected(uri)
    } else {
      safBridge?.onDirectorySelectionCancelled(null)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // Full Android 10 (API 29) through Android 16 (API 36) edge-to-edge compliance
    try {
      enableEdgeToEdge(
        statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
      )
    } catch (t: Throwable) {
      android.util.Log.w("LocalFlux", "enableEdgeToEdge fallback: ${t.message}")
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      window.attributes.layoutInDisplayCutoutMode =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        } else {
          WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
    }

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      @Suppress("DEPRECATION")
      window.statusBarColor = Color.parseColor("#030712")
      @Suppress("DEPRECATION")
      window.navigationBarColor = Color.parseColor("#030712")
    }

    WindowCompat.setDecorFitsSystemWindows(window, false)

    super.onCreate(savedInstanceState)
    window.decorView.setBackgroundColor(Color.parseColor("#030712"))
    configureSystemBars()

    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { v, insets ->
      val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
      val bars = insets.getInsets(types)
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.Builder(insets)
        .setInsets(types, androidx.core.graphics.Insets.NONE)
        .build()
    }

    // Request POST_NOTIFICATIONS runtime permission on Android 13+ (API 33+) after initial layout frame
    // so the permission dialog never races with WebView / Tauri startup.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !notificationPermissionRequested) {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        notificationPermissionRequested = true
        window.decorView.post {
          if (!isFinishing && !isDestroyed) {
            try {
              notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            } catch (_: Throwable) {}
          }
        }
      }
    }

    try {
      startService(Intent(this, MediaCleanupSentinelService::class.java))
    } catch (e: Throwable) {
      android.util.Log.w("LocalFlux", "MediaCleanupSentinelService deferred: ${e.message}")
    }

    // Independent non-blocking FFmpeg & YoutubeDL initialization + stale scratch cache sweep
    DownloaderBridge.initEnginesAsync(applicationContext)
  }

  override fun onWebViewCreate(webView: android.webkit.WebView) {
    super.onWebViewCreate(webView)
    try {
      val bridge = SafBridge(this, webView)
      safBridge = bridge
      webView.addJavascriptInterface(bridge, "SafBridge")
      webView.addJavascriptInterface(bridge, "AndroidSaf")

      val dlBridge = DownloaderBridge(applicationContext, webView)
      downloaderBridge = dlBridge
      webView.addJavascriptInterface(dlBridge, "DownloaderBridge")
    } catch (t: Throwable) {
      android.util.Log.e("LocalFlux", "Failed to register JavaScript interfaces", t)
    }
  }

  fun launchOpenDocumentTree() {
    runOnUiThread {
      try {
        openDocumentTreeLauncher.launch(null)
      } catch (e: Exception) {
        android.util.Log.e("LocalFlux", "Failed to launch SAF OpenDocumentTree", e)
        safBridge?.onDirectorySelectionCancelled(e.message ?: "Unable to open folder picker")
      }
    }
  }

  private fun configureSystemBars() {
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.isAppearanceLightStatusBars = false
    controller.isAppearanceLightNavigationBars = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = false
      window.isStatusBarContrastEnforced = false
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

  override fun onDestroy() {
    downloaderBridge?.detach()
    downloaderBridge = null
    safBridge?.detach()
    safBridge = null
    try {
      nativeEmergencyCleanup()
    } catch (e: Throwable) {
      e.printStackTrace()
    }
    super.onDestroy()
  }
}
