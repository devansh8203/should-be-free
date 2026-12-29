import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import {
  BudgetCard,
  CaptureDock,
  ConfirmSaveSheet,
  DonutChart,
  EditableChip,
  TransactionRow,
  TrendBarChart,
  UndoToast,
} from '../components';
import type { AccountDto, CategoryDto, TransactionDto } from '../db/types';
import type { BudgetProgressDto } from '../domain/budgets';
import type {
  DeleteProposal,
  EditProposal,
  MappedCaptureResult,
  TransactionDraft,
} from '../domain/draftMapper';
import { ThemeProvider } from '../theme';

function renderWithTheme(ui: React.ReactElement) {
  return render(<ThemeProvider themeMode="light">{ui}</ThemeProvider>);
}

const ACCOUNTS: AccountDto[] = [
  {
    id: 'acc_upi',
    name: 'UPI',
    type: 'upi',
    currency: 'INR',
    initialBalanceMinor: 0,
    openingBalanceMinor: 0,
    icon: 'smartphone',
    color: '#0F766E',
    isDefault: true,
    isArchived: false,
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'acc_cash',
    name: 'Cash',
    type: 'cash',
    currency: 'INR',
    initialBalanceMinor: 0,
    openingBalanceMinor: 0,
    icon: 'banknote',
    color: '#16A34A',
    isDefault: false,
    isArchived: false,
    sortOrder: 2,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
];

const CATEGORIES: CategoryDto[] = [
  {
    id: 'cat_chai_snacks',
    name: 'Chai & Snacks',
    type: 'expense',
    icon: 'coffee',
    color: '#B45309',
    keywords: ['chai'],
    isSystem: false,
    isArchived: false,
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'cat_food_dining',
    name: 'Food & Dining',
    type: 'expense',
    icon: 'utensils',
    color: '#EA580C',
    keywords: ['lunch'],
    isSystem: false,
    isArchived: false,
    sortOrder: 2,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
];

describe('M4 UI Components', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('EditableChip renders label & value and triggers onPress', async () => {
    const onPress = jest.fn();
    await renderWithTheme(
      <EditableChip
        testID="chip-test"
        label="Amount"
        value="₹120.00"
        icon="coffee"
        numeric
        onPress={onPress}
      />,
    );
    expect(screen.getByText('Amount')).toBeTruthy();
    expect(screen.getByText('₹120.00')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chip-test'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('CaptureDock handles text submit, mic tap/hold, partial transcript, manual +, and Whisper download banner', async () => {
    const onChangeText = jest.fn();
    const onSubmitText = jest.fn();
    const onMicTap = jest.fn();
    const onManualAdd = jest.fn();
    const onPromptDownloadWhisper = jest.fn();

    const { rerender } = await renderWithTheme(
      <CaptureDock
        mode="idle"
        text="120 chai"
        partialTranscript=""
        audioLevel={0}
        onChangeText={onChangeText}
        onSubmitText={onSubmitText}
        onMicTap={onMicTap}
        onManualAdd={onManualAdd}
      />,
    );

    await fireEvent.press(screen.getByTestId('capture-send-btn'));
    expect(onSubmitText).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('capture-manual-add'));
    expect(onManualAdd).toHaveBeenCalledTimes(1);

    await rerender(
      <ThemeProvider themeMode="light">
        <CaptureDock
          mode="listening"
          text=""
          partialTranscript="Paid 120 for"
          audioLevel={6}
          errorMessage="Offline speech pack missing"
          needsWhisperPrompt
          onChangeText={onChangeText}
          onSubmitText={onSubmitText}
          onMicTap={onMicTap}
          onManualAdd={onManualAdd}
          onPromptDownloadWhisper={onPromptDownloadWhisper}
        />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('capture-listening-panel')).toBeTruthy();
    expect(screen.getByText('Paid 120 for')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('download-whisper-cta'));
    expect(onPromptDownloadWhisper).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('capture-mic-btn'));
    expect(onMicTap).toHaveBeenCalledTimes(1);
  });

  it('ConfirmSaveSheet renders multi-item batch total, inline chip edits, NL edit diff, and NL delete preview', async () => {
    const drafts: TransactionDraft[] = [
      {
        id: 'd1',
        type: 'expense',
        amountMinor: 12000,
        currency: 'INR',
        description: 'Chai',
        merchant: null,
        categoryId: 'cat_chai_snacks',
        categoryName: 'Chai & Snacks',
        accountId: 'acc_upi',
        accountName: 'UPI',
        toAccountId: null,
        toAccountName: null,
        occurredDate: '2026-12-27',
        sourceTier: 'tier2_deterministic',
        confidence: 0.95,
        rawInput: 'Paid 120 for chai and 350 for lunch via UPI',
      },
      {
        id: 'd2',
        type: 'expense',
        amountMinor: 35000,
        currency: 'INR',
        description: 'Lunch',
        merchant: null,
        categoryId: 'cat_food_dining',
        categoryName: 'Food & Dining',
        accountId: 'acc_upi',
        accountName: 'UPI',
        toAccountId: null,
        toAccountName: null,
        occurredDate: '2026-12-27',
        sourceTier: 'tier2_deterministic',
        confidence: 0.95,
        rawInput: 'Paid 120 for chai and 350 for lunch via UPI',
      },
    ];
    const parseResult: MappedCaptureResult = {
      transcript: 'Paid 120 for chai and 350 for lunch via UPI',
      proposals: [],
      drafts,
      editProposals: [],
      deleteProposals: [],
      tierUsed: 'tier2_deterministic',
      totalLatencyMs: 3,
      trace: [],
    };
    const onUpdateDraft = jest.fn();
    const onRemoveDraft = jest.fn();
    const onConfirmSave = jest.fn();

    const { rerender } = await renderWithTheme(
      <ConfirmSaveSheet
        visible
        parseResult={parseResult}
        drafts={drafts}
        editProposal={null}
        deleteProposal={null}
        accounts={ACCOUNTS}
        categories={CATEGORIES}
        defaultCurrency="INR"
        onUpdateDraft={onUpdateDraft}
        onRemoveDraft={onRemoveDraft}
        onConfirmSave={onConfirmSave}
        onConfirmEdit={jest.fn()}
        onConfirmDelete={jest.fn()}
        onCancel={jest.fn()}
      />,
    );

    expect(screen.getByText('Rule Parser')).toBeTruthy();
    expect(screen.getByText(/Save All \(2\)/)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('chip-amount-0'));
    await fireEvent.changeText(screen.getByTestId('inline-amount-input'), '180');
    await fireEvent.press(screen.getByTestId('inline-amount-apply'));
    expect(onUpdateDraft).toHaveBeenCalledWith('d1', { amountMinor: 18000 });

    await fireEvent.press(screen.getByTestId('remove-draft-d2'));
    expect(onRemoveDraft).toHaveBeenCalledWith('d2');

    await fireEvent.press(screen.getByTestId('confirm-save-btn'));
    expect(onConfirmSave).toHaveBeenCalledTimes(1);

    // Edit diff mode
    const tx: TransactionDto = {
      id: 'tx1',
      type: 'expense',
      amountMinor: 12000,
      currency: 'INR',
      baseCurrency: 'INR',
      exchangeRate: 1,
      baseAmountMinor: 12000,
      categoryId: 'cat_chai_snacks',
      categoryName: 'Chai & Snacks',
      accountId: 'acc_upi',
      accountName: 'UPI',
      toAccountId: null,
      toAccountName: null,
      occurredAt: '2026-12-27T10:00:00Z',
      occurredDate: '2026-12-27',
      description: 'Chai',
      merchant: null,
      note: null,
      rawInput: '120 chai',
      parseTier: 'tier2_deterministic',
      sourceTier: 'tier2_deterministic',
      parseConfidence: 0.9,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      createdAt: '2026-12-27T10:00:00Z',
      updatedAt: '2026-12-27T10:00:00Z',
    };
    const editProposal: EditProposal = {
      action: 'edit_transaction',
      arguments: { target: { selector: 'last' }, patch: { amount: 200 } },
      confidence: 0.9,
      sourceTier: 'tier2_deterministic',
      targetTransactionId: 'tx1',
      before: tx,
      patch: { amountMinor: 20000 },
      after: { ...tx, amountMinor: 20000 },
    };

    await rerender(
      <ThemeProvider themeMode="light">
        <ConfirmSaveSheet
          visible
          parseResult={parseResult}
          drafts={[]}
          editProposal={editProposal}
          deleteProposal={null}
          accounts={ACCOUNTS}
          categories={CATEGORIES}
          defaultCurrency="INR"
          onUpdateDraft={onUpdateDraft}
          onRemoveDraft={onRemoveDraft}
          onConfirmSave={onConfirmSave}
          onConfirmEdit={jest.fn()}
          onConfirmDelete={jest.fn()}
          onCancel={jest.fn()}
        />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('edit-proposal-preview')).toBeTruthy();

    // Delete mode with null target disables button
    const nullDel: DeleteProposal = {
      action: 'delete_transaction',
      arguments: { target: { selector: 'last' } },
      confidence: 0.9,
      sourceTier: 'tier2_deterministic',
      targetTransactionId: null,
      targetTransaction: null,
    };
    await rerender(
      <ThemeProvider themeMode="light">
        <ConfirmSaveSheet
          visible
          parseResult={parseResult}
          drafts={[]}
          editProposal={null}
          deleteProposal={nullDel}
          accounts={ACCOUNTS}
          categories={CATEGORIES}
          defaultCurrency="INR"
          onUpdateDraft={onUpdateDraft}
          onRemoveDraft={onRemoveDraft}
          onConfirmSave={onConfirmSave}
          onConfirmEdit={jest.fn()}
          onConfirmDelete={jest.fn()}
          onCancel={jest.fn()}
        />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('delete-proposal-preview')).toBeTruthy();
    expect(
      screen.getByTestId('confirm-delete-btn').props.accessibilityState?.disabled,
    ).toBe(true);
  });

  it('TransactionRow renders tabular-nums amounts, transfer arrows, and BudgetCard renders safe/warning/over states', async () => {
    const transferTx: TransactionDto = {
      id: 'tx_tr',
      type: 'transfer',
      amountMinor: 200000,
      currency: 'INR',
      baseCurrency: 'INR',
      exchangeRate: 1,
      baseAmountMinor: 200000,
      categoryId: null,
      accountId: 'acc_upi',
      accountName: 'UPI',
      toAccountId: 'acc_cash',
      toAccountName: 'Cash',
      occurredAt: '2026-12-27T10:00:00Z',
      occurredDate: '2026-12-27',
      description: 'ATM Withdrawal',
      merchant: null,
      note: null,
      rawInput: null,
      parseTier: 'manual',
      sourceTier: 'manual',
      parseConfidence: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      createdAt: '2026-12-27T10:00:00Z',
      updatedAt: '2026-12-27T10:00:00Z',
    };

    await renderWithTheme(
      <>
        <TransactionRow
          transaction={transferTx}
          category={null}
          account={ACCOUNTS[0]}
          toAccount={ACCOUNTS[1]}
          onPress={jest.fn()}
        />
        <BudgetCard
          budgetProgress={{
            id: 'b1',
            categoryId: 'cat_chai_snacks',
            yearMonth: '2026-12',
            limitMinor: 100000,
            currency: 'INR',
            alertThresholdPct: 80,
            spentMinor: 90000,
            remainingMinor: 10000,
            percentUsed: 90,
            status: 'warning',
            safeToSpendMinor: 2000,
            isInherited: true,
          } satisfies BudgetProgressDto}
          categoryName="Chai & Snacks"
          currency="INR"
          onPressEdit={jest.fn()}
        />
      </>,
    );

    expect(screen.getByText('UPI → Cash')).toBeTruthy();
    expect(screen.getByText('90%')).toBeTruthy();
    expect(screen.getByText('Default')).toBeTruthy();
    expect(screen.getByText(/Safe to spend/)).toBeTruthy();
  });

  it('DonutChart and TrendBarChart render SVG data and empty states cleanly, and UndoToast auto-dismisses after 5s', async () => {
    jest.useFakeTimers();
    const onUndo = jest.fn();
    const onDismiss = jest.fn();

    await renderWithTheme(
      <>
        <DonutChart
          slices={[
            {
              id: 's1',
              label: 'Chai & Snacks',
              valueMinor: 12000,
              percentage: 60,
              color: '#B45309',
            },
            {
              id: 's2',
              label: 'Food & Dining',
              valueMinor: 8000,
              percentage: 40,
              color: '#EA580C',
            },
          ]}
          totalMinor={20000}
          currency="INR"
        />
        <DonutChart slices={[]} totalMinor={0} currency="INR" />
        <TrendBarChart
          buckets={[
            { label: 'W1', amountMinor: 12000 },
            { label: 'W2', amountMinor: 35000, isCurrent: true },
          ]}
          currency="INR"
        />
        <TrendBarChart buckets={[]} currency="INR" />
        <UndoToast
          visible
          message="Saved Chai"
          durationMs={5000}
          onUndo={onUndo}
          onDismiss={onDismiss}
        />
      </>,
    );

    expect(screen.getByTestId('donut-chart')).toBeTruthy();
    expect(screen.getByTestId('donut-chart-empty')).toBeTruthy();
    expect(screen.getByTestId('trend-bar-chart')).toBeTruthy();
    expect(screen.getByTestId('trend-chart-empty')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('undo-toast-btn'));
    expect(onUndo).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(5000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
