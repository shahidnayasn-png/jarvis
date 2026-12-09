import * as Speech from 'expo-speech';
import {
  isJarvisNativeAvailable,
  NativeVoiceBridge,
  NativeVoiceInfo,
  voiceEmitter,
} from '@/native/JarvisNative';
import { getSecureValue } from '@/services/securityService';
import { JarvisSettings, VoiceConfig } from '@/types/jarvis';

export function sanitizeForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/#{1,6}\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function listJarvisVoices(): Promise<NativeVoiceInfo[]> {
  if (isJarvisNativeAvailable) {
    try {
      const nativeVoices = await NativeVoiceBridge.getAvailableVoices();
      if (nativeVoices.length > 0) return nativeVoices;
    } catch {
      // fallback below
    }
  }
  try {
    const expoVoices = await Speech.getAvailableVoicesAsync();
    return expoVoices
      .filter((v) => v.language.toLowerCase().startsWith('en'))
      .map((v) => ({
        name: v.identifier,
        locale: v.language,
        quality: 300,
        isNetworkRequired: false,
        maleScore: /male|daniel|arthur|george|ryan|gb/i.test(`${v.name} ${v.identifier}`) ? 50 : 0,
      }));
  } catch {
    return [];
  }
}

export async function stopJarvisSpeaking(): Promise<void> {
  if (isJarvisNativeAvailable) {
    await NativeVoiceBridge.stopSpeaking().catch(() => undefined);
  }
  await Speech.stop().catch(() => undefined);
}

export async function playWakeActivationChime(): Promise<void> {
  if (isJarvisNativeAvailable) {
    await NativeVoiceBridge.playActivationChime().catch(() => undefined);
  }
}

async function tryCloudExpressiveTts(
  spokenText: string,
  utteranceId: string,
  voice: VoiceConfig,
  settings: JarvisSettings
): Promise<boolean> {
  if (!settings.cloudAiEnabled) return false;
  if (voice.provider !== 'elevenlabs_proxy' && voice.provider !== 'google_cloud_proxy') {
    return false;
  }

  const proxyUrl = settings.backendProxyUrl.trim().replace(/\/+$/, '');
  const proxyToken = await getSecureValue('PROXY_AUTH_TOKEN');
  const elevenKey = await getSecureValue('ELEVENLABS_KEY');

  // Option A: Secure backend proxy (recommended, keeps keys off device)
  if (proxyUrl) {
    try {
      const endpoint =
        voice.provider === 'elevenlabs_proxy'
          ? `${proxyUrl}/api/tts/elevenlabs`
          : `${proxyUrl}/api/tts/google`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(proxyToken ? { Authorization: `Bearer ${proxyToken}` } : {}),
        },
        body: JSON.stringify({
          text: spokenText,
          voiceId: voice.voiceId,
          speed: voice.speed,
          pitch: voice.pitch,
          language: voice.language,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const data = (await res.json()) as { audioBase64?: string };
        if (data.audioBase64 && isJarvisNativeAvailable) {
          await NativeVoiceBridge.playBase64Audio(data.audioBase64, utteranceId, voice.volume);
          return true;
        }
      }
    } catch {
      // Fall back silently to Android native TTS
    }
  }

  // Option B: Direct user-configured ElevenLabs key in Android Keystore SecureStore
  if (voice.provider === 'elevenlabs_proxy' && elevenKey && isJarvisNativeAvailable) {
    try {
      const selectedVoiceId =
        voice.voiceId && voice.voiceId !== 'auto_deep_male'
          ? voice.voiceId
          : 'onwK4e9ZLuTAKqWW03F9'; // Daniel (deep British male)
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${selectedVoiceId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'xi-api-key': elevenKey,
        },
        body: JSON.stringify({
          text: spokenText,
          model_id: 'eleven_turbo_v2_5',
          voice_settings: {
            stability: 0.65,
            similarity_boost: 0.8,
            style: 0.25,
            use_speaker_boost: true,
          },
        }),
      });
      if (res.ok) {
        const buffer = await res.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        // btoa is available in Hermes/RN modern runtime
        const b64 = globalThis.btoa(binary);
        await NativeVoiceBridge.playBase64Audio(b64, utteranceId, voice.volume);
        return true;
      }
    } catch {
      // Fall back to Android native TTS
    }
  }

  return false;
}

