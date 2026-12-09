import { listCategories, listMemories, listReminders, searchDocuments, searchMemories } from '@/db/database';
import { getSecureValue } from '@/services/securityService';
import { executeJarvisTool } from '@/services/toolExecutor';
import {
  ConversationMessage,
  JarvisSettings,
  MemorySource,
  PendingConfirmation,
} from '@/types/jarvis';
import {
  extractQueryDateRange,
  formatFriendlyDate,
  formatFriendlyDateTime,
  parseNaturalDateTime,
} from '@/utils/dateParser';

export interface JarvisAiResponse {
  reply: string;
  usedCloud: boolean;
  offlineNotice?: string;
  toolCalls: Array<{ name: string; args: Record<string, unknown>; status: string }>;
  referencedMemoryIds: string[];
  pendingConfirmation?: PendingConfirmation;
}

const GEMINI_FUNCTION_DECLARATIONS = [
  {
    name: 'save_memory',
    description:
      'Save a structured personal memory ONLY when the user explicitly asks to remember/save something, or logs an explicit personal record when auto-save is enabled. Never call on casual chat.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Short descriptive title of the memory.' },
        original_input: { type: 'STRING', description: 'Original user statement.' },
        summary: { type: 'STRING', description: 'Clean structured summary.' },
        category: {
          type: 'STRING',
          description:
            'One of: Personal, Work, Finance, Education, Projects, Documents, Entertainment, Health and fitness, Travel, Ideas, Reminders, General, or custom.',
        },
        tags: { type: 'ARRAY', items: { type: 'STRING' } },
        importance: { type: 'STRING', enum: ['low', 'medium', 'high', 'critical'] },
        expires_at: { type: 'STRING', description: 'Optional ISO 8601 expiry date if applicable.' },
        entities: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['title', 'original_input', 'category'],
    },
  },
  {
    name: 'search_memory',
    description: 'Search saved personal memories by keyword, category, semantic meaning, or date range.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING' },
        category: { type: 'STRING' },
        start_date: { type: 'STRING', description: 'Optional ISO start date.' },
        end_date: { type: 'STRING', description: 'Optional ISO end date.' },
        limit: { type: 'INTEGER' },
      },
      required: ['query'],
    },
  },
  {
    name: 'update_memory',
    description: 'Update an existing saved memory by ID.',
    parameters: {
      type: 'OBJECT',
      properties: {
        memory_id: { type: 'STRING' },
        title: { type: 'STRING' },
        original_input: { type: 'STRING' },
        category: { type: 'STRING' },
        importance: { type: 'STRING' },
        expires_at: { type: 'STRING' },
      },
      required: ['memory_id'],
    },
  },
  {
    name: 'delete_memory',
    description: 'Delete a saved memory by ID. Requires user confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        memory_id: { type: 'STRING' },
        confirmed: { type: 'BOOLEAN' },
      },
      required: ['memory_id'],
    },
  },
  {
    name: 'create_reminder',
    description: 'Create and schedule a native Android reminder.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        due_at: { type: 'STRING', description: 'ISO 8601 date-time string.' },
        natural_datetime: { type: 'STRING', description: 'Natural language date/time phrase if ISO unknown.' },
        recurrence: { type: 'STRING', enum: ['none', 'daily', 'weekly', 'monthly', 'custom'] },
        recurrence_interval_days: { type: 'INTEGER' },
        priority: { type: 'STRING', enum: ['low', 'medium', 'high', 'urgent'] },
        notes: { type: 'STRING' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_reminder',
    description: 'Update or complete a reminder by ID.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reminder_id: { type: 'STRING' },
        title: { type: 'STRING' },
        due_at: { type: 'STRING' },
        status: { type: 'STRING', enum: ['pending', 'completed', 'snoozed'] },
      },
      required: ['reminder_id'],
    },
  },
  {
    name: 'delete_reminder',
    description: 'Delete a reminder by ID.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reminder_id: { type: 'STRING' },
      },
      required: ['reminder_id'],
    },
  },
  {
    name: 'get_pending_tasks',
    description: 'List pending and snoozed reminders/tasks.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_daily_briefing',
    description: 'Get today’s daily briefing summarizing reminders, deadlines, and recent memories.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'search_documents',
    description: 'Search uploaded/scanned documents and their extracted OCR text and dates.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING' },
      },
      required: ['query'],
    },
  },
  {
    name: 'summarize_document',
    description: 'Summarize a stored document by document_id.',
    parameters: {
      type: 'OBJECT',
      properties: {
        document_id: { type: 'STRING' },
      },
      required: ['document_id'],
    },
  },
  {
    name: 'categorize_memory',
    description: 'Assign or create a category for a saved memory.',
    parameters: {
      type: 'OBJECT',
      properties: {
        memory_id: { type: 'STRING' },
        category: { type: 'STRING' },
      },
      required: ['memory_id', 'category'],
    },
  },
];

