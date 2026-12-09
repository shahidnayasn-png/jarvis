# J.A.R.V.I.S. – Personal AI Memory Assistant

Production-quality React Native + Expo + Native Android Kotlin personal memory assistant designed around a structured local-first SQLite memory vault, Gemini function-calling AI engine, Android `AlarmManager` + `WorkManager` reminder scheduling, Google ML Kit on-device OCR, and a deep male voice interface.

---

## 1. Architecture Overview

- **Frontend / Mobile App (`app/`, `src/`)**:
  - Expo SDK 58 + Expo Router + TypeScript + Zustand
  - 7 full screens: Home Dashboard (`/`), Voice Console (`/voice`), AI Chat (`/chat`), Memory Vault (`/memories`), Reminder Engine (`/reminders`), Document Vault (`/documents`), and System Settings (`/settings`).
- **Local Storage & Security (`src/db/database.ts`, `src/services/securityService.ts`)**:
  - Expo SQLite (`jarvis_memory.db`) with 9 structured tables: `memories`, `memory_categories`, `memory_tags`, `reminders`, `documents`, `conversations`, `conversation_messages`, `app_settings`, `automation_logs`.
  - Android Keystore-backed `expo-secure-store` for vault encryption keys, API tokens, and optional credentials.
  - Biometric lock via `expo-local-authentication`.
- **Native Android Kotlin Modules (`plugins/android-native/` via `plugins/withJarvisNative.js`)**:
  - `JarvisVoiceModule`: Android `SpeechRecognizer` (live partial results + RMS audio energy + barge-in interruption) & `TextToSpeech` (deep male voice scoring/selection + `MediaPlayer` for cloud TTS + synthesized wake chime).
  - `JarvisWakeWordService` & `JarvisWakeWordModule`: Policy-compliant `FOREGROUND_SERVICE_TYPE_MICROPHONE` with persistent privacy notification, "Stop Listening" notification action, local on-device VAD + offline `SpeechRecognizer` keyword spotter, and optional Picovoice Porcupine reflection hook.
  - `JarvisAlarmModule`, `JarvisAlarmReceiver`, `JarvisBootReceiver`, `JarvisReminderRestoreWorker`: Exact `AlarmManager` scheduling, notification Complete/Snooze 10m actions, recurring scheduling, and automatic `BOOT_COMPLETED` + `WorkManager` restoration.
  - `JarvisOcrModule`: On-device Google ML Kit Text Recognition (`com.google.mlkit:text-recognition`) for images, camera scans, screenshots, and rendered PDF pages (`android.graphics.pdf.PdfRenderer`).
  - `JarvisShareModule`: Handles Android `ACTION_SEND` intents for text, URLs, images, and PDFs without silently saving sensitive content.
- **Secure Backend Proxy (`backend/server.mjs`)**:
  - Keeps `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, and `GOOGLE_TTS_API_KEY` out of mobile app source code.

---

## 2. Backend Proxy Setup (Recommended)

```bash
cd backend
cp .env.example .env
# Edit .env with your GEMINI_API_KEY and PROXY_AUTH_TOKEN (and optional ElevenLabs / Google TTS keys)
npm start
```

In the mobile app's **System (Settings)** screen:
1. Set **Backend Proxy URL** (e.g. `http://10.0.2.2:8787` for Android Emulator, or `https://your-server.example.com` for a physical Android device).
2. Enter your **Proxy Auth Token** (stored securely in Android Keystore via `SecureStore`).
3. Alternatively, for local testing without running the proxy, you can enter a personal Gemini API key in the **Optional Direct Gemini API Key** field in Settings (stored only in Android Keystore, never in source code).

---

## 3. Building the Custom Android Development Build & APK

This app uses custom native Kotlin modules (`JarvisVoice`, `JarvisWakeWord`, `JarvisAlarm`, `JarvisOcr`, `JarvisShare`) and therefore **requires a custom Android build** (not Expo Go).

### Option A: Local Android Build (Android Studio / Local SDK)

```bash
npm install
npx expo prebuild --platform android
npx expo run:android
```

To produce a standalone debug/release APK locally:
```bash
cd android
./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

### Option B: EAS Cloud Build (Development Client & Preview APK)

```bash
npm install -g eas-cli
eas login
eas build --profile development --platform android
# Or standalone installable APK:
eas build --profile preview --platform android
```

---

## 4. Wake-Word & Android Background Limitations

- Wake-word listening runs **only** inside a visible, policy-compliant Android Foreground Service (`foregroundServiceType="microphone"`) displaying a persistent notification with an immediate **Stop Listening** button.
- Microphone audio is processed **locally on-device** and is never streamed continuously to Gemini or any cloud server.
- To enable optional Picovoice Porcupine offline detection:
  1. Create a free Picovoice Console account and download a custom `"Jarvis"` `.ppn` keyword model.
  2. Add `implementation("ai.picovoice:porcupine-android:<version>")` in `plugins/withJarvisNative.js` and enter your AccessKey in **Settings**.
- Because Android 14+ and OEM battery managers may restrict background microphone services, JARVIS always supports full voice activation while open and via the central orb / microphone button.

---

## 5. Offline vs Online Capabilities

- **Offline (No internet required)**:
  - Save, edit, search (keyword + local semantic vector + date range), and delete memories.
  - Create, snooze, complete, and restore native `AlarmManager` reminders.
  - Scan images & PDFs using on-device ML Kit OCR and extract expiry dates.
  - Use Android native deep-male TTS and offline speech recognition (when downloaded on device).
- **Online**:
  - Gemini structured function-calling reasoning & document AI summarization (with explicit user consent for sensitive documents).
  - Expressive cloud TTS via ElevenLabs / Google Cloud TTS proxy.
