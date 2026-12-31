import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Mic,
  ShieldCheck,
  Wallet,
} from 'lucide-react-native';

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
  const accountsWithBalances = useLedgerStore((s) => s.accountsWithBalances);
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
  const budgetBarColor = overallBudget
    ? overallBudget.status === 'over'
      ? theme.colors.semantic.expense
      : overallBudget.status === 'warning'
        ? theme.colors.semantic.warning
        : theme.colors.accent.primary
    : theme.colors.accent.primary;

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: theme.colors.bg.canvas }]}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Text
              style={[
                TYPOGRAPHY.micro,
                styles.monthEyebrow,
                { color: theme.colors.text.secondary },
              ]}
            >
              {formatMonthTitle(activeMonth).toUpperCase()}
            </Text>
            <Text
              style={[TYPOGRAPHY.title, { color: theme.colors.text.primary }]}
            >
              Should-Be-Free
            </Text>
          </View>

          <Pressable
            testID="home-tier-badge"
            onPress={() => router.push('/settings/ai')}
            style={({ pressed }) => [
              styles.offlineBadge,
              theme.shadows.card,
              {
                backgroundColor: theme.colors.bg.surface,
                borderRadius: theme.radii.pill,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <View
              style={[
                styles.statusDot,
                { backgroundColor: theme.colors.accent.primary },
              ]}
            />
            <ShieldCheck size={13} color={theme.colors.accent.primary} />
            <Text
              style={[
                TYPOGRAPHY.micro,
                { color: theme.colors.text.primary, fontWeight: '700' },
              ]}
            >
              On-Device · {formatTierLabel(activeTier)}
            </Text>
          </Pressable>
        </View>

        <Pressable
          testID="home-summary-card"
          onPress={() => router.push('/budgets')}
          style={({ pressed }) => [
            styles.heroCard,
            theme.shadows.hero,
            {
              backgroundColor: theme.colors.bg.hero,
              borderRadius: theme.radii.xl,
              opacity: pressed ? 0.94 : 1,
            },
          ]}
        >
          <View style={styles.heroTop}>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  styles.heroEyebrow,
                  { color: theme.colors.text.heroSecondary },
                ]}
              >
                MONTH SPEND
              </Text>
              <Text
                testID="home-month-spend"
                style={[
                  TYPOGRAPHY.amountLg,
                  { color: theme.colors.text.heroPrimary, marginTop: 4 },
                ]}
              >
                {formatAmount(monthExpense, defaultCurrency)}
              </Text>
            </View>
            <View
              style={[
                styles.heroActionPill,
                {
                  backgroundColor: theme.colors.bg.heroSurface,
                  borderRadius: theme.radii.pill,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  { color: theme.colors.text.heroPrimary },
                ]}
              >
                Budgets
              </Text>
              <ChevronRight size={13} color={theme.colors.text.heroSecondary} />
            </View>
          </View>

          <View style={styles.heroMetricsRow}>
            <View
              style={[
                styles.heroMetricPill,
                {
                  backgroundColor: theme.colors.bg.heroSurface,
                  borderRadius: theme.radii.md,
                },
              ]}
            >
              <View style={styles.metricIconLabel}>
                <ArrowDownLeft size={13} color={theme.colors.accent.primary} />
                <Text
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.heroSecondary },
                  ]}
                >
                  Income
                </Text>
              </View>
              <Text
                style={[
                  TYPOGRAPHY.amountMd,
                  { color: theme.colors.accent.primary, marginTop: 2 },
                ]}
              >
                {formatAmount(monthIncome, defaultCurrency)}
              </Text>
            </View>

            <View
              style={[
                styles.heroMetricPill,
                {
                  backgroundColor: theme.colors.bg.heroSurface,
                  borderRadius: theme.radii.md,
                },
              ]}
            >
              <View style={styles.metricIconLabel}>
                <ArrowUpRight
                  size={13}
                  color={theme.colors.text.heroSecondary}
                />
                <Text
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.heroSecondary },
                  ]}
                >
                  {overallBudget ? 'Budget Left' : 'Net Worth'}
                </Text>
              </View>
              <Text
                numberOfLines={1}
                style={[
                  TYPOGRAPHY.amountMd,
                  { color: theme.colors.text.heroPrimary, marginTop: 2 },
                ]}
              >
                {overallBudget
                  ? formatAmount(
                      Math.max(0, overallBudget.remainingMinor),
                      defaultCurrency,
                    )
                  : formatAmount(netWorthMinor, defaultCurrency)}
              </Text>
            </View>
          </View>

          {overallBudget ? (
            <View style={styles.budgetBarWrap}>
              <View
                style={[
                  styles.track,
                  {
                    backgroundColor: theme.colors.bg.heroSurface,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <View
                  style={[
                    styles.fill,
                    {
                      width: `${Math.min(100, Math.max(0, overallBudget.percentUsed))}%`,
                      backgroundColor: budgetBarColor,
                      borderRadius: theme.radii.pill,
                    },
                  ]}
                />
              </View>
              <View style={styles.budgetCaptionRow}>
                <Text
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.heroSecondary },
                  ]}
                >
                  {overallBudget.percentUsed}% used
                </Text>
                <Text
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.heroSecondary },
                  ]}
                >
                  Limit {formatAmount(overallBudget.limitMinor, defaultCurrency)}
                </Text>
              </View>
            </View>
          ) : (
            <Text
              style={[
                TYPOGRAPHY.micro,
                { color: theme.colors.text.heroSecondary },
              ]}
            >
              Tap card to set a monthly budget target
            </Text>
          )}
        </Pressable>

        {accountsWithBalances.length > 0 ? (
          <View style={styles.walletsSection}>
            <View style={styles.sectionHeader}>
              <Text
                style={[
                  TYPOGRAPHY.subheading,
                  { color: theme.colors.text.primary },
                ]}
              >
                Wallets
              </Text>
              <Pressable onPress={() => router.push('/settings/accounts')}>
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    { color: theme.colors.accent.primary, fontWeight: '600' },
                  ]}
                >
                  Manage
                </Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.walletsStrip}
            >
              {accountsWithBalances.slice(0, 6).map((acc) => (
                <Pressable
                  key={acc.id}
                  accessibilityRole="button"
                  onPress={() => router.push('/ledger')}
                  style={({ pressed }) => [
                    styles.walletChip,
                    theme.shadows.card,
                    {
                      backgroundColor: theme.colors.bg.surface,
                      borderRadius: theme.radii.lg,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.walletIconBox,
                      { backgroundColor: theme.colors.bg.subtle },
                    ]}
                  >
                    <Wallet size={15} color={theme.colors.accent.primary} />
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.secondary },
                    ]}
                  >
                    {acc.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      TYPOGRAPHY.amountSm,
                      { color: theme.colors.text.primary },
                    ]}
                  >
                    {formatAmount(acc.liveBalanceMinor, acc.currency)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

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
            style={[
              styles.viewAllPill,
              {
                backgroundColor: theme.colors.accent.soft,
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.micro,
                { color: theme.colors.accent.primary, fontWeight: '700' },
              ]}
            >
              View all
            </Text>
          </Pressable>
        </View>

        <View
          style={[
            styles.listCard,
            theme.shadows.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          {recentTransactions.length === 0 ? (
            <View testID="home-empty-state" style={styles.emptyWrap}>
              <View
                style={[
                  styles.emptyIconCircle,
                  { backgroundColor: theme.colors.accent.soft },
                ]}
              >
                <Mic size={22} color={theme.colors.accent.primary} />
              </View>
              <Text
                style={[
                  TYPOGRAPHY.subheading,
                  { color: theme.colors.text.primary, marginTop: 12 },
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
                    maxWidth: 260,
                  },
                ]}
              >
                Tap the mic or type &ldquo;Paid 120 for chai and 350 for lunch
                via UPI&rdquo; below.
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
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 18,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    gap: 1,
  },
  monthEyebrow: {
    letterSpacing: 0.9,
  },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  heroCard: {
    padding: 20,
    gap: 16,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  heroEyebrow: {
    letterSpacing: 1,
  },
  heroActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  heroMetricsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  heroMetricPill: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  metricIconLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  budgetBarWrap: {
    gap: 7,
  },
  budgetCaptionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  track: {
    height: 8,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
  walletsSection: {
    gap: 10,
  },
  walletsStrip: {
    gap: 10,
    paddingRight: 8,
  },
  walletChip: {
    minWidth: 126,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 5,
  },
  walletIconBox: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  viewAllPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  listCard: {
    overflow: 'hidden',
  },
  emptyWrap: {
    paddingVertical: 34,
    paddingHorizontal: 22,
    alignItems: 'center',
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockContainer: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    paddingTop: 4,
  },
});
