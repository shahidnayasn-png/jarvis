import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassCard } from '@/components/GlassCard';
import { JARVIS_COLORS } from '@/constants/theme';
import { exportAllDataAsJson, restoreFromBackupJson } from '@/db/database';
import {
  isJarvisNativeAvailable,
  NativeVoiceInfo,
  NativeWakeWordBridge,
} from '@/native/JarvisNative';
import {
  getSecureValue,
  isBiometricAvailable,
  setSecureValue,
} from '@/services/securityService';
import { listJarvisVoices, speakJarvisResponse } from '@/services/voiceService';
import { useJarvisStore } from '@/store/useJarvisStore';
import { TtsProviderId } from '@/types/jarvis';

export default function SettingsScreen() {
  const {
    settings,
    isOnline,
    wakeWordActive,
    wakeWordEngine,
    memories,
    documents,
    reminders,
    updateSettings,
    toggleWakeWordService,
    refreshAllData,
    setPendingConfirmation,
  } = useJarvisStore();

  const [voices, setVoices] = useState<NativeVoiceInfo[]>([]);
  const [proxyUrlInput, setProxyUrlInput] = useState(settings.backendProxyUrl);
  const [proxyToken, setProxyToken] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [picovoiceKey, setPicovoiceKey] = useState('');
  const [elevenKey, setElevenKey] = useState('');
  const [batteryExempt, setBatteryExempt] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);

  useEffect(() => {
    void listJarvisVoices().then((v) => setVoices(v.slice(0, 8)));
    void isBiometricAvailable().then(setBiometricSupported);
    if (isJarvisNativeAvailable) {
      void NativeWakeWordBridge.isIgnoringBatteryOptimizations().then(setBatteryExempt);
    }
    void Promise.all([
      getSecureValue('PROXY_AUTH_TOKEN'),
      getSecureValue('DIRECT_GEMINI_KEY'),
      getSecureValue('PICOVOICE_ACCESS_KEY'),
      getSecureValue('ELEVENLABS_KEY'),
    ]).then(([pt, gk, pk, ek]) => {
      if (pt) setProxyToken(pt);
      if (gk) setGeminiKey(gk);
      if (pk) setPicovoiceKey(pk);
      if (ek) setElevenKey(ek);
    });
  }, []);

  const adjustVoiceParam = async (
    field: 'speed' | 'pitch' | 'volume',
    delta: number,
    min: number,
    max: number
  ) => {
    const nextVal = Number(
      Math.max(min, Math.min(max, settings.voice[field] + delta)).toFixed(2)
    );
    await updateSettings({
      voice: { ...settings.voice, [field]: nextVal },
    });
  };

  const handleSaveCloudKeys = async () => {
    await updateSettings({ backendProxyUrl: proxyUrlInput.trim() });
    await Promise.all([
      setSecureValue('PROXY_AUTH_TOKEN', proxyToken),
      setSecureValue('DIRECT_GEMINI_KEY', geminiKey),
      setSecureValue('PICOVOICE_ACCESS_KEY', picovoiceKey),
      setSecureValue('ELEVENLABS_KEY', elevenKey),
    ]);
    Alert.alert('JARVIS', 'Configuration saved securely in Android Keystore, Sir.');
  };

  const handleExportBackup = async () => {
    try {
      const json = await exportAllDataAsJson();
      const backupFile = new File(Paths.cache, `jarvis_backup_${Date.now()}.json`);
      await backupFile.write(json);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(backupFile.uri, {
          mimeType: 'application/json',
          dialogTitle: 'Export JARVIS Memory Backup',
        });
      } else {
        Alert.alert('Backup Created', `Saved to ${backupFile.uri}`);
      }
    } catch (err) {
      Alert.alert(
        'Export Error',
        err instanceof Error ? err.message : 'Unable to export backup.'
      );
    }
  };

  const handleRestoreBackup = async () => {
    try {
      const pick = await DocumentPicker.getDocumentAsync({
        type: 'application/json',
        copyToCacheDirectory: true,
      });
      if (pick.canceled || !pick.assets?.[0]) return;
      const pickedFile = new File(pick.assets[0].uri);
      const raw = await pickedFile.text();
      const summary = await restoreFromBackupJson(raw);
      await refreshAllData();
      Alert.alert(
        'Restore Complete',
        `Sir, restored ${summary.memoriesRestored} memories, ${summary.remindersRestored} reminders, and ${summary.documentsRestored} documents.`
      );
    } catch (err) {
      Alert.alert(
        'Restore Error',
        err instanceof Error ? err.message : 'Invalid backup file.'
      );
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>SYSTEM CONFIGURATION</Text>
        <Text style={styles.subtitle}>Voice, Wake Word, AI Security & Vault</Text>

        {/* 1. Voice System */}
        <GlassCard style={styles.card}>
          <Text style={styles.sectionTitle}>JARVIS Voice System</Text>
          <Text style={styles.helperText}>
            Default deep male configuration. Cloud providers fall back cleanly to Android
            native TextToSpeech when offline.
          </Text>

          <View style={styles.chipRow}>
            {(
              [
                { id: 'android_native', label: 'Android Native' },
                { id: 'elevenlabs_proxy', label: 'ElevenLabs' },
                { id: 'google_cloud_proxy', label: 'Google TTS' },
              ] as Array<{ id: TtsProviderId; label: string }>
            ).map((p) => (
              <TouchableOpacity
                key={p.id}
                style={[
                  styles.chip,
                  settings.voice.provider === p.id && styles.chipActive,
                ]}
                onPress={() =>
                  void updateSettings({
                    voice: { ...settings.voice, provider: p.id },
                  })
                }
              >
                <Text
                  style={[
                    styles.chipText,
                    settings.voice.provider === p.id && styles.chipTextActive,
                  ]}
                >
                  {p.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Voice Selection */}
          <Text style={styles.fieldLabel}>Preferred Voice</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                style={[
                  styles.chip,
                  settings.voice.voiceId === 'auto_deep_male' && styles.chipActive,
                ]}
                onPress={() =>
                  void updateSettings({
                    voice: {
                      ...settings.voice,
                      voiceId: 'auto_deep_male',
                      voiceName: 'JARVIS Deep Male (Auto)',
                    },
                  })
                }
              >
                <Text
                  style={[
                    styles.chipText,
                    settings.voice.voiceId === 'auto_deep_male' && styles.chipTextActive,
                  ]}
                >
                  Auto Deep Male
                </Text>
              </TouchableOpacity>

              {voices.map((v) => (
                <TouchableOpacity
                  key={v.name}
                  style={[
                    styles.chip,
                    settings.voice.voiceId === v.name && styles.chipActive,
                  ]}
                  onPress={() =>
                    void updateSettings({
                      voice: {
                        ...settings.voice,
                        voiceId: v.name,
                        voiceName: v.name,
                      },
                    })
                  }
                >
                  <Text
                    style={[
                      styles.chipText,
                      settings.voice.voiceId === v.name && styles.chipTextActive,
                    ]}
                  >
                    {v.locale} • {v.name.slice(-8)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          {/* Speed / Pitch / Volume */}
          {(
            [
              { key: 'speed', label: 'Speed', min: 0.6, max: 1.5, step: 0.05 },
              { key: 'pitch', label: 'Pitch (Lower = Deeper)', min: 0.55, max: 1.25, step: 0.05 },
              { key: 'volume', label: 'Volume', min: 0.2, max: 1.0, step: 0.1 },
            ] as const
          ).map((ctrl) => (
            <View key={ctrl.key} style={styles.stepperRow}>
              <Text style={styles.rowLabel}>{ctrl.label}</Text>
              <View style={styles.stepperControls}>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() =>
                    void adjustVoiceParam(ctrl.key, -ctrl.step, ctrl.min, ctrl.max)
                  }
                >
                  <Ionicons name="remove" size={16} color={JARVIS_COLORS.cyanBright} />
                </TouchableOpacity>
                <Text style={styles.stepVal}>{settings.voice[ctrl.key].toFixed(2)}</Text>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() =>
                    void adjustVoiceParam(ctrl.key, ctrl.step, ctrl.min, ctrl.max)
                  }
                >
                  <Ionicons name="add" size={16} color={JARVIS_COLORS.cyanBright} />
                </TouchableOpacity>
              </View>
            </View>
          ))}

          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() =>
              void speakJarvisResponse(
                'Good day, Sir. JARVIS vocal synthesis is calibrated and ready.',
                settings,
                isOnline
              )
            }
          >
            <Ionicons name="volume-high" size={18} color="#04101E" />
            <Text style={styles.primaryBtnText}>Test JARVIS Voice</Text>
          </TouchableOpacity>
        </GlassCard>

        {/* 2. Wake-Word & Background Listening */}
        <GlassCard style={styles.card}>
          <Text style={styles.sectionTitle}>Wake-Word Activation ("Jarvis")</Text>
          <Text style={styles.helperText}>
            Runs strictly locally on-device via an Android Foreground Microphone Service with
            a persistent privacy notification. Audio is never uploaded until activated. Android
            may restrict background mic access on some OEMs when battery saver is active.
          </Text>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>Background Wake Listening</Text>
              <Text style={styles.rowSub}>Engine: {wakeWordEngine}</Text>
            </View>
            <Switch
              value={wakeWordActive}
              onValueChange={(val) => void toggleWakeWordService(val)}
              trackColor={{ false: '#1E293B', true: JARVIS_COLORS.cyan }}
            />
          </View>

          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => void NativeWakeWordBridge.requestIgnoreBatteryOptimizations()}
          >
            <Ionicons name="battery-charging-outline" size={16} color={JARVIS_COLORS.cyanBright} />
            <Text style={styles.secondaryBtnText}>
              {batteryExempt
                ? 'Battery Optimization Exempted'
                : 'Allow Background Battery Exemption'}
            </Text>
          </TouchableOpacity>
        </GlassCard>

        {/* 3. AI & Privacy Controls */}
        <GlassCard style={styles.card}>
          <Text style={styles.sectionTitle}>AI Provider & Privacy</Text>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>Cloud AI Processing (Gemini)</Text>
              <Text style={styles.rowSub}>
                Disable to keep 100% of queries strictly on-device.
              </Text>
            </View>
            <Switch
              value={settings.cloudAiEnabled}
              onValueChange={(val) => void updateSettings({ cloudAiEnabled: val })}
              trackColor={{ false: '#1E293B', true: JARVIS_COLORS.cyan }}
            />
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>Auto-Save Important Info</Text>
              <Text style={styles.rowSub}>
                Off by default: JARVIS only saves when you ask.
              </Text>
            </View>
            <Switch
              value={settings.autoSaveImportantInfo}
              onValueChange={(val) => void updateSettings({ autoSaveImportantInfo: val })}
              trackColor={{ false: '#1E293B', true: JARVIS_COLORS.cyan }}
            />
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>Biometric App Lock</Text>
              <Text style={styles.rowSub}>
                {biometricSupported
                  ? 'Protect vault with fingerprint / biometrics.'
                  : 'Biometric hardware not enrolled on this device.'}
              </Text>
            </View>
            <Switch
              value={settings.biometricLockEnabled}
              disabled={!biometricSupported}
              onValueChange={(val) => void updateSettings({ biometricLockEnabled: val })}
              trackColor={{ false: '#1E293B', true: JARVIS_COLORS.cyan }}
            />
          </View>

          <Text style={styles.fieldLabel}>Backend Proxy URL (Recommended)</Text>
          <TextInput
            value={proxyUrlInput}
            onChangeText={setProxyUrlInput}
            placeholder="https://your-jarvis-proxy.example.com"
            placeholderTextColor={JARVIS_COLORS.textMuted}
            autoCapitalize="none"
            style={styles.input}
          />

          <Text style={styles.fieldLabel}>Proxy Auth Token (SecureStore)</Text>
          <TextInput
            value={proxyToken}
            onChangeText={setProxyToken}
            placeholder="Bearer token..."
            placeholderTextColor={JARVIS_COLORS.textMuted}
            secureTextEntry
            style={styles.input}
          />

          <Text style={styles.fieldLabel}>Optional Direct Gemini API Key (SecureStore)</Text>
          <TextInput
            value={geminiKey}
            onChangeText={setGeminiKey}
            placeholder="Stored only in Android Keystore..."
            placeholderTextColor={JARVIS_COLORS.textMuted}
            secureTextEntry
            style={styles.input}
          />

          <Text style={styles.fieldLabel}>Optional ElevenLabs API Key (SecureStore)</Text>
          <TextInput
            value={elevenKey}
            onChangeText={setElevenKey}
            placeholder="For expressive cloud male voice..."
            placeholderTextColor={JARVIS_COLORS.textMuted}
            secureTextEntry
            style={styles.input}
          />

          <Text style={styles.fieldLabel}>Optional Picovoice AccessKey (SecureStore)</Text>
          <TextInput
            value={picovoiceKey}
            onChangeText={setPicovoiceKey}
            placeholder="For Porcupine custom 'Jarvis' wake model..."
            placeholderTextColor={JARVIS_COLORS.textMuted}
            secureTextEntry
            style={styles.input}
          />

          <TouchableOpacity style={styles.primaryBtn} onPress={() => void handleSaveCloudKeys()}>
            <Ionicons name="shield-checkmark-outline" size={18} color="#04101E" />
            <Text style={styles.primaryBtnText}>Save Secure Credentials</Text>
          </TouchableOpacity>
        </GlassCard>

        {/* 4. Language */}
        <GlassCard style={styles.card}>
          <Text style={styles.sectionTitle}>Language & Recognition</Text>
          <View style={styles.chipRow}>
            {(['en-US', 'en-GB', 'en-IN', 'en-AU'] as const).map((lang) => (
              <TouchableOpacity
                key={lang}
                style={[
                  styles.chip,
                  settings.preferredLanguage === lang && styles.chipActive,
                ]}
                onPress={() =>
                  void updateSettings({
                    preferredLanguage: lang,
                    voice: { ...settings.voice, language: lang },
                  })
                }
              >
                <Text
                  style={[
                    styles.chipText,
                    settings.preferredLanguage === lang && styles.chipTextActive,
                  ]}
                >
                  {lang}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </GlassCard>

        {/* 5. Storage, Backup & Erase */}
        <GlassCard style={styles.card}>
          <Text style={styles.sectionTitle}>Data Storage & Backup</Text>
          <Text style={styles.helperText}>
            Stored locally in encrypted-capable SQLite: {memories.length} memories,{' '}
            {reminders.length} reminders, {documents.length} documents.
          </Text>

          <View style={styles.dualRow}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => void handleExportBackup()}>
              <Ionicons name="download-outline" size={16} color={JARVIS_COLORS.cyanBright} />
              <Text style={styles.secondaryBtnText}>Export JSON</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => void handleRestoreBackup()}>
              <Ionicons name="cloud-upload-outline" size={16} color={JARVIS_COLORS.cyanBright} />
              <Text style={styles.secondaryBtnText}>Restore JSON</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.dangerBtn}
            onPress={() =>
              setPendingConfirmation({
                id: `wipe_${Date.now()}`,
                actionType: 'delete_all_data',
                title: 'Erase All Personal Data',
                message:
                  'Sir, this will permanently delete all memories, reminders, documents, and conversation history from this device.',
                payload: {},
              })
            }
          >
            <Ionicons name="trash" size={17} color="#FCA5A5" />
            <Text style={styles.dangerBtnText}>Erase All Personal Data</Text>
          </TouchableOpacity>
        </GlassCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: JARVIS_COLORS.bgPrimary,
  },
  scroll: {
    padding: 16,
    gap: 14,
    paddingBottom: 34,
  },
  title: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  subtitle: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 12,
    marginBottom: 4,
  },
  card: {
    gap: 12,
  },
  sectionTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  helperText: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    backgroundColor: JARVIS_COLORS.bgPrimary,
  },
  chipActive: {
    borderColor: JARVIS_COLORS.cyan,
    backgroundColor: JARVIS_COLORS.cyanSoft,
  },
  chipText: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextActive: {
    color: JARVIS_COLORS.cyanBright,
    fontWeight: '700',
  },
  fieldLabel: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    backgroundColor: JARVIS_COLORS.bgPrimary,
  },
  stepVal: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 13,
    fontWeight: '700',
    minWidth: 38,
    textAlign: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowLabel: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  rowSub: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
  },
  input: {
    backgroundColor: JARVIS_COLORS.bgPrimary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    color: JARVIS_COLORS.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: JARVIS_COLORS.cyan,
    paddingVertical: 12,
    borderRadius: 12,
  },
  primaryBtnText: {
    color: '#04101E',
    fontWeight: '800',
    fontSize: 14,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: JARVIS_COLORS.cyanSoft,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  secondaryBtnText: {
    color: JARVIS_COLORS.cyanBright,
    fontWeight: '700',
    fontSize: 12,
  },
  dualRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.5)',
    backgroundColor: JARVIS_COLORS.crimsonSoft,
  },
  dangerBtnText: {
    color: '#FCA5A5',
    fontWeight: '800',
    fontSize: 13,
  },
});
