import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react-native';

import { BudgetCard, DonutChart, TrendBarChart } from '../../src/components';
import type { BudgetProgressDto } from '../../src/domain/budgets';
import { majorToMinor, minorToDecimalString } from '../../src/domain/currency';
import { useLedgerStore, useSettingsStore } from '../../src/state';
import {
  formatAmount,
  formatMonthTitle,
  getLocalDateIso,
  shiftYearMonth,
  TYPOGRAPHY,
  useAppTheme,
} from '../../src/theme';

export default function BudgetsScreen(): React.JSX.Element {
  const theme = useAppTheme();

  const activeMonth = useLedgerStore((s) => s.activeMonth);
  const budgets = useLedgerStore((s) => s.budgets);
  const analytics = useLedgerStore((s) => s.analytics);
  const categories = useLedgerStore((s) => s.categories);
  const setActiveMonth = useLedgerStore((s) => s.setActiveMonth);
  const setBudget = useLedgerStore((s) => s.setBudget);
  const deleteBudget = useLedgerStore((s) => s.deleteBudget);
  const defaultCurrency = useSettingsStore((s) => s.defaultCurrency);

  const [trendMode, setTrendMode] = useState<'daily' | 'weekly'>('daily');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetProgressDto | null>(
    null,
  );
  const [selectedCatId, setSelectedCatId] = useState<string | null>(null);
  const [limitMajor, setLimitMajor] = useState('');
  const [thresholdPct, setThresholdPct] = useState('80');
  const [carryForwardDefault, setCarryForwardDefault] = useState(true);

  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense' && !c.isArchived),
    [categories],
  );

  const todayIso = getLocalDateIso();
  const currentMonth = todayIso.slice(0, 7);

  const openCreateModal = () => {
    setEditingBudget(null);
    setSelectedCatId(null);
    setLimitMajor('');
    setThresholdPct('80');
    setCarryForwardDefault(true);
    setModalOpen(true);
  };

  const openEditModal = (bp: BudgetProgressDto) => {
    setEditingBudget(bp);
    setSelectedCatId(bp.categoryId);
    setLimitMajor(minorToDecimalString(bp.limitMinor, defaultCurrency));
    setThresholdPct(String(bp.alertThresholdPct));
    setCarryForwardDefault(bp.isInherited || bp.yearMonth === 'DEFAULT');
    setModalOpen(true);
  };

  const handleSaveBudget = () => {
    const num = Number(limitMajor.trim());
    if (!Number.isFinite(num) || num <= 0) {
      Alert.alert('Invalid amount', 'Enter a positive monthly budget limit.');
      return;
    }
    const pct = Math.min(100, Math.max(10, Number(thresholdPct.trim()) || 80));
    void setBudget({
      categoryId: selectedCatId,
      yearMonth: carryForwardDefault ? 'DEFAULT' : activeMonth,
      limitMinor: majorToMinor(num, defaultCurrency),
      currency: defaultCurrency,
      alertThresholdPct: pct,
    }).then(() => setModalOpen(false));
  };

  const handleDeleteBudget = () => {
    if (!editingBudget) return;
    if (editingBudget.isInherited) {
      Alert.alert(
        'Delete Default Budget?',
        'This budget is carried forward from your Default template. Deleting it removes the carry-forward limit for future months as well.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              void deleteBudget(editingBudget.id).then(() =>
                setModalOpen(false),
              );
            },
          },
        ],
      );
      return;
    }
    void deleteBudget(editingBudget.id).then(() => setModalOpen(false));
  };

  const donutSlices = useMemo(
    () =>
      (analytics?.categoryBreakdown ?? []).map((item) => ({
        id: item.categoryId ?? 'other',
        label: item.categoryName,
        valueMinor: item.spentMinor,
        percentage: item.percentage,
        color: item.color,
      })),
    [analytics],
  );

  const trendBuckets = useMemo(() => {
    if (!analytics) return [];
    if (trendMode === 'weekly') {
      return analytics.weeklyTrends.map((w) => ({
        label: w.label,
        amountMinor: w.expenseMinor,
      }));
    }
    return analytics.dailyTrends.map((d) => ({
      label: String(Number(d.date.slice(8, 10))),
      amountMinor: d.expenseMinor,
      isCurrent: activeMonth === currentMonth && d.date === todayIso,
    }));
  }, [analytics, trendMode, activeMonth, currentMonth, todayIso]);

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: theme.colors.bg.canvas }]}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.monthBar}>
          <Pressable
            testID="budget-prev-month"
            accessibilityRole="button"
            onPress={() => {
              void setActiveMonth(shiftYearMonth(activeMonth, -1));
            }}
            style={[
              styles.monthArrow,
              { backgroundColor: theme.colors.bg.surface },
            ]}
          >
            <ChevronLeft size={20} color={theme.colors.text.primary} />
          </Pressable>
          <Text
            testID="budget-month-title"
            style={[TYPOGRAPHY.heading, { color: theme.colors.text.primary }]}
          >
            {formatMonthTitle(activeMonth)}
          </Text>
          <Pressable
            testID="budget-next-month"
            accessibilityRole="button"
            onPress={() => {
              void setActiveMonth(shiftYearMonth(activeMonth, 1));
            }}
            style={[
              styles.monthArrow,
              { backgroundColor: theme.colors.bg.surface },
            ]}
          >
            <ChevronRight size={20} color={theme.colors.text.primary} />
          </Pressable>
        </View>

        <View
          testID="cashflow-summary-card"
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.subheading,
              { color: theme.colors.text.primary },
            ]}
          >
            Cashflow Summary
          </Text>
          <View style={styles.cashflowGrid}>
            <View style={styles.cashflowCell}>
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Income
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.amountMd,
                  { color: theme.colors.semantic.income },
                ]}
              >
                {formatAmount(
                  analytics?.totalIncomeMinor ?? 0,
                  defaultCurrency,
                )}
              </Text>
            </View>
            <View style={styles.cashflowCell}>
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Expense
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.amountMd,
                  { color: theme.colors.semantic.expense },
                ]}
              >
                {formatAmount(
                  analytics?.totalExpenseMinor ?? 0,
                  defaultCurrency,
                )}
              </Text>
            </View>
            <View style={styles.cashflowCell}>
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Net
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.amountMd,
                  { color: theme.colors.text.primary },
                ]}
              >
                {formatAmount(analytics?.netMinor ?? 0, defaultCurrency)}
              </Text>
            </View>
            <View style={styles.cashflowCell}>
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Savings Rate
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.amountMd,
                  { color: theme.colors.accent.primary },
                ]}
              >
                {analytics?.savingsRate !== null &&
                analytics?.savingsRate !== undefined
                  ? `${Math.round(analytics.savingsRate)}%`
                  : '—'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text
            style={[
              TYPOGRAPHY.subheading,
              { color: theme.colors.text.primary },
            ]}
          >
            Monthly Budgets
          </Text>
          <Pressable
            testID="add-budget-btn"
            onPress={openCreateModal}
            style={[
              styles.addPill,
              {
                backgroundColor: theme.colors.accent.primary,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Plus size={14} color={theme.colors.accent.onPrimary} />
            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.accent.onPrimary, fontWeight: '700' },
              ]}
            >
              Set Budget
            </Text>
          </Pressable>
        </View>

        {budgets.length === 0 ? (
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
              No budgets configured yet. Tap &ldquo;Set Budget&rdquo; to track
              overall or category spending.
            </Text>
          </View>
        ) : (
          budgets.map((bp) => {
            const cat = bp.categoryId
              ? (categoryById.get(bp.categoryId) ?? null)
              : null;
            return (
              <BudgetCard
                key={bp.id}
                budgetProgress={bp}
                categoryName={cat?.name}
                categoryColor={cat?.color}
                categoryIcon={cat?.icon}
                currency={defaultCurrency}
                onPressEdit={() => openEditModal(bp)}
              />
            );
          })
        )}

        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.subheading,
              { color: theme.colors.text.primary },
            ]}
          >
            Category Breakdown
          </Text>
          <DonutChart
            slices={donutSlices}
            totalMinor={analytics?.totalExpenseMinor ?? 0}
            currency={defaultCurrency}
          />
        </View>

        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.text.primary },
              ]}
            >
              Spending Trend
            </Text>
            <View
              style={[
                styles.segmented,
                {
                  backgroundColor: theme.colors.bg.subtle,
                  borderRadius: theme.radii.pill,
                },
              ]}
            >
              {(['daily', 'weekly'] as const).map((m) => (
                <Pressable
                  key={m}
                  testID={`trend-toggle-${m}`}
                  onPress={() => setTrendMode(m)}
                  style={[
                    styles.segItem,
                    {
                      backgroundColor:
                        trendMode === m
                          ? theme.colors.accent.primary
                          : 'transparent',
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.micro,
                      {
                        color:
                          trendMode === m
                            ? theme.colors.accent.onPrimary
                            : theme.colors.text.secondary,
                        fontWeight: '700',
                      },
                    ]}
                  >
                    {m === 'daily' ? 'Daily' : 'Weekly'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <TrendBarChart buckets={trendBuckets} currency={defaultCurrency} />
        </View>
      </ScrollView>

      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            testID="budget-editor-modal"
            style={[
              styles.modalCard,
              { backgroundColor: theme.colors.bg.surface },
            ]}
          >
            <View style={styles.sectionHeader}>
              <Text
                style={[
                  TYPOGRAPHY.heading,
                  { color: theme.colors.text.primary },
                ]}
              >
                {editingBudget ? 'Edit Budget' : 'Set Monthly Budget'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)}>
                <X size={20} color={theme.colors.text.secondary} />
              </Pressable>
            </View>

            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.text.secondary },
              ]}
            >
              Scope
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.scopeRow}
            >
              <Pressable
                onPress={() => setSelectedCatId(null)}
                style={[
                  styles.scopePill,
                  {
                    backgroundColor:
                      selectedCatId === null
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
                        selectedCatId === null
                          ? theme.colors.accent.onPrimary
                          : theme.colors.text.primary,
                    },
                  ]}
                >
                  Overall Monthly
                </Text>
              </Pressable>
              {expenseCategories.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setSelectedCatId(c.id)}
                  style={[
                    styles.scopePill,
                    {
                      backgroundColor:
                        selectedCatId === c.id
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
                          selectedCatId === c.id
                            ? theme.colors.accent.onPrimary
                            : theme.colors.text.primary,
                      },
                    ]}
                  >
                    {c.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.text.secondary },
              ]}
            >
              Monthly Limit ({defaultCurrency})
            </Text>
            <TextInput
              testID="budget-limit-input"
              value={limitMajor}
              onChangeText={setLimitMajor}
              keyboardType="decimal-pad"
              placeholder="e.g. 5000"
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
              Warning Threshold (%)
            </Text>
            <TextInput
              testID="budget-threshold-input"
              value={thresholdPct}
              onChangeText={setThresholdPct}
              keyboardType="number-pad"
              placeholder="80"
              style={[
                TYPOGRAPHY.body,
                styles.input,
                {
                  color: theme.colors.text.primary,
                  borderColor: theme.colors.border.hairline,
                },
              ]}
            />

            <View style={styles.switchRow}>
              <Text
                style={[
                  TYPOGRAPHY.body,
                  { color: theme.colors.text.primary, flex: 1 },
                ]}
              >
                Carry forward every month (Default)
              </Text>
              <Switch
                value={carryForwardDefault}
                onValueChange={setCarryForwardDefault}
              />
            </View>

            <View style={styles.modalActions}>
              {editingBudget ? (
                <Pressable
                  testID="budget-delete-btn"
                  onPress={handleDeleteBudget}
                  style={[
                    styles.modalBtn,
                    { backgroundColor: theme.colors.semantic.expenseSoft },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.subheading,
                      { color: theme.colors.semantic.expense },
                    ]}
                  >
                    Delete
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                testID="budget-save-btn"
                onPress={handleSaveBudget}
                style={[
                  styles.modalBtn,
                  { backgroundColor: theme.colors.accent.primary },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.subheading,
                    { color: theme.colors.accent.onPrimary },
                  ]}
                >
                  Save Budget
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    gap: 14,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthArrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  cashflowGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  cashflowCell: {
    width: '46%',
    gap: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  segmented: {
    flexDirection: 'row',
    padding: 3,
    gap: 2,
  },
  segItem: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    gap: 10,
  },
  scopeRow: {
    gap: 8,
    paddingVertical: 4,
  },
  scopePill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
});
