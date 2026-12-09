import * as SQLite from 'expo-sqlite';
import { DEFAULT_MEMORY_CATEGORIES, DEFAULT_SETTINGS } from '@/constants/theme';
import {
  detectSensitiveContent,
  protectSensitiveText,
  sha256Hex,
  unprotectSensitiveText,
} from '@/services/securityService';
import {
  AutomationLog,
  ConversationMessage,
  ConversationRecord,
  DocumentRecord,
  JarvisSettings,
  MemoryCategory,
  MemoryImportance,
  MemoryRecord,
  MemorySearchResult,
  MemorySource,
  ReminderPriority,
  ReminderRecord,
  ReminderRecurrence,
  ReminderStatus,
  StructuredMemoryInfo,
} from '@/types/jarvis';
import { extractQueryDateRange } from '@/utils/dateParser';
import { computeLocalEmbedding, cosineSimilarity } from '@/utils/embeddings';

const DB_NAME = 'jarvis_memory.db';
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = initDatabase();
  }
  return dbPromise;
}

async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  const currentVersion = versionRow?.user_version ?? 0;

  if (currentVersion < 1) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS memory_categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        icon TEXT NOT NULL,
        color TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        original_input TEXT NOT NULL,
        structured_info TEXT NOT NULL,
        category_id TEXT NOT NULL,
        category_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        reminder_date TEXT,
        importance TEXT NOT NULL DEFAULT 'medium',
        source TEXT NOT NULL DEFAULT 'text',
        expires_at TEXT,
        embedding_json TEXT,
        is_sensitive INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category_name);
      CREATE INDEX IF NOT EXISTS idx_memories_created ON memories(created_at);
      CREATE INDEX IF NOT EXISTS idx_memories_expires ON memories(expires_at);
      CREATE INDEX IF NOT EXISTS idx_memories_hash ON memories(content_hash);

      CREATE TABLE IF NOT EXISTS memory_tags (
        id TEXT PRIMARY KEY,
        memory_id TEXT NOT NULL,
        tag TEXT NOT NULL,
        FOREIGN KEY (memory_id) REFERENCES memories(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_memory_tags_mem ON memory_tags(memory_id);
      CREATE INDEX IF NOT EXISTS idx_memory_tags_tag ON memory_tags(tag);

      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        due_at TEXT NOT NULL,
        recurrence TEXT NOT NULL DEFAULT 'none',
        recurrence_interval_days INTEGER,
        priority TEXT NOT NULL DEFAULT 'medium',
        status TEXT NOT NULL DEFAULT 'pending',
        related_memory_id TEXT,
        alarm_request_code INTEGER NOT NULL,
        snoozed_until TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(due_at);
      CREATE INDEX IF NOT EXISTS idx_reminders_status ON reminders(status);

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        file_uri TEXT NOT NULL,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL DEFAULT 0,
        category_name TEXT NOT NULL,
        ocr_text TEXT NOT NULL,
        summary TEXT NOT NULL,
        extracted_dates_json TEXT NOT NULL,
        expiry_date TEXT,
        is_sensitive INTEGER NOT NULL DEFAULT 0,
        cloud_consent_granted INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category_name);
      CREATE INDEX IF NOT EXISTS idx_documents_expiry ON documents(expiry_date);

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'chat',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversation_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_calls_json TEXT,
        referenced_memory_ids_json TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conv ON conversation_messages(conversation_id, created_at);

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automation_logs (
        id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        status TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      PRAGMA user_version = 1;
    `);
  }

  // Seed default categories idempotently
  const now = new Date().toISOString();
  for (const cat of DEFAULT_MEMORY_CATEGORIES) {
    await db.runAsync(
      `INSERT OR IGNORE INTO memory_categories (id, name, icon, color, is_default, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [cat.id, cat.name, cat.icon, cat.color, now]
    );
  }

  // Seed default settings if absent
  const existingSettings = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM app_settings WHERE key = 'jarvis_settings'`
  );
  if (!existingSettings) {
    await db.runAsync(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ('jarvis_settings', ?, ?)`,
      [JSON.stringify(DEFAULT_SETTINGS), now]
    );
  }

  return db;
}

// ==========================================
// CATEGORIES
// ==========================================

export async function listCategories(): Promise<MemoryCategory[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    icon: string;
    color: string;
    is_default: number;
    created_at: string;
  }>(`SELECT * FROM memory_categories ORDER BY is_default DESC, name ASC`);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    icon: r.icon,
    color: r.color,
    isDefault: r.is_default === 1,
    createdAt: r.created_at,
  }));
}

