import { ExtractedDateItem, ReminderRecurrence } from '@/types/jarvis';

const MONTHS: Record<string, number> = {
  january: 0, jan: 0,
  february: 1, feb: 1,
  march: 2, mar: 2,
  april: 3, apr: 3,
  may: 4,
  june: 5, jun: 5,
  july: 6, jul: 6,
  august: 7, aug: 7,
  september: 8, sep: 8, sept: 8,
  october: 9, oct: 9,
  november: 10, nov: 10,
  december: 11, dec: 11,
};

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, thirty: 30,
};

export interface ParsedReminderSchedule {
  dueAt: string | null;
  recurrence: ReminderRecurrence;
  recurrenceIntervalDays: number | null;
  confidence: 'high' | 'medium' | 'low';
  ambiguousReason?: string;
}

export function extractTimeFromText(text: string): { hour: number; minute: number; found: boolean } {
  // Match e.g. "9 AM", "9:30 pm", "14:00", "at 7"
  const amPmMatch = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (amPmMatch) {
    let hour = parseInt(amPmMatch[1], 10);
    const minute = amPmMatch[2] ? parseInt(amPmMatch[2], 10) : 0;
    const meridiem = amPmMatch[3].toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return { hour, minute, found: true };
    }
  }

  const hhMmMatch = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (hhMmMatch) {
    return {
      hour: parseInt(hhMmMatch[1], 10),
      minute: parseInt(hhMmMatch[2], 10),
      found: true,
    };
  }

  if (/\bmorning\b/i.test(text)) return { hour: 9, minute: 0, found: true };
  if (/\bafternoon\b/i.test(text)) return { hour: 14, minute: 0, found: true };
  if (/\bevening\b/i.test(text)) return { hour: 18, minute: 30, found: true };
  if (/\bnight\b/i.test(text)) return { hour: 21, minute: 0, found: true };

  return { hour: 9, minute: 0, found: false };
}

export function parseRecurrenceFromText(text: string): {
  recurrence: ReminderRecurrence;
  intervalDays: number | null;
} {
  const lower = text.toLowerCase();
  if (/\b(every day|daily)\b/.test(lower)) return { recurrence: 'daily', intervalDays: 1 };
  if (/\b(every week|weekly)\b/.test(lower)) return { recurrence: 'weekly', intervalDays: 7 };
  if (/\b(every month|monthly)\b/.test(lower)) return { recurrence: 'monthly', intervalDays: null };

  const customDays = lower.match(/\bevery\s+(\d+)\s+days?\b/);
  if (customDays) {
    const days = Math.max(1, parseInt(customDays[1], 10));
    return { recurrence: 'custom', intervalDays: days };
  }
  return { recurrence: 'none', intervalDays: null };
}

