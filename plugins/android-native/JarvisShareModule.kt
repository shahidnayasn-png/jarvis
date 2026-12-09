package com.jarvis.assistant.jarvisnative

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileOutputStream

class JarvisShareModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    private var pendingPayload: WritableMap? = null
    private var initialHandled = false

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = "JarvisShare"

    private fun emitShareEvent(map: WritableMap) {
        if (!reactContext.hasActiveReactInstance()) return
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("JarvisSharedContentReceived", map)
    }

    private fun getFileName(context: Context, uri: Uri): String {
        var name = "shared_${System.currentTimeMillis()}"
        context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (nameIdx >= 0 && cursor.moveToFirst()) {
                val raw = cursor.getString(nameIdx)
                if (!raw.isNullOrBlank()) name = raw
            }
        }
        return name.replace(Regex("[^a-zA-Z0-9._-]"), "_")
    }

    private fun copyUriToPrivateInbox(context: Context, uri: Uri): Pair<String, String>? {
        return try {
            val inbox = File(context.filesDir, "shared_inbox").apply { mkdirs() }
            val fileName = getFileName(context, uri)
            val dest = File(inbox, "${System.currentTimeMillis()}_$fileName")
            context.contentResolver.openInputStream(uri)?.use { input ->
                FileOutputStream(dest).use { output ->
                    input.copyTo(output)
                }
            }
            Pair("file://${dest.absolutePath}", fileName)
        } catch (_: Exception) {
            null
        }
    }

    private fun parseShareIntent(intent: Intent?): WritableMap? {
        if (intent == null) return null
        val action = intent.action ?: return null
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return null

        val mimeType = intent.type ?: "text/plain"
        val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)

        val streamUri: Uri? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_STREAM)
        }

        val map = Arguments.createMap()
        map.putString("mimeType", mimeType)

        if (!sharedText.isNullOrBlank()) {
            map.putString("text", sharedText)
        }

        if (streamUri != null) {
            val copied = copyUriToPrivateInbox(reactContext, streamUri)
            if (copied != null) {
                map.putString("fileUri", copied.first)
                map.putString("fileName", copied.second)
            } else {
                map.putString("fileUri", streamUri.toString())
            }
        }

        if (!map.hasKey("text") && !map.hasKey("fileUri")) return null
        return map
    }

    @ReactMethod
    fun getInitialSharedContent(promise: Promise) {
        try {
            if (pendingPayload != null) {
                val payload = pendingPayload
                pendingPayload = null
                promise.resolve(payload)
                return
            }
            if (!initialHandled) {
                initialHandled = true
                val activity = reactContext.currentActivity
                val parsed = parseShareIntent(activity?.intent)
                if (parsed != null) {
                    activity?.intent?.action = Intent.ACTION_MAIN
                }
                promise.resolve(parsed)
                return
            }
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("SHARE_READ_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {}

    override fun onNewIntent(intent: Intent) {
        val parsed = parseShareIntent(intent) ?: return
        pendingPayload = parsed
        emitShareEvent(parsed)
    }
}
