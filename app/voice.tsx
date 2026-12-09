import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassCard } from '@/components/GlassCard';
import { JarvisLogo } from '@/components/JarvisLogo';
import { JarvisOrb } from '@/components/JarvisOrb';
import { SoundWaveVisualizer } from '@/components/SoundWaveVisualizer';
import { StatusPill } from '@/components/StatusPill';
import { JARVIS_COLORS } from '@/constants/theme';
import { useJarvisStore } from '@/store/useJarvisStore';

export default function VoiceAssistantScreen() {
  const router = useRouter();
  const {
    isOnline,
    orbState,
    rmsLevel,
    liveTranscript,
    lastAssistantReply,
    lastError,
    wakeWordActive,
    voiceMessages,
    startVoiceListening,
    stopVoiceListening,
    stopSpeaking,
    clearChatHistory,
  } = useJarvisStore();

  const handleMicPress = async () => {
    if (orbState === 'listening') {
      await stopVoiceListening();
    } else {
      await startVoiceListening(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.identityRow}>
          <JarvisLogo size={30} />
          <View>
            <Text style={styles.title}>JARVIS VOICE CORE</Text>
            <Text style={styles.subtitle}>Natural Speech Interface</Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => void clearChatHistory('voice')}
          >
            <Ionicons name="trash-outline" size={18} color={JARVIS_COLORS.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => router.back()}>
            <Ionicons name="close" size={20} color={JARVIS_COLORS.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.statusRow}>
        <StatusPill
          isOnline={isOnline}
          micActive={orbState === 'listening'}
          wakeWordActive={wakeWordActive}
        />
      </View>

      {/* Orb + Sound Waves */}
      <View style={styles.orbWrap}>
        <JarvisOrb
          state={orbState}
          rmsLevel={rmsLevel}
          size={170}
          onPress={() => void handleMicPress()}
        />
        <SoundWaveVisualizer orbState={orbState} rmsLevel={rmsLevel} />
      </View>

      {/* Live Speech Transcription & Response */}
      <GlassCard highlight style={styles.transcriptCard}>
        <Text style={styles.label}>
          {orbState === 'listening' ? 'LIVE TRANSCRIPTION' : 'LATEST EXCHANGE'}
        </Text>
        <Text style={styles.transcriptText}>
          {liveTranscript
            ? `"${liveTranscript}"`
            : orbState === 'listening'
            ? 'Listening, Sir...'
            : 'Tap the microphone or say "Jarvis" when wake listening is active.'}
        </Text>
        <View style={styles.divider} />
        <Text style={styles.label}>JARVIS</Text>
        <Text style={styles.replyText}>{lastAssistantReply}</Text>
        {lastError ? <Text style={styles.errorText}>{lastError}</Text> : null}
      </GlassCard>

      {/* Voice Controls */}
      <View style={styles.controlsRow}>
        <TouchableOpacity
          style={[
            styles.primaryMicBtn,
            orbState === 'listening' && styles.listeningBtn,
          ]}
          onPress={() => void handleMicPress()}
        >
          <Ionicons
            name={orbState === 'listening' ? 'stop' : 'mic'}
            size={22}
            color="#04101E"
          />
          <Text style={styles.primaryMicText}>
            {orbState === 'listening'
              ? 'Finish Speaking'
              : orbState === 'speaking'
              ? 'Interrupt & Speak'
              : 'Speak Now'}
          </Text>
        </TouchableOpacity>

        {orbState === 'speaking' && (
          <TouchableOpacity
            style={styles.stopSpeakBtn}
            onPress={() => void stopSpeaking()}
          >
            <Ionicons name="volume-mute" size={20} color={JARVIS_COLORS.crimson} />
            <Text style={styles.stopSpeakText}>Stop Speaking</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Voice History */}
      <View style={styles.historyWrap}>
        <Text style={styles.historyTitle}>Voice History</Text>
        <FlatList
          data={[...voiceMessages].reverse()}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
          ListEmptyComponent={
            <Text style={styles.emptyHistory}>No voice commands recorded yet, Sir.</Text>
          }
          renderItem={({ item }) => (
            <View
              style={[
                styles.msgBubble,
                item.role === 'user' ? styles.userBubble : styles.assistantBubble,
              ]}
            >
              <Text style={styles.msgRole}>
                {item.role === 'user' ? 'YOU' : 'JARVIS'}
              </Text>
              <Text style={styles.msgText}>{item.content}</Text>
            </View>
          )}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: JARVIS_COLORS.bgPrimary,
    paddingHorizontal: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  subtitle: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: JARVIS_COLORS.bgElevated,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  statusRow: {
    alignItems: 'center',
    marginBottom: 4,
  },
  orbWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginVertical: 4,
  },
  transcriptCard: {
    gap: 6,
  },
  label: {
    color: JARVIS_COLORS.cyan,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  transcriptText: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 14,
    lineHeight: 20,
    fontStyle: 'italic',
  },
  divider: {
    height: 1,
    backgroundColor: JARVIS_COLORS.borderSubtle,
    marginVertical: 4,
  },
  replyText: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
  },
  errorText: {
    color: JARVIS_COLORS.crimson,
    fontSize: 12,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginVertical: 14,
  },
  primaryMicBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: JARVIS_COLORS.cyan,
    paddingHorizontal: 22,
    paddingVertical: 13,
    borderRadius: 999,
  },
  listeningBtn: {
    backgroundColor: JARVIS_COLORS.amber,
  },
  primaryMicText: {
    color: '#04101E',
    fontSize: 15,
    fontWeight: '800',
  },
  stopSpeakBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.5)',
    backgroundColor: JARVIS_COLORS.crimsonSoft,
  },
  stopSpeakText: {
    color: '#FCA5A5',
    fontWeight: '700',
    fontSize: 13,
  },
  historyWrap: {
    flex: 1,
    gap: 8,
  },
  historyTitle: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
  },
  emptyHistory: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 13,
  },
  msgBubble: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  userBubble: {
    backgroundColor: 'rgba(29, 142, 255, 0.12)',
    borderColor: 'rgba(56, 189, 248, 0.28)',
  },
  assistantBubble: {
    backgroundColor: JARVIS_COLORS.bgGlass,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  msgRole: {
    color: JARVIS_COLORS.cyan,
    fontSize: 10,
    fontWeight: '800',
    marginBottom: 3,
  },
  msgText: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 19,
  },
});
