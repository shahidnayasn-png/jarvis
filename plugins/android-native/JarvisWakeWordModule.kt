package com.jarvis.assistant.jarvisnative

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule

class JarvisWakeWordModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    private var receiverRegistered = false

    private val wakeReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent == null) return
            when (intent.action) {
                JarvisWakeWordService.ACTION_WAKE_DETECTED -> {
                    val map = Arguments.createMap().apply {
                        putString("keyword", intent.getStringExtra(JarvisWakeWordService.EXTRA_KEYWORD) ?: "Jarvis")
                        putString("engine", intent.getStringExtra(JarvisWakeWordService.EXTRA_ENGINE) ?: "local")
                    }
                    emitEvent("JarvisWakeWordDetected", map)
                }
                JarvisWakeWordService.ACTION_STATUS_CHANGED -> {
                    val map = Arguments.createMap().apply {
                        putBoolean("active", intent.getBooleanExtra(JarvisWakeWordService.EXTRA_ACTIVE, false))
                        putString("reason", intent.getStringExtra(JarvisWakeWordService.EXTRA_REASON) ?: "")
                        putString("engine", intent.getStringExtra(JarvisWakeWordService.EXTRA_ENGINE) ?: "stopped")
                    }
                    emitEvent("JarvisWakeWordStatus", map)
                }
            }
        }
    }

    init {
        reactContext.addLifecycleEventListener(this)
        registerReceiver()
    }

    override fun getName(): String = "JarvisWakeWord"

    private fun registerReceiver() {
        if (receiverRegistered) return
        val filter = IntentFilter().apply {
            addAction(JarvisWakeWordService.ACTION_WAKE_DETECTED)
            addAction(JarvisWakeWordService.ACTION_STATUS_CHANGED)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            reactContext.registerReceiver(wakeReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            reactContext.registerReceiver(wakeReceiver, filter)
        }
        receiverRegistered = true
    }

    private fun emitEvent(name: String, params: com.facebook.react.bridge.WritableMap?) {
        if (!reactContext.hasActiveReactInstance()) return
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(name, params)
    }

    @ReactMethod
    fun startService(porcupineAccessKey: String?, porcupineKeywordPath: String?, promise: Promise) {
        val micGranted = ContextCompat.checkSelfPermission(
            reactContext,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!micGranted) {
            promise.reject(
                "MIC_PERMISSION_DENIED",
                "Explicit microphone permission is required before starting wake-word detection."
            )
            return
        }

        try {
            val intent = Intent(reactContext, JarvisWakeWordService::class.java).apply {
                action = JarvisWakeWordService.ACTION_START
                if (!porcupineAccessKey.isNullOrBlank()) {
                    putExtra(JarvisWakeWordService.EXTRA_PORCUPINE_KEY, porcupineAccessKey)
                }
                if (!porcupineKeywordPath.isNullOrBlank()) {
                    putExtra(JarvisWakeWordService.EXTRA_PORCUPINE_PPN, porcupineKeywordPath)
                }
            }
            ContextCompat.startForegroundService(reactContext, intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("WAKE_SERVICE_START_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopService(promise: Promise) {
        try {
            val intent = Intent(reactContext, JarvisWakeWordService::class.java).apply {
                action = JarvisWakeWordService.ACTION_STOP
            }
            reactContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("WAKE_SERVICE_STOP_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getStatus(promise: Promise) {
        val map = Arguments.createMap().apply {
            putBoolean("active", JarvisWakeWordService.isRunning)
            putString("engine", JarvisWakeWordService.activeEngine)
            putBoolean(
                "micPermissionGranted",
                ContextCompat.checkSelfPermission(
                    reactContext,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED
            )
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun isIgnoringBatteryOptimizations(promise: Promise) {
        try {
            val pm = reactContext.getSystemService(Context.POWER_SERVICE) as PowerManager
            promise.resolve(pm.isIgnoringBatteryOptimizations(reactContext.packageName))
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun requestIgnoreBatteryOptimizations(promise: Promise) {
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${reactContext.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("BATTERY_OPT_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getConnectivityStatus(promise: Promise) {
        try {
            val cm = reactContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val network = cm.activeNetwork
            val caps = if (network != null) cm.getNetworkCapabilities(network) else null
            val isConnected = caps != null && (
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
                ) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)

            val map = Arguments.createMap().apply {
                putBoolean("isConnected", isConnected)
                putBoolean("isWifi", caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true)
            }
            promise.resolve(map)
        } catch (_: Exception) {
            val map = Arguments.createMap().apply {
                putBoolean("isConnected", false)
                putBoolean("isWifi", false)
            }
            promise.resolve(map)
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    override fun onHostResume() {
        registerReceiver()
    }

    override fun onHostPause() {}

    override fun onHostDestroy() {
        if (receiverRegistered) {
            try {
                reactContext.unregisterReceiver(wakeReceiver)
            } catch (_: Exception) {
            }
            receiverRegistered = false
        }
    }
}
