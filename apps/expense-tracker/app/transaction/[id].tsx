import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Trash2 } from 'lucide-react-native';

import type { TransactionDto, TransactionType } from '../../src/db/types';
import { isValidCalendarDate } from '../../src/db/utils';
import {
  majorToMinor,
  minorToDecimalString,
  SUPPORTED_CURRENCY_CODES,
} from '../../src/domain/currency';
import {
  getAppRuntime,
  hasAppRuntime,
  useLedgerStore,
  useSettingsStore,
} from '../../src/state';
import {
  formatTierLabel,
  hapticDeleteWarning,
  hapticSaveSuccess,
  TYPOGRAPHY,
  useAppTheme,
} from '../../src/theme';

export default function TransactionDetailScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const transactions = useLedgerStore((s) => s.transactions);
  const accounts = useLedgerStore((s) => s.accounts);
  const categories = useLedgerStore((s) => s.categories);
  const updateTransaction = useLedgerStore((s) => s.updateTransaction);
  const deleteTransaction = useLedgerStore((s) => s.deleteTransaction);
  const defaultCurrency = useSettingsStore((s) => s.defaultCurrency);
  const hapticsEnabled = useSettingsStore((s) => s.hapticsEnabled);

  const [tx, setTx] = useState<TransactionDto | null>(
    () => transactions.find((t) => t.id === id) ?? null,
  );
  const [type, setType] = useState<TransactionType>(tx?.type ?? 'expense');
  const [amountMajor, setAmountMajor] = useState(
    tx ? minorToDecimalString(tx.amountMinor, tx.currency) : '',
  );
  const [currency, setCurrency] = useState(tx?.currency ?? defaultCurrency);
  const [exchangeRate, setExchangeRate] = useState(
    tx ? String(tx.exchangeRate) : '1',
  );
  const [categoryId, setCategoryId] = useState<string | null>(
    tx?.categoryId ?? null,
  );
  const [accountId, setAccountId] = useState(
    tx?.accountId ?? accounts[0]?.id ?? 'acc_upi',
  );
  const [toAccountId, setToAccountId] = useState<string | null>(
    tx?.toAccountId ?? null,
  );
  const [occurredDate, setOccurredDate] = useState(tx?.occurredDate ?? '');
  const [description, setDescription] = useState(tx?.description ?? '');
  const [merchant, setMerchant] = useState(tx?.merchant ?? '');
  const [note, setNote] = useState(tx?.note ?? '');

  useEffect(() => {
    if (!id || !hasAppRuntime()) return;
    let active = true;
    void getAppRuntime()
      .controller.transactions.getById(id)
      .then((loaded) => {
        if (!active || !loaded) return;
        setTx(loaded);
        setType(loaded.type);
        setAmountMajor(
          minorToDecimalString(loaded.amountMinor, loaded.currency),
        );
        setCurrency(loaded.currency);
        setExchangeRate(String(loaded.exchangeRate));
        setCategoryId(loaded.categoryId);
        setAccountId(loaded.accountId);
        setToAccountId(loaded.toAccountId);
        setOccurredDate(loaded.occurredDate);
        setDescription(loaded.description);
        setMerchant(loaded.merchant ?? '');
        setNote(loaded.note ?? '');
      });
    return () => {
      active = false;
    };
  }, [id]);

  const matchingCategories = useMemo(
    () => categories.filter((c) => !c.isArchived && c.type === type),
    [categories, type],
  );

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    if (nextType === 'transfer') {
      setCategoryId(null);
      if (!toAccountId || toAccountId === accountId) {
        const distinct = accounts.find((a) => a.id !== accountId);
        setToAccountId(distinct?.id ?? null);
      }
    } else {
      setToAccountId(null);
      // Enforce SQLite CHECK constraint: expense/income must have non-null categoryId
      const currentMatches = categories.some(
        (c) => c.id === categoryId && c.type === nextType,
      );
      if (!currentMatches) {
        const fallback = categories.find(
          (c) => !c.isArchived && c.type === nextType,
        );
        setCategoryId(fallback?.id ?? null);
      }
    }
  };

  const handleSave = () => {
    if (!tx) return;
    const num = Number(amountMajor.trim());
    if (!Number.isFinite(num) || num <= 0) {
      Alert.alert('Invalid amount', 'Enter a positive amount.');
      return;
    }
    if (!isValidCalendarDate(occurredDate.trim())) {
      Alert.alert('Invalid date', 'Use YYYY-MM-DD date format.');
      return;
    }
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      Alert.alert(
        'Invalid transfer',
        'Destination account must differ from source account.',
      );
      return;
    }
    if (type !== 'transfer' && !categoryId) {
      Alert.alert('Category required', 'Select a category.');
      return;
    }

    const rateNum = Number(exchangeRate.trim()) || 1;

    void updateTransaction(tx.id, {
      type,
      amountMinor: majorToMinor(num, currency),
      currency,
      exchangeRate: currency === defaultCurrency ? 1 : Math.max(0.0001, rateNum),
      categoryId: type === 'transfer' ? null : categoryId,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : null,
      occurredDate: occurredDate.trim(),
      description: description.trim() || 'Entry',
      merchant: merchant.trim() || null,
      note: note.trim() || null,
    }).then(() => {
      void hapticSaveSuccess(hapticsEnabled);
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/ledger');
      }
    });
  };

  const handleDelete = () => {
    if (!tx) return;
    void hapticDeleteWarning(hapticsEnabled);
    void deleteTransaction(tx.id).then(() => {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/ledger');
      }
    });
  };

  if (!tx) {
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
            style={[TYPOGRAPHY.heading, { color: theme.colors.text.primary }]}
          >
            Transaction Not Found
          </Text>
        </View>
      </SafeAreaView>
    );
  }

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
          Edit Transaction
        </Text>
        <Pressable
          testID="tx-detail-delete-btn"
          onPress={handleDelete}
          style={[
            styles.backBtn,
            { backgroundColor: theme.colors.semantic.expenseSoft },
          ]}
        >
          <Trash2 size={18} color={theme.colors.semantic.expense} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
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
          <View style={styles.wrapRow}>
            {(['expense', 'income', 'transfer'] as const).map((t) => (
              <Pressable
                key={t}
                testID={`tx-type-${t}`}
                onPress={() => handleTypeChange(t)}
                style={[
                  styles.pill,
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
                      fontWeight: '600',
                    },
                  ]}
                >
                  {t}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Amount ({currency})
          </Text>
          <TextInput
            testID="tx-detail-amount-input"
            value={amountMajor}
            onChangeText={setAmountMajor}
            keyboardType="decimal-pad"
            style={[
              TYPOGRAPHY.amountLg,
              styles.input,
              {
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          />

          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Currency
          </Text>
          <View style={styles.wrapRow}>
            {SUPPORTED_CURRENCY_CODES.slice(0, 6).map((code) => (
              <Pressable
                key={code}
                onPress={() => setCurrency(code)}
                style={[
                  styles.pill,
                  {
                    backgroundColor:
                      currency === code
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
                        currency === code
                          ? theme.colors.accent.onPrimary
                          : theme.colors.text.primary,
                    },
                  ]}
                >
                  {code}
                </Text>
              </Pressable>
            ))}
          </View>

          {currency !== defaultCurrency ? (
            <>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Exchange Rate (1 {currency} → {defaultCurrency})
              </Text>
              <TextInput
                value={exchangeRate}
                onChangeText={setExchangeRate}
                keyboardType="decimal-pad"
                style={[
                  TYPOGRAPHY.body,
                  styles.input,
                  {
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.hairline,
                  },
                ]}
              />
            </>
          ) : null}

          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Description
          </Text>
          <TextInput
            testID="tx-detail-desc-input"
            value={description}
            onChangeText={setDescription}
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
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Date (YYYY-MM-DD)
          </Text>
          <TextInput
            testID="tx-detail-date-input"
            value={occurredDate}
            onChangeText={setOccurredDate}
            style={[
              TYPOGRAPHY.body,
              styles.input,
              {
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          />

          {type !== 'transfer' ? (
            <>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Category
              </Text>
              <View style={styles.wrapRow}>
                {matchingCategories.map((cat) => (
                  <Pressable
                    key={cat.id}
                    onPress={() => setCategoryId(cat.id)}
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          categoryId === cat.id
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
                            categoryId === cat.id
                              ? theme.colors.accent.onPrimary
                              : theme.colors.text.primary,
                        },
                      ]}
                    >
                      {cat.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}

          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            {type === 'transfer' ? 'From Account' : 'Account'}
          </Text>
          <View style={styles.wrapRow}>
            {accounts.map((acc) => (
              <Pressable
                key={acc.id}
                onPress={() => setAccountId(acc.id)}
                style={[
                  styles.pill,
                  {
                    backgroundColor:
                      accountId === acc.id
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
                        accountId === acc.id
                          ? theme.colors.accent.onPrimary
                          : theme.colors.text.primary,
                    },
                  ]}
                >
                  {acc.name}
                </Text>
              </Pressable>
            ))}
          </View>

          {type === 'transfer' ? (
            <>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                To Account
              </Text>
              <View style={styles.wrapRow}>
                {accounts
                  .filter((a) => a.id !== accountId)
                  .map((acc) => (
                    <Pressable
                      key={acc.id}
                      onPress={() => setToAccountId(acc.id)}
                      style={[
                        styles.pill,
                        {
                          backgroundColor:
                            toAccountId === acc.id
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
                              toAccountId === acc.id
                                ? theme.colors.accent.onPrimary
                                : theme.colors.text.primary,
                          },
                        ]}
                      >
                        {acc.name}
                      </Text>
                    </Pressable>
                  ))}
              </View>
            </>
          ) : null}

          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Note
          </Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Optional note..."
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
        </View>

        <View
          testID="tx-provenance-card"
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
            Entry Provenance
          </Text>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Source Tier: {formatTierLabel(tx.parseTier)}
            {tx.parseConfidence !== null
              ? ` · Confidence ${Math.round(tx.parseConfidence * 100)}%`
              : ''}
          </Text>
          {tx.rawInput ? (
            <Text
              style={[TYPOGRAPHY.caption, { color: theme.colors.text.primary }]}
            >
              Original NL Input: &ldquo;{tx.rawInput}&rdquo;
            </Text>
          ) : null}
        </View>

        <Pressable
          testID="tx-detail-save-btn"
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
            Save Changes
          </Text>
        </Pressable>
      </ScrollView>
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
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
    gap: 14,
  },
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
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
  saveBtn: {
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
});
