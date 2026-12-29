import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, X } from 'lucide-react-native';

import type { CategoryDto, CategoryType } from '../../src/db/types';
import { useLedgerStore } from '../../src/state';
import {
  AppIcon,
  CATEGORY_ICON_OPTIONS,
  COLOR_SWATCH_OPTIONS,
  TYPOGRAPHY,
  useAppTheme,
} from '../../src/theme';

export default function CategoriesSettingsScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const categories = useLedgerStore((s) => s.categories);
  const allCategories = useLedgerStore((s) => s.allCategories);
  const createCategory = useLedgerStore((s) => s.createCategory);
  const updateCategory = useLedgerStore((s) => s.updateCategory);
  const archiveCategory = useLedgerStore((s) => s.archiveCategory);
  const reorderCategories = useLedgerStore((s) => s.reorderCategories);

  const [tabType, setTabType] = useState<'expense' | 'income'>('expense');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryDto | null>(null);
  const [name, setName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');
  const [icon, setIcon] = useState('utensils');
  const [color, setColor] = useState('#EA580C');
  const [keywordsText, setKeywordsText] = useState('');

  const visibleList = useMemo(
    () => categories.filter((c) => c.type === tabType),
    [categories, tabType],
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCatType(tabType);
    setIcon('utensils');
    setColor('#0F766E');
    setKeywordsText('');
    setModalOpen(true);
  };

  const openEdit = (cat: CategoryDto) => {
    setEditing(cat);
    setName(cat.name);
    setCatType(cat.type);
    setIcon(cat.icon);
    setColor(cat.color);
    setKeywordsText(cat.keywords.join(', '));
    setModalOpen(true);
  };

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert('Name required', 'Enter a category name.');
      return;
    }
    const keywords = keywordsText
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (editing) {
      void updateCategory(editing.id, {
        name: trimmed,
        icon,
        color,
        keywords,
      }).then(() => setModalOpen(false));
    } else {
      void createCategory({
        name: trimmed,
        type: catType,
        icon,
        color,
        keywords,
      }).then(() => setModalOpen(false));
    }
  };

  const moveCategory = (catId: string, direction: -1 | 1) => {
    const idxInVisible = visibleList.findIndex((c) => c.id === catId);
    const swapIdx = idxInVisible + direction;
    if (idxInVisible < 0 || swapIdx < 0 || swapIdx >= visibleList.length) {
      return;
    }
    const targetA = visibleList[idxInVisible];
    const targetB = visibleList[swapIdx];
    const orderedAll = allCategories.map((c) => c.id);
    const posA = orderedAll.indexOf(targetA.id);
    const posB = orderedAll.indexOf(targetB.id);
    if (posA < 0 || posB < 0) return;
    [orderedAll[posA], orderedAll[posB]] = [orderedAll[posB], orderedAll[posA]];
    void reorderCategories(orderedAll);
  };

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: theme.colors.bg.canvas }]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={[
            styles.backBtn,
            { backgroundColor: theme.colors.bg.surface },
          ]}
        >
          <ArrowLeft size={20} color={theme.colors.text.primary} />
        </Pressable>
        <Text
          style={[
            TYPOGRAPHY.heading,
            { color: theme.colors.text.primary, flex: 1 },
          ]}
        >
          Categories & Keywords
        </Text>
        <Pressable
          testID="categories-add-btn"
          onPress={openCreate}
          style={[
            styles.addBtn,
            { backgroundColor: theme.colors.accent.primary },
          ]}
        >
          <Plus size={16} color={theme.colors.accent.onPrimary} />
          <Text
            style={[
              TYPOGRAPHY.caption,
              { color: theme.colors.accent.onPrimary, fontWeight: '700' },
            ]}
          >
            Add
          </Text>
        </Pressable>
      </View>

      <View style={styles.segRow}>
        {(['expense', 'income'] as const).map((t) => (
          <Pressable
            key={t}
            onPress={() => setTabType(t)}
            style={[
              styles.segBtn,
              {
                backgroundColor:
                  tabType === t
                    ? theme.colors.accent.primary
                    : theme.colors.bg.surface,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.subheading,
                {
                  color:
                    tabType === t
                      ? theme.colors.accent.onPrimary
                      : theme.colors.text.primary,
                },
              ]}
            >
              {t === 'expense' ? 'Expenses' : 'Income'}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {visibleList.map((cat, index) => (
          <View
            key={cat.id}
            testID={`category-card-${cat.id}`}
            style={[
              styles.catCard,
              {
                backgroundColor: theme.colors.bg.surface,
                borderColor: theme.colors.border.hairline,
                borderRadius: theme.radii.lg,
              },
            ]}
          >
            <View style={styles.catTop}>
              <View
                style={[
                  styles.iconBadge,
                  { backgroundColor: `${cat.color}18` },
                ]}
              >
                <AppIcon name={cat.icon} size={18} color={cat.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    TYPOGRAPHY.subheading,
                    { color: theme.colors.text.primary },
                  ]}
                >
                  {cat.name}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    TYPOGRAPHY.caption,
                    { color: theme.colors.text.secondary },
                  ]}
                >
                  {cat.keywords.length} NL keywords:{' '}
                  {cat.keywords.slice(0, 4).join(', ') || 'none'}
                </Text>
              </View>
              <View style={styles.reorderCol}>
                <Pressable
                  disabled={index === 0}
                  onPress={() => moveCategory(cat.id, -1)}
                  style={{ opacity: index === 0 ? 0.3 : 1, padding: 4 }}
                >
                  <ArrowUp size={16} color={theme.colors.text.secondary} />
                </Pressable>
                <Pressable
                  disabled={index === visibleList.length - 1}
                  onPress={() => moveCategory(cat.id, 1)}
                  style={{
                    opacity: index === visibleList.length - 1 ? 0.3 : 1,
                    padding: 4,
                  }}
                >
                  <ArrowDown size={16} color={theme.colors.text.secondary} />
                </Pressable>
              </View>
            </View>

            <View style={styles.catActions}>
              <Pressable
                onPress={() => openEdit(cat)}
                style={[
                  styles.smallBtn,
                  { backgroundColor: theme.colors.bg.subtle },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    { color: theme.colors.text.primary, fontWeight: '600' },
                  ]}
                >
                  Edit
                </Text>
              </Pressable>
              {!cat.isSystem ? (
                <Pressable
                  onPress={() => {
                    void archiveCategory(cat.id).catch((err) => {
                      Alert.alert(
                        'Cannot Archive',
                        err instanceof Error ? err.message : String(err),
                      );
                    });
                  }}
                  style={[
                    styles.smallBtn,
                    { backgroundColor: theme.colors.semantic.expenseSoft },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color: theme.colors.semantic.expense,
                        fontWeight: '600',
                      },
                    ]}
                  >
                    Archive
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ))}
      </ScrollView>

      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.colors.bg.surface },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text
                style={[
                  TYPOGRAPHY.heading,
                  { color: theme.colors.text.primary },
                ]}
              >
                {editing ? 'Edit Category' : 'Add Category'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)}>
                <X size={20} color={theme.colors.text.secondary} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              <TextInput
                testID="category-name-input"
                value={name}
                onChangeText={setName}
                placeholder="Category name (e.g. Pet Care)"
                placeholderTextColor={theme.colors.text.muted}
                style={[
                  TYPOGRAPHY.body,
                  styles.input,
                  {
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.hairline,
                  },
                ]}
              />

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                NL Keywords (comma-separated for instant parser matching)
              </Text>
              <TextInput
                testID="category-keywords-input"
                value={keywordsText}
                onChangeText={setKeywordsText}
                placeholder="vet, dog food, grooming"
                placeholderTextColor={theme.colors.text.muted}
                multiline
                style={[
                  TYPOGRAPHY.body,
                  styles.input,
                  {
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.hairline,
                    minHeight: 70,
                  },
                ]}
              />

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Icon & Color
              </Text>
              <View style={styles.wrapRow}>
                {CATEGORY_ICON_OPTIONS.map((ic) => (
                  <Pressable
                    key={ic}
                    onPress={() => setIcon(ic)}
                    style={[
                      styles.iconChoice,
                      {
                        backgroundColor:
                          icon === ic
                            ? theme.colors.accent.soft
                            : theme.colors.bg.subtle,
                        borderColor:
                          icon === ic
                            ? theme.colors.accent.primary
                            : 'transparent',
                      },
                    ]}
                  >
                    <AppIcon name={ic} size={18} color={color} />
                  </Pressable>
                ))}
              </View>

              <View style={styles.wrapRow}>
                {COLOR_SWATCH_OPTIONS.map((sw) => (
                  <Pressable
                    key={sw}
                    onPress={() => setColor(sw)}
                    style={[
                      styles.swatch,
                      {
                        backgroundColor: sw,
                        borderWidth: color === sw ? 3 : 0,
                        borderColor: theme.colors.text.primary,
                      },
                    ]}
                  />
                ))}
              </View>
            </ScrollView>

            <Pressable
              testID="category-save-btn"
              onPress={handleSave}
              style={[
                styles.saveBtn,
                { backgroundColor: theme.colors.accent.primary },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.subheading,
                  { color: theme.colors.accent.onPrimary },
                ]}
              >
                Save Category
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  segRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 10,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 28,
    gap: 10,
  },
  catCard: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  catTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderCol: {
    flexDirection: 'row',
    gap: 4,
  },
  catActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  smallBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '86%',
    padding: 18,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalScroll: {
    gap: 10,
    paddingBottom: 10,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconChoice: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  saveBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
});
