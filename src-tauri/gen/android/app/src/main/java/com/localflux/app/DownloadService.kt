package com.localflux.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

class DownloadService : Service() {
    companion object {
        const val CHANNEL_ID = "localflux_downloads_channel"
        const val NOTIFICATION_ID = 42001
        const val ACTION_START_DOWNLOAD = "com.localflux.app.action.START_DOWNLOAD"
    }
    private lateinit var notifications: NotificationManager
    private lateinit var runtime: DownloadRuntime
    private var lastNotification = 0L

    override fun onCreate() {
        super.onCreate()
        notifications = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) notifications.createNotificationChannel(NotificationChannel(
            CHANNEL_ID, "Active Media Downloads", NotificationManager.IMPORTANCE_LOW
        ).apply { description = "Progress for the saved download queue"; setShowBadge(false) })
        runtime = DownloadRuntime.get(applicationContext)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Promote immediately, before opening SQLite or initializing engines.
        try {
            val notification = notification("LocalFlux", "Starting saved download queue…", 0)
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            else startForeground(NOTIFICATION_ID, notification)
            runtime.launchWorker(this)
        } catch (failure: Exception) {
            runtime.diagnostics.record("foreground_start_error", failure = failure)
            runtime.stop(this, "foreground_start_error")
            finishQueue()
        }
        return START_NOT_STICKY
    }

    fun showProgress(title: String, status: String, progress: Int) {
        val now = android.os.SystemClock.elapsedRealtime()
        if (now - lastNotification < 500) return
        lastNotification = now
        notifications.notify(NOTIFICATION_ID, notification(title, status, progress))
    }

    fun finishQueue() {
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        runtime.stop(this, "foreground_timeout")
        finishQueue()
    }

    override fun onDestroy() {
        runtime.stop(this, "service_destroyed")
        super.onDestroy()
    }

    private fun notification(title: String, status: String, progress: Int): android.app.Notification {
        val open = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title).setContentText(status)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setProgress(100, progress, progress <= 0)
            .setOngoing(true).setOnlyAlertOnce(true)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            .setPriority(NotificationCompat.PRIORITY_LOW).build()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
