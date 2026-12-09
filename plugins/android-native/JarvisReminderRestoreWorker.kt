package com.jarvis.assistant.jarvisnative

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters

class JarvisReminderRestoreWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

    override fun doWork(): Result {
        return try {
            JarvisAlarmScheduler.restoreAllAlarms(applicationContext)
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }
}
