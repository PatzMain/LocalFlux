package com.localflux.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import androidx.core.app.NotificationCompat

/**
 * Android 10–16 (API 29–36) compliant Foreground Service for active media download batches.
 * Started once when the first job begins, updated directly via NotificationManager (throttled),
 * and stopped only when the entire queue drains.
 */
class DownloadService : Service() {

    companion object {
        const val CHANNEL_ID = "localflux_downloads_channel"
        const val NOTIFICATION_ID = 42001

        const val ACTION_START_DOWNLOAD = "com.localflux.app.action.START_DOWNLOAD"
        const val ACTION_UPDATE_PROGRESS = "com.localflux.app.action.UPDATE_PROGRESS"
        const val ACTION_STOP_DOWNLOAD = "com.localflux.app.action.STOP_DOWNLOAD"

        const val EXTRA_TITLE = "extra_title"
        const val EXTRA_PROGRESS = "extra_progress"
        const val EXTRA_STATUS = "extra_status"

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        private var lastNotifyMs: Long = 0L

        fun ensureChannel(context: Context): NotificationManager {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                    val channel = NotificationChannel(
                        CHANNEL_ID,
                        "Active Media Downloads",
                        NotificationManager.IMPORTANCE_LOW
                    ).apply {
                        description = "Shows live download progress for media files"
                        setShowBadge(false)
                    }
                    manager.createNotificationChannel(channel)
                }
            }
            return manager
        }

        fun buildNotification(
            context: Context,
            title: String,
            status: String,
            progress: Int
        ): Notification {
            val openAppIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            val pendingIntent = PendingIntent.getActivity(context, 0, openAppIntent, pendingFlags)

            val clamped = progress.coerceIn(0, 100)
            return NotificationCompat.Builder(context, CHANNEL_ID)
                .setContentTitle(title)
                .setContentText(status)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setProgress(100, clamped, clamped <= 0)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setContentIntent(pendingIntent)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build()
        }

        /**
         * Starts the foreground service if not already running; otherwise updates the notification
         * directly via NotificationManager (avoiding Android 12–16 ForegroundServiceStartNotAllowedException).
         */
        fun startOrUpdate(context: Context, title: String, status: String, progress: Int, forceNotify: Boolean = false) {
            val appCtx = context.applicationContext
            if (!isRunning) {
                try {
                    ensureChannel(appCtx)
                    val intent = Intent(appCtx, DownloadService::class.java).apply {
                        action = ACTION_START_DOWNLOAD
                        putExtra(EXTRA_TITLE, title)
                        putExtra(EXTRA_STATUS, status)
                        putExtra(EXTRA_PROGRESS, progress)
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        appCtx.startForegroundService(intent)
                    } else {
                        appCtx.startService(intent)
                    }
                    lastNotifyMs = SystemClock.elapsedRealtime()
                    return
                } catch (t: Throwable) {
                    // Graceful fallback on Android 12+ background start restrictions: update notification directly
                    android.util.Log.w("LocalFlux", "startForegroundService deferred: ${t.message}")
                }
            }

            val now = SystemClock.elapsedRealtime()
            if (!forceNotify && now - lastNotifyMs < 450L) return
            lastNotifyMs = now
            try {
                val manager = ensureChannel(appCtx)
                manager.notify(NOTIFICATION_ID, buildNotification(appCtx, title, status, progress))
            } catch (_: Throwable) {}
        }

        /**
         * Stops the foreground service cleanly when all queued & active jobs have finished.
         */
        fun stopIfRunning(context: Context) {
            val appCtx = context.applicationContext
            try {
                if (isRunning) {
                    appCtx.stopService(Intent(appCtx, DownloadService::class.java))
                }
                val manager = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                manager?.cancel(NOTIFICATION_ID)
            } catch (_: Throwable) {}
            isRunning = false
        }
    }

    private lateinit var notificationManager: NotificationManager

    override fun onCreate() {
        super.onCreate()
        notificationManager = ensureChannel(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        val title = intent?.getStringExtra(EXTRA_TITLE) ?: "LocalFlux Download"
        val progress = intent?.getIntExtra(EXTRA_PROGRESS, 0) ?: 0
        val status = intent?.getStringExtra(EXTRA_STATUS) ?: "Downloading media..."

        if (action == ACTION_STOP_DOWNLOAD) {
            stopCleanly()
            return START_NOT_STICKY
        }

        try {
            val notification = buildNotification(this, title, status, progress)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            isRunning = true
        } catch (t: Throwable) {
            android.util.Log.w("LocalFlux", "Failed to promote DownloadService to foreground", t)
            isRunning = false
            stopSelf()
        }

        return START_NOT_STICKY
    }

    /**
     * Android 15 / 16 (API 35+) dataSync foreground service timeout handler.
     * Prevents RemoteServiceException crash if a massive batch exceeds the OS dataSync budget.
     */
    override fun onTimeout(startId: Int, fgsType: Int) {
        android.util.Log.w("LocalFlux", "DownloadService foreground timeout reached (fgsType=$fgsType); stopping cleanly")
        stopCleanly()
    }

    override fun onDestroy() {
        isRunning = false
        super.onDestroy()
    }

    private fun stopCleanly() {
        isRunning = false
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Throwable) {}
        try {
            notificationManager.cancel(NOTIFICATION_ID)
        } catch (_: Throwable) {}
        stopSelf()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
