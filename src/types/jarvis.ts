export type MemoryImportance = 'low' | 'medium' | 'high' | 'critical';
export type MemorySource = 'voice' | 'text' | 'shared_link' | 'document' | 'clipboard';

export interface StructuredMemoryInfo {
  summary: string;
  entities: string[];
  amounts?: Array<{ value: number; currency: string; item?: string }>;
  dates?: Array<{ label: string; date: string }>;
  keyValues?: Record<string, string>;
}

export interface MemoryCategory {
  id: string;
  name: string;
  icon: string;
  color: string;
  isDefault: boolean;
  createdAt: string;
}

export interface MemoryRecord {
  id: string;
  title: string;
  originalInput: string;
  structuredInfo: StructuredMemoryInfo;
  categoryId: string;
  categoryName: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  reminderDate: string | null;
  importance: MemoryImportance;
  source: MemorySource;
  expiresAt: string | null;
  embedding: number[] | null;
  isSensitive: boolean;
  isArchived: boolean;
  contentHash: string;
}

export interface MemorySearchResult {
  memory: MemoryRecord;
  score: number;
  matchReasons: string[];
}

export type ReminderRecurrence = 'none' | 'daily' | 'weekly' | 'monthly' | 'custom';
export type ReminderPriority = 'low' | 'medium' | 'high' | 'urgent';
export type ReminderStatus = 'pending' | 'completed' | 'snoozed' | 'cancelled';

export interface ReminderRecord {
  id: string;
  title: string;
  notes: string;
  dueAt: string;
  recurrence: ReminderRecurrence;
  recurrenceIntervalDays: number | null;
  priority: ReminderPriority;
  status: ReminderStatus;
  relatedMemoryId: string | null;
  alarmRequestCode: number;
  snoozedUntil: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedDateItem {
  label: string;
  isoDate: string;
  rawText: string;
}

export interface DocumentRecord {
  id: string;
  title: string;
  fileUri: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  categoryName: string;
  ocrText: string;
  summary: string;
  extractedDates: ExtractedDateItem[];
  expiryDate: string | null;
  isSensitive: boolean;
  cloudConsentGranted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationRecord {
  id: string;
  title: string;
  mode: 'voice' | 'chat';
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  toolCalls?: Array<{ name: string; args: Record<string, unknown>; status: string }>;
  referencedMemoryIds?: string[];
  createdAt: string;
}

export interface AutomationLog {
  id: string;
  eventType: string;
  status: 'success' | 'warning' | 'error';
  detail: string;
  createdAt: string;
}

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

export type TtsProviderId = 'android_native' | 'elevenlabs_proxy' | 'google_cloud_proxy';

export interface VoiceConfig {
  provider: TtsProviderId;
  voiceId: string;
  voiceName: string;
  speed: number; // 0.6 - 1.5 (default 0.94)
  pitch: number; // 0.5 - 1.3 (default 0.80 for deep male voice)
  volume: number; // 0.0 - 1.0 (default 1.0)
  language: string; // e.g. 'en-GB' or 'en-US'
}

export interface JarvisSettings {
  voice: VoiceConfig;
  wakeWordEnabled: boolean;
  backgroundListeningEnabled: boolean;
  autoSaveImportantInfo: boolean;
  cloudAiEnabled: boolean;
  biometricLockEnabled: boolean;
  dailyBriefingEnabled: boolean;
  dailyBriefingHour: number;
  dailyBriefingMinute: number;
  backendProxyUrl: string;
  preferredLanguage: string;
}

export interface PendingConfirmation {
  id: string;
  actionType:
    | 'delete_memory'
    | 'delete_all_data'
    | 'save_shared_content'
    | 'create_reminder'
    | 'send_sensitive_document_to_cloud';
  title: string;
  message: string;
  payload: Record<string, unknown>;
}

export interface SharedContentPayload {
  type: 'text' | 'url' | 'image' | 'pdf' | 'file';
  text?: string;
  url?: string;
  fileUri?: string;
  mimeType?: string;
  fileName?: string;
  detectedDates?: ExtractedDateItem[];
  isSensitiveLikely?: boolean;
}
