import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassCard } from '@/components/GlassCard';
import { JarvisLogo } from '@/components/JarvisLogo';
import { JarvisOrb } from '@/components/JarvisOrb';
import { StatusPill } from '@/components/StatusPill';
import { JARVIS_COLORS } from '@/constants/theme';
import { getTimeOfDayGreeting } from '@/services/briefingService';
import { useJarvisStore } from '@/store/useJarvisStore';
import { formatFriendlyDateTime } from '@/utils/dateParser';

export default function HomeDashboardScreen() {
  const router = useRouter();
  const [now, setNow] = useState(() => new Date());

  const {
    isOnline,
    orbState,
    rmsLevel,
    liveTranscript,
    lastAssistantReply,
    statusBanner,
    lastError,
    wakeWordActive,
    memories,
    reminders,
    briefing,
    startVoiceListening,
    stopVoiceListening,
    stopSpeaking,
    speakBriefing,
    toggleWakeWordService,
  } = useJarvisStore();

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  const pendingReminders = reminders
    .filter((r) => r.status === 'pending' || r.status === 'snoozed')
    .slice(0, 3);
  const recentMemories = memories.slice(0, 3);

  const handleOrbPress = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    if (orbState === 'listening') {
      await stopVoiceListening();
    } else if (orbState === 'speaking') {
      await stopSpeaking();
      await startVoiceListening(false);
    } else {
      router.push('/voice');
      await startVoiceListening(false);
    }
  };

  const formattedDate = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
  const formattedTime = now.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Top HUD Bar */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <JarvisLogo size={34} />
            <View>
              <Text style={styles.brandName}>J.A.R.V.I.S.</Text>
              <Text style={styles.dateText}>
                {formattedDate} • {formattedTime}
              </Text>
            </View>
          </View>
          <StatusPill
            isOnline={isOnline}
            micActive={orbState === 'listening'}
            wakeWordActive={wakeWordActive}
            onStopMic={() => {
              if (orbState === 'listening') void stopVoiceListening();
              if (wakeWordActive) void toggleWakeWordService(false);
            }}
          />
        </View>

        {/* Greeting */}
        <View style={styles.greetingWrap}>
          <Text style={styles.greeting}>{getTimeOfDayGreeting(now)}</Text>
          <Text style={styles.subGreeting} numberOfLines={2}>
            {orbState === 'listening'
              ? liveTranscript || 'Listening for your command, Sir...'
              : lastAssistantReply}
          </Text>
        </View>

        {statusBanner ? (
          <View style={styles.banner}>
            <Ionicons name="information-circle-outline" size={16} color={JARVIS_COLORS.amber} />
            <Text style={styles.bannerText}>{statusBanner}</Text>
          </View>
        ) : null}

        {lastError ? (
          <View style={[styles.banner, { borderColor: JARVIS_COLORS.crimson }]}>
            <Ionicons name="alert-circle-outline" size={16} color={JARVIS_COLORS.crimson} />
            <Text style={[styles.bannerText, { color: '#FCA5A5' }]}>{lastError}</Text>
          </View>
        ) : null}

        {/* Central JARVIS Orb */}
        <View style={styles.orbSection}>
          <JarvisOrb
            state={orbState}
            rmsLevel={rmsLevel}
            size={220}
            onPress={() => void handleOrbPress()}
          />
          <View style={styles.micControls}>
            <TouchableOpacity
              style={[
                styles.micPrimaryBtn,
                orbState === 'listening' && styles.micListeningBtn,
              ]}
              onPress={() => void handleOrbPress()}
            >
              <Ionicons
                name={orbState === 'listening' ? 'stop-circle-outline' : 'mic'}
                size={20}
                color="#04101E"
              />
              <Text style={styles.micPrimaryText}>
                {orbState === 'listening'
                  ? 'Stop Listening'
                  : orbState === 'speaking'
                  ? 'Interrupt & Speak'
                  : 'Activate Voice'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.consoleBtn}
              onPress={() => router.push('/voice')}
            >
              <Ionicons name="pulse" size={18} color={JARVIS_COLORS.cyan} />
              <Text style={styles.consoleBtnText}>Voice Console</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Quick Actions */}
        <View style={styles.quickGrid}>
          <TouchableOpacity
            style={styles.quickBtn}
            onPress={() => router.push('/(tabs)/chat')}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={20} color={JARVIS_COLORS.cyan} />
            <Text style={styles.quickLabel}>AI Chat</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickBtn}
            onPress={() => router.push('/(tabs)/memories')}
          >
            <Ionicons name="add-circle-outline" size={20} color={JARVIS_COLORS.cyan} />
            <Text style={styles.quickLabel}>Memories</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickBtn}
            onPress={() => router.push('/(tabs)/reminders')}
          >
            <Ionicons name="alarm-outline" size={20} color={JARVIS_COLORS.cyan} />
            <Text style={styles.quickLabel}>Reminders</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickBtn}
            onPress={() => router.push('/(tabs)/documents')}
          >
            <Ionicons name="scan-outline" size={20} color={JARVIS_COLORS.cyan} />
            <Text style={styles.quickLabel}>Scan Doc</Text>
          </TouchableOpacity>
        </View>

        {/* Daily Briefing */}
        <GlassCard highlight style={styles.sectionCard}>
          <View style={styles.cardHeader}>
            <View style={styles.cardTitleRow}>
              <Ionicons name="sunny-outline" size={18} color={JARVIS_COLORS.cyanBright} />
              <Text style={styles.cardTitle}>Daily Briefing</Text>
            </View>
            <TouchableOpacity
              style={styles.smallActionBtn}
              onPress={() =>
                orbState === 'speaking' ? void stopSpeaking() : void speakBriefing()
              }
            >
              <Ionicons
                name={orbState === 'speaking' ? 'volume-mute' : 'volume-high'}
                size={15}
                color={JARVIS_COLORS.cyanBright}
              />
              <Text style={styles.smallActionText}>
                {orbState === 'speaking' ? 'Stop' : 'Speak'}
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.briefingText}>
            {briefing?.spokenSummary ||
              'Good day, Sir. Your briefing is ready whenever you wish to review it.'}
          </Text>
          <View style={styles.metricsRow}>
            <View style={styles.metricPill}>
              <Text style={styles.metricNum}>{briefing?.todaysReminders.length ?? 0}</Text>
              <Text style={styles.metricLabel}>Today</Text>
            </View>
            <View style={styles.metricPill}>
              <Text style={styles.metricNum}>{briefing?.pendingTasksCount ?? 0}</Text>
              <Text style={styles.metricLabel}>Pending</Text>
            </View>
            <View style={styles.metricPill}>
              <Text style={styles.metricNum}>{memories.length}</Text>
              <Text style={styles.metricLabel}>Memories</Text>
            </View>
          </View>
        </GlassCard>

        {/* Upcoming Reminders */}
        <GlassCard style={styles.sectionCard}>
          <View style={styles.cardHeader}>
            <View style={styles.cardTitleRow}>
              <Ionicons name="notifications-outline" size={18} color={JARVIS_COLORS.cyan} />
              <Text style={styles.cardTitle}>Upcoming Reminders</Text>
            </View>
            <TouchableOpacity onPress={() => router.push('/(tabs)/reminders')}>
              <Text style={styles.linkText}>View All</Text>
            </TouchableOpacity>
          </View>
          {pendingReminders.length === 0 ? (
            <Text style={styles.emptyText}>No pending reminders scheduled, Sir.</Text>
          ) : (
            pendingReminders.map((rem) => (
              <TouchableOpacity
                key={rem.id}
                style={styles.listRow}
                onPress={() => router.push('/(tabs)/reminders')}
              >
                <View style={styles.listDot} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.listTitle}>{rem.title}</Text>
                  <Text style={styles.listMeta}>{formatFriendlyDateTime(rem.dueAt)}</Text>
                </View>
                <Text style={styles.badgeText}>{rem.priority.toUpperCase()}</Text>
              </TouchableOpacity>
            ))
          )}
        </GlassCard>

        {/* Recent Memories */}
        <GlassCard style={styles.sectionCard}>
          <View style={styles.cardHeader}>
            <View style={styles.cardTitleRow}>
              <Ionicons name="sparkles-outline" size={18} color={JARVIS_COLORS.cyan} />
              <Text style={styles.cardTitle}>Recent Memories</Text>
            </View>
            <TouchableOpacity onPress={() => router.push('/(tabs)/memories')}>
              <Text style={styles.linkText}>Library</Text>
            </TouchableOpacity>
          </View>
          {recentMemories.length === 0 ? (
            <Text style={styles.emptyText}>
              No memories stored yet. Say "Jarvis, remember..." or tap Memories to save one.
            </Text>
          ) : (
            recentMemories.map((mem) => (
              <TouchableOpacity
                key={mem.id}
                style={styles.listRow}
                onPress={() => router.push('/(tabs)/memories')}
              >
                <View style={[styles.listDot, { backgroundColor: JARVIS_COLORS.electricBlue }]} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.listTitle} numberOfLines={1}>
                    {mem.title}
                  </Text>
                  <Text style={styles.listMeta} numberOfLines={1}>
                    {mem.categoryName} • {mem.source}
                  </Text>
                </View>
              </TouchableOpacity>
            ))
          )}
        </GlassCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: JARVIS_COLORS.bgPrimary,
  },
  scroll: {
    padding: 18,
    paddingBottom: 34,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandName: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 2.2,
  },
  dateText: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 11,
  },
  greetingWrap: {
    gap: 4,
  },
  greeting: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 24,
    fontWeight: '700',
  },
  subGreeting: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.4)',
    backgroundColor: JARVIS_COLORS.amberSoft,
  },
  bannerText: {
    color: JARVIS_COLORS.amber,
    fontSize: 12,
    flex: 1,
  },
  orbSection: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    gap: 16,
  },
  micControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  micPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: JARVIS_COLORS.cyan,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
  },
  micListeningBtn: {
    backgroundColor: JARVIS_COLORS.amber,
  },
  micPrimaryText: {
    color: '#04101E',
    fontWeight: '800',
    fontSize: 14,
  },
  consoleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    backgroundColor: JARVIS_COLORS.bgElevated,
  },
  consoleBtnText: {
    color: JARVIS_COLORS.cyanBright,
    fontWeight: '600',
    fontSize: 13,
  },
  quickGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: JARVIS_COLORS.bgGlass,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  quickLabel: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  sectionCard: {
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  smallActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: JARVIS_COLORS.cyanSoft,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
  },
  smallActionText: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 12,
    fontWeight: '700',
  },
  briefingText: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metricPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: JARVIS_COLORS.bgPrimary,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  metricNum: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 18,
    fontWeight: '800',
  },
  metricLabel: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
  },
  linkText: {
    color: JARVIS_COLORS.cyan,
    fontSize: 12,
    fontWeight: '600',
  },
  emptyText: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 13,
    lineHeight: 19,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(56,189,248,0.08)',
  },
  listDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: JARVIS_COLORS.cyan,
  },
  listTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  listMeta: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 12,
  },
  badgeText: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 10,
    fontWeight: '700',
  },
});
