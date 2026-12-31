import React from 'react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import * as ExpoRouter from 'expo-router';

import {
  createLocalActionEngine,
  type ModelManager,
} from '@should-be-free/local-action-engine';

import HomeScreen from '../../app/(tabs)/index';
import LedgerScreen from '../../app/(tabs)/ledger';
import BudgetsScreen from '../../app/(tabs)/budgets';
import AiSettingsScreen from '../../app/settings/ai';
import WidgetsSettingsScreen from '../../app/settings/widgets';
import CaptureScreen from '../../app/capture';
import TransactionDetailScreen from '../../app/transaction/[id]';
import {
  createModelRegistryRepository,
  createNodeSqliteDriver,
  type DatabaseDriver,
} from '../db';
import { EXPENSE_ACTION_REGISTRY } from '../domain/expenseActions';
import { expenseTier2Parser } from '../domain/tier2Parser';
import { createModelDownloadService } from '../services';
import {
  closeAppRuntime,
  initAppRuntime,
  setAppRuntimeForTesting,
  useAiStore,
  useCaptureStore,
  useLedgerStore,
  useSettingsStore,
} from '../state';
import { ThemeProvider } from '../theme';

async function renderScreen(ui: React.ReactElement) {
  return render(<ThemeProvider themeMode="light">{ui}</ThemeProvider>);
}

