import { NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';

const { JarvisVoice, JarvisWakeWord, JarvisAlarm, JarvisOcr, JarvisShare } = NativeModules;

export interface NativeVoiceInfo {
  name: string;
  locale: string;
  quality: number;
  isNetworkRequired: boolean;
  maleScore: number;
}

export interface PendingNotificationAction {
  reminderId: string;
  action: 'complete' | 'snooze' | 'reschedule';
  timestamp: string;
  nextDueAt?: string;
}

export interface NativeShareRawPayload {
  mimeType?: string;
  text?: string;
  fileUri?: string;
  fileName?: string;
}

export const isJarvisNativeAvailable = Boolean(JarvisVoice && JarvisAlarm);

export const voiceEmitter = JarvisVoice ? new NativeEventEmitter(JarvisVoice) : null;
export const wakeWordEmitter = JarvisWakeWord ? new NativeEventEmitter(JarvisWakeWord) : null;
export const shareEmitter = JarvisShare ? new NativeEventEmitter(JarvisShare) : null;

export async function requestMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
    title: 'JARVIS Microphone Permission',
    message:
      'JARVIS requires microphone access for voice commands and local on-device wake-word listening.',
    buttonPositive: 'Allow',
    buttonNegative: 'Deny',
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 33) return true;
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    {
      title: 'JARVIS Notification Permission',
      message:
        'JARVIS needs notification permission for scheduled reminders and background listening privacy indicator.',
      buttonPositive: 'Allow',
      buttonNegative: 'Deny',
    }
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export const NativeVoiceBridge = {
  async getAvailableVoices(): Promise<NativeVoiceInfo[]> {
    if (!JarvisVoice) return [];
    return JarvisVoice.getAvailableVoices();
  },
  async speak(
    text: string,
    utteranceId: string,
    pitch: number,
    speed: number,
    volume: number,
    voiceName?: string
  ): Promise<boolean> {
    if (!JarvisVoice) return false;
    return JarvisVoice.speak(text, utteranceId, pitch, speed, volume, voiceName ?? null);
  },
  async playBase64Audio(
    base64Audio: string,
    utteranceId: string,
    volume: number
  ): Promise<boolean> {
    if (!JarvisVoice) return false;
    return JarvisVoice.playBase64Audio(base64Audio, utteranceId, volume);
  },
  async stopSpeaking(): Promise<boolean> {
    if (!JarvisVoice) return false;
    return JarvisVoice.stopSpeaking();
  },
  async playActivationChime(): Promise<boolean> {
    if (!JarvisVoice) return false;
    return JarvisVoice.playActivationChime();
  },
  async startListening(language: string, preferOffline: boolean): Promise<boolean> {
    if (!JarvisVoice) {
      throw new Error('Native Android speech recognition module is not loaded in this build.');
    }
    return JarvisVoice.startListening(language, preferOffline);
  },
  async stopListening(): Promise<boolean> {
    if (!JarvisVoice) return false;
    return JarvisVoice.stopListening();
  },
  async cancelListening(): Promise<boolean> {
    if (!JarvisVoice) return false;
    return JarvisVoice.cancelListening();
  },
};

export const NativeWakeWordBridge = {
  async startService(porcupineKey?: string | null, keywordPath?: string | null): Promise<boolean> {
    if (!JarvisWakeWord) {
      throw new Error('Native wake-word service requires the custom Android development build.');
    }
    return JarvisWakeWord.startService(porcupineKey ?? null, keywordPath ?? null);
  },
  async stopService(): Promise<boolean> {
    if (!JarvisWakeWord) return false;
    return JarvisWakeWord.stopService();
  },
  async getStatus(): Promise<{ active: boolean; engine: string; micPermissionGranted: boolean }> {
    if (!JarvisWakeWord) {
      return { active: false, engine: 'unavailable', micPermissionGranted: false };
    }
    return JarvisWakeWord.getStatus();
  },
  async isIgnoringBatteryOptimizations(): Promise<boolean> {
    if (!JarvisWakeWord) return false;
    return JarvisWakeWord.isIgnoringBatteryOptimizations();
  },
  async requestIgnoreBatteryOptimizations(): Promise<boolean> {
    if (!JarvisWakeWord) return false;
    return JarvisWakeWord.requestIgnoreBatteryOptimizations();
  },
  async getConnectivityStatus(): Promise<{ isConnected: boolean; isWifi: boolean }> {
    if (!JarvisWakeWord) return { isConnected: true, isWifi: false };
    return JarvisWakeWord.getConnectivityStatus();
  },
};

export const NativeAlarmBridge = {
  async scheduleReminder(reminderJson: string): Promise<boolean> {
    if (!JarvisAlarm) return false;
    return JarvisAlarm.scheduleReminder(reminderJson);
  },
  async cancelReminder(reminderId: string, requestCode: number): Promise<boolean> {
    if (!JarvisAlarm) return false;
    return JarvisAlarm.cancelReminder(reminderId, requestCode);
  },
  async restoreAllReminders(): Promise<number> {
    if (!JarvisAlarm) return 0;
    return JarvisAlarm.restoreAllReminders();
  },
  async canScheduleExactAlarms(): Promise<boolean> {
    if (!JarvisAlarm) return true;
    return JarvisAlarm.canScheduleExactAlarms();
  },
  async openExactAlarmSettings(): Promise<boolean> {
    if (!JarvisAlarm) return false;
    return JarvisAlarm.openExactAlarmSettings();
  },
  async consumePendingNotificationActions(): Promise<PendingNotificationAction[]> {
    if (!JarvisAlarm) return [];
    return JarvisAlarm.consumePendingNotificationActions();
  },
};

export const NativeOcrBridge = {
  async extractTextFromImage(fileUri: string): Promise<{ text: string; blocksCount: number }> {
    if (!JarvisOcr) {
      throw new Error('ML Kit OCR module requires the custom Android development build.');
    }
    return JarvisOcr.extractTextFromImage(fileUri);
  },
  async extractTextFromPdf(
    fileUri: string,
    maxPages = 12
  ): Promise<{ text: string; pageCount: number; processedPages: number }> {
    if (!JarvisOcr) {
      throw new Error('ML Kit PDF OCR module requires the custom Android development build.');
    }
    return JarvisOcr.extractTextFromPdf(fileUri, maxPages);
  },
};

export const NativeShareBridge = {
  async getInitialSharedContent(): Promise<NativeShareRawPayload | null> {
    if (!JarvisShare) return null;
    return JarvisShare.getInitialSharedContent();
  },
};
