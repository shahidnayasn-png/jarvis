import {
  createReminderRecord,
  deleteReminderRecord,
  getReminderById,
  listReminders,
  logAutomation,
  updateReminderRecord,
} from '@/db/database';
import {
  isJarvisNativeAvailable,
  NativeAlarmBridge,
  requestNotificationPermission,
} from '@/native/JarvisNative';
import {
  ReminderPriority,
  ReminderRecord,
  ReminderRecurrence,
} from '@/types/jarvis';

export async function scheduleNativeReminderAlarm(reminder: ReminderRecord): Promise<void> {
  await requestNotificationPermission().catch(() => false);
  if (isJarvisNativeAvailable) {
    await NativeAlarmBridge.scheduleReminder(JSON.stringify(reminder));
  }
}

export async function createAndScheduleReminder(input: {
  title: string;
  notes?: string;
  dueAt: string;
  recurrence?: ReminderRecurrence;
  recurrenceIntervalDays?: number | null;
  priority?: ReminderPriority;
  relatedMemoryId?: string | null;
}): Promise<ReminderRecord> {
  const reminder = await createReminderRecord(input);
  await scheduleNativeReminderAlarm(reminder);
  return reminder;
}

export async function completeReminder(id: string): Promise<ReminderRecord | null> {
  const existing = await getReminderById(id);
  if (!existing) return null;

  if (existing.recurrence !== 'none') {
    const nextDue = computeNextDueDate(
      existing.dueAt,
      existing.recurrence,
      existing.recurrenceIntervalDays ?? 1
    );
    const updated = await updateReminderRecord(id, {
      dueAt: nextDue,
      status: 'pending',
      snoozedUntil: null,
    });
    if (updated) {
      await scheduleNativeReminderAlarm(updated);
      await logAutomation('reminder_recurred', 'success', `Advanced recurring reminder "${updated.title}"`);
    }
    return updated;
  }

  if (isJarvisNativeAvailable) {
    await NativeAlarmBridge.cancelReminder(existing.id, existing.alarmRequestCode).catch(() => undefined);
  }
  const updated = await updateReminderRecord(id, {
    status: 'completed',
    completedAt: new Date().toISOString(),
  });
  await logAutomation('reminder_completed', 'success', `Completed reminder "${existing.title}"`);
  return updated;
}

export async function snoozeReminder(id: string, minutes = 10): Promise<ReminderRecord | null> {
  const existing = await getReminderById(id);
  if (!existing) return null;
  const snoozeDate = new Date(Date.now() + minutes * 60 * 1000).toISOString();
  const updated = await updateReminderRecord(id, {
    dueAt: snoozeDate,
    snoozedUntil: snoozeDate,
    status: 'snoozed',
  });
  if (updated) {
    await scheduleNativeReminderAlarm(updated);
  }
  return updated;
}

export async function editReminder(
  id: string,
  updates: Partial<{
    title: string;
    notes: string;
    dueAt: string;
    recurrence: ReminderRecurrence;
    recurrenceIntervalDays: number | null;
    priority: ReminderPriority;
  }>
): Promise<ReminderRecord | null> {
  const updated = await updateReminderRecord(id, updates);
  if (updated && (updated.status === 'pending' || updated.status === 'snoozed')) {
    await scheduleNativeReminderAlarm(updated);
  }
  return updated;
}

export async function removeReminder(id: string): Promise<boolean> {
  const existing = await getReminderById(id);
  if (existing && isJarvisNativeAvailable) {
    await NativeAlarmBridge.cancelReminder(existing.id, existing.alarmRequestCode).catch(() => undefined);
  }
  return deleteReminderRecord(id);
}

export async function syncPendingNotificationActions(): Promise<number> {
  if (!isJarvisNativeAvailable) return 0;
  const actions = await NativeAlarmBridge.consumePendingNotificationActions();
  let synced = 0;
  for (const act of actions) {
    if (act.action === 'complete') {
      await updateReminderRecord(act.reminderId, {
        status: 'completed',
        completedAt: act.timestamp,
      });
      synced += 1;
    } else if (act.action === 'snooze' && act.nextDueAt) {
      await updateReminderRecord(act.reminderId, {
        status: 'snoozed',
        dueAt: act.nextDueAt,
        snoozedUntil: act.nextDueAt,
      });
      synced += 1;
    } else if (act.action === 'reschedule' && act.nextDueAt) {
      await updateReminderRecord(act.reminderId, {
        status: 'pending',
        dueAt: act.nextDueAt,
      });
      synced += 1;
    }
  }
  return synced;
}

export async function ensureAllPendingAlarmsScheduled(): Promise<void> {
  if (!isJarvisNativeAvailable) return;
  const pending = await listReminders('pending');
  for (const rem of pending) {
    await NativeAlarmBridge.scheduleReminder(JSON.stringify(rem)).catch(() => undefined);
  }
}

function computeNextDueDate(
  currentIso: string,
  recurrence: ReminderRecurrence,
  intervalDays: number
): string {
  const d = new Date(currentIso);
  const now = new Date();
  if (recurrence === 'daily') {
    do {
      d.setDate(d.getDate() + 1);
    } while (d <= now);
  } else if (recurrence === 'weekly') {
    do {
      d.setDate(d.getDate() + 7);
    } while (d <= now);
  } else if (recurrence === 'monthly') {
    do {
      d.setMonth(d.getMonth() + 1);
    } while (d <= now);
  } else if (recurrence === 'custom') {
    const step = Math.max(1, intervalDays);
    do {
      d.setDate(d.getDate() + step);
    } while (d <= now);
  }
  return d.toISOString();
}
