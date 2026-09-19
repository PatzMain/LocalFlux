package com.localflux.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.enableEdgeToEdge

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

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    try {
      startService(Intent(this, MediaCleanupSentinelService::class.java))
    } catch (e: Exception) {
      e.printStackTrace()
    }
  }

  override fun onWebViewCreate(webView: android.webkit.WebView) {
    super.onWebViewCreate(webView)
    try {
      webView.addJavascriptInterface(SafBridge(this, webView), "SafBridge")
    } catch (e: Exception) {
      e.printStackTrace()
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
