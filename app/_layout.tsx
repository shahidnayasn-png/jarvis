import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GlobalOverlays } from '@/components/GlobalOverlays';
import { JARVIS_COLORS } from '@/constants/theme';
import {
  NativeShareBridge,
  shareEmitter,
  wakeWordEmitter,
} from '@/native/JarvisNative';
import { analyzeSharedPayload } from '@/services/shareService';
import { subscribeVoiceEvents } from '@/services/voiceService';
import { useJarvisStore } from '@/store/useJarvisStore';

export default function RootLayout() {
  const router = useRouter();
  const {
    initialize,
    refreshConnectivity,
    refreshAllData,
    handleSpeechPartial,
    handleSpeechRms,
    handleSpeechResult,
    handleSpeechError,
    startVoiceListening,
    setWakeWordStatus,
    setPendingShare,
  } = useJarvisStore();

  useEffect(() => {
    void initialize();

    const unsubVoice = subscribeVoiceEvents({
      onSpeechPartial: (text) => handleSpeechPartial(text),
      onSpeechRms: (rms) => handleSpeechRms(rms),
      onSpeechResult: (text) => void handleSpeechResult(text, 'voice'),
      onSpeechError: (code, msg) => handleSpeechError(code, msg),
      onTtsStart: () => useJarvisStore.setState({ orbState: 'speaking' }),
      onTtsDone: () => {
        if (useJarvisStore.getState().orbState === 'speaking') {
          useJarvisStore.setState({ orbState: 'idle' });
        }
      },
      onTtsError: (_id, error) => useJarvisStore.setState({ orbState: 'error', lastError: error }),
    });

    const wakeSub = wakeWordEmitter?.addListener('JarvisWakeWordDetected', () => {
      router.push('/voice');
      void startVoiceListening(true);
    });

    const wakeStatusSub = wakeWordEmitter?.addListener(
      'JarvisWakeWordStatus',
      (raw: unknown) => {
        const e = raw as { active: boolean; engine: string; reason?: string };
        setWakeWordStatus(e.active, e.engine, e.reason);
      }
    );

    const shareSub = shareEmitter?.addListener('JarvisSharedContentReceived', (raw) => {
      if (raw) {
        setPendingShare(analyzeSharedPayload(raw));
      }
    });

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshConnectivity();
        void refreshAllData();
        void NativeShareBridge.getInitialSharedContent().then((raw) => {
          if (raw) setPendingShare(analyzeSharedPayload(raw));
        });
      }
    });

    return () => {
      unsubVoice();
      wakeSub?.remove();
      wakeStatusSub?.remove();
      shareSub?.remove();
      appStateSub.remove();
    };
  }, [
    initialize,
    refreshConnectivity,
    refreshAllData,
    handleSpeechPartial,
    handleSpeechRms,
    handleSpeechResult,
    handleSpeechError,
    startVoiceListening,
    setWakeWordStatus,
    setPendingShare,
    router,
  ]);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: JARVIS_COLORS.bgPrimary }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: JARVIS_COLORS.bgPrimary },
            animation: 'fade',
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="voice"
            options={{
              presentation: 'fullScreenModal',
              animation: 'slide_from_bottom',
            }}
          />
        </Stack>
        <GlobalOverlays />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
