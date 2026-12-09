import { listDocuments, listMemories, listReminders } from '@/db/database';
import { DocumentRecord, MemoryRecord, ReminderRecord } from '@/types/jarvis';
import { formatFriendlyDate, formatFriendlyDateTime } from '@/utils/dateParser';

export interface DailyBriefingData {
  greeting: string;
  spokenSummary: string;
  todaysReminders: ReminderRecord[];
  overdueReminders: ReminderRecord[];
  upcomingDeadlines: Array<{
    id: string;
    title: string;
    date: string;
    source: 'reminder' | 'memory' | 'document';
  }>;
  recentMemories: MemoryRecord[];
  pendingTasksCount: number;
}

export function getTimeOfDayGreeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning, Sir.';
  if (h < 17) return 'Good afternoon, Sir.';
  return 'Good evening, Sir.';
}

export async function generateDailyBriefing(now = new Date()): Promise<DailyBriefingData> {
  const [reminders, memories, documents] = await Promise.all([
    listReminders('pending'),
    listMemories({ limit: 8 }),
    listDocuments(),
  ]);

  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const nextWeek = new Date(now.getTime() + 7 * 86400000);

  const overdueReminders = reminders.filter((r) => new Date(r.dueAt) < startToday);
  const todaysReminders = reminders.filter((r) => {
    const d = new Date(r.dueAt);
    return d >= startToday && d <= endToday;
  });

  const upcomingDeadlines: DailyBriefingData['upcomingDeadlines'] = [];

  for (const r of reminders) {
    const d = new Date(r.dueAt);
    if (d > endToday && d <= nextWeek) {
      upcomingDeadlines.push({
        id: r.id,
        title: r.title,
        date: r.dueAt,
        source: 'reminder',
      });
    }
  }

  for (const m of memories) {
    if (m.expiresAt) {
      const d = new Date(m.expiresAt);
      if (d >= startToday && d <= new Date(now.getTime() + 30 * 86400000)) {
        upcomingDeadlines.push({
          id: m.id,
          title: `${m.title} (expires)`,
          date: m.expiresAt,
          source: 'memory',
        });
      }
    }
  }

  for (const doc of documents) {
    if (doc.expiryDate) {
      const d = new Date(doc.expiryDate);
      if (d >= startToday && d <= new Date(now.getTime() + 45 * 86400000)) {
        upcomingDeadlines.push({
          id: doc.id,
          title: `${doc.title} expiry`,
          date: doc.expiryDate,
          source: 'document',
        });
      }
    }
  }

  upcomingDeadlines.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const greeting = getTimeOfDayGreeting(now);
  const parts: string[] = [greeting];

  const todayCount = todaysReminders.length;
  const overdueCount = overdueReminders.length;
  const upcomingCount = upcomingDeadlines.length;

  if (todayCount === 0 && overdueCount === 0) {
    parts.push('You have no pending tasks scheduled for today.');
  } else {
    const taskBits: string[] = [];
    if (todayCount > 0) {
      taskBits.push(`${todayCount} ${todayCount === 1 ? 'reminder' : 'reminders'} scheduled today`);
    }
    if (overdueCount > 0) {
      taskBits.push(`${overdueCount} overdue ${overdueCount === 1 ? 'task' : 'tasks'}`);
    }
    parts.push(`You have ${taskBits.join(' and ')}.`);
  }

  if (todaysReminders.length > 0) {
    const first = todaysReminders[0];
    parts.push(`Your next item is "${first.title}" at ${formatFriendlyDateTime(first.dueAt)}.`);
  }

  if (upcomingCount > 0) {
    const nextDeadline = upcomingDeadlines[0];
    parts.push(
      `Upcoming deadline: ${nextDeadline.title} on ${formatFriendlyDate(nextDeadline.date)}.`
    );
  }

  if (memories.length > 0) {
    parts.push(
      `You have ${memories.length} recent ${memories.length === 1 ? 'memory' : 'memories'} stored, most recently "${memories[0].title}".`
    );
  }

  parts.push('Would you like me to review your schedule in detail?');

  return {
    greeting,
    spokenSummary: parts.join(' '),
    todaysReminders,
    overdueReminders,
    upcomingDeadlines: upcomingDeadlines.slice(0, 6),
    recentMemories: memories.slice(0, 5),
    pendingTasksCount: reminders.length,
  };
}