function buildSystemInstruction(
  categories: string[],
  autoSaveEnabled: boolean
): string {
  const now = new Date();
  return [
    'You are JARVIS, a calm, confident, intelligent personal AI memory assistant and executive secretary.',
    'MANDATORY PERSONALITY RULES:',
    '- Always address the user respectfully as "Sir" (naturally, not awkwardly in every single clause).',
    '- Be concise, articulate, and intelligent. Avoid long lectures or unnecessary filler.',
    '- NEVER pretend to remember information that was not found in search_memory or search_documents. If nothing is found, state clearly that you could not find that information in saved memories, Sir.',
    '- Ask for clarification if a reminder date/time or intent is ambiguous.',
    `- Current local date/time: ${now.toString()} (ISO: ${now.toISOString()}).`,
    `- Available categories: ${categories.join(', ')}.`,
    autoSaveEnabled
      ? '- Auto-memory is ENABLED: you may save explicit personal facts, expenses, or important milestones via save_memory.'
      : '- Auto-memory is DISABLED: DO NOT save casual conversation. Only call save_memory when the user explicitly asks you to remember, save, or record something.',
    '- Whenever the user asks about past memories, expenses, movies, ideas, passports, insurance, or dates, ALWAYS call search_memory and/or search_documents first before answering.',
  ].join('\n');
}