export async function createCustomCategory(
  name: string,
  icon = 'pricetag-outline',
  color = '#38BDF8'
): Promise<MemoryCategory> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Category name cannot be empty.');
  const db = await getDb();
  const existing = await db.getFirstAsync<{
    id: string;
    name: string;
    icon: string;
    color: string;
    is_default: number;
    created_at: string;
  }>(`SELECT * FROM memory_categories WHERE LOWER(name) = LOWER(?)`, [trimmed]);
  if (existing) {
    return {
      id: existing.id,
      name: existing.name,
      icon: existing.icon,
      color: existing.color,
      isDefault: existing.is_default === 1,
      createdAt: existing.created_at,
    };
  }
  const now = new Date().toISOString();
  const id = makeId('cat');
  await db.runAsync(
    `INSERT INTO memory_categories (id, name, icon, color, is_default, created_at) VALUES (?, ?, ?, ?, 0, ?)`,
    [id, trimmed, icon, color, now]
  );
  return { id, name: trimmed, icon, color, isDefault: false, createdAt: now };
}

async function resolveCategory(categoryName?: string): Promise<MemoryCategory> {
  const cats = await listCategories();
  if (categoryName) {
    const match = cats.find((c) => c.name.toLowerCase() === categoryName.trim().toLowerCase());
    if (match) return match;
    const partial = cats.find(
      (c) =>
        c.name.toLowerCase().includes(categoryName.trim().toLowerCase()) ||
        categoryName.trim().toLowerCase().includes(c.name.toLowerCase())
    );
    if (partial) return partial;
  }
  return cats.find((c) => c.name === 'General') ?? cats[0];
}

// ==========================================
// MEMORIES
// ==========================================

export interface CreateMemoryInput {
  title: string;
  originalInput: string;
  structuredInfo?: Partial<StructuredMemoryInfo>;
  categoryName?: string;
  tags?: string[];
  importance?: MemoryImportance;
  source?: MemorySource;
  reminderDate?: string | null;
  expiresAt?: string | null;
  embedding?: number[] | null;
  isSensitive?: boolean;
  allowDuplicate?: boolean;
}

async function hydrateMemoryRow(
  db: SQLite.SQLiteDatabase,
  row: {
    id: string;
    title: string;
    original_input: string;
    structured_info: string;
    category_id: string;
    category_name: string;
    created_at: string;
    updated_at: string;
    reminder_date: string | null;
    importance: string;
    source: string;
    expires_at: string | null;
    embedding_json: string | null;
    is_sensitive: number;
    is_archived: number;
    content_hash: string;
  }
): Promise<MemoryRecord> {
  const tagRows = await db.getAllAsync<{ tag: string }>(
    `SELECT tag FROM memory_tags WHERE memory_id = ?`,
    [row.id]
  );
  const rawOriginal =
    row.is_sensitive === 1 ? await unprotectSensitiveText(row.original_input) : row.original_input;
  const rawStructured =
    row.is_sensitive === 1 ? await unprotectSensitiveText(row.structured_info) : row.structured_info;

  let structuredInfo: StructuredMemoryInfo = { summary: row.title, entities: [] };
  try {
    structuredInfo = JSON.parse(rawStructured) as StructuredMemoryInfo;
  } catch {
    structuredInfo = { summary: rawOriginal, entities: [] };
  }

  let embedding: number[] | null = null;
  if (row.embedding_json) {
    try {
      embedding = JSON.parse(row.embedding_json) as number[];
    } catch {
      embedding = null;
    }
  }

  return {
    id: row.id,
    title: row.title,
    originalInput: rawOriginal,
    structuredInfo,
    categoryId: row.category_id,
    categoryName: row.category_name,
    tags: tagRows.map((t) => t.tag),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reminderDate: row.reminder_date,
    importance: (row.importance as MemoryImportance) || 'medium',
    source: (row.source as MemorySource) || 'text',
    expiresAt: row.expires_at,
    embedding,
    isSensitive: row.is_sensitive === 1,
    isArchived: row.is_archived === 1,
    contentHash: row.content_hash,
  };
}

