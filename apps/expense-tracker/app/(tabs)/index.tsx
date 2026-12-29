import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ShieldCheck } from 'lucide-react-native';

import {
  CaptureDock,
  ConfirmSaveSheet,
  TransactionRow,
} from '../../src/components';
import {
  useAiStore,
  useCaptureStore,
  useLedgerStore,
  useSettingsStore,
} from '../../src/state';
import {
  formatAmount,
  formatMonthTitle,
  formatTierLabel,
  getLocalDateIso,
  TYPOGRAPHY,
  useAppTheme,
} from '../../src/theme';

export default function HomeScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const recentTransactions = useLedgerStore((s) => s.recentTransactions);
  const accounts = useLedgerStore((s) => s.accounts);
  const categories = useLedgerStore((s) => s.categories);
  const budgets = useLedgerStore((s) => s.budgets);
  const analytics = useLedgerStore((s) => s.analytics);
  const activeMonth = useLedgerStore((s) => s.activeMonth);
  const netWorthMinor = useLedgerStore((s) => s.netWorthMinor);
  const commitDrafts = useLedgerStore((s) => s.commitDrafts);
  const applyEdit = useLedgerStore((s) => s.applyEdit);
  const applyDelete = useLedgerStore((s) => s.applyDelete);

  const defaultCurrency = useSettingsStore((s) => s.defaultCurrency);
  const hapticsEnabled = useSettingsStore((s) => s.hapticsEnabled);
  const activeTier = useAiStore(
    (s) => s.capabilities?.activeTier ?? 'tier2_deterministic',
  );

  const mode = useCaptureStore((s) => s.mode);
  const inputText = useCaptureStore((s) => s.inputText);
  const partialTranscript = useCaptureStore((s) => s.partialTranscript);
  const audioLevel = useCaptureStore((s) => s.audioLevel);
  const errorMessage = useCaptureStore((s) => s.errorMessage);
  const needsWhisperPrompt = useCaptureStore((s) => s.needsWhisperPrompt);
  const parseResult = useCaptureStore((s) => s.parseResult);
  const editableDrafts = useCaptureStore((s) => s.editableDrafts);
  const activeEditProposal = useCaptureStore((s) => s.activeEditProposal);
  const activeDeleteProposal = useCaptureStore((s) => s.activeDeleteProposal);

  const setInputText = useCaptureStore((s) => s.setInputText);
  const startVoice = useCaptureStore((s) => s.startVoice);
  const stopVoice = useCaptureStore((s) => s.stopVoice);
  const cancelVoice = useCaptureStore((s) => s.cancelVoice);
  const submitText = useCaptureStore((s) => s.submitText);
  const openManualDraft = useCaptureStore((s) => s.openManualDraft);
  const updateDraft = useCaptureStore((s) => s.updateDraft);
  const removeDraft = useCaptureStore((s) => s.removeDraft);
  const resetCapture = useCaptureStore((s) => s.reset);

  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const overallBudget = budgets.find((b) => b.categoryId === null) ?? null;
  const monthExpense = analytics?.totalExpenseMinor ?? 0;
  const monthIncome = analytics?.totalIncomeMinor ?? 0;

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: theme.colors.bg.canvas }]}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.headerRow}>
          <View>
            <Text
              style={[TYPOGRAPHY.title, { color: theme.colors.text.primary }]}
            >
              Should-Be-Free
            </Text>
            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.text.secondary },
              ]}
            >
              {formatMonthTitle(activeMonth)}
            </Text>
          </View>

          <Pressable
            testID="home-tier-badge"
            onPress={() => router.push('/settings/ai')}
            style={[
              styles.offlineBadge,
              {
                backgroundColor: theme.colors.accent.soft,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <ShieldCheck size={14} color={theme.colors.accent.primary} />
            <Text
              style={[
                TYPOGRAPHY.micro,
                { color: theme.colors.accent.primary, fontWeight: '700' },
              ]}
            >
              On-Device · {formatTierLabel(activeTier)}
            </Text>
          </Pressable>
        </View>

        <Pressable
          testID="home-summary-card"
          onPress={() => router.push('/budgets')}
          style={[
            styles.summaryCard,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <View style={styles.summaryTop}>
            <View>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Month Spend
              </Text>
              <Text
                testID="home-month-spend"
                style={[
                  TYPOGRAPHY.amountLg,
                  { color: theme.colors.text.primary },
                ]}
              >
                {formatAmount(monthExpense, defaultCurrency)}
              </Text>
            </View>
            <View style={styles.summaryRight}>
              <Text
                style={[
                  TYPOGRAPHY.caption,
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
                {formatAmount(monthIncome, defaultCurrency)}
              </Text>
            </View>
          </View>

          {overallBudget ? (
            <View style={styles.budgetBarWrap}>
              <View
                style={[
                  styles.track,
                  {
                    backgroundColor: theme.colors.bg.subtle,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <View
                  style={[
                    styles.fill,
                    {
                      width: `${Math.min(100, Math.max(0, overallBudget.percentUsed))}%`,
                      backgroundColor:
                        overallBudget.status === 'over'
                          ? theme.colors.semantic.expense
                          : overallBudget.status === 'warning'
                            ? theme.colors.semantic.warning
                            : theme.colors.accent.primary,
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                />
              </View>
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  { color: theme.colors.text.secondary },
                ]}
              >
                {overallBudget.percentUsed}% of{' '}
                {formatAmount(overallBudget.limitMinor, defaultCurrency)} budget
              </Text>
            </View>
          ) : (
            <Text
              style={[
                TYPOGRAPHY.micro,
                { color: theme.colors.text.secondary },
              ]}
            >
              Net worth: {formatAmount(netWorthMinor, defaultCurrency)} · Tap to
              set monthly budget
            </Text>
          )}
        </Pressable>

        <View style={styles.sectionHeader}>
          <Text
            style={[
              TYPOGRAPHY.subheading,
              { color: theme.colors.text.primary },
            ]}
          >
            Recent Entries
          </Text>
          <Pressable
            testID="home-view-all-btn"
            onPress={() => router.push('/ledger')}
          >
            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.accent.primary, fontWeight: '600' },
              ]}
            >
              View all
            </Text>
          </Pressable>
        </View>

        <View
          style={[
            styles.listCard,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.lg,
            },
          ]}
        >
          {recentTransactions.length === 0 ? (
            <View testID="home-empty-state" style={styles.emptyWrap}>
              <Text
                style={[
                  TYPOGRAPHY.bodyMedium,
                  { color: theme.colors.text.primary },
                ]}
              >
                No entries yet
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  {
                    color: theme.colors.text.secondary,
                    textAlign: 'center',
                    marginTop: 4,
                  },
                ]}
              >
                Tap the mic or type &ldquo;Paid 120 for chai via UPI&rdquo; below.
              </Text>
            </View>
          ) : (
            recentTransactions.slice(0, 6).map((tx) => (
              <TransactionRow
                key={tx.id}
                transaction={tx}
                category={tx.categoryId ? (categoryById.get(tx.categoryId) ?? null) : null}
                account={accountById.get(tx.accountId) ?? null}
                toAccount={tx.toAccountId ? (accountById.get(tx.toAccountId) ?? null) : null}
                onPress={() => router.push(`/transaction/${tx.id}`)}
              />
            ))
          )}
        </View>
      </ScrollView>

      <View style={styles.dockContainer}>
        <CaptureDock
          mode={mode}
          text={inputText}
          partialTranscript={partialTranscript}
          audioLevel={audioLevel}
          errorMessage={errorMessage}
          needsWhisperPrompt={needsWhisperPrompt}
          hapticsEnabled={hapticsEnabled}
          onChangeText={setInputText}
          onSubmitText={() => {
            void submitText(undefined, getLocalDateIso());
          }}
          onMicPressIn={() => {
            void startVoice(getLocalDateIso());
          }}
          onMicPressOut={() => {
            void stopVoice(getLocalDateIso());
          }}
          onMicTap={() => {
            if (mode === 'listening') {
              void stopVoice(getLocalDateIso());
            } else {
              void startVoice(getLocalDateIso());
            }
          }}
          onMicCancel={() => {
            void cancelVoice();
          }}
          onManualAdd={() => {
            const defaultAcc =
              accounts.find((a) => a.isDefault) ?? accounts[0];
            const defaultCat = categories.find((c) => c.type === 'expense');
            openManualDraft({
              accountId: defaultAcc?.id ?? 'acc_upi',
              accountName: defaultAcc?.name ?? 'UPI',
              categoryId: defaultCat?.id ?? null,
              categoryName: defaultCat?.name ?? 'Other',
              currency: defaultCurrency,
              occurredDate: getLocalDateIso(),
            });
          }}
          onPromptDownloadWhisper={() => {
            router.push('/settings/ai');
          }}
        />
      </View>

      <ConfirmSaveSheet
        visible={mode === 'reviewing'}
        parseResult={parseResult}
        drafts={editableDrafts}
        editProposal={activeEditProposal}
        deleteProposal={activeDeleteProposal}
        accounts={accounts}
        categories={categories}
        defaultCurrency={defaultCurrency}
        hapticsEnabled={hapticsEnabled}
        onUpdateDraft={updateDraft}
        onRemoveDraft={removeDraft}
        onConfirmSave={() => {
          void commitDrafts(editableDrafts).then(() => {
            resetCapture();
          });
        }}
        onConfirmEdit={() => {
          if (activeEditProposal) {
            void applyEdit(activeEditProposal).then(() => {
              resetCapture();
            });
          }
        }}
        onConfirmDelete={() => {
          if (activeDeleteProposal) {
            void applyDelete(activeDeleteProposal).then(() => {
              resetCapture();
            });
          }
        }}
        onCancel={resetCapture}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  summaryCard: {
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  summaryTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  summaryRight: {
    alignItems: 'flex-end',
  },
  budgetBarWrap: {
    gap: 6,
  },
  track: {
    height: 7,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listCard: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  emptyWrap: {
    paddingVertical: 32,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  dockContainer: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    paddingTop: 4,
  },
});