export function parseNaturalDateTime(text: string, now = new Date()): ParsedReminderSchedule {
  const lower = text.toLowerCase();
  const { recurrence, intervalDays } = parseRecurrenceFromText(lower);
  const timeInfo = extractTimeFromText(lower);

  const setTime = (d: Date) => {
    d.setHours(timeInfo.hour, timeInfo.minute, 0, 0);
    return d;
  };

  // Relative minutes / hours
  const inMinutes = lower.match(/\bin\s+(\d+|one|two|three|five|ten|fifteen|thirty)\s+minutes?\b/);
  if (inMinutes) {
    const num = WORD_NUMBERS[inMinutes[1]] ?? parseInt(inMinutes[1], 10);
    const target = new Date(now.getTime() + num * 60 * 1000);
    return { dueAt: target.toISOString(), recurrence, recurrenceIntervalDays: intervalDays, confidence: 'high' };
  }

  const inHours = lower.match(/\bin\s+(\d+|one|two|three|four|five|six)\s+hours?\b/);
  if (inHours) {
    const num = WORD_NUMBERS[inHours[1]] ?? parseInt(inHours[1], 10);
    const target = new Date(now.getTime() + num * 3600 * 1000);
    return { dueAt: target.toISOString(), recurrence, recurrenceIntervalDays: intervalDays, confidence: 'high' };
  }

  if (/\btoday\b/.test(lower)) {
    const target = setTime(new Date(now));
    if (target.getTime() <= now.getTime() && !timeInfo.found) {
      target.setHours(now.getHours() + 1, 0, 0, 0);
    }
    return {
      dueAt: target.toISOString(),
      recurrence,
      recurrenceIntervalDays: intervalDays,
      confidence: timeInfo.found ? 'high' : 'medium',
    };
  }

  if (/\btomorrow\b/.test(lower)) {
    const target = new Date(now);
    target.setDate(target.getDate() + 1);
    setTime(target);
    return {
      dueAt: target.toISOString(),
      recurrence,
      recurrenceIntervalDays: intervalDays,
      confidence: timeInfo.found ? 'high' : 'medium',
    };
  }

  const inDays = lower.match(/\bin\s+(\d+|one|two|three|four|five|six|seven|ten)\s+days?\b/);
  if (inDays) {
    const num = WORD_NUMBERS[inDays[1]] ?? parseInt(inDays[1], 10);
    const target = new Date(now);
    target.setDate(target.getDate() + num);
    setTime(target);
    return { dueAt: target.toISOString(), recurrence, recurrenceIntervalDays: intervalDays, confidence: 'high' };
  }

  // Month + Day e.g. "March 20" or "20 March"
  const monthNamesPattern = Object.keys(MONTHS).join('|');
  const mdyRegex = new RegExp(`\\b(${monthNamesPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?\\b`, 'i');
  const dmyRegex = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNamesPattern})(?:,?\\s*(\\d{4}))?\\b`, 'i');

  const mdy = lower.match(mdyRegex);
  const dmy = lower.match(dmyRegex);

  if (mdy || dmy) {
    const monthName = (mdy ? mdy[1] : dmy![2]).toLowerCase();
    const day = parseInt(mdy ? mdy[2] : dmy![1], 10);
    const explicitYear = mdy?.[3] || dmy?.[3];
    let year = explicitYear ? parseInt(explicitYear, 10) : now.getFullYear();
    const month = MONTHS[monthName];
    let target = setTime(new Date(year, month, day));
    if (!explicitYear && target.getTime() < now.getTime() - 24 * 3600 * 1000) {
      target = setTime(new Date(year + 1, month, day));
    }

    // Check "X days before"
    const beforeMatch = lower.match(/\b(\d+|one|two|three|four|five|seven|ten)\s+days?\s+before\b/);
    if (beforeMatch) {
      const offset = WORD_NUMBERS[beforeMatch[1]] ?? parseInt(beforeMatch[1], 10);
      target.setDate(target.getDate() - offset);
    }

    return {
      dueAt: target.toISOString(),
      recurrence,
      recurrenceIntervalDays: intervalDays,
      confidence: 'high',
    };
  }

  // ISO date YYYY-MM-DD
  const isoMatch = lower.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    const target = setTime(
      new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10))
    );
    return { dueAt: target.toISOString(), recurrence, recurrenceIntervalDays: intervalDays, confidence: 'high' };
  }

  // Month-only e.g. "in January"
  const monthOnlyRegex = new RegExp(`\\b(?:in\\s+)?(${monthNamesPattern})\\b`, 'i');
  const monthOnly = lower.match(monthOnlyRegex);
  if (monthOnly) {
    const month = MONTHS[monthOnly[1].toLowerCase()];
    let year = now.getFullYear();
    if (month < now.getMonth()) year += 1;
    const target = setTime(new Date(year, month, 1));
    return {
      dueAt: target.toISOString(),
      recurrence,
      recurrenceIntervalDays: intervalDays,
      confidence: 'medium',
      ambiguousReason: `No specific day was mentioned for ${monthOnly[1]}; defaulting to the 1st.`,
    };
  }

  if (recurrence !== 'none') {
    const target = setTime(new Date(now));
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    return {
      dueAt: target.toISOString(),
      recurrence,
      recurrenceIntervalDays: intervalDays,
      confidence: 'medium',
    };
  }

  return {
    dueAt: null,
    recurrence,
    recurrenceIntervalDays: intervalDays,
    confidence: 'low',
    ambiguousReason: 'No clear date or time was found in your request.',
  };
}

export function extractDatesFromDocumentText(text: string): ExtractedDateItem[] {
  const results: ExtractedDateItem[] = [];
  const seen = new Set<string>();

  const pushDate = (label: string, date: Date, rawText: string) => {
    if (isNaN(date.getTime())) return;
    const isoDate = date.toISOString().split('T')[0];
    const key = `${isoDate}:${label}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ label, isoDate, rawText });
  };

  const inferLabel = (ctx: string): string => {
    const c = ctx.toLowerCase();
    if (c.includes('expir') || c.includes('valid thru') || c.includes('valid until')) return 'Expiry Date';
    if (c.includes('due') || c.includes('pay')) return 'Due Date';
    if (c.includes('renew')) return 'Renewal Date';
    if (c.includes('issue') || c.includes('issued')) return 'Issue Date';
    if (c.includes('birth') || c.includes('dob')) return 'Date of Birth';
    return 'Important Date';
  };

  // Match DD/MM/YYYY or DD-MM-YYYY
  const numericMatches = text.matchAll(/(.{0,25})(\b\d{1,2}[\/\-]\d{1,2}[\/\-](?:19|20)\d{2}\b)/g);
  for (const m of numericMatches) {
    const raw = m[2];
    const parts = raw.split(/[\/\-]/).map((p) => parseInt(p, 10));
    const [a, b, y] = parts;
    const day = a > 12 ? a : b > 12 ? b : a;
    const month = a > 12 ? b - 1 : b > 12 ? a - 1 : b - 1;
    pushDate(inferLabel(m[1]), new Date(y, month, day), raw);
  }

  // Match YYYY-MM-DD
  const isoMatches = text.matchAll(/(.{0,25})(\b(?:19|20)\d{2}-\d{1,2}-\d{1,2}\b)/g);
  for (const m of isoMatches) {
    const raw = m[2];
    const [y, mo, d] = raw.split('-').map((p) => parseInt(p, 10));
    pushDate(inferLabel(m[1]), new Date(y, mo - 1, d), raw);
  }

  // Match Month DD, YYYY or DD Month YYYY
  const monthNamesPattern = Object.keys(MONTHS).join('|');
  const namedRegex = new RegExp(
    `(.{0,25})\\b((?:${monthNamesPattern})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+(?:19|20)\\d{2}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${monthNamesPattern}),?\\s+(?:19|20)\\d{2})\\b`,
    'gi'
  );
  for (const m of text.matchAll(namedRegex)) {
    const raw = m[2];
    const parsed = new Date(raw.replace(/(st|nd|rd|th)/gi, ''));
    pushDate(inferLabel(m[1]), parsed, raw);
  }

  return results.slice(0, 15);
}

