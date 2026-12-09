package com.jarvis.assistant.jarvisnative

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

object JarvisAlarmScheduler {
    const val PREFS_NAME = "jarvis_alarms"
    const val KEY_REMINDERS = "reminders_map"
    const val KEY_PENDING_ACTIONS = "pending_actions"
    const val CHANNEL_ID = "jarvis_reminders"

    const val ACTION_FIRE_ALARM = "com.jarvis.assistant.FIRE_REMINDER_ALARM"
    const val ACTION_COMPLETE = "com.jarvis.assistant.REMINDER_COMPLETE"
    const val ACTION_SNOOZE = "com.jarvis.assistant.REMINDER_SNOOZE"

    const val EXTRA_REMINDER_ID = "reminderId"
    const val EXTRA_TITLE = "title"
    const val EXTRA_NOTES = "notes"
    const val EXTRA_DUE_AT = "dueAt"
    const val EXTRA_RECURRENCE = "recurrence"
    const val EXTRA_INTERVAL_DAYS = "intervalDays"
    const val EXTRA_REQUEST_CODE = "requestCode"
    const val EXTRA_PRIORITY = "priority"

    fun parseIsoToMillis(iso: String): Long? {
        val patterns = listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSSX",
            "yyyy-MM-dd'T'HH:mm:ssX",
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'"
        )
        for (pattern in patterns) {
            try {
                val sdf = SimpleDateFormat(pattern, Locale.US)
                sdf.timeZone = TimeZone.getTimeZone("UTC")
                val date = sdf.parse(iso)
                if (date != null) return date.time
            } catch (_: Exception) {
            }
        }
        return null
    }

    fun formatMillisToIso(millis: Long): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(millis)
    }

    fun computeNextOccurrenceMillis(currentMillis: Long, recurrence: String, intervalDays: Int): Long? {
        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            timeInMillis = currentMillis
        }
        val now = System.currentTimeMillis()
        when (recurrence) {
            "daily" -> {
                do {
                    cal.add(Calendar.DAY_OF_YEAR, 1)
                } while (cal.timeInMillis <= now)
                return cal.timeInMillis
            }
            "weekly" -> {
                do {
                    cal.add(Calendar.DAY_OF_YEAR, 7)
                } while (cal.timeInMillis <= now)
                return cal.timeInMillis
            }
            "monthly" -> {
                do {
                    cal.add(Calendar.MONTH, 1)
                } while (cal.timeInMillis <= now)
                return cal.timeInMillis
            }
            "custom" -> {
                val step = intervalDays.coerceAtLeast(1)
                do {
                    cal.add(Calendar.DAY_OF_YEAR, step)
                } while (cal.timeInMillis <= now)
                return cal.timeInMillis
            }
            else -> return null
        }
    }

    fun saveReminderMeta(context: Context, json: JSONObject) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val mapStr = prefs.getString(KEY_REMINDERS, "{}") ?: "{}"
        val map = try {
            JSONObject(mapStr)
        } catch (_: Exception) {
            JSONObject()
        }
        val id = json.optString("id")
        if (id.isNotBlank()) {
            map.put(id, json)
            prefs.edit().putString(KEY_REMINDERS, map.toString()).apply()
        }
    }

    fun removeReminderMeta(context: Context, reminderId: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val mapStr = prefs.getString(KEY_REMINDERS, "{}") ?: "{}"
        val map = try {
            JSONObject(mapStr)
        } catch (_: Exception) {
            return
        }
        if (map.has(reminderId)) {
            map.remove(reminderId)
            prefs.edit().putString(KEY_REMINDERS, map.toString()).apply()
        }
    }

    fun recordPendingAction(context: Context, reminderId: String, action: String, nextDueAt: String?) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val arrStr = prefs.getString(KEY_PENDING_ACTIONS, "[]") ?: "[]"
        val arr = try {
            JSONArray(arrStr)
        } catch (_: Exception) {
            JSONArray()
        }
        val item = JSONObject().apply {
            put("reminderId", reminderId)
            put("action", action)
            put("timestamp", formatMillisToIso(System.currentTimeMillis()))
            if (nextDueAt != null) put("nextDueAt", nextDueAt)
        }
        arr.put(item)
        prefs.edit().putString(KEY_PENDING_ACTIONS, arr.toString()).apply()
    }

    fun scheduleAlarm(context: Context, json: JSONObject): Boolean {
        val id = json.optString("id")
        val title = json.optString("title", "Reminder")
        val notes = json.optString("notes", "")
        val dueAt = json.optString("dueAt")
        val recurrence = json.optString("recurrence", "none")
        val intervalDays = json.optInt("recurrenceIntervalDays", 1)
        val requestCode = json.optInt("alarmRequestCode", id.hashCode())
        val priority = json.optString("priority", "medium")

        var triggerAt = parseIsoToMillis(dueAt) ?: return false
        val now = System.currentTimeMillis()
        if (triggerAt < now - 60_000L) {
            val next = computeNextOccurrenceMillis(triggerAt, recurrence, intervalDays)
            if (next != null) {
                triggerAt = next
                json.put("dueAt", formatMillisToIso(triggerAt))
            } else {
                triggerAt = now + 5_000L
            }
        }

        saveReminderMeta(context, json)

        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, JarvisAlarmReceiver::class.java).apply {
            action = ACTION_FIRE_ALARM
            putExtra(EXTRA_REMINDER_ID, id)
            putExtra(EXTRA_TITLE, title)
            putExtra(EXTRA_NOTES, notes)
            putExtra(EXTRA_DUE_AT, formatMillisToIso(triggerAt))
            putExtra(EXTRA_RECURRENCE, recurrence)
            putExtra(EXTRA_INTERVAL_DAYS, intervalDays)
            putExtra(EXTRA_REQUEST_CODE, requestCode)
            putExtra(EXTRA_PRIORITY, priority)
        }
        val pending = PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return try {
            val canExact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                alarmManager.canScheduleExactAlarms()
            } else {
                true
            }
            if (canExact) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
            }
            true
        } catch (_: SecurityException) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
            true
        }
    }

    fun cancelAlarm(context: Context, reminderId: String, requestCode: Int) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, JarvisAlarmReceiver::class.java).apply {
            action = ACTION_FIRE_ALARM
        }
        val pending = PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
        )
        if (pending != null) {
            alarmManager.cancel(pending)
            pending.cancel()
        }
        removeReminderMeta(context, reminderId)
    }

    fun restoreAllAlarms(context: Context): Int {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val mapStr = prefs.getString(KEY_REMINDERS, "{}") ?: "{}"
        val map = try {
            JSONObject(mapStr)
        } catch (_: Exception) {
            return 0
        }
        var restored = 0
        val keys = map.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val item = map.optJSONObject(key) ?: continue
            if (item.optString("status", "pending") == "pending" ||
                item.optString("status") == "snoozed"
            ) {
                if (scheduleAlarm(context, item)) {
                    restored += 1
                }
            }
        }
        return restored
    }

    fun showReminderNotification(
        context: Context,
        reminderId: String,
        title: String,
        notes: String,
        requestCode: Int,
        recurrence: String,
        intervalDays: Int,
        priority: String
    ) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "JARVIS Reminders",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Scheduled alarms and reminders from JARVIS"
                enableVibration(true)
            }
            nm.createNotificationChannel(channel)
        }

        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
        val openPending = PendingIntent.getActivity(
            context,
            requestCode,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val completeIntent = Intent(context, JarvisAlarmReceiver::class.java).apply {
            action = ACTION_COMPLETE
            putExtra(EXTRA_REMINDER_ID, reminderId)
            putExtra(EXTRA_REQUEST_CODE, requestCode)
            putExtra(EXTRA_RECURRENCE, recurrence)
            putExtra(EXTRA_INTERVAL_DAYS, intervalDays)
        }
        val completePending = PendingIntent.getBroadcast(
            context,
            requestCode + 1,
            completeIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val snoozeIntent = Intent(context, JarvisAlarmReceiver::class.java).apply {
            action = ACTION_SNOOZE
            putExtra(EXTRA_REMINDER_ID, reminderId)
            putExtra(EXTRA_TITLE, title)
            putExtra(EXTRA_NOTES, notes)
            putExtra(EXTRA_REQUEST_CODE, requestCode)
            putExtra(EXTRA_RECURRENCE, recurrence)
            putExtra(EXTRA_INTERVAL_DAYS, intervalDays)
            putExtra(EXTRA_PRIORITY, priority)
        }
        val snoozePending = PendingIntent.getBroadcast(
            context,
            requestCode + 2,
            snoozeIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val body = if (notes.isNotBlank()) "Sir, reminder: $notes" else "Sir, this reminder requires your attention."
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.checkbox_on_background, "Complete", completePending)
            .addAction(android.R.drawable.ic_popup_reminder, "Snooze 10m", snoozePending)
            .build()

        nm.notify(requestCode, notif)
    }
}