export async function saveMemory(
  input: CreateMemoryInput
): Promise<{ memory: MemoryRecord; isDuplicate: boolean }> {
  const title = input.title.trim();
  const originalInput = input.originalInput.trim();
  if (!title || !originalInput) {
    throw new Error('Memory title and content are required.');
  }

  const db = await getDb();
  const normalizedHashSource = `${title.toLowerCase()}::${originalInput.toLowerCase()}`;
  const contentHash = await sha256Hex(normalizedHashSource);

  if (!input.allowDuplicate) {
    const duplicate = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM memories WHERE content_hash = ? AND is_archived = 0`,
      [contentHash]
    );
    if (duplicate) {
      const existingRow = await db.getFirstAsync<any>(`SELECT * FROM memories WHERE id = ?`, [
        duplicate.id,
      ]);
      if (existingRow) {
        return { memory: await hydrateMemoryRow(db, existingRow), isDuplicate: true };
      }
    }
  }

  const category = await resolveCategory(input.categoryName);
  const now = new Date().toISOString();
  const id = makeId('mem');
  const structured: StructuredMemoryInfo = {
    summary: input.structuredInfo?.summary || title,
    entities: input.structuredInfo?.entities ?? [],
    amounts: input.structuredInfo?.amounts,
    dates: input.structuredInfo?.dates,
    keyValues: input.structuredInfo?.keyValues,
  };

  const isSensitive =
    input.isSensitive ?? detectSensitiveContent(`${title} ${originalInput}`);
  const storedOriginal = isSensitive
    ? await protectSensitiveText(originalInput)
    : originalInput;
  const storedStructured = isSensitive
    ? await protectSensitiveText(JSON.stringify(structured))
    : JSON.stringify(structured);

  const tags = Array.from(
    new Set((input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))
  );
  const embedding =
    input.embedding ??
    computeLocalEmbedding(`${title} ${originalInput} ${category.name} ${tags.join(' ')}`);

  await db.runAsync(
    `INSERT INTO memories (
      id, title, original_input, structured_info, category_id, category_name,
      created_at, updated_at, reminder_date, importance, source, expires_at,
      embedding_json, is_sensitive, is_archived, content_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    [
      id,
      title,
      storedOriginal,
      storedStructured,
      category.id,
      category.name,
      now,
      now,
      input.reminderDate ?? null,
      input.importance ?? 'medium',
      input.source ?? 'text',
      input.expiresAt ?? null,
      JSON.stringify(embedding),
      isSensitive ? 1 : 0,
      contentHash,
    ]
  );

  for (const tag of tags) {
    await db.runAsync(
      `INSERT INTO memory_tags (id, memory_id, tag) VALUES (?, ?, ?)`,
      [makeId('tag'), id, tag]
    );
  }

  await logAutomation('memory_saved', 'success', `Saved memory "${title}" in ${category.name}`);
  const row = await db.getFirstAsync<any>(`SELECT * FROM memories WHERE id = ?`, [id]);
  return { memory: await hydrateMemoryRow(db, row), isDuplicate: false };
}

export async function listMemories(options?: {
  categoryName?: string;
  importance?: MemoryImportance;
  limit?: number;
}): Promise<MemoryRecord[]> {
  const db = await getDb();
  const clauses: string[] = ['is_archived = 0'];
  const params: (string | number)[] = [];

  if (options?.categoryName && options.categoryName !== 'All') {
    clauses.push('LOWER(category_name) = LOWER(?)');
    params.push(options.categoryName);
  }
  if (options?.importance) {
    clauses.push('importance = ?');
    params.push(options.importance);
  }

  const limitSql = options?.limit ? `LIMIT ${Math.max(1, options.limit)}` : '';
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM memories WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC ${limitSql}`,
    params
  );

  const results: MemoryRecord[] = [];
  for (const r of rows) {
    results.push(await hydrateMemoryRow(db, r));
  }
  return results;
}

export async function getMemoryById(id: string): Promise<MemoryRecord | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<any>(`SELECT * FROM memories WHERE id = ?`, [id]);
  if (!row) return null;
  return hydrateMemoryRow(db, row);
}

export async function updateMemory(
  id: string,
  updates: Partial<{
    title: string;
    originalInput: string;
    structuredInfo: StructuredMemoryInfo;
    categoryName: string;
    tags: string[];
    importance: MemoryImportance;
    reminderDate: string | null;
    expiresAt: string | null;
  }>
): Promise<MemoryRecord | null> {
  const existing = await getMemoryById(id);
  if (!existing) return null;

  const db = await getDb();
  const now = new Date().toISOString();
  const title = updates.title?.trim() || existing.title;
  const originalInput = updates.originalInput?.trim() || existing.originalInput;
  const structuredInfo = updates.structuredInfo ?? existing.structuredInfo;
  const category = updates.categoryName
    ? await resolveCategory(updates.categoryName)
    : { id: existing.categoryId, name: existing.categoryName };
  const tags = updates.tags
    ? Array.from(new Set(updates.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)))
    : existing.tags;
  const isSensitive = existing.isSensitive || detectSensitiveContent(`${title} ${originalInput}`);

  const storedOriginal = isSensitive
    ? await protectSensitiveText(originalInput)
    : originalInput;
  const storedStructured = isSensitive
    ? await protectSensitiveText(JSON.stringify(structuredInfo))
    : JSON.stringify(structuredInfo);

  const embedding = computeLocalEmbedding(
    `${title} ${originalInput} ${category.name} ${tags.join(' ')}`
  );
  const contentHash = await sha256Hex(`${title.toLowerCase()}::${originalInput.toLowerCase()}`);

  await db.runAsync(
    `UPDATE memories SET
      title = ?, original_input = ?, structured_info = ?,
      category_id = ?, category_name = ?, updated_at = ?,
      reminder_date = ?, importance = ?, expires_at = ?,
      embedding_json = ?, is_sensitive = ?, content_hash = ?
     WHERE id = ?`,
    [
      title,
      storedOriginal,
      storedStructured,
      category.id,
      category.name,
      now,
      updates.reminderDate !== undefined ? updates.reminderDate : existing.reminderDate,
      updates.importance ?? existing.importance,
      updates.expiresAt !== undefined ? updates.expiresAt : existing.expiresAt,
      JSON.stringify(embedding),
      isSensitive ? 1 : 0,
      contentHash,
      id,
    ]
  );

  if (updates.tags) {
    await db.runAsync(`DELETE FROM memory_tags WHERE memory_id = ?`, [id]);
    for (const tag of tags) {
      await db.runAsync(`INSERT INTO memory_tags (id, memory_id, tag) VALUES (?, ?, ?)`, [
        makeId('tag'),
        id,
        tag,
      ]);
    }
  }

  return getMemoryById(id);
}

export async function deleteMemory(id: string): Promise<boolean> {
  const db = await getDb();
  const res = await db.runAsync(`DELETE FROM memories WHERE id = ?`, [id]);
  if (res.changes > 0) {
    await logAutomation('memory_deleted', 'success', `Deleted memory ${id}`);
  }
  return res.changes > 0;
}

export async function searchMemories(params: {
  query: string;
  categoryName?: string;
  startDateIso?: string;
  endDateIso?: string;
  limit?: number;
  queryEmbedding?: number[] | null;
}): Promise<MemorySearchResult[]> {
  const all = await listMemories({ categoryName: params.categoryName });
  const q = params.query.trim();
  const dateRange =
    params.startDateIso && params.endDateIso
      ? { startIso: params.startDateIso, endIso: params.endDateIso, label: 'date filter' }
      : extractQueryDateRange(q);

  const qLower = q.toLowerCase();
  const tokens = qLower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const queryVec = params.queryEmbedding ?? computeLocalEmbedding(q);
  const scored: MemorySearchResult[] = [];

  for (const mem of all) {
    if (dateRange) {
      const created = mem.createdAt;
      const expires = mem.expiresAt;
      const inCreated = created >= dateRange.startIso && created <= dateRange.endIso;
      const inExpires = expires ? expires >= dateRange.startIso && expires <= dateRange.endIso : false;
      if (!inCreated && !inExpires) continue;
    }

    const haystack = `${mem.title} ${mem.originalInput} ${mem.categoryName} ${mem.tags.join(' ')} ${mem.structuredInfo.summary} ${mem.structuredInfo.entities.join(' ')}`.toLowerCase();

    let keywordHits = 0;
    const reasons: string[] = [];

    if (qLower && haystack.includes(qLower)) {
      keywordHits += 3;
      reasons.push('Exact phrase match');
    }

    for (const tok of tokens) {
      if (mem.title.toLowerCase().includes(tok)) {
        keywordHits += 1.6;
      } else if (mem.tags.some((t) => t.includes(tok))) {
        keywordHits += 1.4;
      } else if (haystack.includes(tok)) {
        keywordHits += 1.0;
      }
    }

    if (keywordHits > 0) reasons.push('Keyword match');
    if (dateRange) reasons.push(`Matched ${dateRange.label}`);

    let semantic = 0;
    if (mem.embedding && mem.embedding.length === queryVec.length) {
      semantic = cosineSimilarity(queryVec, mem.embedding);
    } else {
      const fallbackVec = computeLocalEmbedding(
        `${mem.title} ${mem.originalInput} ${mem.categoryName} ${mem.tags.join(' ')}`
      );
      semantic = cosineSimilarity(computeLocalEmbedding(q), fallbackVec);
    }

    if (semantic > 0.25) reasons.push('Semantic relevance');

    const keywordScore = tokens.length > 0 ? Math.min(1, keywordHits / Math.max(1, tokens.length * 1.4)) : 0;
    const categoryBoost =
      params.categoryName && mem.categoryName.toLowerCase() === params.categoryName.toLowerCase()
        ? 0.15
        : 0;
    const recencyBoost =
      Date.now() - new Date(mem.updatedAt).getTime() < 7 * 86400000 ? 0.05 : 0;

    const totalScore = keywordScore * 0.55 + Math.max(0, semantic) * 0.4 + categoryBoost + recencyBoost;

    if (q === '' || dateRange !== null || keywordHits > 0 || semantic >= 0.22) {
      scored.push({
        memory: mem,
        score: Number(totalScore.toFixed(4)),
        matchReasons: reasons.length > 0 ? Array.from(new Set(reasons)) : ['Recent memory'],
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, params.limit ?? 15);
}

const STOP_WORDS = new Set([
  'what', 'when', 'where', 'which', 'who', 'how', 'did', 'do', 'does', 'i', 'me', 'my',
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'to', 'on', 'in', 'at', 'for', 'of',
  'about', 'you', 'jarvis', 'sir', 'remember', 'save', 'saved', 'show', 'tell', 'have',
  'has', 'had', 'ask', 'asked', 'last', 'month', 'yesterday', 'today', 'tomorrow',
]);

// ==========================================
// REMINDERS
// ==========================================

export async function createReminderRecord(input: {
  title: string;
  notes?: string;
  dueAt: string;
  recurrence?: ReminderRecurrence;
  recurrenceIntervalDays?: number | null;
  priority?: ReminderPriority;
  relatedMemoryId?: string | null;
}): Promise<ReminderRecord> {
  const db = await getDb();
  const now = new Date().toISOString();
  const id = makeId('rem');
  const alarmRequestCode = Math.floor(10000 + Math.random() * 200000000);

  await db.runAsync(
    `INSERT INTO reminders (
      id, title, notes, due_at, recurrence, recurrence_interval_days,
      priority, status, related_memory_id, alarm_request_code,
      snoozed_until, completed_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL, NULL, ?, ?)`,
    [
      id,
      input.title.trim(),
      input.notes?.trim() ?? '',
      input.dueAt,
      input.recurrence ?? 'none',
      input.recurrenceIntervalDays ?? null,
      input.priority ?? 'medium',
      input.relatedMemoryId ?? null,
      alarmRequestCode,
      now,
      now,
    ]
  );

  await logAutomation('reminder_created', 'success', `Created reminder "${input.title.trim()}"`);
  return (await getReminderById(id))!;
}

function mapReminderRow(r: any): ReminderRecord {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes || '',
    dueAt: r.due_at,
    recurrence: r.recurrence as ReminderRecurrence,
    recurrenceIntervalDays: r.recurrence_interval_days,
    priority: r.priority as ReminderPriority,
    status: r.status as ReminderStatus,
    relatedMemoryId: r.related_memory_id,
    alarmRequestCode: r.alarm_request_code,
    snoozedUntil: r.snoozed_until,
    completedAt: r.completed_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function getReminderById(id: string): Promise<ReminderRecord | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<any>(`SELECT * FROM reminders WHERE id = ?`, [id]);
  return row ? mapReminderRow(row) : null;
}

export async function listReminders(statusFilter?: ReminderStatus | 'all'): Promise<ReminderRecord[]> {
  const db = await getDb();
  const sql =
    statusFilter && statusFilter !== 'all'
      ? `SELECT * FROM reminders WHERE status = ? ORDER BY due_at ASC`
      : `SELECT * FROM reminders ORDER BY due_at ASC`;
  const rows =
    statusFilter && statusFilter !== 'all'
      ? await db.getAllAsync<any>(sql, [statusFilter])
      : await db.getAllAsync<any>(sql);
  return rows.map(mapReminderRow);
}

export async function updateReminderRecord(
  id: string,
  updates: Partial<{
    title: string;
    notes: string;
    dueAt: string;
    recurrence: ReminderRecurrence;
    recurrenceIntervalDays: number | null;
    priority: ReminderPriority;
    status: ReminderStatus;
    snoozedUntil: string | null;
    completedAt: string | null;
  }>
): Promise<ReminderRecord | null> {
  const existing = await getReminderById(id);
  if (!existing) return null;
  const db = await getDb();
  const now = new Date().toISOString();

  await db.runAsync(
    `UPDATE reminders SET
      title = ?, notes = ?, due_at = ?, recurrence = ?, recurrence_interval_days = ?,
      priority = ?, status = ?, snoozed_until = ?, completed_at = ?, updated_at = ?
     WHERE id = ?`,
    [
      updates.title?.trim() || existing.title,
      updates.notes !== undefined ? updates.notes : existing.notes,
      updates.dueAt ?? existing.dueAt,
      updates.recurrence ?? existing.recurrence,
      updates.recurrenceIntervalDays !== undefined
        ? updates.recurrenceIntervalDays
        : existing.recurrenceIntervalDays,
      updates.priority ?? existing.priority,
      updates.status ?? existing.status,
      updates.snoozedUntil !== undefined ? updates.snoozedUntil : existing.snoozedUntil,
      updates.completedAt !== undefined ? updates.completedAt : existing.completedAt,
      now,
      id,
    ]
  );

  return getReminderById(id);
}

export async function deleteReminderRecord(id: string): Promise<boolean> {
  const db = await getDb();
  const res = await db.runAsync(`DELETE FROM reminders WHERE id = ?`, [id]);
  return res.changes > 0;
}

// ==========================================
// DOCUMENTS
// ==========================================

export async function saveDocumentRecord(input: {
  title: string;
  fileUri: string;
  fileName: string;
  mimeType: string;
  fileSize?: number;
  categoryName?: string;
  ocrText: string;
  summary: string;
  extractedDates: DocumentRecord['extractedDates'];
  expiryDate?: string | null;
  isSensitive?: boolean;
  cloudConsentGranted?: boolean;
}): Promise<DocumentRecord> {
  const db = await getDb();
  const now = new Date().toISOString();
  const id = makeId('doc');
  const isSensitive =
    input.isSensitive ?? detectSensitiveContent(`${input.title} ${input.ocrText}`);

  const storedOcr = isSensitive ? await protectSensitiveText(input.ocrText) : input.ocrText;
  const storedSummary = isSensitive ? await protectSensitiveText(input.summary) : input.summary;

  await db.runAsync(
    `INSERT INTO documents (
      id, title, file_uri, file_name, mime_type, file_size,
      category_name, ocr_text, summary, extracted_dates_json,
      expiry_date, is_sensitive, cloud_consent_granted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.title.trim(),
      input.fileUri,
      input.fileName,
      input.mimeType,
      input.fileSize ?? 0,
      input.categoryName ?? 'Documents',
      storedOcr,
      storedSummary,
      JSON.stringify(input.extractedDates ?? []),
      input.expiryDate ?? null,
      isSensitive ? 1 : 0,
      input.cloudConsentGranted ? 1 : 0,
      now,
      now,
    ]
  );

  await logAutomation('document_saved', 'success', `Indexed document "${input.title.trim()}"`);
  return (await getDocumentById(id))!;
}