export function extractQueryDateRange(
  query: string,
  now = new Date()
): { startIso: string; endIso: string; label: string } | null {
  const lower = query.toLowerCase();

  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (/\byesterday\b/.test(lower)) {
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    return { startIso: startOfDay(d).toISOString(), endIso: endOfDay(d).toISOString(), label: 'yesterday' };
  }
  if (/\btoday\b/.test(lower)) {
    return { startIso: startOfDay(now).toISOString(), endIso: endOfDay(now).toISOString(), label: 'today' };
  }
  if (/\btomorrow\b/.test(lower)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    return { startIso: startOfDay(d).toISOString(), endIso: endOfDay(d).toISOString(), label: 'tomorrow' };
  }
  if (/\blast month\b/.test(lower)) {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    return { startIso: start.toISOString(), endIso: end.toISOString(), label: 'last month' };
  }
  if (/\bthis month\b/.test(lower)) {
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    return { startIso: start.toISOString(), endIso: end.toISOString(), label: 'this month' };
  }
  if (/\blast week\b/.test(lower)) {
    const end = endOfDay(now);
    const start = startOfDay(new Date(now.getTime() - 7 * 86400000));
    return { startIso: start.toISOString(), endIso: end.toISOString(), label: 'last week' };
  }
  return null;
}

export function formatFriendlyDateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatFriendlyDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