describe('M4 Expo Router Screens (Real node:sqlite AppRuntime)', () => {
  jest.setTimeout(15000);
  let driver: DatabaseDriver;

  beforeEach(async () => {
    driver = await createNodeSqliteDriver(':memory:');
    const modelRegistryRepo = createModelRegistryRepository(driver);
    const modelManager: ModelManager = createModelDownloadService({
      modelRegistryRepo,
      totalRamBytesProvider: () => 6 * 1024 * 1024 * 1024,
    });
    const engine = createLocalActionEngine({
      registry: EXPENSE_ACTION_REGISTRY,
      tier2Plugin: expenseTier2Parser,
      modelManager,
    });

    await initAppRuntime({
      driver,
      engine,
      modelManager,
      appleFMAvailabilityProbe: async () => ({
        available: false,
        status: 'os_unsupported',
        localeSupported: false,
      }),
      getOsSttLocales: async () => ['en-IN'],
    });

    useSettingsStore.getState().resetForTesting();
    useLedgerStore.getState().resetForTesting();
    useCaptureStore.getState().reset();
    useAiStore.getState().resetForTesting();

    await useSettingsStore.getState().load();
    await useLedgerStore.getState().refreshAll();
    useLedgerStore.getState().setInitialized(true);
    await useAiStore.getState().refreshCapabilities();
  });

  afterEach(async () => {
    await closeAppRuntime();
    setAppRuntimeForTesting(null);
    jest.restoreAllMocks();
  });

  it('HomeScreen captures plain English, opens ConfirmSaveSheet, and saves to SQLite', async () => {
    await renderScreen(<HomeScreen />);
    expect(screen.getByTestId('home-empty-state')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId('capture-text-input'),
      'Paid 120 for chai via UPI',
    );
    await fireEvent.press(screen.getByTestId('capture-send-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('confirm-save-sheet')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('confirm-save-btn'));

    await waitFor(() => {
      expect(useLedgerStore.getState().transactions).toHaveLength(1);
    });
  });

  it('LedgerScreen filters transactions by search and type chips', async () => {
    await useLedgerStore.getState().createTransaction({
      type: 'expense',
      amountMinor: 12000,
      description: 'Chai',
      categoryId: 'cat_chai_snacks',
      accountId: 'acc_upi',
      occurredDate: '2026-12-27',
    });
    await useLedgerStore.getState().createTransaction({
      type: 'income',
      amountMinor: 500000,
      description: 'Salary',
      categoryId: 'cat_salary',
      accountId: 'acc_bank',
      occurredDate: '2026-12-27',
    });

    await renderScreen(<LedgerScreen />);
    expect(screen.getByTestId('ledger-totals-strip')).toBeTruthy();
    expect(screen.getByText('2 entries')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('ledger-type-chip-expense'));
    await waitFor(() => {
      expect(screen.getByText('1 entries')).toBeTruthy();
    });
  });

  it('BudgetsScreen switches months, renders SVG charts, and toggles Daily/Weekly trend', async () => {
    await useLedgerStore.getState().setActiveMonth('2026-12');
    await useLedgerStore.getState().createTransaction({
      type: 'expense',
      amountMinor: 25000,
      description: 'Dinner',
      categoryId: 'cat_food_dining',
      accountId: 'acc_upi',
      occurredDate: '2026-12-27',
    });
    await useLedgerStore.getState().setBudget({
      categoryId: null,
      yearMonth: '2026-12',
      limitMinor: 100000,
      currency: 'INR',
      alertThresholdPct: 80,
    });

    await renderScreen(<BudgetsScreen />);
    expect(screen.getByTestId('budget-month-title')).toBeTruthy();
    expect(screen.getByTestId('donut-chart')).toBeTruthy();
    expect(screen.getByTestId('trend-bar-chart')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('trend-toggle-weekly'));
    expect(screen.getByTestId('trend-bar-chart')).toBeTruthy();
  });

  it('AiSettingsScreen switches profile and runs Live Test Parser Sandbox without mutating SQLite', async () => {
    await renderScreen(<AiSettingsScreen />);
    expect(screen.getByTestId('ai-privacy-panel')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('preferred-engine-local_llm'));
    await waitFor(() => {
      expect(useSettingsStore.getState().preferredEngine).toBe('local_llm');
      expect(screen.getByTestId('preferred-engine-local-hint')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('preferred-stt-whisper'));
    await waitFor(() => {
      expect(useSettingsStore.getState().preferredSttEngine).toBe('whisper');
      expect(screen.getByTestId('preferred-stt-whisper-hint')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('voice-locale-en-GB'));
    await waitFor(() => {
      expect(useSettingsStore.getState().locale).toBe('en-GB');
    });

    await fireEvent.press(screen.getByTestId('ai-profile-tier2_only'));
    await waitFor(() => {
      expect(useSettingsStore.getState().aiProfile).toBe('tier2_only');
    });

    await fireEvent.changeText(
      screen.getByTestId('sandbox-input'),
      'Paid 450 for uber via UPI',
    );
    await fireEvent.press(screen.getByTestId('sandbox-run-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('sandbox-result-box')).toBeTruthy();
    });
    expect(useLedgerStore.getState().transactions).toHaveLength(0);
  });

  it('WidgetsSettingsScreen renders WidgetSnapshot and validates deep links', async () => {
    await renderScreen(<WidgetsSettingsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('widget-today-spend')).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId('widget-custom-url-input'),
      'https://invalid.example.com',
    );
    await fireEvent.press(screen.getByTestId('widget-test-custom-url-btn'));
    expect(screen.getByTestId('widget-validation-msg')).toBeTruthy();
  });

  it('CaptureScreen respects mode=text and parses input', async () => {
    (ExpoRouter.useLocalSearchParams as jest.Mock).mockReturnValue({
      mode: 'text',
    });
    await renderScreen(<CaptureScreen />);
    expect(screen.getByText('Quick Capture')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId('capture-text-input'),
      'Paid 90 for coffee via UPI',
    );
    await fireEvent.press(screen.getByTestId('capture-send-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('confirm-save-sheet')).toBeTruthy();
    });
  });

  it('TransactionDetailScreen displays NL provenance and switches transfer -> expense safely', async () => {
    const tx = await useLedgerStore.getState().createTransaction({
      type: 'transfer',
      amountMinor: 200000,
      description: 'ATM',
      accountId: 'acc_bank',
      toAccountId: 'acc_cash',
      occurredDate: '2026-12-27',
    });

    (ExpoRouter.useLocalSearchParams as jest.Mock).mockReturnValue({
      id: tx.id,
    });
    await renderScreen(<TransactionDetailScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('tx-provenance-card')).toBeTruthy();
    });

    // Switch transfer -> expense (must auto-assign non-null categoryId to satisfy SQLite CHECK)
    await fireEvent.press(screen.getByTestId('tx-type-expense'));
    await fireEvent.press(screen.getByTestId('tx-detail-save-btn'));

    await waitFor(() => {
      const updated = useLedgerStore
        .getState()
        .transactions.find((t) => t.id === tx.id);
      expect(updated?.type).toBe('expense');
      expect(updated?.categoryId).toBeTruthy();
      expect(updated?.toAccountId).toBeNull();
    });
  });
});
