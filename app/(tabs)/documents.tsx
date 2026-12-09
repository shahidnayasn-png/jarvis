import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassCard } from '@/components/GlassCard';
import { JARVIS_COLORS } from '@/constants/theme';
import { searchDocuments } from '@/db/database';
import { useJarvisStore } from '@/store/useJarvisStore';
import { DocumentRecord } from '@/types/jarvis';
import { formatFriendlyDate } from '@/utils/dateParser';

export default function DocumentsScreen() {
  const {
    documents,
    uploadOrScanDocument,
    summarizeDocument,
    deleteDocument,
  } = useJarvisStore();

  const [query, setQuery] = useState('');
  const [displayed, setDisplayed] = useState<DocumentRecord[]>(documents);
  const [selectedDoc, setSelectedDoc] = useState<DocumentRecord | null>(null);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!query.trim()) {
        setDisplayed(documents);
        return;
      }
      const res = await searchDocuments(query.trim());
      if (active) setDisplayed(res);
    };
    void run();
    return () => {
      active = false;
    };
  }, [query, documents]);

  useEffect(() => {
    if (selectedDoc) {
      const updated = documents.find((d) => d.id === selectedDoc.id);
      if (updated) setSelectedDoc(updated);
    }
  }, [documents, selectedDoc]);

  const handleUploadFile = async () => {
    try {
      const pick = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*', 'text/*'],
        copyToCacheDirectory: true,
      });
      if (pick.canceled || !pick.assets?.[0]) return;
      const asset = pick.assets[0];
      setProcessing(true);
      await uploadOrScanDocument({
        sourceUri: asset.uri,
        fileName: asset.name,
        mimeType: asset.mimeType || 'application/octet-stream',
        fileSize: asset.size,
      });
    } catch (err) {
      Alert.alert(
        'Document Ingestion Error',
        err instanceof Error ? err.message : 'Unable to process selected file.'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleScanCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Sir, camera permission is needed to scan documents.');
        return;
      }
      const shot = await ImagePicker.launchCameraAsync({
        quality: 0.9,
      });
      if (shot.canceled || !shot.assets?.[0]) return;
      const asset = shot.assets[0];
      setProcessing(true);
      await uploadOrScanDocument({
        sourceUri: asset.uri,
        fileName: asset.fileName || `scan_${Date.now()}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
        fileSize: asset.fileSize,
      });
    } catch (err) {
      Alert.alert(
        'Scan Error',
        err instanceof Error ? err.message : 'Unable to scan document.'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handlePickImage = async () => {
    try {
      const pick = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (pick.canceled || !pick.assets?.[0]) return;
      const asset = pick.assets[0];
      setProcessing(true);
      await uploadOrScanDocument({
        sourceUri: asset.uri,
        fileName: asset.fileName || `screenshot_${Date.now()}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
        fileSize: asset.fileSize,
      });
    } catch (err) {
      Alert.alert(
        'OCR Error',
        err instanceof Error ? err.message : 'Unable to extract text from image.'
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>DOCUMENT VAULT</Text>
          <Text style={styles.subtitle}>ML Kit Offline OCR + Encrypted Storage</Text>
        </View>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionsBar}>
        <TouchableOpacity style={styles.primaryBtn} onPress={() => void handleScanCamera()}>
          <Ionicons name="camera-outline" size={17} color="#04101E" />
          <Text style={styles.primaryBtnText}>Scan</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondaryBtn} onPress={() => void handlePickImage()}>
          <Ionicons name="image-outline" size={17} color={JARVIS_COLORS.cyanBright} />
          <Text style={styles.secondaryBtnText}>Image</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondaryBtn} onPress={() => void handleUploadFile()}>
          <Ionicons name="document-attach-outline" size={17} color={JARVIS_COLORS.cyanBright} />
          <Text style={styles.secondaryBtnText}>PDF / File</Text>
        </TouchableOpacity>
      </View>

      {processing && (
        <View style={styles.processingBanner}>
          <ActivityIndicator size="small" color={JARVIS_COLORS.cyan} />
          <Text style={styles.processingText}>
            Extracting text & important dates with ML Kit OCR...
          </Text>
        </View>
      )}

      {/* Search */}
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={JARVIS_COLORS.cyan} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search documents, passport, expiry dates, OCR text..."
          placeholderTextColor={JARVIS_COLORS.textMuted}
          style={styles.searchInput}
        />
      </View>

      <FlatList
        data={displayed}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <GlassCard style={{ marginTop: 14 }}>
            <Text style={styles.emptyText}>
              No documents indexed yet, Sir. Scan a document or upload a PDF/image to extract
              dates and search its contents.
            </Text>
          </GlassCard>
        }
        renderItem={({ item }) => (
          <TouchableOpacity activeOpacity={0.85} onPress={() => setSelectedDoc(item)}>
            <GlassCard style={styles.docCard}>
              <View style={styles.docTop}>
                <View style={styles.badges}>
                  <View style={styles.catBadge}>
                    <Text style={styles.catBadgeText}>{item.categoryName}</Text>
                  </View>
                  {item.isSensitive && (
                    <View style={[styles.catBadge, { borderColor: JARVIS_COLORS.amber }]}>
                      <Ionicons name="shield-checkmark" size={10} color={JARVIS_COLORS.amber} />
                      <Text style={[styles.catBadgeText, { color: JARVIS_COLORS.amber }]}>
                        SENSITIVE
                      </Text>
                    </View>
                  )}
                </View>
                <TouchableOpacity onPress={() => void deleteDocument(item.id)}>
                  <Ionicons name="trash-outline" size={18} color={JARVIS_COLORS.crimson} />
                </TouchableOpacity>
              </View>

              <Text style={styles.docTitle}>{item.title}</Text>
              <Text style={styles.docSummary} numberOfLines={3}>
                {item.summary}
              </Text>

              <View style={styles.docFooter}>
                <Text style={styles.docMeta}>
                  {item.fileName} • Added {formatFriendlyDate(item.createdAt)}
                </Text>
                {item.expiryDate ? (
                  <Text style={styles.expiryText}>
                    Expires {formatFriendlyDate(item.expiryDate)}
                  </Text>
                ) : null}
              </View>
            </GlassCard>
          </TouchableOpacity>
        )}
      />

      {/* Document Inspector Modal */}
      <Modal visible={Boolean(selectedDoc)} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                {selectedDoc?.title}
              </Text>
              <TouchableOpacity onPress={() => setSelectedDoc(null)}>
                <Ionicons name="close" size={22} color={JARVIS_COLORS.textPrimary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 12 }}>
              <Text style={styles.sectionLabel}>SUMMARY</Text>
              <Text style={styles.bodyText}>{selectedDoc?.summary}</Text>

              {selectedDoc && selectedDoc.extractedDates.length > 0 && (
                <>
                  <Text style={styles.sectionLabel}>EXTRACTED IMPORTANT DATES</Text>
                  {selectedDoc.extractedDates.map((d, idx) => (
                    <View key={idx} style={styles.dateRow}>
                      <Text style={styles.dateLabel}>{d.label}</Text>
                      <Text style={styles.dateVal}>{d.isoDate}</Text>
                    </View>
                  ))}
                </>
              )}

              <Text style={styles.sectionLabel}>OCR EXTRACTED TEXT</Text>
              <View style={styles.ocrBox}>
                <Text style={styles.ocrText}>
                  {selectedDoc?.ocrText || 'No readable text extracted.'}
                </Text>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => selectedDoc && void summarizeDocument(selectedDoc.id, false)}
              >
                <Ionicons name="sparkles" size={16} color="#04101E" />
                <Text style={styles.primaryBtnText}>AI Summarize</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: JARVIS_COLORS.bgPrimary,
    paddingHorizontal: 16,
  },
  header: {
    paddingVertical: 12,
  },
  title: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  subtitle: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
  },
  actionsBar: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: JARVIS_COLORS.cyan,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  primaryBtnText: {
    color: '#04101E',
    fontWeight: '800',
    fontSize: 13,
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
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  secondaryBtnText: {
    color: JARVIS_COLORS.cyanBright,
    fontWeight: '700',
    fontSize: 13,
  },
  processingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: JARVIS_COLORS.cyanSoft,
    marginBottom: 10,
  },
  processingText: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: JARVIS_COLORS.bgElevated,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    color: JARVIS_COLORS.textPrimary,
    fontSize: 14,
    paddingVertical: 8,
  },
  listContent: {
    paddingVertical: 8,
    gap: 12,
    paddingBottom: 28,
  },
  emptyText: {
    color: JARVIS_COLORS.textSecondary,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
  },
  docCard: {
    gap: 8,
  },
  docTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badges: {
    flexDirection: 'row',
    gap: 6,
  },
  catBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    backgroundColor: JARVIS_COLORS.cyanSoft,
  },
  catBadgeText: {
    color: JARVIS_COLORS.cyanBright,
    fontSize: 10,
    fontWeight: '700',
  },
  docTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  docSummary: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  docFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  docMeta: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
  },
  expiryText: {
    color: JARVIS_COLORS.amber,
    fontSize: 11,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 14, 0.85)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: JARVIS_COLORS.bgElevated,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    padding: 18,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '800',
    flex: 1,
  },
  sectionLabel: {
    color: JARVIS_COLORS.cyan,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  bodyText: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 14,
    lineHeight: 20,
  },
  dateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: JARVIS_COLORS.borderSubtle,
  },
  dateLabel: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 13,
  },
  dateVal: {
    color: JARVIS_COLORS.amber,
    fontSize: 13,
    fontWeight: '700',
  },
  ocrBox: {
    backgroundColor: JARVIS_COLORS.bgPrimary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    padding: 12,
  },
  ocrText: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
  },
});
