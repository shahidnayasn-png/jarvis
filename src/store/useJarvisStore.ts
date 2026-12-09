import { create } from 'zustand';
import { DEFAULT_SETTINGS } from '@/constants/theme';
import {
  appendConversationMessage,
  clearConversationMessages,
  createCustomCategory,
  deleteDocumentRecord,
  deleteMemory,
  getOrCreateConversation,
  listCategories,
  listConversationMessages,
  listDocuments,
  listMemories,
  listReminders,
  loadSettings,
  logAutomation,
  saveMemory,
  saveSettings,
  updateMemory,
  wipeAllPersonalData,
} from '@/db/database';
import {
  isJarvisNativeAvailable,
  NativeShareBridge,
  NativeVoiceBridge,
  NativeWakeWordBridge,
  requestMicrophonePermission,
  requestNotificationPermission,
} from '@/native/JarvisNative';
import { processJarvisPrompt } from '@/services/aiService';
import { DailyBriefingData, generateDailyBriefing } from '@/services/briefingService';
import { ingestDocumentFile, summarizeDocumentWithAi } from '@/services/documentService';
import {
  completeReminder,
  createAndScheduleReminder,
  editReminder,
  ensureAllPendingAlarmsScheduled,
  removeReminder,
  snoozeReminder,
  syncPendingNotificationActions,
} from '@/services/reminderService';
import { authenticateWithBiometrics, getSecureValue } from '@/services/securityService';
import { analyzeSharedPayload } from '@/services/shareService';
import {
  playWakeActivationChime,
  speakJarvisResponse,
  stopJarvisSpeaking,
} from '@/services/voiceService';
import {
  ConversationMessage,
  DocumentRecord,
  JarvisSettings,
  MemoryCategory,
  MemoryImportance,
  MemoryRecord,
  MemorySource,
  OrbState,
  PendingConfirmation,
  ReminderPriority,
  ReminderRecord,
  ReminderRecurrence,
  SharedContentPayload,
} from '@/types/jarvis';

interface JarvisState {
  initialized: boolean;
  isLocked: boolean;
  isOnline: boolean;
  orbState: OrbState;
  statusBanner: string | null;
  lastError: string | null;

  // Voice & Wake Word
  liveTranscript: string;
  rmsLevel: number;
  lastAssistantReply: string;
  wakeWordActive: boolean;
  wakeWordEngine: string;
  micPermissionGranted: boolean;

  // Data
  categories: MemoryCategory[];
  memories: MemoryRecord[];
  reminders: ReminderRecord[];
  documents: DocumentRecord[];
  chatConversationId: string | null;
  voiceConversationId: string | null;
  chatMessages: ConversationMessage[];
  voiceMessages: ConversationMessage[];
  briefing: DailyBriefingData | null;
  settings: JarvisSettings;

  // Modals / Interactive prompts
  pendingConfirmation: PendingConfirmation | null;
  pendingShare: SharedContentPayload | null;

  // Actions
  initialize: () => Promise<void>;
  unlockWithBiometrics: () => Promise<boolean>;
  refreshAllData: () => Promise<void>;
  refreshConnectivity: () => Promise<boolean>;

  // Voice & AI
  startVoiceListening: (fromWakeWord?: boolean) => Promise<void>;
  stopVoiceListening: () => Promise<void>;
  stopSpeaking: () => Promise<void>;
  handleSpeechPartial: (text: string) => void;
  handleSpeechRms: (rms: number) => void;
  handleSpeechResult: (text: string, mode?: 'voice' | 'chat') => Promise<void>;
  handleSpeechError: (code: number, message: string) => void;
  sendUserMessage: (text: string, mode?: 'voice' | 'chat', source?: MemorySource) => Promise<void>;

  // Wake-word
  toggleWakeWordService: (enable: boolean) => Promise<void>;
  setWakeWordStatus: (active: boolean, engine: string, reason?: string) => void;

  // Memories
  addManualMemory: (input: {
    title: string;
    originalInput: string;
    categoryName: string;
    tags: string[];
    importance: MemoryImportance;
    expiresAt?: string | null;
  }) => Promise<MemoryRecord>;
  editExistingMemory: (
    id: string,
    updates: Partial<{
      title: string;
      originalInput: string;
      categoryName: string;
      tags: string[];
      importance: MemoryImportance;
      expiresAt: string | null;
    }>
  ) => Promise<void>;
  removeMemory: (id: string) => Promise<void>;
  addCategory: (name: string) => Promise<MemoryCategory>;

