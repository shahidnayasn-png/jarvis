import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { JarvisLogo } from '@/components/JarvisLogo';
import { JARVIS_COLORS } from '@/constants/theme';
import { buildSharedPromptMessage } from '@/services/shareService';
import { useJarvisStore } from '@/store/useJarvisStore';

export const GlobalOverlays: React.FC = () => {
  const {
    isLocked,
    unlockWithBiometrics,
    pendingConfirmation,
    setPendingConfirmation,
    confirmPendingAction,
    pendingShare,
    resolveSharedContent,
    lastError,
  } = useJarvisStore();

  const sharePrompt = pendingShare ? buildSharedPromptMessage(pendingShare) : null;

  return (
    <>
      {/* Biometric Lock Screen */}
      <Modal visible={isLocked} animationType="fade" transparent={false}>
        <View style={styles.lockScreen}>
          <JarvisLogo size={82} />
          <Text style={styles.lockTitle}>JARVIS SECURITY VAULT</Text>
          <Text style={styles.lockSub}>
            Authentication required before accessing your personal memories, Sir.
          </Text>
          {lastError ? <Text style={styles.errorText}>{lastError}</Text> : null}
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => void unlockWithBiometrics()}
          >
            <Ionicons name="finger-print" size={20} color="#04101E" />
            <Text style={styles.primaryBtnText}>Unlock JARVIS</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      {/* Destructive / Sensitive Confirmation Modal */}
      <Modal visible={Boolean(pendingConfirmation)} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Ionicons name="shield-checkmark" size={22} color={JARVIS_COLORS.amber} />
              <Text style={styles.modalTitle}>{pendingConfirmation?.title}</Text>
            </View>
            <Text style={styles.modalBody}>{pendingConfirmation?.message}</Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.ghostBtn}
                onPress={() => setPendingConfirmation(null)}
              >
                <Text style={styles.ghostBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: JARVIS_COLORS.cyan }]}
                onPress={() => void confirmPendingAction()}
              >
                <Text style={styles.primaryBtnText}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Smart Shared Content Action Modal */}
      <Modal visible={Boolean(pendingShare)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Ionicons name="share-social" size={22} color={JARVIS_COLORS.cyan} />
              <Text style={styles.modalTitle}>{sharePrompt?.title}</Text>
            </View>
            <Text style={styles.modalBody}>{sharePrompt?.question}</Text>
            {pendingShare?.text ? (
              <View style={styles.previewBox}>
                <Text style={styles.previewText} numberOfLines={4}>
                  {pendingShare.text}
                </Text>
              </View>
            ) : null}

            <View style={styles.shareButtons}>
              {(pendingShare?.type === 'pdf' || pendingShare?.type === 'image') && (
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => void resolveSharedContent('ingest_doc')}
                >
                  <Ionicons name="scan-outline" size={18} color="#04101E" />
                  <Text style={styles.primaryBtnText}>Extract & Save Document</Text>
                </TouchableOpacity>
              )}

              {pendingShare?.detectedDates && pendingShare.detectedDates.length > 0 && (
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => void resolveSharedContent('create_reminder')}
                >
                  <Ionicons name="alarm-outline" size={18} color="#04101E" />
                  <Text style={styles.primaryBtnText}>Create Reminder</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => void resolveSharedContent('save_memory')}
              >
                <Ionicons name="bookmark-outline" size={18} color={JARVIS_COLORS.cyan} />
                <Text style={styles.secondaryBtnText}>Save to Memories</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.ghostBtn}
                onPress={() => void resolveSharedContent('dismiss')}
              >
                <Text style={styles.ghostBtnText}>Dismiss</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  lockScreen: {
    flex: 1,
    backgroundColor: JARVIS_COLORS.bgPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 16,
  },
  lockTitle: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 2.5,
  },
  lockSub: {
    color: JARVIS_COLORS.textSecondary,
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 22,
  },
  errorText: {
    color: JARVIS_COLORS.crimson,
    fontSize: 13,
    textAlign: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 14, 0.84)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: JARVIS_COLORS.bgElevated,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    padding: 20,
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  modalBody: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 21,
  },
  previewBox: {
    backgroundColor: JARVIS_COLORS.bgPrimary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    padding: 12,
  },
  previewText: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 19,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 6,
  },
  shareButtons: {
    gap: 10,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: JARVIS_COLORS.cyan,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  primaryBtnText: {
    color: '#04101E',
    fontWeight: '700',
    fontSize: 14,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: JARVIS_COLORS.cyanSoft,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  secondaryBtnText: {
    color: JARVIS_COLORS.cyanBright,
    fontWeight: '600',
    fontSize: 14,
  },
  ghostBtn: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  ghostBtnText: {
    color: JARVIS_COLORS.textSecondary,
    fontWeight: '600',
    fontSize: 14,
  },
});