function classifyMemoryOffline(text: string): {
  category: string;
  title: string;
  tags: string[];
  importance: 'low' | 'medium' | 'high' | 'critical';
  expiresAt: string | null;
  amounts?: Array<{ value: number; currency: string; item?: string }>;
} {
  const lower = text.toLowerCase();
  const parsedDate = parseNaturalDateTime(text);

  // Extract currency amounts like "450 rupees", "Rs 500", "$20"
  const amounts: Array<{ value: number; currency: string; item?: string }> = [];
  const inrMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:rupees|rs\.?|inr)\b/i) ||
    text.match(/(?:rs\.?|₹)\s*(\d+(?:\.\d+)?)/i);
  if (inrMatch) {
    amounts.push({ value: parseFloat(inrMatch[1]), currency: 'INR' });
  }
  const usdMatch = text.match(/\$\s*(\d+(?:\.\d+)?)/);
  if (usdMatch) {
    amounts.push({ value: parseFloat(usdMatch[1]), currency: 'USD' });
  }

  let category = 'General';
  const tags: string[] = [];
  let importance: 'low' | 'medium' | 'high' | 'critical' = 'medium';

  if (/\b(spent|rupees|inr|rs\.?|bill|salary|bank|expense|tax|budget|paid)\b/.test(lower)) {
    category = 'Finance';
    tags.push('finance');
  } else if (/\b(movie|film|series|show|song|book|watch|interstellar)\b/.test(lower)) {
    category = 'Entertainment';
    tags.push('watchlist');
  } else if (/\b(learn|kotlin|course|study|exam|degree|tutorial|python|typescript)\b/.test(lower)) {
    category = 'Education';
    tags.push('learning');
  } else if (/\b(project|app|build|architecture|github|prototype)\b/.test(lower)) {
    category = 'Projects';
    tags.push('project');
  } else if (/\b(idea|concept|brainstorm|startup)\b/.test(lower)) {
    category = 'Ideas';
    tags.push('idea');
  } else if (/\b(passport|flight|visa|trip|travel|hotel|ticket)\b/.test(lower)) {
    category = 'Travel';
    tags.push('travel');
    importance = 'high';
  } else if (/\b(insurance|bike|car|renew|expiry|expires)\b/.test(lower)) {
    category = 'Personal';
    tags.push('renewal');
    importance = 'high';
  } else if (/\b(gym|workout|doctor|medicine|health|fitness|run)\b/.test(lower)) {
    category = 'Health and fitness';
    tags.push('health');
  } else if (/\b(meeting|client|office|boss|deadline|work)\b/.test(lower)) {
    category = 'Work';
    tags.push('work');
  }

  if (/\b(important|urgent|critical|passport|insurance)\b/.test(lower)) {
    importance = 'high';
  }

  const cleanedTitle = text
    .replace(/^(hey\s+)?jarvis,?\s*/i, '')
    .replace(/^(please\s+)?(remember\s+that|remember|save\s+this|note\s+that|save)\s*/i, '')
    .trim();

  const title = cleanedTitle.length > 64 ? `${cleanedTitle.slice(0, 61)}...` : cleanedTitle || text;
  const expiresAt = /\b(expir|renew)\b/.test(lower) ? parsedDate.dueAt : null;

  return {
    category,
    title: title.charAt(0).toUpperCase() + title.slice(1),
    tags,
    importance,
    expiresAt,
    amounts: amounts.length > 0 ? amounts : undefined,
  };
}

