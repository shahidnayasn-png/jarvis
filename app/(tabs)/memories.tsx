import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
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
import { searchMemories } from '@/db/database';
import { useJarvisStore } from '@/store/useJarvisStore';
import { MemoryImportance, MemoryRecord } from '@/types/jarvis';
import { formatFriendlyDate } from '@/utils/dateParser';

export default function MemoriesScreen() {
  const {
    memories,
    categories,
    addManualMemory,
    editExistingMemory,
    addCategory,
    setPendingConfirmation,
  } = useJarvisStore();

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [filterTab, setFilterTab] = useState<'all' | 'recent' | 'important'>('all');
  const [displayedMemories, setDisplayedMemories] = useState<MemoryRecord[]>(memories);

  // Add/Edit Modal state
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [catName, setCatName] = useState('Personal');
  const [tagsText, setTagsText] = useState('');
  const [importance, setImportance] = useState<MemoryImportance>('medium');
  const [expiresAt, setExpiresAt] = useState('');

  // Custom category modal
  const [catModalVisible, setCatModalVisible] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  useEffect(() => {
    let active = true;
    const runFilter = async () => {
      let base: MemoryRecord[];
      if (query.trim().length > 0) {
        const res = await searchMemories({
          query: query.trim(),
          categoryName: selectedCategory === 'All' ? undefined : selectedCategory,
          limit: 50,
        });
        base = res.map((r) => r.memory);
      } else {
        base = memories.filter(
          (m) => selectedCategory === 'All' || m.categoryName === selectedCategory
        );
      }

      if (filterTab === 'important') {
        base = base.filter((m) => m.importance === 'high' || m.importance === 'critical');
      } else if (filterTab === 'recent') {
        const weekAgo = Date.now() - 7 * 86400000;
        base = base.filter((m) => new Date(m.updatedAt).getTime() >= weekAgo);
      }

      if (active) setDisplayedMemories(base);
    };

    void runFilter();
    return () => {
      active = false;
    };
  }, [query, selectedCategory, filterTab, memories]);

  const openCreateModal = () => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setCatName(selectedCategory === 'All' ? 'Personal' : selectedCategory);
    setTagsText('');
    setImportance('medium');
    setExpiresAt('');
    setEditorVisible(true);
  };

  const openEditModal = (mem: MemoryRecord) => {
    setEditingId(mem.id);
    setTitle(mem.title);
    setContent(mem.originalInput);
    setCatName(mem.categoryName);
    setTagsText(mem.tags.join(', '));
    setImportance(mem.importance);
    setExpiresAt(mem.expiresAt ? mem.expiresAt.split('T')[0] : '');
    setEditorVisible(true);
  };

  const handleSave = async () => {
    if (!title.trim() || !content.trim()) return;
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const parsedExpiry =
      expiresAt.trim() && !isNaN(new Date(expiresAt.trim()).getTime())
        ? new Date(expiresAt.trim()).toISOString()
        : null;

    if (editingId) {
      await editExistingMemory(editingId, {
        title: title.trim(),
        originalInput: content.trim(),
        categoryName: catName,
        tags,
        importance,
        expiresAt: parsedExpiry,
      });
    } else {
      await addManualMemory({
        title: title.trim(),
        originalInput: content.trim(),
        categoryName: catName,
        tags,
        importance,
        expiresAt: parsedExpiry,
      });
    }
    setEditorVisible(false);
  };

  const handleCreateCategory = async () => {
    if (!newCatName.trim()) return;
    const created = await addCategory(newCatName.trim());
    setSelectedCategory(created.name);
    setNewCatName('');
    setCatModalVisible(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>MEMORY VAULT</Text>
          <Text style={styles.subtitle}>{memories.length} stored records</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.outlineBtn}
            onPress={() => setCatModalVisible(true)}
          >
            <Ionicons name="pricetag-outline" size={16} color={JARVIS_COLORS.cyan} />
            <Text style={styles.outlineBtnText}>+ Category</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.addBtn} onPress={openCreateModal}>
            <Ionicons name="add" size={20} color="#04101E" />
            <Text style={styles.addBtnText}>Add</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Natural Language Search */}
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={JARVIS_COLORS.cyan} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Ask or search memories (e.g. petrol last month, insurance)..."
          placeholderTextColor={JARVIS_COLORS.textMuted}
          style={styles.searchInput}
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery('')}>
            <Ionicons name="close-circle" size={18} color={JARVIS_COLORS.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterTabs}>
        {(['all', 'recent', 'important'] as const).map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[styles.tabPill, filterTab === tab && styles.tabPillActive]}
            onPress={() => setFilterTab(tab)}
          >
            <Text
              style={[
                styles.tabPillText,
                filterTab === tab && styles.tabPillTextActive,
              ]}
            >
              {tab.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Category Chips */}
      <View style={{ height: 42 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.catScroll}
        >
          {['All', ...categories.map((c) => c.name)].map((name) => (
            <TouchableOpacity
              key={name}
              style={[
                styles.catChip,
                selectedCategory === name && styles.catChipActive,
              ]}
              onPress={() => setSelectedCategory(name)}
            >
              <Text
                style={[
                  styles.catChipText,
                  selectedCategory === name && styles.catChipTextActive,
                ]}
              >
                {name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Memories List */}
      <FlatList
        data={displayedMemories}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <GlassCard style={{ marginTop: 16 }}>
            <Text style={styles.emptyText}>
              No matching memories found, Sir. Tap "Add" or speak to JARVIS to save one.
            </Text>
          </GlassCard>
        }
        renderItem={({ item }) => (
          <GlassCard style={styles.memCard}>
            <View style={styles.memTop}>
              <View style={styles.badgeRow}>
                <View style={styles.catBadge}>
                  <Text style={styles.catBadgeText}>{item.categoryName}</Text>
                </View>
                {item.isSensitive && (
                  <View style={[styles.catBadge, { borderColor: JARVIS_COLORS.amber }]}>
                    <Ionicons name="lock-closed" size={10} color={JARVIS_COLORS.amber} />
                    <Text style={[styles.catBadgeText, { color: JARVIS_COLORS.amber }]}>
                      ENCRYPTED
                    </Text>
                  </View>
                )}
              </View>
              <View style={styles.memActions}>
                <TouchableOpacity onPress={() => openEditModal(item)}>
                  <Ionicons name="create-outline" size={18} color={JARVIS_COLORS.cyan} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() =>
                    setPendingConfirmation({
                      id: `del_${item.id}`,
                      actionType: 'delete_memory',
                      title: 'Delete Memory',
                      message: `Sir, confirm permanent deletion of "${item.title}"?`,
                      payload: { memoryId: item.id },
                    })
                  }
                >
                  <Ionicons name="trash-outline" size={18} color={JARVIS_COLORS.crimson} />
                </TouchableOpacity>
              </View>
            </View>

            <Text style={styles.memTitle}>{item.title}</Text>
            <Text style={styles.memBody}>{item.originalInput}</Text>

            <View style={styles.memFooter}>
              <Text style={styles.memMeta}>
                Saved {formatFriendlyDate(item.createdAt)} • {item.source}
              </Text>
              {item.expiresAt ? (
                <Text style={styles.expiryMeta}>
                  Expires {formatFriendlyDate(item.expiresAt)}
                </Text>
              ) : null}
            </View>

            {item.tags.length > 0 && (
              <View style={styles.tagsWrap}>
                {item.tags.map((t) => (
                  <Text key={t} style={styles.tagText}>
                    #{t}
                  </Text>
                ))}
              </View>
            )}
          </GlassCard>
        )}
      />

      {/* Create / Edit Memory Modal */}
      <Modal visible={editorVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editingId ? 'Edit Memory' : 'Save New Memory'}
            </Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Title (e.g. Bike Insurance Expiry)"
              placeholderTextColor={JARVIS_COLORS.textMuted}
              style={styles.input}
            />
            <TextInput
              value={content}
              onChangeText={setContent}
              placeholder="Details to remember..."
              placeholderTextColor={JARVIS_COLORS.textMuted}
              multiline
              numberOfLines={3}
              style={[styles.input, { minHeight: 84, textAlignVertical: 'top' }]}
            />
            <Text style={styles.fieldLabel}>Category</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {categories.map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    style={[
                      styles.catChip,
                      catName === c.name && styles.catChipActive,
                    ]}
                    onPress={() => setCatName(c.name)}
                  >
                    <Text
                      style={[
                        styles.catChipText,
                        catName === c.name && styles.catChipTextActive,
                      ]}
                    >
                      {c.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            <Text style={styles.fieldLabel}>Importance</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['low', 'medium', 'high', 'critical'] as const).map((imp) => (
                <TouchableOpacity
                  key={imp}
                  style={[styles.tabPill, importance === imp && styles.tabPillActive]}
                  onPress={() => setImportance(imp)}
                >
                  <Text
                    style={[
                      styles.tabPillText,
                      importance === imp && styles.tabPillTextActive,
                    ]}
                  >
                    {imp.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              value={tagsText}
              onChangeText={setTagsText}
              placeholder="Tags (comma-separated, e.g. bike, renewal)"
              placeholderTextColor={JARVIS_COLORS.textMuted}
              style={styles.input}
            />
            <TextInput
              value={expiresAt}
              onChangeText={setExpiresAt}
              placeholder="Optional Expiry Date (YYYY-MM-DD)"
              placeholderTextColor={JARVIS_COLORS.textMuted}
              style={styles.input}
            />

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.outlineBtn}
                onPress={() => setEditorVisible(false)}
              >
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.addBtn} onPress={() => void handleSave()}>
                <Text style={styles.addBtnText}>Save Memory</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Custom Category Modal */}
      <Modal visible={catModalVisible} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Create Custom Category</Text>
            <TextInput
              value={newCatName}
              onChangeText={setNewCatName}
              placeholder="Category name (e.g. Vehicles)"
              placeholderTextColor={JARVIS_COLORS.textMuted}
              style={styles.input}
            />
            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.outlineBtn}
                onPress={() => setCatModalVisible(false)}
              >
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.addBtn}
                onPress={() => void handleCreateCategory()}
              >
                <Text style={styles.addBtnText}>Create</Text>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
    fontSize: 12,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
  },
  outlineBtnText: {
    color: JARVIS_COLORS.cyan,
    fontSize: 12,
    fontWeight: '700',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: JARVIS_COLORS.cyan,
  },
  addBtnText: {
    color: '#04101E',
    fontSize: 13,
    fontWeight: '800',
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
  filterTabs: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    backgroundColor: JARVIS_COLORS.bgSecondary,
  },
  tabPillActive: {
    borderColor: JARVIS_COLORS.cyan,
    backgroundColor: JARVIS_COLORS.cyanSoft,
  },
  tabPillText: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  tabPillTextActive: {
    color: JARVIS_COLORS.cyanBright,
  },
  catScroll: {
    gap: 8,
    alignItems: 'center',
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: JARVIS_COLORS.bgGlass,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
  },
  catChipActive: {
    borderColor: JARVIS_COLORS.cyanBright,
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
  },
  catChipText: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  catChipTextActive: {
    color: JARVIS_COLORS.cyanBright,
    fontWeight: '700',
  },
  listContent: {
    paddingVertical: 12,
    gap: 12,
    paddingBottom: 28,
  },
  emptyText: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  memCard: {
    gap: 8,
  },
  memTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeRow: {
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
  memActions: {
    flexDirection: 'row',
    gap: 14,
  },
  memTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  memBody: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  memFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  memMeta: {
    color: JARVIS_COLORS.textMuted,
    fontSize: 11,
  },
  expiryMeta: {
    color: JARVIS_COLORS.amber,
    fontSize: 11,
    fontWeight: '700',
  },
  tagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagText: {
    color: JARVIS_COLORS.cyan,
    fontSize: 11,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 14, 0.85)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: JARVIS_COLORS.bgElevated,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderActive,
    padding: 18,
    gap: 12,
  },
  modalTitle: {
    color: JARVIS_COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '800',
  },
  fieldLabel: {
    color: JARVIS_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    backgroundColor: JARVIS_COLORS.bgPrimary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: JARVIS_COLORS.borderSubtle,
    color: JARVIS_COLORS.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
});