async function hydrateDocumentRow(r: any): Promise<DocumentRecord> {
  const isSensitive = r.is_sensitive === 1;
  const ocrText = isSensitive ? await unprotectSensitiveText(r.ocr_text) : r.ocr_text;
  const summary = isSensitive ? await unprotectSensitiveText(r.summary) : r.summary;
  let extractedDates = [];
  try {
    extractedDates = JSON.parse(r.extracted_dates_json || '[]');
  } catch {
    extractedDates = [];
  }
  return {
    id: r.id,
    title: r.title,
    fileUri: r.file_uri,
    fileName: r.file_name,
    mimeType: r.mime_type,
    fileSize: r.file_size,
    categoryName: r.category_name,
    ocrText,
    summary,
    extractedDates,
    expiryDate: r.expiry_date,
    isSensitive,
    cloudConsentGranted: r.cloud_consent_granted === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function getDocumentById(id: string): Promise<DocumentRecord | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<any>(`SELECT * FROM documents WHERE id = ?`, [id]);
  return row ? hydrateDocumentRow(row) : null;
}

export async function listDocuments(categoryName?: string): Promise<DocumentRecord[]> {
  const db = await getDb();
  const rows =
    categoryName && categoryName !== 'All'
      ? await db.getAllAsync<any>(
          `SELECT * FROM documents WHERE LOWER(category_name) = LOWER(?) ORDER BY updated_at DESC`,
          [categoryName]
        )
      : await db.getAllAsync<any>(`SELECT * FROM documents ORDER BY updated_at DESC`);
  const docs: DocumentRecord[] = [];
  for (const r of rows) {
    docs.push(await hydrateDocumentRow(r));
  }
  return docs;
}

export async function searchDocuments(query: string): Promise<DocumentRecord[]> {
  const all = await listDocuments();
  const q = query.trim().toLowerCase();
  if (!q) return all;
  const tokens = q.split(/\s+/).filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return all
    .map((doc) => {
      const hay = `${doc.title} ${doc.fileName} ${doc.categoryName} ${doc.summary} ${doc.ocrText}`.toLowerCase();
      let score = hay.includes(q) ? 5 : 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      return { doc, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.doc);
}

export async function updateDocumentSummaryAndConsent(
  id: string,
  updates: Partial<{ summary: string; cloudConsentGranted: boolean; categoryName: string }>
): Promise<DocumentRecord | null> {
  const existing = await getDocumentById(id);
  if (!existing) return null;
  const db = await getDb();
  const summary = updates.summary ?? existing.summary;
  const storedSummary = existing.isSensitive ? await protectSensitiveText(summary) : summary;
  await db.runAsync(
    `UPDATE documents SET summary = ?, cloud_consent_granted = ?, category_name = ?, updated_at = ? WHERE id = ?`,
    [
      storedSummary,
      updates.cloudConsentGranted !== undefined
        ? updates.cloudConsentGranted
          ? 1
          : 0
        : existing.cloudConsentGranted
        ? 1
        : 0,
      updates.categoryName ?? existing.categoryName,
      new Date().toISOString(),
      id,
    ]
  );
  return getDocumentById(id);
}

export async function deleteDocumentRecord(id: string): Promise<boolean> {
  const db = await getDb();
  const res = await db.runAsync(`DELETE FROM documents WHERE id = ?`, [id]);
  return res.changes > 0;
}

// ==========================================
// CONVERSATIONS & MESSAGES
// ==========================================

export async function getOrCreateConversation(
  mode: 'voice' | 'chat'
): Promise<ConversationRecord> {
  const db = await getDb();
  const existing = await db.getFirstAsync<any>(
    `SELECT * FROM conversations WHERE mode = ? ORDER BY updated_at DESC LIMIT 1`,
    [mode]
  );
  if (existing) {
    return {
      id: existing.id,
      title: existing.title,
      mode: existing.mode,
      createdAt: existing.created_at,
      updatedAt: existing.updated_at,
    };
  }
  const now = new Date().toISOString();
  const id = makeId('conv');
  const title = mode === 'voice' ? 'Voice Session' : 'JARVIS Direct Chat';
  await db.runAsync(
    `INSERT INTO conversations (id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
    [id, title, mode, now, now]
  );
  return { id, title, mode, createdAt: now, updatedAt: now };
}

export async function appendConversationMessage(input: {
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  toolCalls?: ConversationMessage['toolCalls'];
  referencedMemoryIds?: string[];
}): Promise<ConversationMessage> {
  const db = await getDb();
  const now = new Date().toISOString();
  const id = makeId('msg');
  await db.runAsync(
    `INSERT INTO conversation_messages (
      id, conversation_id, role, content, tool_calls_json, referenced_memory_ids_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.conversationId,
      input.role,
      input.content,
      input.toolCalls ? JSON.stringify(input.toolCalls) : null,
      input.referencedMemoryIds ? JSON.stringify(input.referencedMemoryIds) : null,
      now,
    ]
  );
  await db.runAsync(`UPDATE conversations SET updated_at = ? WHERE id = ?`, [
    now,
    input.conversationId,
  ]);
  return {
    id,
    conversationId: input.conversationId,
    role: input.role,
    content: input.content,
    toolCalls: input.toolCalls,
    referencedMemoryIds: input.referencedMemoryIds,
    createdAt: now,
  };
}

export async function listConversationMessages(
  conversationId: string,
  limit = 60
): Promise<ConversationMessage[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM conversation_messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?`,
    [conversationId, limit]
  );
  return rows.reverse().map((r) => ({
    id: r.id,
    conversationId: r.conversation_id,
    role: r.role,
    content: r.content,
    toolCalls: r.tool_calls_json ? JSON.parse(r.tool_calls_json) : undefined,
    referencedMemoryIds: r.referenced_memory_ids_json
      ? JSON.parse(r.referenced_memory_ids_json)
      : undefined,
    createdAt: r.created_at,
  }));
}

export async function clearConversationMessages(conversationId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM conversation_messages WHERE conversation_id = ?`, [
    conversationId,
  ]);
}

// ==========================================
// SETTINGS & AUTOMATION LOGS
// ==========================================

export async function loadSettings(): Promise<JarvisSettings> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM app_settings WHERE key = 'jarvis_settings'`
  );
  if (!row) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(row.value) as Partial<JarvisSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      voice: {
        ...DEFAULT_SETTINGS.voice,
        ...(parsed.voice ?? {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: JarvisSettings): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('jarvis_settings', ?, ?)`,
    [JSON.stringify(settings), now]
  );
}