export async function speakJarvisResponse(
  rawText: string,
  settings: JarvisSettings,
  isOnline: boolean,
  callbacks?: {
    onStart?: () => void;
    onDone?: () => void;
    onError?: (msg: string) => void;
  }
): Promise<void> {
  const spoken = sanitizeForSpeech(rawText);
  if (!spoken) {
    callbacks?.onDone?.();
    return;
  }

  const utteranceId = `jrv_${Date.now()}`;
  const voice = settings.voice;

  await stopJarvisSpeaking();

  if (isOnline) {
    const cloudPlayed = await tryCloudExpressiveTts(spoken, utteranceId, voice, settings);
    if (cloudPlayed) return;
  }

  // Fallback / default: Native Android deep male TTS
  if (isJarvisNativeAvailable) {
    try {
      callbacks?.onStart?.();
      await NativeVoiceBridge.speak(
        spoken,
        utteranceId,
        voice.pitch,
        voice.speed,
        voice.volume,
        voice.voiceId
      );
      return;
    } catch {
      // Fall through to expo-speech
    }
  }

  // Secondary fallback: expo-speech
  callbacks?.onStart?.();
  Speech.speak(spoken, {
    language: voice.language || 'en-GB',
    pitch: voice.pitch,
    rate: voice.speed,
    volume: voice.volume,
    voice:
      voice.voiceId && voice.voiceId !== 'auto_deep_male' ? voice.voiceId : undefined,
    onDone: () => callbacks?.onDone?.(),
    onStopped: () => callbacks?.onDone?.(),
    onError: (e) => callbacks?.onError?.(e.message || 'Speech output error'),
  });
}

export function subscribeVoiceEvents(handlers: {
  onSpeechReady?: () => void;
  onSpeechStart?: () => void;
  onSpeechRms?: (rms: number) => void;
  onSpeechPartial?: (text: string) => void;
  onSpeechResult?: (text: string, matches: string[]) => void;
  onSpeechError?: (code: number, message: string) => void;
  onSpeechEnd?: () => void;
  onTtsStart?: (utteranceId: string) => void;
  onTtsDone?: (utteranceId: string) => void;
  onTtsError?: (utteranceId: string, error: string) => void;
}): () => void {
  if (!voiceEmitter) return () => undefined;

  const subs = [
    voiceEmitter.addListener('JarvisSpeechReady', () => handlers.onSpeechReady?.()),
    voiceEmitter.addListener('JarvisSpeechStart', () => handlers.onSpeechStart?.()),
    voiceEmitter.addListener('JarvisSpeechRms', (raw: unknown) => {
      const e = raw as { rms: number };
      handlers.onSpeechRms?.(e.rms);
    }),
    voiceEmitter.addListener('JarvisSpeechPartial', (raw: unknown) => {
      const e = raw as { text: string };
      handlers.onSpeechPartial?.(e.text);
    }),
    voiceEmitter.addListener('JarvisSpeechResult', (raw: unknown) => {
      const e = raw as { text: string; matches?: string[] };
      handlers.onSpeechResult?.(e.text, e.matches ?? [e.text]);
    }),
    voiceEmitter.addListener('JarvisSpeechError', (raw: unknown) => {
      const e = raw as { code: number; message: string };
      handlers.onSpeechError?.(e.code, e.message);
    }),
    voiceEmitter.addListener('JarvisSpeechEnd', () => handlers.onSpeechEnd?.()),
    voiceEmitter.addListener('JarvisTtsStart', (raw: unknown) => {
      const e = raw as { utteranceId: string };
      handlers.onTtsStart?.(e.utteranceId);
    }),
    voiceEmitter.addListener('JarvisTtsDone', (raw: unknown) => {
      const e = raw as { utteranceId: string };
      handlers.onTtsDone?.(e.utteranceId);
    }),
    voiceEmitter.addListener('JarvisTtsError', (raw: unknown) => {
      const e = raw as { utteranceId: string; error: string };
      handlers.onTtsError?.(e.utteranceId, e.error);
    }),
  ];

  return () => {
    subs.forEach((s) => s.remove());
  };
}
