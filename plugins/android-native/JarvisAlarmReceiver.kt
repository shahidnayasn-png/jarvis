package com.jarvis.assistant.jarvisnative

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject

class JarvisAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val reminderId = intent.getStringExtra(JarvisAlarmScheduler.EXTRA_REMINDER_ID) ?: return
        val requestCode = intent.getIntExtra(JarvisAlarmScheduler.EXTRA_REQUEST_CODE, reminderId.hashCode())
        val title = intent.getStringExtra(JarvisAlarmScheduler.EXTRA_TITLE) ?: "JARVIS Reminder"
        val notes = intent.getStringExtra(JarvisAlarmScheduler.EXTRA_NOTES) ?: ""
        val recurrence = intent.getStringExtra(JarvisAlarmScheduler.EXTRA_RECURRENCE) ?: "none"
        val intervalDays = intent.getIntExtra(JarvisAlarmScheduler.EXTRA_INTERVAL_DAYS, 1)
        val priority = intent.getStringExtra(JarvisAlarmScheduler.EXTRA_PRIORITY) ?: "medium"

        when (intent.action) {
            JarvisAlarmScheduler.ACTION_FIRE_ALARM -> {
                JarvisAlarmScheduler.showReminderNotification(
                    context,
                    reminderId,
                    title,
                    notes,
                    requestCode,
                    recurrence,
                    intervalDays,
                    priority
                )
            }
            JarvisAlarmScheduler.ACTION_COMPLETE -> {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                nm.cancel(requestCode)

                if (recurrence != "none") {
                    val prefs = context.getSharedPreferences(JarvisAlarmScheduler.PREFS_NAME, Context.MODE_PRIVATE)
                    val map = JSONObject(prefs.getString(JarvisAlarmScheduler.KEY_REMINDERS, "{}") ?: "{}")
                    val meta = map.optJSONObject(reminderId)
                    val currentMillis = meta?.optString("dueAt")?.let {
                        JarvisAlarmScheduler.parseIsoToMillis(it)
                    } ?: System.currentTimeMillis()
                    val nextMillis = JarvisAlarmScheduler.computeNextOccurrenceMillis(
                        currentMillis,
                        recurrence,
                        intervalDays
                    )
                    if (meta != null && nextMillis != null) {
                        val nextIso = JarvisAlarmScheduler.formatMillisToIso(nextMillis)
                        meta.put("dueAt", nextIso)
                        JarvisAlarmScheduler.scheduleAlarm(context, meta)
                        JarvisAlarmScheduler.recordPendingAction(context, reminderId, "reschedule", nextIso)
                        return
                    }
                }

                JarvisAlarmScheduler.cancelAlarm(context, reminderId, requestCode)
                JarvisAlarmScheduler.recordPendingAction(context, reminderId, "complete", null)
            }
            JarvisAlarmScheduler.ACTION_SNOOZE -> {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                nm.cancel(requestCode)

                val snoozeAt = System.currentTimeMillis() + 10 * 60 * 1000L
                val snoozeIso = JarvisAlarmScheduler.formatMillisToIso(snoozeAt)
                val snoozeJson = JSONObject().apply {
                    put("id", reminderId)
                    put("title", title)
                    put("notes", notes)
                    put("dueAt", snoozeIso)
                    put("recurrence", recurrence)
                    put("recurrenceIntervalDays", intervalDays)
                    put("alarmRequestCode", requestCode)
                    put("priority", priority)
                    put("status", "snoozed")
                }
                JarvisAlarmScheduler.scheduleAlarm(context, snoozeJson)
                JarvisAlarmScheduler.recordPendingAction(context, reminderId, "snooze", snoozeIso)
            }
        }
    }
}
