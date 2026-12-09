package com.jarvis.assistant.jarvisnative

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.util.Locale
import kotlin.concurrent.thread
import kotlin.math.sqrt

class JarvisWakeWordService : Service() {

    companion object {
        const val CHANNEL_ID = "jarvis_wake_channel"
        const val NOTIF_ID = 7001
        const val ACTION_START = "com.jarvis.assistant.START_WAKE_WORD"
        const val ACTION_STOP = "com.jarvis.assistant.STOP_WAKE_WORD"
        const val ACTION_WAKE_DETECTED = "com.jarvis.assistant.WAKE_WORD_DETECTED"
        const val ACTION_STATUS_CHANGED = "com.jarvis.assistant.WAKE_STATUS_CHANGED"
        const val EXTRA_PORCUPINE_KEY = "porcupineAccessKey"
        const val EXTRA_PORCUPINE_PPN = "porcupineKeywordPath"
        const val EXTRA_KEYWORD = "keyword"
        const val EXTRA_ENGINE = "engine"
        const val EXTRA_ACTIVE = "active"
        const val EXTRA_REASON = "reason"

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var activeEngine: String = "stopped"
            private set
    }

    private var workerThread: Thread? = null
    @Volatile
    private var shouldRun = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private var speechRecognizer: SpeechRecognizer? = null
    @Volatile
    private var recognizerBusy = false