  // Reminders
  addReminder: (input: {
    title: string;
    notes?: string;
    dueAt: string;
    recurrence?: ReminderRecurrence;
    recurrenceIntervalDays?: number | null;
    priority?: ReminderPriority;
  }) => Promise<ReminderRecord>;
  toggleCompleteReminder: (id: string) => Promise<void>;
  snoozeExistingReminder: (id: string, minutes?: number) => Promise<void>;
  updateExistingReminder: (
    id: string,
    updates: Partial<{
      title: string;
      notes: string;
      dueAt: string;
      recurrence: ReminderRecurrence;
      priority: ReminderPriority;
    }>
  ) => Promise<void>;
  deleteReminder: (id: string) => Promise<void>;

  // Documents
  uploadOrScanDocument: (input: {
    sourceUri: string;
    fileName: string;
    mimeType: string;
    fileSize?: number;
    title?: string;
  }) => Promise<DocumentRecord>;
  summarizeDocument: (docId: string, consentGranted?: boolean) => Promise<void>;
  deleteDocument: (docId: string) => Promise<void>;

  // Briefing & Share & Confirmations
  speakBriefing: () => Promise<void>;
  setPendingShare: (payload: SharedContentPayload | null) => void;
  resolveSharedContent: (action: 'save_memory' | 'create_reminder' | 'ingest_doc' | 'dismiss') => Promise<void>;
  setPendingConfirmation: (conf: PendingConfirmation | null) => void;
  confirmPendingAction: () => Promise<void>;
  clearChatHistory: (mode: 'chat' | 'voice') => Promise<void>;

  // Settings & Security
  updateSettings: (partial: Partial<JarvisSettings>) => Promise<void>;
  eraseAllData: () => Promise<void>;
}