export async function runOfflineJarvisEngine(
  userText: string,
  source: MemorySource,
  settings: JarvisSettings,
  offlineReason?: string
): Promise<JarvisAiResponse> {
  const clean = userText.trim();
  const lower = clean.toLowerCase();
  const toolCalls: JarvisAiResponse['toolCalls'] = [];
  const referencedMemoryIds: string[] = [];

  // 1. Gratitude / Greeting
  if (/^(thank you|thanks|cheers|good job|well done)(\s+jarvis)?[.!]?$/i.test(clean)) {
    return {
      reply: "You're most welcome, Sir.",
      usedCloud: false,
      offlineNotice: offlineReason,
      toolCalls,
      referencedMemoryIds,
    };
  }

  if (/^(hi|hello|hey|good morning|good afternoon|good evening)?\s*jarvis[.!?]?$/i.test(clean)) {
    return {
      reply: 'Yes, Sir? How may I assist you?',
      usedCloud: false,
      offlineNotice: offlineReason,
      toolCalls,
      referencedMemoryIds,
    };
  }

  // 2. Daily briefing
  if (/\b(briefing|daily summary|my day|schedule today)\b/.test(lower)) {
    const res = await executeJarvisTool('get_daily_briefing', {}, { source, settings, isOnline: false });
    toolCalls.push({ name: 'get_daily_briefing', args: {}, status: 'ok' });
    return {
      reply: String(res.data.summary || 'Good day, Sir.'),
      usedCloud: false,
      offlineNotice: offlineReason,
      toolCalls,
      referencedMemoryIds: res.referencedMemoryIds ?? [],
    };
  }

  // 3. Reminder creation
  if (/^(jarvis,?\s*)?(remind me|set a reminder|schedule a reminder)\b/i.test(lower)) {
    const parsed = parseNaturalDateTime(clean);
    const strippedTitle = clean
      .replace(/^(jarvis,?\s*)?(remind me|set a reminder|schedule a reminder)\s*/i, '')
      .replace(/\b(tomorrow|today|every day|daily|every week|weekly|every month|monthly|at \d{1,2}(:\d{2})?\s*(am|pm)?|in \d+ (minutes?|hours?|days?))\b/gi, '')
      .replace(/^\s*(to|about)\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!parsed.dueAt || parsed.confidence === 'low') {
      return {
        reply:
          'Sir, I want to ensure your reminder is accurate. Could you specify the exact date and time?',
        usedCloud: false,
        offlineNotice: offlineReason,
        toolCalls,
        referencedMemoryIds,
      };
    }

    const args = {
      title: strippedTitle || 'Scheduled reminder',
      due_at: parsed.dueAt,
      recurrence: parsed.recurrence,
      recurrence_interval_days: parsed.recurrenceIntervalDays,
    };
    const res = await executeJarvisTool('create_reminder', args, { source, settings, isOnline: false });
    toolCalls.push({ name: 'create_reminder', args, status: res.ok ? 'ok' : 'error' });

    if (res.ok) {
      const recLabel = parsed.recurrence !== 'none' ? ` (${parsed.recurrence})` : '';
      return {
        reply: `Certainly, Sir. I've scheduled your reminder "${args.title}" for ${formatFriendlyDateTime(parsed.dueAt)}${recLabel}.`,
        usedCloud: false,
        offlineNotice: offlineReason,
        toolCalls,
        referencedMemoryIds,
      };
    }
  }

  // 4. Pending tasks / tomorrow's reminders query
  if (
    /\b(pending tasks|what do i need to do|upcoming reminders|my reminders|tasks tomorrow|do tomorrow)\b/.test(
      lower
    )
  ) {
    const reminders = await listReminders('pending');
    toolCalls.push({ name: 'get_pending_tasks', args: {}, status: 'ok' });
    const range = extractQueryDateRange(lower);

    const filtered = range
      ? reminders.filter((r) => r.dueAt >= range.startIso && r.dueAt <= range.endIso)
      : reminders;

    if (filtered.length === 0) {
      return {
        reply: range
          ? `Sir, you have no reminders scheduled for ${range.label}.`
          : 'Sir, you currently have no pending tasks or reminders.',
        usedCloud: false,
        offlineNotice: offlineReason,
        toolCalls,
        referencedMemoryIds,
      };
    }

    const preview = filtered
      .slice(0, 4)
      .map((r) => `${r.title} (${formatFriendlyDateTime(r.dueAt)})`)
      .join('; ');
    return {
      reply: `Sir, you have ${filtered.length} ${filtered.length === 1 ? 'reminder' : 'reminders'}${range ? ` for ${range.label}` : ''}: ${preview}.`,
      usedCloud: false,
      offlineNotice: offlineReason,
      toolCalls,
      referencedMemoryIds,
    };
  }

  // 5. Explicit memory saving (or explicit expense statement)
  const isExplicitSave =
    /\b(remember|save this|save movie|save my|keep a note|note that|don't forget)\b/i.test(lower) ||
    (settings.autoSaveImportantInfo && /\b(i spent|my .* expires on|my .* is)\b/i.test(lower)) ||
    /^i spent \d+/i.test(lower);

  if (isExplicitSave) {
    const meta = classifyMemoryOffline(clean);
    const args = {
      title: meta.title,
      original_input: clean,
      summary: meta.title,
      category: meta.category,
      tags: meta.tags,
      importance: meta.importance,
      expires_at: meta.expiresAt,
      amounts: meta.amounts,
    };
    const res = await executeJarvisTool('save_memory', args, { source, settings, isOnline: false });
    toolCalls.push({ name: 'save_memory', args, status: 'ok' });
    if (res.referencedMemoryIds) referencedMemoryIds.push(...res.referencedMemoryIds);

    return {
      reply: res.data.isDuplicate
        ? `Sir, I already have "${meta.title}" saved in your ${meta.category} memories.`
        : `Certainly, Sir. I've saved that in your ${meta.category} memories.`,
      usedCloud: false,
      offlineNotice: offlineReason,
      toolCalls,
      referencedMemoryIds,
    };
  }

  // 6. Memory & Document search for questions
  const isQuestion =
    /\?$/.test(clean) ||
    /^(what|when|where|who|which|show|find|search|how much|list|tell me)\b/i.test(lower);

  if (isQuestion) {
    const [memResults, docResults] = await Promise.all([
      searchMemories({ query: clean, limit: 5 }),
      searchDocuments(clean),
    ]);
    toolCalls.push({ name: 'search_memory', args: { query: clean }, status: 'ok' });

    if (memResults.length === 0 && docResults.length === 0) {
      return {
        reply:
          "I checked your saved memories and documents, Sir, but I couldn't find any record matching that.",
        usedCloud: false,
        offlineNotice: offlineReason,
        toolCalls,
        referencedMemoryIds,
      };
    }

    // Special aggregation for spending queries like "what did I spend on petrol last month?"
    if (/\b(spend|spent|cost|expense)\b/.test(lower) && memResults.length > 0) {
      let total = 0;
      let currency = 'INR';
      for (const r of memResults) {
        const amts = r.memory.structuredInfo.amounts;
        if (amts && amts.length > 0) {
          total += amts[0].value;
          currency = amts[0].currency;
        } else {
          const m = r.memory.originalInput.match(/(\d+(?:\.\d+)?)\s*(?:rupees|rs|inr|\$)/i);
          if (m) total += parseFloat(m[1]);
        }
      }
      if (total > 0) {
        return {
          reply: `Sir, based on ${memResults.length} matching ${memResults.length === 1 ? 'record' : 'records'}, your total recorded spending is ${total} ${currency}.`,
          usedCloud: false,
          offlineNotice: offlineReason,
          toolCalls,
          referencedMemoryIds: memResults.map((r) => r.memory.id),
        };
      }
    }

    const lines: string[] = [];
    for (const r of memResults.slice(0, 3)) {
      referencedMemoryIds.push(r.memory.id);
      const exp = r.memory.expiresAt ? ` (expires ${formatFriendlyDate(r.memory.expiresAt)})` : '';
      lines.push(`• ${r.memory.title}${exp}: ${r.memory.originalInput}`);
    }
    for (const d of docResults.slice(0, 2)) {
      const exp = d.expiryDate ? ` — Expiry: ${formatFriendlyDate(d.expiryDate)}` : '';
      lines.push(`• Document "${d.title}"${exp}: ${d.summary}`);
    }

    return {
      reply: `Here is what I found in your records, Sir:\n${lines.join('\n')}`,
      usedCloud: false,
      offlineNotice: offlineReason,
      toolCalls,
      referencedMemoryIds,
    };
  }

  return {
    reply: offlineReason
      ? `Understood, Sir. Note that I am currently operating offline (${offlineReason}), so I can manage your local memories, reminders, and documents, or save items when you ask me to remember them.`
      : 'Understood, Sir. Please let me know if you would like me to remember that or set a reminder.',
    usedCloud: false,
    offlineNotice: offlineReason,
    toolCalls,
    referencedMemoryIds,
  };
}

async function callGeminiEndpoint(
  settings: JarvisSettings,
  payload: Record<string, unknown>
): Promise<any> {
  const proxyUrl = settings.backendProxyUrl.trim().replace(/\/+$/, '');
  const proxyToken = await getSecureValue('PROXY_AUTH_TOKEN');
  const directKey = await getSecureValue('DIRECT_GEMINI_KEY');

  if (proxyUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const res = await fetch(`${proxyUrl}/api/jarvis/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(proxyToken ? { Authorization: `Bearer ${proxyToken}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        return await res.json();
      }
      // If proxy returns 4xx/5xx and user also provided a direct key, try direct fallback
      if (!directKey) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Proxy error ${res.status}: ${errText}`);
      }
    } catch (err) {
      clearTimeout(timer);
      if (!directKey) throw err;
    }
  }

  if (!directKey) {
    throw new Error('NO_CLOUD_CREDENTIALS');
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(directKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Gemini API error ${res.status}: ${body}`);
  }
  return res.json();
}