export async function logAutomation(
  eventType: string,
  status: 'success' | 'warning' | 'error',
  detail: string
): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO automation_logs (id, event_type, status, detail, created_at) VALUES (?, ?, ?, ?, ?)`,
      [makeId('log'), eventType, status, detail, new Date().toISOString()]
    );
  } catch {
    // Non-fatal logging
  }
}

export async function listAutomationLogs(limit = 50): Promise<AutomationLog[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM automation_logs ORDER BY created_at DESC LIMIT ?`,
    [limit]
  );
  return rows.map((r) => ({
    id: r.id,
    eventType: r.event_type,
    status: r.status,
    detail: r.detail,
    createdAt: r.created_at,
  }));
}

// ==========================================
// BACKUP, EXPORT & DATA WIPE
// ==========================================

export async function exportAllDataAsJson(): Promise<string> {
  const [categories, memories, reminders, documents, settings] = await Promise.all([
    listCategories(),
    listMemories(),
    listReminders('all'),
    listDocuments(),
    loadSettings(),
  ]);

  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'JARVIS Personal AI Memory Assistant',
    categories: categories.filter((c) => !c.isDefault),
    memories,
    reminders,
    documents: documents.map((d) => ({ ...d, fileUri: d.fileUri })),
    settings,
  };
  return JSON.stringify(payload, null, 2);
}

