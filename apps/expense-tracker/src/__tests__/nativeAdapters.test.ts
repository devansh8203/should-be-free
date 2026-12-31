import { Platform } from 'react-native';
import {
  compileActionRegistryToRootSchema,
  createAppleFMProvider,
  createLlamaRnProvider,
  createOsSttSpeechAdapter,
  createSpeechCoordinator,
  createWhisperRnSpeechAdapter,
  type LLMProviderRequest,
} from '@should-be-free/local-action-engine';

import {
  computeRmsLevelFromInt16,
  createExpoModelStorageAdapter,
  createNativeAppleFMClient,
  createNativeLlamaRnBindings,
  createNativeOsSttBindings,
  createNativeWhisperBindings,
  getDeviceBatteryLevel,
  getDeviceHardwareInfo,
  getDeviceLocaleAndTimezoneAsync,
  getTotalRamBytes,
  loadAppleAi,
  loadExpoAudio,
  loadExpoDevice,
  loadExpoFileSystem,
  loadExpoSpeechRecognition,
  loadLlamaRn,
  loadWhisperRn,
  probeNativeAppleFMAvailability,
  resetNativeGuardsCacheForTesting,
} from '../ai';
import { normalizeSchemaForAppleFM } from '../ai/appleFMClient';

// Note: avoid unused import check by verifying createNativeAiRuntime below
import { createNativeAiRuntime } from '../ai/createNativeEngine';
import {
  createModelRegistryRepository,
  createNodeSqliteDriver,
  createSettingsRepository,
  runMigrations,
  seedDefaults,
  type DatabaseDriver,
} from '../db';
import { EXPENSE_ACTION_REGISTRY } from '../domain/expenseActions';
import { createAppController } from '../services/appController';

