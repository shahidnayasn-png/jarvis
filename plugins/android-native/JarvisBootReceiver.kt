package com.jarvis.assistant.jarvisnative

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager

class JarvisBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (
            action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED ||
            action == Intent.ACTION_TIMEZONE_CHANGED
        ) {
            // Immediate exact alarm restoration + guaranteed WorkManager verification
            JarvisAlarmScheduler.restoreAllAlarms(context)
            val work = OneTimeWorkRequestBuilder<JarvisReminderRestoreWorker>().build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                "jarvis_restore_reminders",
                ExistingWorkPolicy.REPLACE,
                work
            )
        }
    }
}
