import {
  createLocalActionEngine,
  type LLMProvider,
  type ModelManager,
  type SpeechAdapter,
} from '@should-be-free/local-action-engine';

import {
  createModelRegistryRepository,
  createNodeSqliteDriver,
  createSettingsRepository,
  type DatabaseDriver,
} from '../db';
import { EXPENSE_ACTION_REGISTRY } from '../domain/expenseActions';
import { expenseTier2Parser } from '../domain/tier2Parser';
import {
  createAppController,
  createModelDownloadService,
  type ModelStorageAdapter,
} from '../services';
import {
  closeAppRuntime,
  initAppRuntime,
  setAppRuntimeForTesting,
  useAiStore,
  useCaptureStore,
  useLedgerStore,
  useSettingsStore,
} from '../state';

function createMemoryStorageAdapter(): {
  adapter: ModelStorageAdapter;
  files: Map<string, Uint8Array>;
} {
  const files = new Map<string, Uint8Array>();
  const adapter: ModelStorageAdapter = {
    async getFreeDiskBytes() {
      return 10 * 1024 * 1024 * 1024;
    },
    async getModelsDirectory() {
      return '/tmp/mock-models';
    },
    async getFileSize(path) {
      return files.get(path)?.length ?? null;
    },
    async readHeadBytes(path, length) {
      const data = files.get(path) ?? new Uint8Array(0);
      return data.slice(0, length);
    },
    async readAllBytes(path) {
      return files.get(path) ?? new Uint8Array(0);
    },
    async moveFile(fromPath, toPath) {
      const data = files.get(fromPath) ?? new Uint8Array(0);
      files.set(toPath, data);
      files.delete(fromPath);
    },
    async deleteFile(path) {
      files.delete(path);
    },
    async downloadToFile({ destPath, url, onProgress }) {
      const isWhisper = url.includes('ggml');
      // Use small catalog size? No, modelDownloadService checks >= 0.95*sizeBytes, so match entry size via sparse buffer
      const magic = isWhisper
        ? [0x67, 0x67, 0x6d, 0x6c] // ggml
        : [0x47, 0x47, 0x55, 0x46]; // GGUF
      // Allocate matching size for functiongemma-270m-q4km (253_000_000) or whisper-tiny-en-q5_1 (32_200_000)
      const size = url.includes('functiongemma') ? 253_000_000 : 32_200_000;
      const buf = new Uint8Array(size);
      buf[0] = magic[0];
      buf[1] = magic[1];
      buf[2] = magic[2];
      buf[3] = magic[3];
      onProgress?.(Math.floor(size / 2), size);
      onProgress?.(size, size);
      files.set(destPath, buf);
    },
  };
  return { adapter, files };
}

