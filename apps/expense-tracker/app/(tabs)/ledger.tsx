import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Search, SlidersHorizontal, X } from 'lucide-react-native';

import { TransactionRow } from '../../src/components';
import type { TransactionDto, TransactionType } from '../../src/db/types';
import {
  majorToMinor,
  SUPPORTED_CURRENCY_CODES,
} from '../../src/domain/currency';
import { useLedgerStore, useSettingsStore } from '../../src/state';
import {
  formatAmount,
  formatDateHeaderLabel,
  getLocalDateIso,
  TYPOGRAPHY,
  useAppTheme,
} from '../../src/theme';

interface LedgerSection {
  title: string;
  date: string;
  data: TransactionDto[];
}

export default function LedgerScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const transactions = useLedgerStore((s) => s.transactions);
  const filteredSummary = useLedgerStore((s) => s.filteredSummary);
  const filters = useLedgerStore((s) => s.filters);
  const accounts = useLedgerStore((s) => s.accounts);
  const categories = useLedgerStore((s) => s.categories);
  const setFilters = useLedgerStore((s) => s.setFilters);
  const clearFilters = useLedgerStore((s) => s.clearFilters);
  const deleteTransaction = useLedgerStore((s) => s.deleteTransaction);
  const defaultCurrency = useSettingsStore((s) => s.defaultCurrency);

  const [searchText, setSearchText] = useState(filters.search ?? '');
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  // Draft modal filter state
  const [dateFrom, setDateFrom] = useState(filters.dateFrom ?? '');
  const [dateTo, setDateTo] = useState(filters.dateTo ?? '');
  const [selectedCats, setSelectedCats] = useState<string[]>(
    filters.categoryIds ?? [],
  );
  const [selectedAccs, setSelectedAccs] = useState<string[]>(
    filters.accountIds ?? [],
  );
  const [selectedCurrency, setSelectedCurrency] = useState(
    filters.currency ?? '',
  );
  const [minMajor, setMinMajor] = useState('');
  const [maxMajor, setMaxMajor] = useState('');

  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const todayIso = getLocalDateIso();

  const sections = useMemo<LedgerSection[]>(() => {
    const groups = new Map<string, TransactionDto[]>();
    for (const tx of transactions) {
      const existing = groups.get(tx.occurredDate);
      if (existing) {
        existing.push(tx);
      } else {
        groups.set(tx.occurredDate, [tx]);
      }
    }
    return Array.from(groups.entries()).map(([date, data]) => ({
      date,
      title: formatDateHeaderLabel(date, todayIso),
      data,
    }));
  }, [transactions, todayIso]);

  const activeFilterCount =
    (filters.dateFrom ? 1 : 0) +
    (filters.dateTo ? 1 : 0) +
    (filters.categoryIds?.length ? 1 : 0) +
    (filters.accountIds?.length ? 1 : 0) +
    (filters.currency ? 1 : 0) +
    (filters.minAmountMinor !== undefined ? 1 : 0) +
    (filters.maxAmountMinor !== undefined ? 1 : 0);

  const openFilterModal = () => {
    setDateFrom(filters.dateFrom ?? '');
    setDateTo(filters.dateTo ?? '');
    setSelectedCats(filters.categoryIds ?? []);
    setSelectedAccs(filters.accountIds ?? []);
    setSelectedCurrency(filters.currency ?? '');
    setFilterModalOpen(true);
  };

  const applyFacetFilters = () => {
    const minVal = minMajor.trim() ? Number(minMajor.trim()) : undefined;
    const maxVal = maxMajor.trim() ? Number(maxMajor.trim()) : undefined;
    void setFilters({
      dateFrom: dateFrom.trim() || undefined,
      dateTo: dateTo.trim() || undefined,
      categoryIds: selectedCats.length > 0 ? selectedCats : undefined,
      accountIds: selectedAccs.length > 0 ? selectedAccs : undefined,
      currency: selectedCurrency || undefined,
      minAmountMinor:
        minVal !== undefined && Number.isFinite(minVal) && minVal > 0
          ? majorToMinor(minVal, defaultCurrency)
          : undefined,
      maxAmountMinor:
        maxVal !== undefined && Number.isFinite(maxVal) && maxVal > 0
          ? majorToMinor(maxVal, defaultCurrency)
          : undefined,
    });
    setFilterModalOpen(false);
  };

  const toggleId = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: theme.colors.bg.canvas }]}
    >
      <View style={styles.topControls}>
        <Text style={[TYPOGRAPHY.title, { color: theme.colors.text.primary }]}>
          Ledger
        </Text>

        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.lg,
            },
          ]}
        >
          <Search size={16} color={theme.colors.text.secondary} />
          <TextInput
            testID="ledger-search-input"
            value={searchText}
            onChangeText={(txt) => {
              setSearchText(txt);
              void setFilters({ search: txt.trim() || undefined });
            }}
            placeholder="Search merchant, note, category, amount..."
            placeholderTextColor={theme.colors.text.muted}
            style={[
              TYPOGRAPHY.body,
              { color: theme.colors.text.primary, flex: 1 },
            ]}
          />
          {searchText.length > 0 ? (
            <Pressable
              testID="ledger-clear-search"
              onPress={() => {
                setSearchText('');
                void setFilters({ search: undefined });
              }}
            >
              <X size={16} color={theme.colors.text.secondary} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {(
            [
              { key: undefined, label: 'All' },
              { key: 'expense', label: 'Expense' },
              { key: 'income', label: 'Income' },
              { key: 'transfer', label: 'Transfer' },
            ] as const
          ).map((item) => {
            const active = filters.type === item.key;
            return (
              <Pressable
                key={item.label}
                testID={`ledger-type-chip-${item.label.toLowerCase()}`}
                onPress={() => {
                  void setFilters({
                    type: item.key as TransactionType | undefined,
                  });
                }}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active
                      ? theme.colors.accent.primary
                      : theme.colors.bg.surface,
                    borderColor: theme.colors.border.hairline,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    {
                      color: active
                        ? theme.colors.accent.onPrimary
                        : theme.colors.text.primary,
                      fontWeight: '600',
                    },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}

          <Pressable
            testID="ledger-open-filters-btn"
            onPress={openFilterModal}
            style={[
              styles.filterChip,
              {
                backgroundColor:
                  activeFilterCount > 0
                    ? theme.colors.accent.soft
                    : theme.colors.bg.surface,
                borderColor: theme.colors.border.hairline,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <SlidersHorizontal
              size={14}
              color={theme.colors.accent.primary}
            />
            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.accent.primary, fontWeight: '600' },
              ]}
            >
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Text>
          </Pressable>
        </ScrollView>

        <View
          testID="ledger-totals-strip"
          style={[
            styles.totalsStrip,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.md,
            },
          ]}
        >
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            {filteredSummary.count} entries
          </Text>
          <Text
            style={[
              TYPOGRAPHY.amountSm,
              { color: theme.colors.semantic.income },
            ]}
          >
            In {formatAmount(filteredSummary.totalIncomeMinor, defaultCurrency)}
          </Text>
          <Text
            style={[
              TYPOGRAPHY.amountSm,
              { color: theme.colors.semantic.expense },
            ]}
          >
            Out{' '}
            {formatAmount(filteredSummary.totalExpenseMinor, defaultCurrency)}
          </Text>
          <Text
            style={[TYPOGRAPHY.amountSm, { color: theme.colors.text.primary }]}
          >
            Net {formatAmount(filteredSummary.netMinor, defaultCurrency)}
          </Text>
        </View>
      </View>

      <SectionList
        testID="ledger-section-list"
        sections={sections}
        keyExtractor={(item) => item.id}
        renderSectionHeader={({ section }) => (
          <View
            style={[
              styles.sectionHeader,
              { backgroundColor: theme.colors.bg.canvas },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.text.secondary, fontWeight: '700' },
              ]}
            >
              {section.title}
            </Text>
          </View>
        )}
        renderItem={({ item }) => (
          <TransactionRow
            transaction={item}
            category={
              item.categoryId ? (categoryById.get(item.categoryId) ?? null) : null
            }
            account={accountById.get(item.accountId) ?? null}
            toAccount={
              item.toAccountId
                ? (accountById.get(item.toAccountId) ?? null)
                : null
            }
            onPress={() => router.push(`/transaction/${item.id}`)}
            onDelete={() => {
              void deleteTransaction(item.id);
            }}
          />
        )}
        ListEmptyComponent={
          <View testID="ledger-empty-state" style={styles.emptyWrap}>
            <Text
              style={[
                TYPOGRAPHY.bodyMedium,
                { color: theme.colors.text.primary },
              ]}
            >
              No matching transactions
            </Text>
            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.text.secondary, marginTop: 4 },
              ]}
            >
              Adjust your search or filters to see entries.
            </Text>
          </View>
        }
      />

      <Modal
        visible={filterModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            testID="ledger-filter-modal"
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
                Filter Transactions
              </Text>
              <Pressable onPress={() => setFilterModalOpen(false)}>
                <X size={20} color={theme.colors.text.secondary} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Date Range (YYYY-MM-DD)
              </Text>
              <View style={styles.rowGap}>
                <TextInput
                  testID="filter-date-from"
                  value={dateFrom}
                  onChangeText={setDateFrom}
                  placeholder="From 2026-12-01"
                  placeholderTextColor={theme.colors.text.muted}
                  style={[
                    TYPOGRAPHY.body,
                    styles.modalInput,
                    {
                      color: theme.colors.text.primary,
                      borderColor: theme.colors.border.hairline,
                    },
                  ]}
                />
                <TextInput
                  testID="filter-date-to"
                  value={dateTo}
                  onChangeText={setDateTo}
                  placeholder="To 2026-12-31"
                  placeholderTextColor={theme.colors.text.muted}
                  style={[
                    TYPOGRAPHY.body,
                    styles.modalInput,
                    {
                      color: theme.colors.text.primary,
                      borderColor: theme.colors.border.hairline,
                    },
                  ]}
                />
              </View>

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Amount Range ({defaultCurrency})
              </Text>
              <View style={styles.rowGap}>
                <TextInput
                  testID="filter-min-amount"
                  value={minMajor}
                  onChangeText={setMinMajor}
                  placeholder="Min"
                  keyboardType="decimal-pad"
                  placeholderTextColor={theme.colors.text.muted}
                  style={[
                    TYPOGRAPHY.body,
                    styles.modalInput,
                    {
                      color: theme.colors.text.primary,
                      borderColor: theme.colors.border.hairline,
                    },
                  ]}
                />
                <TextInput
                  testID="filter-max-amount"
                  value={maxMajor}
                  onChangeText={setMaxMajor}
                  placeholder="Max"
                  keyboardType="decimal-pad"
                  placeholderTextColor={theme.colors.text.muted}
                  style={[
                    TYPOGRAPHY.body,
                    styles.modalInput,
                    {
                      color: theme.colors.text.primary,
                      borderColor: theme.colors.border.hairline,
                    },
                  ]}
                />
              </View>

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Categories
              </Text>
              <View style={styles.wrapChips}>
                {categories.map((c) => {
                  const selected = selectedCats.includes(c.id);
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() =>
                        setSelectedCats(toggleId(selectedCats, c.id))
                      }
                      style={[
                        styles.pickPill,
                        {
                          backgroundColor: selected
                            ? theme.colors.accent.primary
                            : theme.colors.bg.subtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          {
                            color: selected
                              ? theme.colors.accent.onPrimary
                              : theme.colors.text.primary,
                          },
                        ]}
                      >
                        {c.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Accounts
              </Text>
              <View style={styles.wrapChips}>
                {accounts.map((a) => {
                  const selected = selectedAccs.includes(a.id);
                  return (
                    <Pressable
                      key={a.id}
                      onPress={() =>
                        setSelectedAccs(toggleId(selectedAccs, a.id))
                      }
                      style={[
                        styles.pickPill,
                        {
                          backgroundColor: selected
                            ? theme.colors.accent.primary
                            : theme.colors.bg.subtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          {
                            color: selected
                              ? theme.colors.accent.onPrimary
                              : theme.colors.text.primary,
                          },
                        ]}
                      >
                        {a.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Currency
              </Text>
              <View style={styles.wrapChips}>
                {SUPPORTED_CURRENCY_CODES.map((code) => {
                  const selected = selectedCurrency === code;
                  return (
                    <Pressable
                      key={code}
                      onPress={() =>
                        setSelectedCurrency(selected ? '' : code)
                      }
                      style={[
                        styles.pickPill,
                        {
                          backgroundColor: selected
                            ? theme.colors.accent.primary
                            : theme.colors.bg.subtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          {
                            color: selected
                              ? theme.colors.accent.onPrimary
                              : theme.colors.text.primary,
                          },
                        ]}
                      >
                        {code}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable
                testID="filter-clear-all-btn"
                onPress={() => {
                  setSearchText('');
                  setDateFrom('');
                  setDateTo('');
                  setSelectedCats([]);
                  setSelectedAccs([]);
                  setSelectedCurrency('');
                  setMinMajor('');
                  setMaxMajor('');
                  void clearFilters();
                  setFilterModalOpen(false);
                }}
                style={[
                  styles.modalBtn,
                  { backgroundColor: theme.colors.bg.subtle },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.subheading,
                    { color: theme.colors.text.primary },
                  ]}
                >
                  Clear All
                </Text>
              </Pressable>
              <Pressable
                testID="filter-apply-btn"
                onPress={applyFacetFilters}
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
                  Apply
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
  topControls: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  chipsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
  },
  totalsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  sectionHeader: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  emptyWrap: {
    paddingVertical: 48,
    alignItems: 'center',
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
    paddingBottom: 12,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 8,
  },
  modalInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  wrapChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pickPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
});