export async function restoreFromBackupJson(jsonText: string): Promise<{
  memoriesRestored: number;
  remindersRestored: number;
  documentsRestored: number;
}> {
  const parsed = JSON.parse(jsonText);
  if (!parsed || parsed.schemaVersion !== 1) {
    throw new Error('Unsupported or invalid JARVIS backup format.');
  }

  let memoriesRestored = 0;
  let remindersRestored = 0;
  let documentsRestored = 0;

  if (Array.isArray(parsed.categories)) {
    for (const c of parsed.categories) {
      if (c?.name) {
        await createCustomCategory(c.name, c.icon, c.color);
      }
    }
  }

  if (Array.isArray(parsed.memories)) {
    for (const m of parsed.memories) {
      if (m?.title && m?.originalInput) {
        const res = await saveMemory({
          title: m.title,
          originalInput: m.originalInput,
          structuredInfo: m.structuredInfo,
          categoryName: m.categoryName,
          tags: m.tags,
          importance: m.importance,
          source: m.source,
          reminderDate: m.reminderDate,
          expiresAt: m.expiresAt,
          isSensitive: m.isSensitive,
        });
        if (!res.isDuplicate) memoriesRestored += 1;
      }
    }
  }

  if (Array.isArray(parsed.reminders)) {
    const existing = await listReminders('all');
    const existingTitles = new Set(existing.map((r) => `${r.title}::${r.dueAt}`));
    for (const r of parsed.reminders) {
      if (r?.title && r?.dueAt && !existingTitles.has(`${r.title}::${r.dueAt}`)) {
        await createReminderRecord({
          title: r.title,
          notes: r.notes,
          dueAt: r.dueAt,
          recurrence: r.recurrence,
          recurrenceIntervalDays: r.recurrenceIntervalDays,
          priority: r.priority,
        });
        remindersRestored += 1;
      }
    }
  }

  if (Array.isArray(parsed.documents)) {
    const existingDocs = await listDocuments();
    const existingNames = new Set(existingDocs.map((d) => `${d.fileName}::${d.createdAt}`));
    for (const d of parsed.documents) {
      if (d?.title && d?.ocrText !== undefined && !existingNames.has(`${d.fileName}::${d.createdAt}`)) {
        await saveDocumentRecord({
          title: d.title,
          fileUri: d.fileUri || '',
          fileName: d.fileName || d.title,
          mimeType: d.mimeType || 'text/plain',
          fileSize: d.fileSize || 0,
          categoryName: d.categoryName || 'Documents',
          ocrText: d.ocrText,
          summary: d.summary || '',
          extractedDates: d.extractedDates || [],
          expiryDate: d.expiryDate || null,
          isSensitive: Boolean(d.isSensitive),
          cloudConsentGranted: Boolean(d.cloudConsentGranted),
        });
        documentsRestored += 1;
      }
    }
  }

  await logAutomation(
    'backup_restored',
    'success',
    `Restored ${memoriesRestored} memories, ${remindersRestored} reminders, ${documentsRestored} documents`
  );
  return { memoriesRestored, remindersRestored, documentsRestored };
}

export async function wipeAllPersonalData(): Promise<void> {
  const db = await getDb();
  await db.execAsync(`
    DELETE FROM memory_tags;
    DELETE FROM memories;
    DELETE FROM memory_categories WHERE is_default = 0;
    DELETE FROM reminders;
    DELETE FROM documents;
    DELETE FROM conversation_messages;
    DELETE FROM conversations;
    DELETE FROM automation_logs;
  `);
  await logAutomation('data_wiped', 'warning', 'All personal memories, reminders, documents, and chats erased.');
}
