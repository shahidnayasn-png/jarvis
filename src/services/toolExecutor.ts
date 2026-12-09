import {
  createCustomCategory,
  deleteMemory,
  getDocumentById,
  getMemoryById,
  listCategories,
  listReminders,
  saveMemory,
  searchDocuments,
  searchMemories,
  updateMemory,
} from '@/db/database';
import { generateDailyBriefing } from '@/services/briefingService';
import { summarizeDocumentWithAi } from '@/services/documentService';
import {
  completeReminder,
  createAndScheduleReminder,
  editReminder,
  removeReminder,
} from '@/services/reminderService';
import {
  JarvisSettings,
  MemoryImportance,
  MemorySource,
  PendingConfirmation,
  ReminderPriority,
  ReminderRecurrence,
} from '@/types/jarvis';
import { parseNaturalDateTime } from '@/utils/dateParser';

export interface ToolExecutionOutcome {
  ok: boolean;
  data: Record<string, unknown>;
  referencedMemoryIds?: string[];
  pendingConfirmation?: PendingConfirmation;
}

export async function executeJarvisTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  context: {
    source: MemorySource;
    settings: JarvisSettings;
    isOnline: boolean;
  }
): Promise<ToolExecutionOutcome> {
  switch (toolName) {
    case 'save_memory': {
      const title = String(rawArgs.title || '').trim();
      const originalInput = String(rawArgs.original_input || rawArgs.content || title).trim();
      if (!title && !originalInput) {
        return { ok: false, data: { error: 'Cannot save an empty memory.' } };
      }

      const categoryName = rawArgs.category ? String(rawArgs.category) : 'General';
      const tags = Array.isArray(rawArgs.tags) ? rawArgs.tags.map(String) : [];
      const importance = (rawArgs.importance as MemoryImportance) || 'medium';
      const expiresAt = rawArgs.expires_at ? String(rawArgs.expires_at) : null;
      const reminderDate = rawArgs.reminder_date ? String(rawArgs.reminder_date) : null;

      const { memory, isDuplicate } = await saveMemory({
        title: title || originalInput.slice(0, 60),
        originalInput,
        structuredInfo: {
          summary: String(rawArgs.summary || title || originalInput),
          entities: Array.isArray(rawArgs.entities) ? rawArgs.entities.map(String) : [],
          amounts: Array.isArray(rawArgs.amounts)
            ? (rawArgs.amounts as Array<{ value: number; currency: string; item?: string }>)
            : undefined,
          dates: Array.isArray(rawArgs.dates)
            ? (rawArgs.dates as Array<{ label: string; date: string }>)
            : undefined,
        },
        categoryName,
        tags,
        importance,
        source: context.source,
        expiresAt,
        reminderDate,
      });

      return {
        ok: true,
        referencedMemoryIds: [memory.id],
        data: {
          saved: true,
          isDuplicate,
          memoryId: memory.id,
          title: memory.title,
          category: memory.categoryName,
          expiresAt: memory.expiresAt,
        },
      };
    }

    case 'search_memory': {
      const query = String(rawArgs.query || '').trim();
      const categoryName = rawArgs.category ? String(rawArgs.category) : undefined;
      const startDateIso = rawArgs.start_date ? String(rawArgs.start_date) : undefined;
      const endDateIso = rawArgs.end_date ? String(rawArgs.end_date) : undefined;
      const limit = typeof rawArgs.limit === 'number' ? rawArgs.limit : 8;

      const results = await searchMemories({
        query,
        categoryName,
        startDateIso,
        endDateIso,
        limit,
      });

      return {
        ok: true,
        referencedMemoryIds: results.map((r) => r.memory.id),
        data: {
          count: results.length,
          memories: results.map((r) => ({
            id: r.memory.id,
            title: r.memory.title,
            category: r.memory.categoryName,
            originalInput: r.memory.originalInput,
            summary: r.memory.structuredInfo.summary,
            createdAt: r.memory.createdAt,
            expiresAt: r.memory.expiresAt,
            tags: r.memory.tags,
            importance: r.memory.importance,
            score: r.score,
          })),
        },
      };
    }

    case 'update_memory': {
      const memoryId = String(rawArgs.memory_id || '').trim();
      if (!memoryId) {
        return { ok: false, data: { error: 'memory_id is required to update a memory.' } };
      }
      const existing = await getMemoryById(memoryId);
      if (!existing) {
        return { ok: false, data: { error: 'Memory not found.' } };
      }

      const updated = await updateMemory(memoryId, {
        title: rawArgs.title ? String(rawArgs.title) : undefined,
        originalInput: rawArgs.original_input ? String(rawArgs.original_input) : undefined,
        categoryName: rawArgs.category ? String(rawArgs.category) : undefined,
        tags: Array.isArray(rawArgs.tags) ? rawArgs.tags.map(String) : undefined,
        importance: rawArgs.importance ? (rawArgs.importance as MemoryImportance) : undefined,
        expiresAt: rawArgs.expires_at !== undefined ? (rawArgs.expires_at ? String(rawArgs.expires_at) : null) : undefined,
      });

      return {
        ok: Boolean(updated),
        referencedMemoryIds: updated ? [updated.id] : [],
        data: updated ? { updated: true, id: updated.id, title: updated.title } : { error: 'Update failed' },
      };
    }

    case 'delete_memory': {
      const memoryId = String(rawArgs.memory_id || '').trim();
      const confirmed = rawArgs.confirmed === true;
      const existing = memoryId ? await getMemoryById(memoryId) : null;

      if (!existing) {
        return { ok: false, data: { error: 'Memory not found.' } };
      }

      if (!confirmed) {
        return {
          ok: true,
          pendingConfirmation: {
            id: `confirm_del_${Date.now()}`,
            actionType: 'delete_memory',
            title: 'Confirm Memory Deletion',
            message: `Sir, please confirm you want me to permanently delete "${existing.title}".`,
            payload: { memoryId: existing.id, title: existing.title },
          },
          data: {
            requiresConfirmation: true,
            memoryId: existing.id,
            title: existing.title,
          },
        };
      }

      const deleted = await deleteMemory(existing.id);
      return {
        ok: deleted,
        data: { deleted, memoryId: existing.id, title: existing.title },
      };
    }

    case 'create_reminder': {
      const title = String(rawArgs.title || '').trim();
      if (!title) {
        return { ok: false, data: { error: 'Reminder title is required.' } };
      }

      let dueAt = rawArgs.due_at ? String(rawArgs.due_at) : null;
      let recurrence = (rawArgs.recurrence as ReminderRecurrence) || 'none';
      let intervalDays =
        typeof rawArgs.recurrence_interval_days === 'number'
          ? rawArgs.recurrence_interval_days
          : null;

      if (!dueAt && rawArgs.natural_datetime) {
        const parsed = parseNaturalDateTime(String(rawArgs.natural_datetime));
        dueAt = parsed.dueAt;
        if (parsed.recurrence !== 'none') recurrence = parsed.recurrence;
        if (parsed.recurrenceIntervalDays) intervalDays = parsed.recurrenceIntervalDays;
      }

      if (!dueAt || isNaN(new Date(dueAt).getTime())) {
        return {
          ok: false,
          data: {
            ambiguous: true,
            error: 'Could not determine exact reminder date/time. Ask the user to clarify.',
          },
        };
      }

      const reminder = await createAndScheduleReminder({
        title,
        notes: rawArgs.notes ? String(rawArgs.notes) : '',
        dueAt,
        recurrence,
        recurrenceIntervalDays: intervalDays,
        priority: (rawArgs.priority as ReminderPriority) || 'medium',
        relatedMemoryId: rawArgs.related_memory_id ? String(rawArgs.related_memory_id) : null,
      });

      return {
        ok: true,
        data: {
          created: true,
          reminderId: reminder.id,
          title: reminder.title,
          dueAt: reminder.dueAt,
          recurrence: reminder.recurrence,
        },
      };
    }

    case 'update_reminder': {
      const reminderId = String(rawArgs.reminder_id || '').trim();
      if (!reminderId) {
        return { ok: false, data: { error: 'reminder_id is required.' } };
      }
      if (rawArgs.status === 'completed') {
        const done = await completeReminder(reminderId);
        return {
          ok: Boolean(done),
          data: done ? { completed: true, id: done.id, title: done.title } : { error: 'Not found' },
        };
      }
      const updated = await editReminder(reminderId, {
        title: rawArgs.title ? String(rawArgs.title) : undefined,
        dueAt: rawArgs.due_at ? String(rawArgs.due_at) : undefined,
        recurrence: rawArgs.recurrence ? (rawArgs.recurrence as ReminderRecurrence) : undefined,
        priority: rawArgs.priority ? (rawArgs.priority as ReminderPriority) : undefined,
      });
      return {
        ok: Boolean(updated),
        data: updated ? { updated: true, id: updated.id, title: updated.title } : { error: 'Not found' },
      };
    }

    case 'delete_reminder': {
      const reminderId = String(rawArgs.reminder_id || '').trim();
      if (!reminderId) {
        return { ok: false, data: { error: 'reminder_id is required.' } };
      }
      const deleted = await removeReminder(reminderId);
      return { ok: deleted, data: { deleted, reminderId } };
    }

    case 'get_pending_tasks': {
      const reminders = await listReminders('pending');
      const snoozed = await listReminders('snoozed');
      const combined = [...reminders, ...snoozed].sort(
        (a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()
      );
      return {
        ok: true,
        data: {
          count: combined.length,
          tasks: combined.map((r) => ({
            id: r.id,
            title: r.title,
            dueAt: r.dueAt,
            recurrence: r.recurrence,
            priority: r.priority,
            status: r.status,
          })),
        },
      };
    }

    case 'get_daily_briefing': {
      const briefing = await generateDailyBriefing();
      return {
        ok: true,
        referencedMemoryIds: briefing.recentMemories.map((m) => m.id),
        data: {
          greeting: briefing.greeting,
          summary: briefing.spokenSummary,
          todaysCount: briefing.todaysReminders.length,
          overdueCount: briefing.overdueReminders.length,
          upcomingDeadlines: briefing.upcomingDeadlines,
        },
      };
    }

    case 'search_documents': {
      const query = String(rawArgs.query || '').trim();
      const docs = await searchDocuments(query);
      return {
        ok: true,
        data: {
          count: docs.length,
          documents: docs.slice(0, 6).map((d) => ({
            id: d.id,
            title: d.title,
            category: d.categoryName,
            expiryDate: d.expiryDate,
            extractedDates: d.extractedDates,
            summary: d.summary,
            excerpt: d.ocrText.slice(0, 800),
            isSensitive: d.isSensitive,
          })),
        },
      };
    }

    case 'summarize_document': {
      const docId = String(rawArgs.document_id || '').trim();
      const doc = docId ? await getDocumentById(docId) : null;
      if (!doc) {
        return { ok: false, data: { error: 'Document not found.' } };
      }
      const res = await summarizeDocumentWithAi(
        doc.id,
        context.settings,
        context.isOnline,
        rawArgs.consent_granted === true
      );
      if (res.requiresConsent) {
        return {
          ok: true,
          pendingConfirmation: {
            id: `confirm_doc_${Date.now()}`,
            actionType: 'send_sensitive_document_to_cloud',
            title: 'Sensitive Document Consent',
            message: `Sir, "${doc.title}" may contain sensitive information. Shall I send its text to the cloud AI for summarization, or keep it strictly local?`,
            payload: { documentId: doc.id },
          },
          data: { requiresConsent: true, localSummary: res.summary },
        };
      }
      return {
        ok: true,
        data: { summary: res.summary, usedCloud: res.usedCloud, title: doc.title },
      };
    }

    case 'categorize_memory': {
      const memoryId = String(rawArgs.memory_id || '').trim();
      const categoryName = String(rawArgs.category || 'General').trim();
      const cats = await listCategories();
      if (!cats.some((c) => c.name.toLowerCase() === categoryName.toLowerCase())) {
        await createCustomCategory(categoryName);
      }
      const updated = await updateMemory(memoryId, { categoryName });
      return {
        ok: Boolean(updated),
        referencedMemoryIds: updated ? [updated.id] : [],
        data: updated
          ? { updated: true, id: updated.id, category: updated.categoryName }
          : { error: 'Memory not found' },
      };
    }

    default:
      return { ok: false, data: { error: `Unknown tool: ${toolName}` } };
  }
}
