package com.localflux.app

import android.app.Service
import android.content.Intent
import android.os.IBinder
import android.util.Log

class MediaCleanupSentinelService : Service() {
    companion object {
        private const val TAG = "MediaCleanupSentinel"
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        Log.w(TAG, "Recent apps task dismissed: triggering native media process cleanup")
        try {
            MainActivity.nativeEmergencyCleanup()
        } catch (e: Throwable) {
            Log.e(TAG, "Error executing native emergency cleanup", e)
        }
        stopSelf()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        try {
            MainActivity.nativeEmergencyCleanup()
        } catch (e: Throwable) {
            Log.e(TAG, "Error executing native emergency cleanup on destroy", e)
        }
        super.onDestroy()
    }
}