export const useJarvisStore = create<JarvisState>((set, get) => ({
  initialized: false,
  isLocked: false,
  isOnline: true,
  orbState: 'idle',
  statusBanner: null,
  lastError: null,

  liveTranscript: '',
  rmsLevel: 0,
  lastAssistantReply: 'At your service, Sir.',
  wakeWordActive: false,
  wakeWordEngine: 'stopped',
  micPermissionGranted: false,

  categories: [],
  memories: [],
  reminders: [],
  documents: [],
  chatConversationId: null,
  voiceConversationId: null,
  chatMessages: [],
  voiceMessages: [],
  briefing: null,
  settings: DEFAULT_SETTINGS,

  pendingConfirmation: null,
  pendingShare: null,

  initialize: async () => {
    try {
      const settings = await loadSettings();
      if (settings.biometricLockEnabled) {
        set({ isLocked: true, settings });
        const auth = await authenticateWithBiometrics();
        if (!auth.success) {
          set({ lastError: auth.error || 'Biometric unlock required', initialized: true });
          return;
        }
      }

      await syncPendingNotificationActions();
      await ensureAllPendingAlarmsScheduled();

      const [chatConv, voiceConv] = await Promise.all([
        getOrCreateConversation('chat'),
        getOrCreateConversation('voice'),
      ]);

      set({
        settings,
        isLocked: false,
        chatConversationId: chatConv.id,
        voiceConversationId: voiceConv.id,
      });

      await get().refreshAllData();
      await get().refreshConnectivity();

      if (isJarvisNativeAvailable) {
        const wakeStatus = await NativeWakeWordBridge.getStatus();
        set({
          wakeWordActive: wakeStatus.active,
          wakeWordEngine: wakeStatus.engine,
          micPermissionGranted: wakeStatus.micPermissionGranted,
        });

        const initialShare = await NativeShareBridge.getInitialSharedContent();
        if (initialShare) {
          set({ pendingShare: analyzeSharedPayload(initialShare) });
        }
      }

      set({ initialized: true });
    } catch (err) {
      set({
        initialized: true,
        orbState: 'error',
        lastError: err instanceof Error ? err.message : 'Initialization error',
      });
    }
  },

  unlockWithBiometrics: async () => {
    const auth = await authenticateWithBiometrics();
    if (auth.success) {
      set({ isLocked: false, lastError: null });
      if (!get().briefing) {
        await get().refreshAllData();
      }
      return true;
    }
    set({ lastError: auth.error || 'Authentication failed' });
    return false;
  },

  refreshAllData: async () => {
    const { chatConversationId, voiceConversationId } = get();
    const [categories, memories, reminders, documents, briefing, chatMessages, voiceMessages] =
      await Promise.all([
        listCategories(),
        listMemories(),
        listReminders('all'),
        listDocuments(),
        generateDailyBriefing(),
        chatConversationId ? listConversationMessages(chatConversationId) : Promise.resolve([]),
        voiceConversationId ? listConversationMessages(voiceConversationId) : Promise.resolve([]),
      ]);

    set({
      categories,
      memories,
      reminders,
      documents,
      briefing,
      chatMessages,
      voiceMessages,
    });
  },

  refreshConnectivity: async () => {
    try {
      if (isJarvisNativeAvailable) {
        const net = await NativeWakeWordBridge.getConnectivityStatus();
        set({ isOnline: net.isConnected });
        return net.isConnected;
      }
      return true;
    } catch {
      return get().isOnline;
    }
  },

  startVoiceListening: async (fromWakeWord = false) => {
    try {
      const granted = await requestMicrophonePermission();
      set({ micPermissionGranted: granted });
      if (!granted) {
        set({
          orbState: 'error',
          lastError: 'Microphone permission is required for voice commands, Sir.',
        });
        return;
      }

      await stopJarvisSpeaking();

      if (fromWakeWord) {
        await playWakeActivationChime();
        set({
          orbState: 'speaking',
          lastAssistantReply: 'Yes, Sir?',
          liveTranscript: '',
        });
        const { settings, isOnline } = get();
        await speakJarvisResponse('Yes, Sir?', settings, isOnline);
        // Short natural pause before opening speech capture
        await new Promise((r) => setTimeout(r, 650));
      }

      const online = await get().refreshConnectivity();
      set({
        orbState: 'listening',
        liveTranscript: '',
        lastError: null,
      });

      await NativeVoiceBridge.startListening(
        get().settings.preferredLanguage || 'en-US',
        !online
      );
    } catch (err) {
      set({
        orbState: 'error',
        lastError: err instanceof Error ? err.message : 'Unable to start listening.',
      });
    }
  },

  stopVoiceListening: async () => {
    await NativeVoiceBridge.stopListening().catch(() => undefined);
    if (get().orbState === 'listening') {
      set({ orbState: 'idle', rmsLevel: 0 });
    }
  },

  stopSpeaking: async () => {
    await stopJarvisSpeaking();
    set({ orbState: 'idle' });
  },

  handleSpeechPartial: (text: string) => {
    set({ liveTranscript: text });
  },

  handleSpeechRms: (rms: number) => {
    // Normalize Android SpeechRecognizer RMS (-2..12 dB) into 0..1
    const norm = Math.max(0, Math.min(1, (rms + 2) / 12));
    set({ rmsLevel: norm });
  },

  handleSpeechResult: async (text: string, mode = 'voice') => {
    const clean = text.trim();
    set({ liveTranscript: clean, rmsLevel: 0 });
    if (!clean) {
      set({ orbState: 'idle' });
      return;
    }
    await get().sendUserMessage(clean, mode, 'voice');
  },

  handleSpeechError: (code: number, message: string) => {
    // Error codes 6 (speech timeout) & 7 (no match) are normal quiet ends
    if (code === 6 || code === 7) {
      set({ orbState: 'idle', rmsLevel: 0 });
      return;
    }
    set({
      orbState: 'error',
      rmsLevel: 0,
      lastError: message,
    });
  },

  sendUserMessage: async (text: string, mode = 'chat', source = 'text') => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const { chatConversationId, voiceConversationId, settings } = get();
    const convId =
      mode === 'voice'
        ? voiceConversationId || (await getOrCreateConversation('voice')).id
        : chatConversationId || (await getOrCreateConversation('chat')).id;

    set({ orbState: 'thinking', lastError: null });

    await appendConversationMessage({
      conversationId: convId,
      role: 'user',
      content: trimmed,
    });

    const history = await listConversationMessages(convId, 20);
    const isOnline = await get().refreshConnectivity();

    const aiRes = await processJarvisPrompt({
      userText: trimmed,
      history,
      source,
      settings,
      isOnline,
    });

    await appendConversationMessage({
      conversationId: convId,
      role: 'assistant',
      content: aiRes.reply,
      toolCalls: aiRes.toolCalls,
      referencedMemoryIds: aiRes.referencedMemoryIds,
    });

    await get().refreshAllData();

    set({
      lastAssistantReply: aiRes.reply,
      statusBanner: aiRes.offlineNotice || null,
      pendingConfirmation: aiRes.pendingConfirmation ?? get().pendingConfirmation,
      orbState: mode === 'voice' ? 'speaking' : 'idle',
    });

    if (mode === 'voice') {
      await speakJarvisResponse(aiRes.reply, settings, isOnline, {
        onStart: () => set({ orbState: 'speaking' }),
        onDone: () => set({ orbState: 'idle' }),
        onError: (err) => set({ orbState: 'error', lastError: err }),
      });
    }
  },

  toggleWakeWordService: async (enable: boolean) => {
    try {
      if (enable) {
        const micOk = await requestMicrophonePermission();
        await requestNotificationPermission().catch(() => false);
        set({ micPermissionGranted: micOk });
        if (!micOk) {
          set({
            lastError: 'Microphone permission denied. Wake-word service cannot start.',
            wakeWordActive: false,
          });
          return;
        }
        const picovoiceKey = await getSecureValue('PICOVOICE_ACCESS_KEY');
        await NativeWakeWordBridge.startService(picovoiceKey, null);
        await get().updateSettings({ wakeWordEnabled: true, backgroundListeningEnabled: true });
        await logAutomation('wake_word_started', 'success', 'Started local wake-word service');
      } else {
        await NativeWakeWordBridge.stopService();
        await get().updateSettings({ wakeWordEnabled: false, backgroundListeningEnabled: false });
        set({ wakeWordActive: false, wakeWordEngine: 'stopped' });
        await logAutomation('wake_word_stopped', 'success', 'Stopped local wake-word service');
      }
    } catch (err) {
      set({
        lastError: err instanceof Error ? err.message : 'Wake-word service error',
        wakeWordActive: false,
      });
    }
  },

  setWakeWordStatus: (active: boolean, engine: string, reason?: string) => {
    set({
      wakeWordActive: active,
      wakeWordEngine: engine,
      lastError: !active && reason && engine === 'restricted' ? reason : get().lastError,
    });
  },

  addManualMemory: async (input) => {
    const res = await saveMemory({
      title: input.title,
      originalInput: input.originalInput,
      categoryName: input.categoryName,
      tags: input.tags,
      importance: input.importance,
      source: 'text',
      expiresAt: input.expiresAt ?? null,
    });
    await get().refreshAllData();
    return res.memory;
  },

  editExistingMemory: async (id, updates) => {
    await updateMemory(id, updates);
    await get().refreshAllData();
  },

  removeMemory: async (id) => {
    await deleteMemory(id);
    await get().refreshAllData();
  },

  addCategory: async (name) => {
    const cat = await createCustomCategory(name);
    await get().refreshAllData();
    return cat;
  },

  addReminder: async (input) => {
    const rem = await createAndScheduleReminder(input);
    await get().refreshAllData();
    return rem;
  },

  toggleCompleteReminder: async (id) => {
    await completeReminder(id);
    await get().refreshAllData();
  },

  snoozeExistingReminder: async (id, minutes = 10) => {
    await snoozeReminder(id, minutes);
    await get().refreshAllData();
  },

  updateExistingReminder: async (id, updates) => {
    await editReminder(id, updates);
    await get().refreshAllData();
  },

  deleteReminder: async (id) => {
    await removeReminder(id);
    await get().refreshAllData();
  },

  uploadOrScanDocument: async (input) => {
    const doc = await ingestDocumentFile(input);
    await get().refreshAllData();
    return doc;
  },

  summarizeDocument: async (docId, consentGranted = false) => {
    const { settings } = get();
    const isOnline = await get().refreshConnectivity();
    const res = await summarizeDocumentWithAi(docId, settings, isOnline, consentGranted);
    if (res.requiresConsent) {
      set({
        pendingConfirmation: {
          id: `doc_consent_${Date.now()}`,
          actionType: 'send_sensitive_document_to_cloud',
          title: 'Sensitive Document Consent',
          message:
            'Sir, this document contains sensitive details. Confirm if you want cloud AI to summarize it, or keep processing strictly offline.',
          payload: { documentId: docId },
        },
      });
      return;
    }
    await get().refreshAllData();
  },

  deleteDocument: async (docId) => {
    await deleteDocumentRecord(docId);
    await get().refreshAllData();
  },

  speakBriefing: async () => {
    const briefing = await generateDailyBriefing();
    set({ briefing, orbState: 'speaking', lastAssistantReply: briefing.spokenSummary });
    const isOnline = await get().refreshConnectivity();
    await speakJarvisResponse(briefing.spokenSummary, get().settings, isOnline, {
      onStart: () => set({ orbState: 'speaking' }),
      onDone: () => set({ orbState: 'idle' }),
      onError: () => set({ orbState: 'idle' }),
    });
  },

  setPendingShare: (payload) => set({ pendingShare: payload }),

  resolveSharedContent: async (action) => {
    const share = get().pendingShare;
    if (!share || action === 'dismiss') {
      set({ pendingShare: null });
      return;
    }

    if (action === 'ingest_doc' && share.fileUri) {
      await get().uploadOrScanDocument({
        sourceUri: share.fileUri,
        fileName: share.fileName || `shared_${Date.now()}`,
        mimeType: share.mimeType || 'application/octet-stream',
      });
      set({
        pendingShare: null,
        lastAssistantReply: 'Certainly, Sir. I have extracted and indexed the shared document.',
      });
      return;
    }

    if (action === 'create_reminder' && share.detectedDates && share.detectedDates.length > 0) {
      const firstDate = share.detectedDates[0];
      const due = new Date(`${firstDate.isoDate}T09:00:00`);
      await get().addReminder({
        title: (share.text || 'Shared event').slice(0, 60),
        notes: share.text || '',
        dueAt: due.toISOString(),
        priority: 'high',
      });
      set({
        pendingShare: null,
        lastAssistantReply: `Certainly, Sir. I've scheduled a reminder for ${firstDate.isoDate}.`,
      });
      return;
    }

    // Save as memory
    await saveMemory({
      title: share.url
        ? `Saved Link: ${share.url.slice(0, 48)}`
        : (share.text || share.fileName || 'Shared Note').slice(0, 56),
      originalInput: share.text || share.url || share.fileName || '',
      categoryName: share.url ? 'General' : 'Personal',
      tags: share.url ? ['reference', 'link'] : ['shared'],
      source: share.url ? 'shared_link' : 'text',
      isSensitive: Boolean(share.isSensitiveLikely),
    });
    await get().refreshAllData();
    set({
      pendingShare: null,
      lastAssistantReply: 'Certainly, Sir. I have saved that shared item to your memories.',
    });
  },

  setPendingConfirmation: (conf) => set({ pendingConfirmation: conf }),

  confirmPendingAction: async () => {
    const conf = get().pendingConfirmation;
    if (!conf) return;
    set({ pendingConfirmation: null });

    if (conf.actionType === 'delete_memory' && conf.payload.memoryId) {
      await get().removeMemory(String(conf.payload.memoryId));
      set({ lastAssistantReply: 'The memory has been deleted, Sir.' });
    } else if (conf.actionType === 'send_sensitive_document_to_cloud' && conf.payload.documentId) {
      await get().summarizeDocument(String(conf.payload.documentId), true);
    } else if (conf.actionType === 'delete_all_data') {
      await get().eraseAllData();
    }
  },

  clearChatHistory: async (mode) => {
    const id = mode === 'voice' ? get().voiceConversationId : get().chatConversationId;
    if (id) {
      await clearConversationMessages(id);
      await get().refreshAllData();
    }
  },

  updateSettings: async (partial) => {
    const current = get().settings;
    const next: JarvisSettings = {
      ...current,
      ...partial,
      voice: {
        ...current.voice,
        ...(partial.voice ?? {}),
      },
    };
    await saveSettings(next);
    set({ settings: next });
  },

  eraseAllData: async () => {
    await wipeAllPersonalData();
    await get().refreshAllData();
    set({ lastAssistantReply: 'All personal data has been erased from your device, Sir.' });
  },
}));
