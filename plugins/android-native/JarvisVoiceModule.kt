package com.jarvis.assistant.jarvisnative

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaPlayer
import android.os.Bundle
import android.util.Base64
import java.io.File
import java.io.FileOutputStream
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.Locale
import kotlin.concurrent.thread
import kotlin.math.PI
import kotlin.math.sin

class JarvisVoiceModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    private var speechRecognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var mediaPlayer: MediaPlayer? = null
    private var ttsReady = false
    private var isListening = false

    init {
        reactContext.addLifecycleEventListener(this)
        initTts()
    }

    override fun getName(): String = "JarvisVoice"

    private fun emitEvent(eventName: String, params: com.facebook.react.bridge.WritableMap?) {
        if (!reactContext.hasActiveReactInstance()) return
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    private fun initTts() {
        UiThreadUtil.runOnUiThread {
            tts = TextToSpeech(reactContext.applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    ttsReady = true
                    tts?.language = Locale.UK
                    selectBestDeepMaleVoice(null)
                    tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {
                            val map = Arguments.createMap().apply {
                                putString("utteranceId", utteranceId ?: "")
                            }
                            emitEvent("JarvisTtsStart", map)
                        }

                        override fun onDone(utteranceId: String?) {
                            val map = Arguments.createMap().apply {
                                putString("utteranceId", utteranceId ?: "")
                            }
                            emitEvent("JarvisTtsDone", map)
                        }

                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) {
                            val map = Arguments.createMap().apply {
                                putString("utteranceId", utteranceId ?: "")
                                putString("error", "TTS playback failed")
                            }
                            emitEvent("JarvisTtsError", map)
                        }

                        override fun onError(utteranceId: String?, errorCode: Int) {
                            val map = Arguments.createMap().apply {
                                putString("utteranceId", utteranceId ?: "")
                                putString("error", "TTS error code: $errorCode")
                            }
                            emitEvent("JarvisTtsError", map)
                        }
                    })
                } else {
                    ttsReady = false
                }
            }
        }
    }

    private fun scoreMaleVoice(voice: Voice): Int {
        val name = voice.name.lowercase(Locale.ROOT)
        val lang = voice.locale.toString().lowercase(Locale.ROOT)
        if (!lang.startsWith("en")) return -1000

        var score = 0
        if (lang.contains("gb") || lang.contains("uk")) score += 35
        else if (lang.contains("us")) score += 20
        else if (lang.contains("au")) score += 15

        val maleHints = listOf(
            "male", "gbd", "rjs", "iom", "tpd", "iol", "sfg",
            "daniel", "arthur", "george", "ryan", "matthew", "brian", "david", "alex", "oliver"
        )
        val femaleHints = listOf(
            "female", "gba", "gbc", "samantha", "victoria", "karen",
            "fiona", "tessa", "tpc", "iob", "sfb", "emily", "aria"
        )

        if (maleHints.any { name.contains(it) }) score += 50
        if (femaleHints.any { name.contains(it) }) score -= 80

        if (voice.quality >= Voice.QUALITY_HIGH) score += 20
        else if (voice.quality >= Voice.QUALITY_NORMAL) score += 10

        if (!voice.isNetworkConnectionRequired) score += 5
        return score
    }

    private fun selectBestDeepMaleVoice(preferredVoiceName: String?) {
        val engine = tts ?: return
        val voices = engine.voices ?: return

        if (!preferredVoiceName.isNullOrBlank() && preferredVoiceName != "auto_deep_male") {
            val exact = voices.firstOrNull { it.name == preferredVoiceName }
            if (exact != null) {
                engine.voice = exact
                return
            }
        }

        val best = voices.maxByOrNull { scoreMaleVoice(it) }
        if (best != null && scoreMaleVoice(best) > -100) {
            engine.voice = best
        }
    }

    @ReactMethod
    fun getAvailableVoices(promise: Promise) {
        try {
            val engine = tts
            if (engine == null || !ttsReady) {
                promise.resolve(Arguments.createArray())
                return
            }
            val list = Arguments.createArray()
            val voices = engine.voices
                ?.filter { it.locale.language.equals("en", ignoreCase = true) }
                ?.sortedByDescending { scoreMaleVoice(it) }
                ?: emptyList()

            for (v in voices) {
                val item = Arguments.createMap().apply {
                    putString("name", v.name)
                    putString("locale", v.locale.toLanguageTag())
                    putInt("quality", v.quality)
                    putBoolean("isNetworkRequired", v.isNetworkConnectionRequired)
                    putInt("maleScore", scoreMaleVoice(v))
                }
                list.pushMap(item)
            }
            promise.resolve(list)
        } catch (e: Exception) {
            promise.reject("TTS_VOICES_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun speak(
        text: String,
        utteranceId: String,
        pitch: Double,
        speed: Double,
        volume: Double,
        voiceName: String?,
        promise: Promise
    ) {
        if (!ttsReady || tts == null) {
            promise.reject("TTS_NOT_READY", "Android TextToSpeech engine is not ready yet.")
            return
        }
        UiThreadUtil.runOnUiThread {
            try {
                val engine = tts!!
                selectBestDeepMaleVoice(voiceName)
                engine.setPitch(pitch.toFloat().coerceIn(0.5f, 1.5f))
                engine.setSpeechRate(speed.toFloat().coerceIn(0.5f, 2.0f))

                val params = Bundle().apply {
                    putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume.toFloat().coerceIn(0.0f, 1.0f))
                }
                val result = engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
                if (result == TextToSpeech.ERROR) {
                    promise.reject("TTS_SPEAK_ERROR", "TextToSpeech failed to queue utterance.")
                } else {
                    promise.resolve(true)
                }
            } catch (e: Exception) {
                promise.reject("TTS_SPEAK_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun playBase64Audio(base64Audio: String, utteranceId: String, volume: Double, promise: Promise) {
        thread(start = true) {
            try {
                val bytes = Base64.decode(base64Audio, Base64.DEFAULT)
                val tempFile = File(reactContext.cacheDir, "jarvis_tts_${System.currentTimeMillis()}.mp3")
                FileOutputStream(tempFile).use { it.write(bytes) }

                UiThreadUtil.runOnUiThread {
                    try {
                        tts?.stop()
                        mediaPlayer?.stop()
                        mediaPlayer?.release()
                        val mp = MediaPlayer().apply {
                            setAudioAttributes(
                                AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                    .build()
                            )
                            setDataSource(tempFile.absolutePath)
                            val vol = volume.toFloat().coerceIn(0.0f, 1.0f)
                            setVolume(vol, vol)
                            setOnPreparedListener {
                                val map = Arguments.createMap().apply {
                                    putString("utteranceId", utteranceId)
                                }
                                emitEvent("JarvisTtsStart", map)
                                it.start()
                            }
                            setOnCompletionListener {
                                val map = Arguments.createMap().apply {
                                    putString("utteranceId", utteranceId)
                                }
                                emitEvent("JarvisTtsDone", map)
                                it.release()
                                if (mediaPlayer === it) mediaPlayer = null
                                tempFile.delete()
                            }
                            setOnErrorListener { player, what, _ ->
                                val map = Arguments.createMap().apply {
                                    putString("utteranceId", utteranceId)
                                    putString("error", "MediaPlayer error: $what")
                                }
                                emitEvent("JarvisTtsError", map)
                                player.release()
                                if (mediaPlayer === player) mediaPlayer = null
                                tempFile.delete()
                                true
                            }
                            prepareAsync()
                        }
                        mediaPlayer = mp
                        promise.resolve(true)
                    } catch (e: Exception) {
                        tempFile.delete()
                        promise.reject("MEDIA_PLAYER_ERROR", e.message, e)
                    }
                }
            } catch (e: Exception) {
                promise.reject("AUDIO_DECODE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopSpeaking(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                tts?.stop()
                mediaPlayer?.let {
                    if (it.isPlaying) it.stop()
                    it.release()
                }
                mediaPlayer = null
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("TTS_STOP_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun playActivationChime(promise: Promise) {
        thread(start = true) {
            try {
                val sampleRate = 44100
                val durationMs = 190
                val numSamples = (sampleRate * durationMs) / 1000
                val samples = ShortArray(numSamples)

                for (i in 0 until numSamples) {
                    val t = i.toDouble() / sampleRate
                    val env = if (i < numSamples * 0.1) {
                        i / (numSamples * 0.1)
                    } else {
                        1.0 - ((i - numSamples * 0.1) / (numSamples * 0.9))
                    }
                    val freq = if (i < numSamples / 2) 660.0 else 990.0
                    val value = sin(2.0 * PI * freq * t) * 0.35 * env
                    samples[i] = (value * Short.MAX_VALUE).toInt().toShort()
                }

                val track = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANT)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(samples.size * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build()

                track.write(samples, 0, samples.size)
                track.play()
                Thread.sleep(220)
                track.release()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.resolve(false)
            }
        }
    }

    @ReactMethod
    fun startListening(language: String, preferOffline: Boolean, promise: Promise) {
        val granted = ContextCompat.checkSelfPermission(
            reactContext,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            promise.reject("PERMISSION_DENIED", "Microphone permission is required for speech recognition.")
            return
        }

        UiThreadUtil.runOnUiThread {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(reactContext)) {
                    promise.reject(
                        "SPEECH_UNAVAILABLE",
                        "Android Speech Recognition service is unavailable on this device."
                    )
                    return@runOnUiThread
                }

                // Barge-in: halt JARVIS TTS and cloud audio immediately when user starts speaking
                tts?.stop()
                mediaPlayer?.let {
                    if (it.isPlaying) it.stop()
                    it.release()
                }
                mediaPlayer = null

                speechRecognizer?.destroy()
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(reactContext)
                speechRecognizer?.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        isListening = true
                        emitEvent("JarvisSpeechReady", Arguments.createMap())
                    }

                    override fun onBeginningOfSpeech() {
                        emitEvent("JarvisSpeechStart", Arguments.createMap())
                    }

                    override fun onRmsChanged(rmsdB: Float) {
                        val map = Arguments.createMap().apply {
                            putDouble("rms", rmsdB.toDouble())
                        }
                        emitEvent("JarvisSpeechRms", map)
                    }

                    override fun onBufferReceived(buffer: ByteArray?) {}

                    override fun onEndOfSpeech() {
                        isListening = false
                        emitEvent("JarvisSpeechEnd", Arguments.createMap())
                    }

                    override fun onError(error: Int) {
                        isListening = false
                        val message = when (error) {
                            SpeechRecognizer.ERROR_AUDIO -> "Audio recording error"
                            SpeechRecognizer.ERROR_CLIENT -> "Speech client error"
                            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission denied"
                            SpeechRecognizer.ERROR_NETWORK -> "Network error during recognition"
                            SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Speech network timeout"
                            SpeechRecognizer.ERROR_NO_MATCH -> "No speech recognized"
                            SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Speech recognizer is busy"
                            SpeechRecognizer.ERROR_SERVER -> "Speech server error"
                            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No speech input detected"
                            else -> "Speech recognition error ($error)"
                        }
                        val map = Arguments.createMap().apply {
                            putInt("code", error)
                            putString("message", message)
                        }
                        emitEvent("JarvisSpeechError", map)
                    }

                    override fun onResults(results: Bundle?) {
                        isListening = false
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val arr = Arguments.createArray()
                        matches?.forEach { arr.pushString(it) }
                        val map = Arguments.createMap().apply {
                            putString("text", matches?.firstOrNull() ?: "")
                            putArray("matches", arr)
                        }
                        emitEvent("JarvisSpeechResult", map)
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = matches?.firstOrNull() ?: ""
                        if (text.isNotEmpty()) {
                            val map = Arguments.createMap().apply {
                                putString("text", text)
                            }
                            emitEvent("JarvisSpeechPartial", map)
                        }
                    }

                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                    )
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, language.ifBlank { "en-US" })
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                    if (preferOffline) {
                        putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                    }
                }
                speechRecognizer?.startListening(intent)
                promise.resolve(true)
            } catch (e: Exception) {
                isListening = false
                promise.reject("SPEECH_START_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopListening(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                isListening = false
                speechRecognizer?.stopListening()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("SPEECH_STOP_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun cancelListening(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                isListening = false
                speechRecognizer?.cancel()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("SPEECH_CANCEL_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    override fun onHostResume() {}
    override fun onHostPause() {}
    override fun onHostDestroy() {
        UiThreadUtil.runOnUiThread {
            speechRecognizer?.destroy()
            speechRecognizer = null
            tts?.stop()
            tts?.shutdown()
            tts = null
            mediaPlayer?.release()
            mediaPlayer = null
        }
    }
}
