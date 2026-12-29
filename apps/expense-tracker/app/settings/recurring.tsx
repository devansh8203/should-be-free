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
import { ArrowLeft, Plus, X } from 'lucide-react-native';

import type {
  RecurringFrequency,
  RecurringRuleDto,
  TransactionType,
} from '../../src/db/types';
import { isValidCalendarDate } from '../../src/db/utils';
import { majorToMinor, minorToDecimalString } from '../../src/domain/currency';
import { useLedgerStore, useSettingsStore } from '../../src/state';
import {
  formatAmount,
  getLocalDateIso,
  TYPOGRAPHY,
  useAppTheme,
} from '../../src/theme';

const FREQUENCIES: readonly RecurringFrequency[] = [
  'daily',
  'weekly',
  'monthly',
  'yearly',
];

export default function RecurringSettingsScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const recurringRules = useLedgerStore((s) => s.recurringRules);
  const accounts = useLedgerStore((s) => s.accounts);
  const categories = useLedgerStore((s) => s.categories);
  const createRecurring = useLedgerStore((s) => s.createRecurring);
  const updateRecurring = useLedgerStore((s) => s.updateRecurring);
  const pauseRecurring = useLedgerStore((s) => s.pauseRecurring);
  const deleteRecurring = useLedgerStore((s) => s.deleteRecurring);
  const postRecurringNow = useLedgerStore((s) => s.postRecurringNow);
  const skipNextRecurring = useLedgerStore((s) => s.skipNextRecurring);
  const defaultCurrency = useSettingsStore((s) => s.defaultCurrency);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringRuleDto | null>(null);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<TransactionType>('expense');
  const [amountMajor, setAmountMajor] = useState('');
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [intervalCount, setIntervalCount] = useState('1');
  const [startDate, setStartDate] = useState(getLocalDateIso());
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? 'acc_upi');
  const [toAccountId, setToAccountId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(
    categories.find((c) => c.type === 'expense')?.id ?? null,
  );

  const sortedRules = useMemo(
    () =>
      [...recurringRules].sort((a, b) =>
        a.nextDueDate.localeCompare(b.nextDueDate),
      ),
    [recurringRules],
  );

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setType('expense');
    setAmountMajor('');
    setFrequency('monthly');
    setIntervalCount('1');
    setStartDate(getLocalDateIso());
    setAccountId(accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id ?? 'acc_upi');
    setToAccountId(null);
    setCategoryId(categories.find((c) => c.type === 'expense')?.id ?? null);
    setModalOpen(true);
  };

  const openEdit = (rule: RecurringRuleDto) => {
    setEditing(rule);
    setTitle(rule.title);
    setType(rule.type);
    setAmountMajor(minorToDecimalString(rule.amountMinor, rule.currency));
    setFrequency(rule.frequency);
    setIntervalCount(String(rule.intervalCount));
    setStartDate(rule.startDate);
    setAccountId(rule.accountId);
    setToAccountId(rule.toAccountId);
    setCategoryId(rule.categoryId);
    setModalOpen(true);
  };

  const handleSave = () => {
    const trimmedTitle = title.trim();
    const num = Number(amountMajor.trim());
    if (!trimmedTitle || !Number.isFinite(num) || num <= 0) {
      Alert.alert('Invalid rule', 'Provide a title and positive amount.');
      return;
    }
    if (!isValidCalendarDate(startDate.trim())) {
      Alert.alert('Invalid date', 'Use YYYY-MM-DD format.');
      return;
    }
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      Alert.alert(
        'Invalid transfer',
        'Select a distinct destination account.',
      );
      return;
    }

    const resolvedCategoryId =
      type === 'transfer'
        ? null
        : (categoryId ??
          categories.find((c) => c.type === type)?.id ??
          null);

    const payload = {
      title: trimmedTitle,
      type,
      amountMinor: majorToMinor(num, defaultCurrency),
      currency: defaultCurrency,
      categoryId: resolvedCategoryId,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : null,
      frequency,
      intervalCount: Math.max(1, Number(intervalCount) || 1),
      startDate: startDate.trim(),
    };

    if (editing) {
      void updateRecurring(editing.id, payload).then(() => setModalOpen(false));
    } else {
      void createRecurring(payload).then(() => setModalOpen(false));
    }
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
          Recurring Transactions
        </Text>
        <Pressable
          testID="recurring-add-btn"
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

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {sortedRules.length === 0 ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.bg.surface,
                borderColor: theme.colors.border.hairline,
                borderRadius: theme.radii.lg,
              },
            ]}
          >
            <Text
              style={[TYPOGRAPHY.body, { color: theme.colors.text.secondary }]}
            >
              No recurring schedules yet. Add rent, SIPs, or subscriptions so
              they materialize automatically.
            </Text>
          </View>
        ) : (
          sortedRules.map((rule) => (
            <View
              key={rule.id}
              testID={`recurring-card-${rule.id}`}
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.bg.surface,
                  borderColor: theme.colors.border.hairline,
                  borderRadius: theme.radii.lg,
                },
              ]}
            >
              <View style={styles.ruleTop}>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      TYPOGRAPHY.subheading,
                      { color: theme.colors.text.primary },
                    ]}
                  >
                    {rule.title}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.secondary },
                    ]}
                  >
                    Every {rule.intervalCount} {rule.frequency} · Next:{' '}
                    {rule.nextDueDate}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text
                    style={[
                      TYPOGRAPHY.amountMd,
                      { color: theme.colors.text.primary },
                    ]}
                  >
                    {formatAmount(rule.amountMinor, rule.currency)}
                  </Text>
                  {rule.isPaused ? (
                    <View
                      style={[
                        styles.pausedPill,
                        { backgroundColor: theme.colors.semantic.warningSoft },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.micro,
                          { color: theme.colors.semantic.warning },
                        ]}
                      >
                        Paused
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>

              <View style={styles.actionsWrap}>
                <Pressable
                  testID={`recurring-post-now-${rule.id}`}
                  onPress={() => {
                    void postRecurringNow(rule.id);
                  }}
                  style={[
                    styles.actionPill,
                    { backgroundColor: theme.colors.accent.soft },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color: theme.colors.accent.primary,
                        fontWeight: '600',
                      },
                    ]}
                  >
                    Post Now
                  </Text>
                </Pressable>
                <Pressable
                  testID={`recurring-skip-${rule.id}`}
                  onPress={() => {
                    void skipNextRecurring(rule.id);
                  }}
                  style={[
                    styles.actionPill,
                    { backgroundColor: theme.colors.bg.subtle },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.primary },
                    ]}
                  >
                    Skip Next
                  </Text>
                </Pressable>
                <Pressable
                  testID={`recurring-pause-${rule.id}`}
                  onPress={() => {
                    void pauseRecurring(rule.id, !rule.isPaused);
                  }}
                  style={[
                    styles.actionPill,
                    { backgroundColor: theme.colors.bg.subtle },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.primary },
                    ]}
                  >
                    {rule.isPaused ? 'Resume' : 'Pause'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => openEdit(rule)}
                  style={[
                    styles.actionPill,
                    { backgroundColor: theme.colors.bg.subtle },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.primary },
                    ]}
                  >
                    Edit
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    void deleteRecurring(rule.id);
                  }}
                  style={[
                    styles.actionPill,
                    { backgroundColor: theme.colors.semantic.expenseSoft },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.semantic.expense },
                    ]}
                  >
                    Delete
                  </Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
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
                {editing ? 'Edit Schedule' : 'New Recurring Rule'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)}>
                <X size={20} color={theme.colors.text.secondary} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              <TextInput
                testID="recurring-title-input"
                value={title}
                onChangeText={setTitle}
                placeholder="Title (e.g. House Rent)"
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

              <View style={styles.wrapRow}>
                {(['expense', 'income', 'transfer'] as const).map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => {
                      setType(t);
                      if (t === 'transfer') {
                        setCategoryId(null);
                        setToAccountId(
                          accounts.find((a) => a.id !== accountId)?.id ?? null,
                        );
                      } else {
                        setToAccountId(null);
                        setCategoryId(
                          categories.find((c) => c.type === t)?.id ?? null,
                        );
                      }
                    }}
                    style={[
                      styles.actionPill,
                      {
                        backgroundColor:
                          type === t
                            ? theme.colors.accent.primary
                            : theme.colors.bg.subtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        {
                          color:
                            type === t
                              ? theme.colors.accent.onPrimary
                              : theme.colors.text.primary,
                        },
                      ]}
                    >
                      {t}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <TextInput
                testID="recurring-amount-input"
                value={amountMajor}
                onChangeText={setAmountMajor}
                keyboardType="decimal-pad"
                placeholder={`Amount (${defaultCurrency})`}
                placeholderTextColor={theme.colors.text.muted}
                style={[
                  TYPOGRAPHY.amountMd,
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
                Frequency
              </Text>
              <View style={styles.wrapRow}>
                {FREQUENCIES.map((f) => (
                  <Pressable
                    key={f}
                    onPress={() => setFrequency(f)}
                    style={[
                      styles.actionPill,
                      {
                        backgroundColor:
                          frequency === f
                            ? theme.colors.accent.primary
                            : theme.colors.bg.subtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        {
                          color:
                            frequency === f
                              ? theme.colors.accent.onPrimary
                              : theme.colors.text.primary,
                        },
                      ]}
                    >
                      {f}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <TextInput
                value={startDate}
                onChangeText={setStartDate}
                placeholder="Start date YYYY-MM-DD"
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
            </ScrollView>

            <Pressable
              testID="recurring-save-btn"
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
                Save Schedule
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
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 28,
    gap: 10,
  },
  card: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  ruleTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  pausedPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  actionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  actionPill: {
    paddingHorizontal: 10,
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
    maxHeight: '85%',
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
    paddingBottom: 8,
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
  saveBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
});
