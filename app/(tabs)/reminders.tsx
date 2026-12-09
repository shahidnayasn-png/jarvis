import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassCard } from '@/components/GlassCard';
import { JARVIS_COLORS } from '@/constants/theme';
import { isJarvisNativeAvailable, NativeAlarmBridge } from '@/native/JarvisNative';
import { useJarvisStore } from '@/store/useJarvisStore';
import {
  ReminderPriority,
  ReminderRecord,
  ReminderRecurrence,
} from '@/types/jarvis';
import { formatFriendlyDateTime, parseNaturalDateTime } from '@/utils/dateParser';

type TabKey = 'today' | 'upcoming' | 'recurring' | 'completed';

export default function RemindersScreen() {
  const {
    reminders,
    addReminder,
    toggleCompleteReminder,
    snoozeExistingReminder,
    updateExistingReminder,
    deleteReminder,
  } = useJarvisStore();

  const [tab, setTab] = useState<TabKey>('today');
  const [canExactAlarm, setCanExactAlarm] = useState(true);

  // Modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [whenText, setWhenText] = useState('tomorrow at 9:00 AM');
  const [recurrence, setRecurrence] = useState<ReminderRecurrence>('none');
  const [intervalDays, setIntervalDays] = useState('3');
  const [priority, setPriority] = useState<ReminderPriority>('medium');

  useEffect(() => {
    if (isJarvisNativeAvailable) {
      void NativeAlarmBridge.canScheduleExactAlarms().then(setCanExactAlarm);
    }
  }, []);

  const filtered = useMemo(() => {
    const now = new Date();
    const endToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59,
      999
    );

    if (tab === 'completed') {
      return reminders.filter((r) => r.status === 'completed');
    }
    const active = reminders.filter((r) => r.status !== 'completed');
    if (tab === 'today') {
      return active.filter((r) => new Date(r.dueAt) <= endToday);
    }
    if (tab === 'recurring') {
      return active.filter((r) => r.recurrence !== 'none');
    }
    return active.filter((r) => new Date(r.dueAt) > endToday);
  }, [reminders, tab]);

  const openCreateModal = () => {
    setEditingId(null);
    setTitle('');
    setNotes('');
    setWhenText('tomorrow at 9:00 AM');
    setRecurrence('none');
    setIntervalDays('3');
    setPriority('medium');
    setModalVisible(true);
  };

  const openEditModal = (rem: ReminderRecord) => {
    setEditingId(rem.id);
    setTitle(rem.title);
    setNotes(rem.notes);
    setWhenText(rem.dueAt);
    setRecurrence(rem.recurrence);
    setIntervalDays(String(rem.recurrenceIntervalDays ?? 3));
    setPriority(rem.priority);
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!title.trim()) {
      Alert.alert('JARVIS', 'Sir, please provide a title for this reminder.');
      return;
    }

    let dueAtIso: string | null = null;
    const directDate = new Date(whenText.trim());
    if (!isNaN(directDate.getTime()) && whenText.includes('-')) {
      dueAtIso = directDate.toISOString();
    } else {
      const parsed = parseNaturalDateTime(whenText);
      dueAtIso = parsed.dueAt;
      if (recurrence === 'none' && parsed.recurrence !== 'none') {
        setRecurrence(parsed.recurrence);
      }
    }

    if (!dueAtIso) {
      Alert.alert(
        'Clarification Needed',
        'Sir, I could not determine a clear date/time from that phrase. Try e.g. "tomorrow at 9 AM" or "2026-12-25 10:00".'
      );
      return;
    }

    if (editingId) {
      await updateExistingReminder(editingId, {
        title: title.trim(),
        notes: notes.trim(),
        dueAt: dueAtIso,
        recurrence,
        priority,
      });
    } else {
      await addReminder({
        title: title.trim(),
        notes: notes.trim(),
        dueAt: dueAtIso,
        recurrence,
        recurrenceIntervalDays:
          recurrence === 'custom' ? Math.max(1, parseInt(intervalDays, 10) || 1) : null,
        priority,
      });
    }
    setModalVisible(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>REMINDER ENGINE</Text>
          <Text style={styles.subtitle}>
            Native AlarmManager + Boot Recovery
          </Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={openCreateModal}>
          <Ionicons name="add" size={20} color="#04101E" />
          <Text style={styles.addBtnText}>New</Text>
        </TouchableOpacity>
      </View>

      {!canExactAlarm && (
        <TouchableOpacity
          style={styles.alarmBanner}
          onPress={() => void NativeAlarmBridge.openExactAlarmSettings()}
        >
          <Ionicons name="warning-outline" size={16} color={JARVIS_COLORS.amber} />
          <Text style={styles.alarmBannerText}>
            Exact Alarm permission disabled. Tap to grant for pinpoint reminder delivery.
          </Text>
        </TouchableOpacity>
      )}

      {/* Tabs */}
      <View style={styles.tabsRow}>
        {(['today', 'upcoming', 'recurring', 'completed'] as const).map((key) => (
          <TouchableOpacity
            key={key}
            style={[styles.tabPill, tab === key && styles.tabPillActive]}
            onPress={() => setTab(key)}
          >
            <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>
              {key.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <GlassCard style={{ marginTop: 14 }}>
            <Text style={styles.emptyText}>
              No reminders in {tab}, Sir. Tap "New" or ask JARVIS to remind you.
            </Text>
          </GlassCard>
        }
        renderItem={({ item }) => (
          <GlassCard style={styles.remCard}>
            <View style={styles.remHeader}>
              <View style={styles.badges}>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{item.priority.toUpperCase()}</Text>
                </View>
                {item.recurrence !== 'none' && (
                  <View style={[styles.badge, { borderColor: JARVIS_COLORS.electricBlue }]}>
                    <Ionicons name="repeat" size={11} color={JARVIS_COLORS.cyanBright} />
                    <Text style={styles.badgeText}>
                      {item.recurrence === 'custom'
                        ? `EVERY ${item.recurrenceIntervalDays}D`
                        : item.recurrence.toUpperCase()}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.dueText}>{formatFriendlyDateTime(item.dueAt)}</Text>
            </View>

            <Text
              style={[
                styles.remTitle,
                item.status === 'completed' && styles.completedTitle,
              ]}
            >
              {item.title}
            </Text>
            {item.notes ? <Text style={styles.remNotes}>{item.notes}</Text> : null}

            <View style={styles.actionsRow}>
              {item.status !== 'completed' && (
                <>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => void toggleCompleteReminder(item.id)}
                  >
                    <Ionicons name="checkmark-circle-outline" size={16} color={JARVIS_COLORS.emerald} />
                    <Text style={[styles.actionText, { color: JARVIS_COLORS.emerald }]}>
                      Complete
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => void snoozeExistingReminder(item.id, 10)}
                  >
                    <Ionicons name="time-outline" size={16} color={JARVIS_COLORS.amber} />
                    <Text style={[styles.actionText, { color: JARVIS_COLORS.amber }]}>
                      Snooze 10m
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => openEditModal(item)}
                  >
                    <Ionicons name="create-outline" size={16} color={JARVIS_COLORS.cyan} />
                    <Text style={[styles.actionText, { color: JARVIS_COLORS.cyan }]}>Edit</Text>
                  </TouchableOpacity>
                </>
              )}

              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => void deleteReminder(item.id)}
              >
                <Ionicons name="trash-outline" size={16} color={JARVIS_COLORS.crimson} />
                <Text style={[styles.actionText, { color: JARVIS_COLORS.crimson }]}>Delete</Text>
              </TouchableOpacity>
            </View>
          </GlassCard>
        )}
      />

      {/* Create / Edit Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editingId ? 'Edit Reminder' : 'Schedule Reminder'}
            </Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Reminder title (e.g. Call friend)"
              placeholderTextColor={JARVIS_COLORS.textMuted}
              style={styles.input}
            />
            <TextInput
              value={whenText}
              onChangeText={setWhenText}
              placeholder="When (e.g. tomorrow at 9 AM, in 30 minutes, 2026-12-25 09:00)"
              placeholderTextColor={JARVIS_COLORS.textMuted}
              style={styles.input}
            />
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Optional notes..."
              placeholderTextColor={JARVIS_COLORS.textMuted}
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Recurrence</Text>
            <View style={styles.wrapRow}>
              {(['none', 'daily', 'weekly', 'monthly', 'custom'] as const).map((rec) => (
                <TouchableOpacity
                  key={rec}
                  style={[styles.tabPill, recurrence === rec && styles.tabPillActive]}
                  onPress={() => setRecurrence(rec)}
                >
                  <Text
                    style={[
                      styles.tabText,
                      recurrence === rec && styles.tabTextActive,
                    ]}
                  >
                    {rec.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {recurrence === 'custom' && (
              <TextInput
                value={intervalDays}
                onChangeText={setIntervalDays}
                keyboardType="number-pad"
                placeholder="Repeat every N days"
                placeholderTextColor={JARVIS_COLORS.textMuted}
                style={styles.input}
              />
            )}

            <Text style={styles.fieldLabel}>Priority</Text>
            <View style={styles.wrapRow}>
              {(['low', 'medium', 'high', 'urgent'] as const).map((p) => (
                <TouchableOpacity
                  key={p}
                  style={[styles.tabPill, priority === p && styles.tabPillActive]}
                  onPress={() => setPriority(p)}
                >
                  <Text
                    style={[
                      styles.tabText,
                      priority === p && styles.tabTextActive,
                    ]}
                  >
                    {p.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.outlineBtn}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.addBtn} onPress={() => void handleSave()}>
                <Text style={styles.addBtnText}>Schedule</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: JARVIS_COLORS.bgPrimary,
    paddingHorizontal: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  title: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  subtitle: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: JARVIS_COLORS.cyan,
  },
  addBtnText: {
    color: '#04101E',
    fontSize: 13,
    fontWeight: '800',
  },
  alarmBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.amber,
    backgroundColor: JARVIS_COLORS.amberSoft,
    marginBottom: 10,
  },
  alarmBannerText: {
    color: JARVIS_COLORS.amber,
    fontSize: 12,
    flex: 1,
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
    flexWrap: 'wrap',
  },
  wrapRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  tabPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    backgroundColor: JARVIS_COLORS.bgSecondary,
  },
  tabPillActive: {
    borderColor: JARVIS_COLORS.cyan,
    backgroundColor: JARVIS_COLORS.cyanSoft,
  },
  tabText: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  tabTextActive: {
    color: JARVIS_COLORS.cyanBright,
  },
  listContent: {
    paddingVertical: 10,
    gap: 12,
    paddingBottom: 28,
  },
  emptyText: {
    color: JARVIS_COLORS.textSecondary,
    textAlign: 'center',
    fontSize: 14,
  },
  remCard: {
    gap: 8,
  },
  remHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badges: {
    flexDirection: 'row',
    gap: 6,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    backgroundColor: JARVIS_COLORS.cyanSoft,
  },
  badgeText: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 10,
    fontWeight: '700',
  },
  dueText: {
    color: JARVIS_COLORS.cyan,
    fontSize: 12,
    fontWeight: '600',
  },
  remTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  completedTitle: {
    textDecorationLine: 'line-through',
    color: JARVIS_COLORS.textMuted,
  },
  remNotes: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 13,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(56,189,248,0.1)',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 14, 0.85)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: JARVIS_COLORS.bgElevated,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    padding: 18,
    gap: 12,
  },
  modalTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '800',
  },
  fieldLabel: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    backgroundColor: JARVIS_COLORS.bgPrimary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    color: JARVIS_COLORS.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  outlineBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  outlineBtnText: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
});