describe('M4 Zustand Stores & AppRuntime Integration (Real node:sqlite)', () => {
  let driver: DatabaseDriver;
  let nowMs: number;
  let tier1Calls: number;
  let speechCallbacks: { onPartial?: (t: string) => void; onVolume?: (v: number) => void } = {};
  let fakeTranscript = 'Paid 120 for chai via UPI';

  beforeEach(async () => {
    nowMs = new Date('2026-12-27T10:00:00.000Z').getTime();
    tier1Calls = 0;
    fakeTranscript = 'Paid 120 for chai via UPI';
    driver = await createNodeSqliteDriver(':memory:');

    const settingsRepo = createSettingsRepository(driver, () => new Date(nowMs));
    const fakeTier1: LLMProvider = {
      tier: 'tier1_llama_rn',
      async isAvailable() {
        const s = await settingsRepo.getAll();
        if (s.aiProfile === 'tier2_only') {
          return { available: false, reason: 'tier2_only_profile' };
        }
        return { available: true };
      },
      async generate() {
        tier1Calls++;
        return {
          ok: true,
          latencyMs: 5,
          rawText: JSON.stringify({
            actions: [
              {
                action: 'log_transactions',
                arguments: {
                  items: [
                    {
                      type: 'expense',
                      amount: 120,
                      description: 'chai',
                      category: 'Chai & Snacks',
                      account: 'UPI',
                    },
                  ],
                },
              },
            ],
          }),
        };
      },
    };

    const fakeSpeech: SpeechAdapter = {
      kind: 'expo_speech_recognition',
      async isAvailable() {
        return true;
      },
      async start(opts) {
        speechCallbacks = {
          onPartial: opts.onPartialResult,
          onVolume: opts.onVolumeChange,
        };
      },
      async stop() {
        return {
          transcript: fakeTranscript,
          provider: 'expo_speech_recognition',
          durationMs: 900,
        };
      },
      async abort() {
        speechCallbacks = {};
      },
    };

    const { adapter } = createMemoryStorageAdapter();
    const modelRegistryRepo = createModelRegistryRepository(
      driver,
      () => new Date(nowMs),
    );
    const modelManager: ModelManager = createModelDownloadService({
      modelRegistryRepo,
      storageAdapter: adapter,
      totalRamBytesProvider: () => 6 * 1024 * 1024 * 1024,
      nowProvider: () => new Date(nowMs),
    });

    const engine = createLocalActionEngine({
      registry: EXPENSE_ACTION_REGISTRY,
      tier1Provider: fakeTier1,
      tier2Plugin: expenseTier2Parser,
      speechAdapters: [fakeSpeech],
      modelManager,
    });

    await initAppRuntime({
      driver,
      engine,
      modelManager,
      nowProvider: () => new Date(nowMs),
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
  });

  afterEach(async () => {
    await closeAppRuntime();
    setAppRuntimeForTesting(null);
  });

  it('useSettingsStore loads defaults and persists all 10 settings keys in SQLite', async () => {
    const s = useSettingsStore.getState();
    expect(s.defaultCurrency).toBe('INR');
    expect(s.aiProfile).toBe('light');
    expect(s.hapticsEnabled).toBe(true);

    await s.setDefaultCurrency('USD');
    await s.setTheme('dark');
    await s.setHapticsEnabled(false);
    await s.setAiProfile('smart');
    await s.setActiveLlmModelId('qwen3.5-2b-q4km');
    await s.setWhisperEnabled(true);
    await s.setPreferredEngine('local_llm');
    await s.setPreferredSttEngine('whisper');
    await s.setActiveWhisperModelId('whisper-tiny-en');
    await s.setWifiOnlyDownloads(false);
    await s.setGpuDisabled(true);
    await s.setLocale('en-US');

    useSettingsStore.getState().resetForTesting();
    const reloaded = await useSettingsStore.getState().load();
    expect(reloaded).toEqual({
      defaultCurrency: 'USD',
      locale: 'en-US',
      theme: 'dark',
      hapticsEnabled: false,
      aiProfile: 'smart',
      preferredEngine: 'local_llm',
      activeLlmModelId: 'qwen3.5-2b-q4km',
      whisperEnabled: true,
      preferredSttEngine: 'whisper',
      activeWhisperModelId: 'whisper-tiny-en',
      wifiOnlyDownloads: false,
      gpuDisabled: true,
    });
  });

  it('useCaptureStore + useLedgerStore complete multi-item capture -> edit chip -> commit -> 5s undo -> NL edit/delete', async () => {
    await useSettingsStore.getState().setAiProfile('tier2_only');
    await useCaptureStore
      .getState()
      .submitText('Paid 120 for chai and 350 for lunch via UPI', '2026-12-27');

    const cap = useCaptureStore.getState();
    expect(cap.mode).toBe('reviewing');
    expect(cap.editableDrafts).toHaveLength(2);

    // Edit first draft amount & account via updateDraft
    cap.updateDraft(cap.editableDrafts[0].id, {
      amountMinor: 15000,
      accountId: 'acc_cash',
      accountName: 'Cash',
    });

    await useLedgerStore
      .getState()
      .commitDrafts(useCaptureStore.getState().editableDrafts);
    useCaptureStore.getState().reset();

    expect(useLedgerStore.getState().transactions).toHaveLength(2);
    expect(useLedgerStore.getState().undoState).not.toBeNull();

    // Undo within 5s restores empty ledger
    nowMs += 3000;
    await useLedgerStore.getState().undoLastCommit();
    expect(useLedgerStore.getState().transactions).toHaveLength(0);

    // Commit single item, then NL edit and NL delete
    await useCaptureStore.getState().submitText('Paid 120 for chai via UPI', '2026-12-27');
    await useLedgerStore
      .getState()
      .commitDrafts(useCaptureStore.getState().editableDrafts);

    await useCaptureStore.getState().submitText('Change chai to 180', '2026-12-27');
    expect(useCaptureStore.getState().intent).toBe('edit');
    await useLedgerStore
      .getState()
      .applyEdit(useCaptureStore.getState().activeEditProposal!);
    expect(useLedgerStore.getState().transactions[0].amountMinor).toBe(18000);

    await useCaptureStore.getState().submitText('Delete the last entry', '2026-12-27');
    expect(useCaptureStore.getState().intent).toBe('delete');
    await useLedgerStore
      .getState()
      .applyDelete(useCaptureStore.getState().activeDeleteProposal!);
    expect(useLedgerStore.getState().transactions).toHaveLength(0);
  });

  it('useCaptureStore voice capture updates partialTranscript & audioLevel and skips Tier 1 when aiProfile is tier2_only', async () => {
    await useSettingsStore.getState().setAiProfile('tier2_only');
    await useCaptureStore.getState().startVoice('2026-12-27');
    expect(useCaptureStore.getState().mode).toBe('listening');

    speechCallbacks.onPartial?.('Paid 120');
    speechCallbacks.onVolume?.(7);
    expect(useCaptureStore.getState().partialTranscript).toBe('Paid 120');
    expect(useCaptureStore.getState().audioLevel).toBe(7);

    const result = await useCaptureStore.getState().stopVoice('2026-12-27');
    expect(result?.tierUsed).toBe('tier2_deterministic');
    expect(tier1Calls).toBe(0);
    expect(useCaptureStore.getState().mode).toBe('reviewing');

    // Unparseable input enters error state cleanly
    await useCaptureStore.getState().submitText('hello world');
    expect(useCaptureStore.getState().mode).toBe('error');
    expect(useCaptureStore.getState().intent).toBe('unparsed');
  });

  it('useLedgerStore supports budgets, accounts, category reorder, recurring rules, and filters', async () => {
    const ledger = useLedgerStore.getState();
    await ledger.setActiveMonth('2026-12');
    await ledger.setBudget({
      categoryId: null,
      yearMonth: 'DEFAULT',
      limitMinor: 500000,
      currency: 'INR',
      alertThresholdPct: 80,
    });
    expect(useLedgerStore.getState().budgets).toHaveLength(1);
    expect(useLedgerStore.getState().budgets[0].isInherited).toBe(true);

    const acc = await ledger.createAccount({ name: 'Wallet X', type: 'cash' });
    expect(useLedgerStore.getState().accounts.some((a) => a.id === acc.id)).toBe(
      true,
    );
    await ledger.archiveAccount(acc.id);
    expect(
      useLedgerStore.getState().archivedAccounts.some((a) => a.id === acc.id),
    ).toBe(true);

    const catIds = useLedgerStore.getState().allCategories.map((c) => c.id);
    await ledger.reorderCategories([...catIds].reverse());
    expect(useLedgerStore.getState().allCategories[0].id).toBe(
      catIds[catIds.length - 1],
    );

    const rule = await ledger.createRecurring({
      title: 'Gym',
      type: 'expense',
      amountMinor: 150000,
      categoryId: 'cat_health',
      accountId: 'acc_upi',
      frequency: 'monthly',
      startDate: '2026-12-01',
    });
    await ledger.postRecurringNow(rule.id, '2026-12-27');
    expect(useLedgerStore.getState().transactions).toHaveLength(1);

    await ledger.setFilters({ search: 'Gym' });
    expect(useLedgerStore.getState().filteredSummary.count).toBe(1);
    await ledger.clearFilters();

    await ledger.skipNextRecurring(rule.id);
    await ledger.pauseRecurring(rule.id, true);
    expect(
      useLedgerStore
        .getState()
        .recurringRules.find((r) => r.id === rule.id)?.isPaused,
    ).toBe(true);
  });

  it('useAiStore downloads/deletes models and runs Live Test Parser Sandbox without mutating SQLite', async () => {
    const ai = useAiStore.getState();
    await ai.refreshCapabilities();
    expect(useAiStore.getState().deviceProfile?.recommendedProfile).toBe('smart');

    const localPath = await ai.downloadModel('whisper-tiny-en-q5_1');
    expect(localPath).toContain('ggml-tiny.en-q5_1.bin');
    expect(
      useAiStore
        .getState()
        .installedModels.some((m) => m.id === 'whisper-tiny-en-q5_1'),
    ).toBe(true);

    const txBefore = useLedgerStore.getState().transactions.length;
    const sandbox = await ai.runSandboxTest(
      'Paid 450 for uber via UPI',
      '2026-12-27',
    );
    expect(sandbox?.drafts).toHaveLength(1);
    expect(useAiStore.getState().lastSandboxTrace.length).toBeGreaterThan(0);

    // Must NOT insert into SQLite transactions
    await useLedgerStore.getState().refreshLedger();
    expect(useLedgerStore.getState().transactions).toHaveLength(txBefore);

    await ai.deleteModel('whisper-tiny-en-q5_1');
    expect(
      useAiStore
        .getState()
        .installedModels.some((m) => m.id === 'whisper-tiny-en-q5_1'),
    ).toBe(false);

    // Direct controller sanity check
    expect(createAppController).toBeDefined();
  });
});
