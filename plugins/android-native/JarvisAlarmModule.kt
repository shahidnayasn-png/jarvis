package com.jarvis.assistant.jarvisnative

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject

class JarvisAlarmModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "JarvisAlarm"

    @ReactMethod
    fun scheduleReminder(reminderJson: String, promise: Promise) {
        try {
            val json = JSONObject(reminderJson)
            val scheduled = JarvisAlarmScheduler.scheduleAlarm(reactContext, json)
            promise.resolve(scheduled)
        } catch (e: Exception) {
            promise.reject("ALARM_SCHEDULE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun cancelReminder(reminderId: String, requestCode: Int, promise: Promise) {
        try {
            JarvisAlarmScheduler.cancelAlarm(reactContext, reminderId, requestCode)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("ALARM_CANCEL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun restoreAllReminders(promise: Promise) {
        try {
            val count = JarvisAlarmScheduler.restoreAllAlarms(reactContext)
            promise.resolve(count)
        } catch (e: Exception) {
            promise.reject("ALARM_RESTORE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun canScheduleExactAlarms(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val am = reactContext.getSystemService(Context.ALARM_SERVICE) as AlarmManager
                promise.resolve(am.canScheduleExactAlarms())
            } else {
                promise.resolve(true)
            }
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun openExactAlarmSettings(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                    data = Uri.parse("package:${reactContext.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactContext.startActivity(intent)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("ALARM_SETTINGS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun consumePendingNotificationActions(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(
                JarvisAlarmScheduler.PREFS_NAME,
                Context.MODE_PRIVATE
            )
            val arrStr = prefs.getString(JarvisAlarmScheduler.KEY_PENDING_ACTIONS, "[]") ?: "[]"
            prefs.edit().putString(JarvisAlarmScheduler.KEY_PENDING_ACTIONS, "[]").apply()

            val jsonArr = JSONArray(arrStr)
            val result = Arguments.createArray()
            for (i in 0 until jsonArr.length()) {
                val obj = jsonArr.optJSONObject(i) ?: continue
                val map = Arguments.createMap().apply {
                    putString("reminderId", obj.optString("reminderId"))
                    putString("action", obj.optString("action"))
                    putString("timestamp", obj.optString("timestamp"))
                    if (obj.has("nextDueAt") && !obj.isNull("nextDueAt")) {
                        putString("nextDueAt", obj.optString("nextDueAt"))
                    }
                }
                result.pushMap(map)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("PENDING_ACTIONS_ERROR", e.message, e)
        }
    }
}