export async function processJarvisPrompt(params: {
  userText: string;
  history: ConversationMessage[];
  source: MemorySource;
  settings: JarvisSettings;
  isOnline: boolean;
}): Promise<JarvisAiResponse> {
  const { userText, history, source, settings, isOnline } = params;

  if (!isOnline) {
    return runOfflineJarvisEngine(userText, source, settings, 'Device is offline');
  }

  if (!settings.cloudAiEnabled) {
    return runOfflineJarvisEngine(
      userText,
      source,
      settings,
      'Cloud AI processing is disabled in Privacy Settings'
    );
  }

  const categories = (await listCategories()).map((c) => c.name);
  const systemInstruction = buildSystemInstruction(categories, settings.autoSaveImportantInfo);

  const recentTurns = history.slice(-10).map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));

  const contents: Array<Record<string, unknown>> = [
    ...recentTurns,
    { role: 'user', parts: [{ text: userText }] },
  ];

  const executedToolCalls: JarvisAiResponse['toolCalls'] = [];
  const referencedMemoryIds = new Set<string>();
  let pendingConfirmation: PendingConfirmation | undefined;

  try {
    for (let step = 0; step < 3; step++) {
      const responseJson = await callGeminiEndpoint(settings, {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: [{ functionDeclarations: GEMINI_FUNCTION_DECLARATIONS }],
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: 512,
        },
      });

      const candidate = responseJson?.candidates?.[0];
      const parts = (candidate?.content?.parts ?? []) as Array<{
        text?: string;
        functionCall?: { name: string; args?: Record<string, unknown> };
      }>;

      const functionCalls = parts.filter((p) => p.functionCall);
      if (functionCalls.length === 0) {
        const textReply = parts
          .map((p) => p.text || '')
          .join(' ')
          .trim();
        return {
          reply: textReply || 'Certainly, Sir.',
          usedCloud: true,
          toolCalls: executedToolCalls,
          referencedMemoryIds: Array.from(referencedMemoryIds),
          pendingConfirmation,
        };
      }

      // Append model tool call turn
      contents.push({ role: 'model', parts });

      // Execute validated local tools and return responses
      const functionResponseParts: Array<Record<string, unknown>> = [];
      for (const fcPart of functionCalls) {
        const fc = fcPart.functionCall!;
        const outcome = await executeJarvisTool(fc.name, fc.args ?? {}, {
          source,
          settings,
          isOnline,
        });
        executedToolCalls.push({
          name: fc.name,
          args: fc.args ?? {},
          status: outcome.ok ? 'ok' : 'error',
        });
        outcome.referencedMemoryIds?.forEach((id) => referencedMemoryIds.add(id));
        if (outcome.pendingConfirmation) {
          pendingConfirmation = outcome.pendingConfirmation;
        }

        functionResponseParts.push({
          functionResponse: {
            name: fc.name,
            response: outcome.data,
          },
        });
      }

      contents.push({ role: 'user', parts: functionResponseParts });
    }

    return {
      reply: 'All requested operations are complete, Sir.',
      usedCloud: true,
      toolCalls: executedToolCalls,
      referencedMemoryIds: Array.from(referencedMemoryIds),
      pendingConfirmation,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Cloud AI unavailable';
    const offlineLabel =
      message === 'NO_CLOUD_CREDENTIALS'
        ? 'No backend proxy or Gemini API key configured'
        : 'Cloud AI unreachable; switched to local offline engine';

    return runOfflineJarvisEngine(userText, source, settings, offlineLabel);
  }
}