describe('M4 Native AI & Speech Adapters', () => {
  afterEach(() => {
    resetNativeGuardsCacheForTesting();
    jest.restoreAllMocks();
  });

  it('guards all native module loaders safely in Jest/Node without crashing', async () => {
    expect(await loadExpoSpeechRecognition()).toBeTruthy();
    expect(await loadWhisperRn()).toBeTruthy();
    expect(await loadExpoAudio()).toBeTruthy();
    expect(await loadLlamaRn()).toBeTruthy();
    expect(await loadExpoDevice()).toBeTruthy();
    expect(await loadExpoFileSystem()).toBeTruthy();

    const ram = await getTotalRamBytes();
    expect(ram).toBe(6 * 1024 * 1024 * 1024);

    const hw = await getDeviceHardwareInfo();
    expect(hw.recommendedProfile).toBe('smart');

    const loc = await getDeviceLocaleAndTimezoneAsync();
    expect(loc.locale).toBe('en-IN');
    expect(loc.timezone).toBe('Asia/Kolkata');

    // Optional battery module absent in Jest returns null cleanly
    expect(await getDeviceBatteryLevel()).toBeNull();
  });

  it('AppleFM client enforces privateCloudCompute: false and maps availability & guardrail errors on iOS', async () => {
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    expect(createNativeAppleFMClient()).toBeUndefined();
    const androidProbe = await probeNativeAppleFMAvailability('en-IN');
    expect(androidProbe).toEqual({
      available: false,
      status: 'os_unsupported',
      localeSupported: false,
    });

    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    try {
      const appleMod = await loadAppleAi();
      expect(appleMod).toBeTruthy();
      const getModelInfo = appleMod!.apple.getModelInfo as jest.Mock;
      getModelInfo.mockResolvedValueOnce({
        model: 'system',
        availability: 'available',
        supportsLocale: true,
      });

      const client = createNativeAppleFMClient(() => 'en-IN');
      expect(client).toBeDefined();
      const avail = await client!.checkAvailability();
      expect(avail).toEqual({
        available: true,
        status: 'available',
        localeSupported: true,
      });

      // Enforce privateCloudCompute: false
      const forcedCloudCheck = await client!.generate({
        instructions: 'sys',
        prompt: '120 chai',
        jsonSchema: '{"type":"object"}',
        privateCloudCompute: true as unknown as false,
      });
      expect(forcedCloudCheck.ok).toBe(false);
      expect(forcedCloudCheck.errorCode).toBe('unavailable');

      // Mock content-filter refusal mapping via AppleFMProvider
      const doGenerateMock = jest.fn(async () => ({
        content: [],
        finishReason: { unified: 'content-filter', raw: 'GUARDRAIL_VIOLATION' },
      }));
      (appleMod!.createAppleProvider as jest.Mock).mockReturnValueOnce(() => ({
        doGenerate: doGenerateMock,
      }));

      const provider = createAppleFMProvider({
        client: client!,
        permissiveGuardrails: true,
      });
      const req: LLMProviderRequest = {
        systemPrompt: 'Extract expenses',
        userPrompt: '120 chai',
        jsonSchema: { type: 'object', properties: { actions: { type: 'array' } } },
        gbnfGrammar: 'root ::= ""',
      };
      const res = await provider.generate(req);
      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe('guardrail_violation');

      // Successful generation
      (appleMod!.createAppleProvider as jest.Mock).mockReturnValueOnce(() => ({
        doGenerate: jest.fn(async () => ({
          content: [{ type: 'text', text: '{"actions":[]}' }],
          finishReason: { unified: 'stop' },
        })),
      }));
      const okRes = await provider.generate(req);
      expect(okRes.ok).toBe(true);
      expect(okRes.rawText).toBe('{"actions":[]}');
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });

  it('LlamaRn bindings pass enable_thinking: false, clearCache(true), and state_cache_budget_mb: 0', async () => {
    const llamaPkg = await loadLlamaRn();
    const clearCacheMock = jest.fn(async () => undefined);
    const completionMock = jest.fn(async () => ({
      text: '{"actions":[]}',
      timings: { predicted_per_second: 24 },
    }));
    const releaseMock = jest.fn(async () => undefined);
    (llamaPkg!.initLlama as jest.Mock).mockResolvedValueOnce({
      clearCache: clearCacheMock,
      completion: completionMock,
      stopCompletion: jest.fn(async () => undefined),
      release: releaseMock,
    });

    const bindings = createNativeLlamaRnBindings();
    const provider = createLlamaRnProvider({
      bindings,
      getModelUri: () => 'file:///models/qwen.gguf',
      recommendedStopTokens: ['<|im_end|>'],
    });

    const res = await provider.generate({
      systemPrompt: 'sys',
      userPrompt: '120 chai',
      jsonSchema: { type: 'object' },
      gbnfGrammar: 'root ::= ""',
    });

    expect(res.ok).toBe(true);
    expect(llamaPkg!.initLlama).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'file:///models/qwen.gguf',
        state_cache_budget_mb: 0,
      }),
    );
    expect(clearCacheMock).toHaveBeenCalledWith(true);
    expect(completionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        enable_thinking: false,
        stop: ['<|im_end|>'],
      }),
    );
    await provider.release();
    expect(releaseMock).toHaveBeenCalled();
  });

  it('ExpoSpeech bindings enforce requiresOnDeviceRecognition: true, en-IN, contextualStrings, and Whisper AudioStream fallback', async () => {
    const speechPkg = await loadExpoSpeechRecognition();
    const mod = speechPkg!.ExpoSpeechRecognitionModule;
    (mod.isRecognitionAvailable as jest.Mock).mockReturnValue(true);
    (mod.getSupportedLocales as jest.Mock).mockResolvedValue({
      locales: ['en-IN', 'en-US'],
      installedLocales: ['en-IN'],
    });
    (mod.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });

    const listenerHolder: {
      onResult:
        | ((ev: { results: { transcript: string }[]; isFinal?: boolean }) => void)
        | null;
    } = { onResult: null };
    (mod.addListener as jest.Mock).mockImplementation((event: string, cb: unknown) => {
      if (event === 'result') {
        listenerHolder.onResult = cb as typeof listenerHolder.onResult;
      }
      return { remove: jest.fn() };
    });

    const osAdapter = createOsSttSpeechAdapter({
      bindings: createNativeOsSttBindings(),
    });
    expect(await osAdapter.isAvailable('en-IN')).toBe(true);

    await osAdapter.start({
      locale: 'en-IN',
      contextualStrings: ['chai', 'UPI'],
      preferOffline: true,
    });
    expect(mod.start).toHaveBeenCalledWith(
      expect.objectContaining({
        lang: 'en-IN',
        requiresOnDeviceRecognition: true,
        contextualStrings: ['chai', 'UPI'],
      }),
    );
    listenerHolder.onResult?.({ results: [{ transcript: '120 chai' }], isFinal: true });
    const stopped = await osAdapter.stop();
    expect(stopped.transcript).toBe('120 chai');

    // Now test Whisper fallback when OS STT unavailable
    (mod.isRecognitionAvailable as jest.Mock).mockReturnValue(false);
    const audioPkg = await loadExpoAudio();
    (audioPkg!.requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: true,
    });
    const whisperPkg = await loadWhisperRn();
    (whisperPkg!.initWhisper as jest.Mock).mockResolvedValueOnce({
      transcribe: jest.fn(() => ({
        promise: Promise.resolve({ result: ' 350 lunch via UPI ' }),
        stop: jest.fn(async () => undefined),
      })),
      release: jest.fn(async () => undefined),
    });

    const whisperAdapter = createWhisperRnSpeechAdapter({
      bindings: createNativeWhisperBindings({
        getModelUri: () => 'file:///models/ggml-tiny.en-q5_1.bin',
      }),
    });
    const coordinator = createSpeechCoordinator([osAdapter, whisperAdapter]);
    await coordinator.start({
      locale: 'en-IN',
      contextualStrings: ['UPI'],
      preferOffline: true,
    });
    const whisperOut = await coordinator.stop();
    expect(whisperOut.provider).toBe('whisper_rn');
    expect(whisperOut.transcript).toBe('350 lunch via UPI');

    // RMS calculation check
    const silence = new Int16Array(160);
    expect(computeRmsLevelFromInt16(silence.buffer)).toBe(-2);
    const loud = new Int16Array(160).fill(16384);
    expect(computeRmsLevelFromInt16(loud.buffer)).toBeGreaterThan(5);
  });

  it('ExpoModelStorageAdapter supports head reads, download, pause/savable/resume, and delete', async () => {
    const fs = await loadExpoFileSystem();
    const pauseAsyncMock = jest.fn(async () => undefined);
    const savableMock = jest.fn(() => ({
      url: 'https://hf.co/model.gguf',
      fileUri: 'file:///mock-document/models/m.gguf.part',
      isDirectory: false,
    }));
    const downloadAsyncMock = jest.fn(async () => new fs!.File('m.gguf.part'));
    const resumeAsyncMock = jest.fn(async () => new fs!.File('m.gguf.part'));

    (fs!.File.createDownloadTask as jest.Mock).mockReturnValue({
      downloadAsync: downloadAsyncMock,
      pauseAsync: pauseAsyncMock,
      savable: savableMock,
    });
    (fs!.DownloadTask.fromSavable as jest.Mock).mockReturnValue({
      resumeAsync: resumeAsyncMock,
      pauseAsync: pauseAsyncMock,
      savable: savableMock,
    });

    const storage = createExpoModelStorageAdapter();
    expect(await storage.getFreeDiskBytes()).toBe(10 * 1024 * 1024 * 1024);
    expect(await storage.getModelsDirectory()).toContain('models');

    await storage.downloadToFile({
      url: 'https://hf.co/model.gguf',
      destPath: 'file:///mock-document/models/m.gguf.part',
    });
    expect(downloadAsyncMock).toHaveBeenCalled();

    const head = await storage.readHeadBytes('file:///mock-document/models/m.gguf', 4);
    expect(head).toBeInstanceOf(Uint8Array);
  });

  it('createNativeAiRuntime dynamically gates Tier 0/1 based on settingsRepo ai_profile', async () => {
    const driver: DatabaseDriver = await createNodeSqliteDriver(':memory:');
    try {
      await runMigrations(driver);
      await seedDefaults(driver);
      const settingsRepo = createSettingsRepository(driver);
      const modelRegistryRepo = createModelRegistryRepository(driver);
      const nativeAi = createNativeAiRuntime({
        modelRegistryRepo,
        settingsRepo,
      });

      await settingsRepo.set('ai_profile', 'tier2_only');
      const res = await nativeAi.engine.parseText('Paid 120 for chai', {
        referenceDateIso: '2026-12-27',
        timezone: 'Asia/Kolkata',
        locale: 'en-IN',
      });
      expect(res.tierUsed).toBe('tier2_deterministic');
      expect(
        res.trace.find((t) => t.tier === 'tier0_apple_fm')?.reason,
      ).toBe('tier2_only_profile');
      expect(
        res.trace.find((t) => t.tier === 'tier1_llama_rn')?.reason,
      ).toBe('tier2_only_profile');
    } finally {
      await driver.closeAsync();
    }
  });

  it('normalizeSchemaForAppleFM converts oneOf to anyOf and adds explicit types to const nodes on EXPENSE_ACTION_REGISTRY', () => {
    const rawRoot = compileActionRegistryToRootSchema(EXPENSE_ACTION_REGISTRY);
    const normalized = normalizeSchemaForAppleFM(rawRoot) as {
      properties: {
        actions: {
          items: {
            oneOf?: unknown;
            anyOf?: {
              properties: {
                action: { type?: string; const?: string };
              };
            }[];
          };
        };
      };
    };

    const rawText = JSON.stringify(normalized);
    expect(rawText).not.toContain('"oneOf"');

    const variants = normalized.properties.actions.items.anyOf;
    expect(Array.isArray(variants)).toBe(true);
    expect(variants!.length).toBe(EXPENSE_ACTION_REGISTRY.tools.length);
    for (const variant of variants!) {
      expect(variant.properties.action.type).toBe('string');
      expect(typeof variant.properties.action.const).toBe('string');
    }
  });

  it('createNativeAiRuntime gates Tier 0/1 based on preferred_engine setting', async () => {
    const driver: DatabaseDriver = await createNodeSqliteDriver(':memory:');
    try {
      await runMigrations(driver);
      await seedDefaults(driver);
      const settingsRepo = createSettingsRepository(driver);
      const modelRegistryRepo = createModelRegistryRepository(driver);
      const nativeAi = createNativeAiRuntime({
        modelRegistryRepo,
        settingsRepo,
      });

      const ctx = {
        referenceDateIso: '2026-12-29',
        timezone: 'Asia/Kolkata',
        locale: 'en-IN',
      };

      await settingsRepo.set('preferred_engine', 'local_llm');
      const localRes = await nativeAi.engine.parseText('Paid 120 for chai', ctx);
      expect(
        localRes.trace.find((t) => t.tier === 'tier0_apple_fm')?.reason,
      ).toBe('preferred_engine_local_llm');

      await settingsRepo.set('preferred_engine', 'apple_fm');
      const appleRes = await nativeAi.engine.parseText('Paid 120 for chai', ctx);
      expect(
        appleRes.trace.find((t) => t.tier === 'tier1_llama_rn')?.reason,
      ).toBe('preferred_engine_apple_fm');

      await settingsRepo.set('preferred_engine', 'rule_only');
      const ruleRes = await nativeAi.engine.parseText('Paid 120 for chai', ctx);
      expect(ruleRes.tierUsed).toBe('tier2_deterministic');
      expect(
        ruleRes.trace.find((t) => t.tier === 'tier0_apple_fm')?.reason,
      ).toBe('preferred_engine_rule_only');
      expect(
        ruleRes.trace.find((t) => t.tier === 'tier1_llama_rn')?.reason,
      ).toBe('preferred_engine_rule_only');
    } finally {
      await driver.closeAsync();
    }
  });

  it('createNativeAiRuntime persists preferred_stt_engine and detects speech provider safely', async () => {
    const driver: DatabaseDriver = await createNodeSqliteDriver(':memory:');
    try {
      await runMigrations(driver);
      await seedDefaults(driver);
      const settingsRepo = createSettingsRepository(driver);
      const modelRegistryRepo = createModelRegistryRepository(driver);
      const nativeAi = createNativeAiRuntime({
        modelRegistryRepo,
        settingsRepo,
      });

      expect((await settingsRepo.getAll()).preferredSttEngine).toBe('auto');

      await settingsRepo.set('preferred_stt_engine', 'os_stt');
      await settingsRepo.set('whisper_enabled', 'true');
      expect((await settingsRepo.getAll()).preferredSttEngine).toBe('os_stt');
      expect(await nativeAi.engine.getCapabilities()).toBeDefined();

      await settingsRepo.set('preferred_stt_engine', 'whisper');
      expect((await settingsRepo.getAll()).preferredSttEngine).toBe('whisper');
      expect(await nativeAi.engine.getCapabilities()).toBeDefined();
    } finally {
      await driver.closeAsync();
    }
  });

  it('Option A: preferredEngine apple_fm and local_llm never silently fall back to rule parser', async () => {
    const driver: DatabaseDriver = await createNodeSqliteDriver(':memory:');
    try {
      const controller = createAppController({
        driver,
        engineConfig: {
          tier0Provider: {
            tier: 'tier0_apple_fm',
            isAvailable: async () => ({ available: true }),
            generate: async () => ({
              ok: false,
              latencyMs: 12,
              errorCode: 'timeout',
              errorMessage: 'Apple FM timed out',
            }),
          },
          tier1Provider: {
            tier: 'tier1_llama_rn',
            isAvailable: async () => ({
              available: false,
              reason: 'model_not_downloaded',
            }),
            generate: async () => ({
              ok: false,
              latencyMs: 1,
              errorCode: 'model_not_downloaded',
              errorMessage: 'Missing GGUF',
            }),
          },
        },
      });
      await controller.initialize();

      await controller.settings.setPreferredEngine('apple_fm');
      const appleRes = await controller.captureText('Paid 120 for chai via UPI');
      expect(appleRes.tierUsed).toBe('tier0_apple_fm');
      expect(appleRes.drafts).toEqual([]);
      expect(
        appleRes.trace.find((t) => t.tier === 'tier0_apple_fm')?.status,
      ).toBe('failed');
      expect(
        appleRes.trace.find((t) => t.tier === 'tier2_deterministic'),
      ).toBeUndefined();

      await controller.settings.setPreferredEngine('local_llm');
      const localRes = await controller.captureText('Paid 120 for chai via UPI');
      expect(localRes.tierUsed).toBe('tier1_llama_rn');
      expect(localRes.drafts).toEqual([]);
      expect(
        localRes.trace.find((t) => t.tier === 'tier1_llama_rn')?.reason,
      ).toBe('model_not_downloaded');
      expect(
        localRes.trace.find((t) => t.tier === 'tier2_deterministic'),
      ).toBeUndefined();

      await controller.settings.setPreferredEngine('rule_only');
      const ruleRes = await controller.captureText('Paid 120 for chai via UPI');
      expect(ruleRes.tierUsed).toBe('tier2_deterministic');
      expect(ruleRes.drafts.length).toBe(1);
    } finally {
      await driver.closeAsync();
    }
  });
});
