import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { JARVIS_COLORS } from '@/constants/theme';
import { speakJarvisResponse, stopJarvisSpeaking } from '@/services/voiceService';
import { useJarvisStore } from '@/store/useJarvisStore';

const SUGGESTED_QUESTIONS = [
  'What did I ask you to remember yesterday?',
  'What are my pending tasks?',
  'When does my passport expire?',
  'Show my saved movie list.',
  'What project ideas have I saved?',
  'Give me my daily briefing.',
];

export default function ChatScreen() {
  const router = useRouter();
  const listRef = useRef<FlatList>(null);
  const [inputText, setInputText] = useState('');
  const [speakReplies, setSpeakReplies] = useState(true);

  const {
    isOnline,
    orbState,
    chatMessages,
    settings,
    sendUserMessage,
    startVoiceListening,
    clearChatHistory,
  } = useJarvisStore();

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if (!text) return;
    if (!overrideText) setInputText('');

    await sendUserMessage(text, 'chat', 'text');
    if (speakReplies) {
      const latest = useJarvisStore.getState().lastAssistantReply;
      await speakJarvisResponse(latest, settings, isOnline);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>JARVIS INTERFACE</Text>
          <Text style={styles.subtitle}>
            {isOnline ? 'Memory + Gemini Tool Engine' : 'Offline Local Engine'}
          </Text>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={[styles.iconPill, speakReplies && styles.iconPillActive]}
            onPress={() => {
              if (speakReplies) void stopJarvisSpeaking();
              setSpeakReplies(!speakReplies);
            }}
          >
            <Ionicons
              name={speakReplies ? 'volume-high' : 'volume-mute'}
              size={16}
              color={speakReplies ? JARVIS_COLORS.cyanBright : JARVIS_COLORS.textMuted}
            />
            <Text
              style={[
                styles.iconPillText,
                speakReplies && { color: JARVIS_COLORS.cyanBright },
              ]}
            >
              Voice
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => void clearChatHistory('chat')}
          >
            <Ionicons name="trash-outline" size={17} color={JARVIS_COLORS.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Suggested Questions */}
      <View style={{ height: 42 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.suggestionsScroll}
        >
          {SUGGESTED_QUESTIONS.map((q) => (
            <TouchableOpacity
              key={q}
              style={styles.suggestionChip}
              onPress={() => void handleSend(q)}
            >
              <Text style={styles.suggestionText}>{q}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={80}
      >
        <FlatList
          ref={listRef}
          data={chatMessages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.messagesList}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>Good day, Sir.</Text>
              <Text style={styles.emptyBody}>
                Ask me to remember important dates, search your saved memories, schedule
                reminders, or inspect your uploaded documents.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View
              style={[
                styles.bubble,
                item.role === 'user' ? styles.userBubble : styles.assistantBubble,
              ]}
            >
              <Text style={styles.roleLabel}>
                {item.role === 'user' ? 'YOU' : 'JARVIS'}
              </Text>
              <Text style={styles.msgText}>{item.content}</Text>
              {item.referencedMemoryIds && item.referencedMemoryIds.length > 0 && (
                <TouchableOpacity
                  style={styles.memRefChip}
                  onPress={() => router.push('/(tabs)/memories')}
                >
                  <Ionicons name="albums-outline" size={12} color={JARVIS_COLORS.cyan} />
                  <Text style={styles.memRefText}>
                    {item.referencedMemoryIds.length} memory{' '}
                    {item.referencedMemoryIds.length === 1 ? 'record' : 'records'} referenced
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        />

        {orbState === 'thinking' && (
          <View style={styles.thinkingBar}>
            <ActivityIndicator size="small" color={JARVIS_COLORS.cyan} />
            <Text style={styles.thinkingText}>JARVIS is processing, Sir...</Text>
          </View>
        )}

        {/* Composer */}
        <View style={styles.composer}>
          <TouchableOpacity
            style={styles.voiceInputBtn}
            onPress={() => {
              router.push('/voice');
              void startVoiceListening(false);
            }}
          >
            <Ionicons name="mic" size={20} color={JARVIS_COLORS.cyanBright} />
          </TouchableOpacity>
          <TextInput
            value={inputText}
            onChangeText={setInputText}
            placeholder="Message JARVIS..."
            placeholderTextColor={JARVIS_COLORS.textMuted}
            style={styles.input}
            multiline
            onSubmitEditing={() => void handleSend()}
          />
          <TouchableOpacity
            style={[styles.sendBtn, !inputText.trim() && { opacity: 0.45 }]}
            disabled={!inputText.trim() || orbState === 'thinking'}
            onPress={() => void handleSend()}
          >
            <Ionicons name="send" size={18} color="#04101E" />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: JARVIS_COLORS.bgPrimary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  title: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
  subtitle: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    backgroundColor: JARVIS_COLORS.bgElevated,
  },
  iconPillActive: {
    borderColor: JARVIS_COLORS.borderActive,
    backgroundColor: JARVIS_COLORS.cyanSoft,
  },
  iconPillText: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: JARVIS_COLORS.bgElevated,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  suggestionsScroll: {
    paddingHorizontal: 16,
    gap: 8,
    alignItems: 'center',
  },
  suggestionChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: JARVIS_COLORS.bgElevated,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  suggestionText: {
    color: JARVIS_COLORS.cyan,
    fontSize: 12,
    fontWeight: '500',
  },
  messagesList: {
    padding: 16,
    gap: 12,
    paddingBottom: 20,
  },
  emptyCard: {
    padding: 20,
    borderRadius: 18,
    backgroundColor: JARVIS_COLORS.bgGlass,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    gap: 8,
    marginTop: 20,
  },
  emptyTitle: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 18,
    fontWeight: '700',
  },
  emptyBody: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  bubble: {
    maxWidth: '88%',
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    gap: 4,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: 'rgba(29, 142, 255, 0.16)',
    borderColor: 'rgba(56, 189, 248, 0.35)',
  },
  assistantBubble: {
    alignSelf: 'flex-start',
    backgroundColor: JARVIS_COLORS.bgGlass,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  roleLabel: {
    color: JARVIS_COLORS.cyan,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  msgText: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 14,
    lineHeight: 21,
  },
  memRefChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: JARVIS_COLORS.cyanSoft,
  },
  memRefText: {
    color: JARVIS_COLORS.cyan,
    fontSize: 11,
    fontWeight: '600',
  },
  thinkingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 6,
  },
  thinkingText: {
    color: JARVIS_COLORS.cyan,
    fontSize: 12,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: JARVIS_COLORS.borderSubtle,
    backgroundColor: JARVIS_COLORS.bgSecondary,
  },
  voiceInputBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: JARVIS_COLORS.cyanSoft,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
  },
  input: {
    flex: 1,
    maxHeight: 110,
    backgroundColor: JARVIS_COLORS.bgPrimary,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    color: JARVIS_COLORS.textPrimary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: JARVIS_COLORS.cyan,
  },
});