    private var porcupineAccessKey: String? = null
    private var porcupineKeywordPath: String? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelfCleanly("Stopped by user")
            return START_NOT_STICKY
        }

        val micGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (!micGranted) {
            broadcastStatus(false, "Microphone permission denied", "unavailable")
            stopSelf()
            return START_NOT_STICKY
        }

        porcupineAccessKey = intent?.getStringExtra(EXTRA_PORCUPINE_KEY)
        porcupineKeywordPath = intent?.getStringExtra(EXTRA_PORCUPINE_PPN)

        val notification = buildNotification()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIF_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                )
            } else {
                startForeground(NOTIF_ID, notification)
            }
        } catch (se: SecurityException) {
            broadcastStatus(
                false,
                "Android restricted background microphone foreground service: ${se.message}",
                "restricted"
            )
            stopSelf()
            return START_NOT_STICKY
        }

        if (!shouldRun) {
            shouldRun = true
            isRunning = true
            startLocalWakeLoop()
        }

        return START_STICKY
    }

    private fun stopSelfCleanly(reason: String) {
        shouldRun = false
        isRunning = false
        activeEngine = "stopped"
        workerThread?.interrupt()
        workerThread = null
        mainHandler.post {
            try {
                speechRecognizer?.destroy()
            } catch (_: Exception) {
            }
            speechRecognizer = null
        }
        broadcastStatus(false, reason, "stopped")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    override fun onDestroy() {
        shouldRun = false
        isRunning = false
        activeEngine = "stopped"
        workerThread?.interrupt()
        mainHandler.post {
            try {
                speechRecognizer?.destroy()
            } catch (_: Exception) {
            }
            speechRecognizer = null
        }
        super.onDestroy()
    }

    private fun startLocalWakeLoop() {
        workerThread = thread(start = true, name = "JarvisLocalWakeThread") {
            // 1. Attempt optional Picovoice Porcupine engine if user provided key + .ppn model and SDK is linked
            if (!porcupineAccessKey.isNullOrBlank() && !porcupineKeywordPath.isNullOrBlank()) {
                val ranPorcupine = tryRunPorcupineLoop(porcupineAccessKey!!, porcupineKeywordPath!!)
                if (ranPorcupine || !shouldRun) return@thread
            }

            // 2. Local on-device AudioRecord VAD + Offline SpeechRecognizer keyword check
            activeEngine = "local_vad_offline"
            broadcastStatus(true, "Listening locally on-device for 'Jarvis'", activeEngine)
            runLocalVadLoop()
        }
    }

    private fun tryRunPorcupineLoop(accessKey: String, keywordPath: String): Boolean {
        return try {
            val builderClass = Class.forName("ai.picovoice.porcupine.Porcupine\$Builder")
            val builder = builderClass.getDeclaredConstructor().newInstance()
            builderClass.getMethod("setAccessKey", String::class.java).invoke(builder, accessKey)
            builderClass.getMethod("setKeywordPath", String::class.java).invoke(builder, keywordPath)
            val porcupine = builderClass.getMethod("build", Context::class.java).invoke(builder, applicationContext)

            val frameLength = porcupine.javaClass.getMethod("getFrameLength").invoke(porcupine) as Int
            val sampleRate = porcupine.javaClass.getMethod("getSampleRate").invoke(porcupine) as Int
            val processMethod = porcupine.javaClass.getMethod("process", ShortArray::class.java)
            val deleteMethod = porcupine.javaClass.getMethod("delete")

            val minBuf = AudioRecord.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            ).coerceAtLeast(frameLength * 2)

            val recorder = AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minBuf
            )
            if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                deleteMethod.invoke(porcupine)
                return false
            }

            activeEngine = "porcupine_offline"
            broadcastStatus(true, "Porcupine offline wake-word active", activeEngine)
            recorder.startRecording()
            val frame = ShortArray(frameLength)

            while (shouldRun) {
                val read = recorder.read(frame, 0, frameLength)
                if (read == frameLength) {
                    val keywordIndex = processMethod.invoke(porcupine, frame) as Int
                    if (keywordIndex >= 0) {
                        broadcastWakeDetected("Jarvis", "porcupine_offline")
                        Thread.sleep(1500)
                    }
                }
            }
            recorder.stop()
            recorder.release()
            deleteMethod.invoke(porcupine)
            true
        } catch (_: Throwable) {
            // Porcupine SDK or model not present; fall back gracefully to local VAD + offline recognizer
            false
        }
    }

    private fun runLocalVadLoop() {
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3200)

        while (shouldRun) {
            if (recognizerBusy) {
                try {
                    Thread.sleep(250)
                } catch (_: InterruptedException) {
                    break
                }
                continue
            }

            var recorder: AudioRecord? = null
            try {
                recorder = AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    minBuf
                )
                if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                    broadcastStatus(false, "Microphone hardware unavailable", "error")
                    break
                }
                recorder.startRecording()
                val buffer = ShortArray(1600) // 100ms local energy window
                var consecutiveLoudFrames = 0

                while (shouldRun && !recognizerBusy) {
                    val read = recorder.read(buffer, 0, buffer.size)
                    if (read > 0) {
                        var sumSq = 0.0
                        for (i in 0 until read) {
                            val v = buffer[i].toDouble()
                            sumSq += v * v
                        }
                        val rms = sqrt(sumSq / read)
                        if (rms > 1100.0) {
                            consecutiveLoudFrames += 1
                            if (consecutiveLoudFrames >= 2) {
                                // Voice activity detected locally -> release mic for SpeechRecognizer check
                                break
                            }
                        } else {
                            consecutiveLoudFrames = 0
                        }
                    }
                }
                recorder.stop()
                recorder.release()
                recorder = null

                if (shouldRun && !recognizerBusy) {
                    triggerLocalKeywordCheck()
                    Thread.sleep(300)
                }
            } catch (_: InterruptedException) {
                recorder?.release()
                break
            } catch (e: SecurityException) {
                recorder?.release()
                broadcastStatus(false, "Microphone permission revoked", "restricted")
                break
            } catch (_: Throwable) {
                recorder?.release()
                try {
                    Thread.sleep(1000)
                } catch (_: InterruptedException) {
                    break
                }
            }
        }
    }

    private fun triggerLocalKeywordCheck() {
        recognizerBusy = true
        mainHandler.post {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(applicationContext)) {
                    recognizerBusy = false
                    return@post
                }
                speechRecognizer?.destroy()
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(applicationContext)
                speechRecognizer?.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}

                    override fun onError(error: Int) {
                        recognizerBusy = false
                    }

                    override fun onResults(results: Bundle?) {
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val matchedWake = matches?.any { phrase ->
                            val p = phrase.lowercase(Locale.ROOT)
                            p.contains("jarvis") || p.contains("hey jarvis") || p.contains("ok jarvis")
                        } == true
                        if (matchedWake) {
                            broadcastWakeDetected("Jarvis", activeEngine)
                        }
                        recognizerBusy = false
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val matchedWake = matches?.any {
                            it.lowercase(Locale.ROOT).contains("jarvis")
                        } == true
                        if (matchedWake) {
                            speechRecognizer?.cancel()
                            broadcastWakeDetected("Jarvis", activeEngine)
                            recognizerBusy = false
                        }
                    }

                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                    )
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US")
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                    putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 900L)
                }
                speechRecognizer?.startListening(intent)
            } catch (_: Throwable) {
                recognizerBusy = false
            }
        }
    }

    private fun broadcastWakeDetected(keyword: String, engine: String) {
        val intent = Intent(ACTION_WAKE_DETECTED).apply {
            setPackage(packageName)
            putExtra(EXTRA_KEYWORD, keyword)
            putExtra(EXTRA_ENGINE, engine)
        }
        sendBroadcast(intent)
    }

    private fun broadcastStatus(active: Boolean, reason: String, engine: String) {
        val intent = Intent(ACTION_STATUS_CHANGED).apply {
            setPackage(packageName)
            putExtra(EXTRA_ACTIVE, active)
            putExtra(EXTRA_REASON, reason)
            putExtra(EXTRA_ENGINE, engine)
        }
        sendBroadcast(intent)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "JARVIS Wake-Word Listening",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Displays an active privacy indicator while JARVIS listens locally for 'Jarvis'."
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val openPending = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, JarvisWakeWordService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("JARVIS Active Listening")
            .setContentText("Listening locally on-device for \"Jarvis\". Audio is not uploaded.")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.ic_media_pause, "Stop Listening", stopPending)
            .build()
    }
}
