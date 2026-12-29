import {
  createAppleFMProvider,
  createLlamaRnProvider,
  createLocalActionEngine,
  createOsSttSpeechAdapter,
  createWhisperRnSpeechAdapter,
  DEFAULT_TIER0_TIMEOUT_MS,
  DEFAULT_TIER1_TIMEOUT_MS,
  getDefaultModelForProfile,
  type AppleFMAvailability,
  type LLMProvider,
  type LLMProviderAvailability,
  type LLMProviderRequest,
  type LLMProviderResponse,
  type LocalActionEngine,
  type ModelManager,
} from '@should-be-free/local-action-engine';

import type { ModelRegistryRepository } from '../db/repositories/modelRegistryRepo';
import type { SettingsRepository } from '../db/repositories/settingsRepo';
import { EXPENSE_ACTION_REGISTRY } from '../domain/expenseActions';
import { expenseTier2Parser } from '../domain/tier2Parser';
import { createModelDownloadService } from '../services/modelDownloadService';
import {
  createNativeAppleFMClient,
  probeNativeAppleFMAvailability,
} from './appleFMClient';
import {
  getDeviceBatteryLevel,
  getDeviceLocaleAndTimezone,
  getTotalRamBytes,
} from './deviceCapabilities';
import { createNativeOsSttBindings } from './expoSpeechBindings';
import {
  createNativeLlamaRnBindings,
  getRecommendedStopTokensForModel,
} from './llamaRnBindings';
import { createExpoModelStorageAdapter } from './modelStorage';
import { createNativeWhisperBindings } from './whisperBindings';

export interface CreateNativeAiRuntimeOptions {
  modelRegistryRepo: ModelRegistryRepository;
  settingsRepo: SettingsRepository;
  nowProvider?: () => Date;
}

export interface NativeAiRuntime {
  engine: LocalActionEngine;
  modelManager: ModelManager;
  appleFMAvailabilityProbe: () => Promise<AppleFMAvailability>;
}

export function createNativeAiRuntime(
  options: CreateNativeAiRuntimeOptions,
): NativeAiRuntime {
  const { modelRegistryRepo, settingsRepo } = options;

  const modelManager = createModelDownloadService({
    modelRegistryRepo,
    totalRamBytesProvider: getTotalRamBytes,
    storageAdapter: createExpoModelStorageAdapter(),
    nowProvider: options.nowProvider,
  });

  const appleFMAvailabilityProbe = async (): Promise<AppleFMAvailability> => {
    const settings = await settingsRepo.getAll().catch(() => null);
    const locale =
      settings?.locale || getDeviceLocaleAndTimezone().locale || 'en-IN';
    return probeNativeAppleFMAvailability(locale);
  };

  const baseAppleProvider = createAppleFMProvider({
    client: createNativeAppleFMClient(() => getDeviceLocaleAndTimezone().locale),
    availabilityProbe: appleFMAvailabilityProbe,
    defaultTimeoutMs: DEFAULT_TIER0_TIMEOUT_MS,
    permissiveGuardrails: true,
  });

  const shouldAllowTier0 = (
    preferredEngine: string,
    aiProfile: string,
  ): { allowed: true } | { allowed: false; reason: string } => {
    if (preferredEngine === 'rule_only') {
      return { allowed: false, reason: 'preferred_engine_rule_only' };
    }
    if (preferredEngine === 'local_llm') {
      return { allowed: false, reason: 'preferred_engine_local_llm' };
    }
    if (preferredEngine === 'auto' && aiProfile === 'tier2_only') {
      return { allowed: false, reason: 'tier2_only_profile' };
    }
    return { allowed: true };
  };

  const shouldAllowTier1 = (
    preferredEngine: string,
    aiProfile: string,
  ): { allowed: true } | { allowed: false; reason: string } => {
    if (preferredEngine === 'rule_only') {
      return { allowed: false, reason: 'preferred_engine_rule_only' };
    }
    if (preferredEngine === 'apple_fm') {
      return { allowed: false, reason: 'preferred_engine_apple_fm' };
    }
    if (preferredEngine === 'auto' && aiProfile === 'tier2_only') {
      return { allowed: false, reason: 'tier2_only_profile' };
    }
    return { allowed: true };
  };

  const tier0Provider: LLMProvider = {
    tier: 'tier0_apple_fm',
    async isAvailable(): Promise<LLMProviderAvailability> {
      const settings = await settingsRepo.getAll();
      const gate = shouldAllowTier0(
        settings.preferredEngine,
        settings.aiProfile,
      );
      if (!gate.allowed) {
        return { available: false, reason: gate.reason };
      }
      return baseAppleProvider.isAvailable();
    },
    generate: (req: LLMProviderRequest): Promise<LLMProviderResponse> =>
      baseAppleProvider.generate(req),
    cancel: () => baseAppleProvider.cancel(),
  };

  let gpuProviderCache: {
    gpuDisabled: boolean;
    modelId: string;
    provider: ReturnType<typeof createLlamaRnProvider>;
  } | null = null;

  const getOrCreateLlamaProvider = async () => {
    const settings = await settingsRepo.getAll();
    const targetModelId =
      settings.activeLlmModelId ||
      getDefaultModelForProfile(
        settings.aiProfile === 'smart' ? 'smart' : 'light',
      ).id;

    if (
      gpuProviderCache &&
      gpuProviderCache.gpuDisabled === settings.gpuDisabled &&
      gpuProviderCache.modelId === targetModelId
    ) {
      return { settings, provider: gpuProviderCache.provider };
    }

    if (gpuProviderCache) {
      await gpuProviderCache.provider.release().catch(() => undefined);
    }

    const provider = createLlamaRnProvider({
      bindings: createNativeLlamaRnBindings(),
      gpuDisabled: settings.gpuDisabled,
      recommendedStopTokens: getRecommendedStopTokensForModel(targetModelId),
      defaultTimeoutMs: DEFAULT_TIER1_TIMEOUT_MS,
      getModelUri: async () => {
        const latest = await settingsRepo.getAll();
        const gate = shouldAllowTier1(
          latest.preferredEngine,
          latest.aiProfile,
        );
        if (!gate.allowed) {
          return null;
        }
        const id =
          latest.activeLlmModelId ||
          getDefaultModelForProfile(
            latest.aiProfile === 'smart' ? 'smart' : 'light',
          ).id;
        return modelManager.getLocalUri(id);
      },
      onGpuFallback: async () => {
        await settingsRepo.set('gpu_disabled', 'true');
      },
    });

    gpuProviderCache = {
      gpuDisabled: settings.gpuDisabled,
      modelId: targetModelId,
      provider,
    };

    return { settings, provider };
  };

  const tier1Provider: LLMProvider = {
    tier: 'tier1_llama_rn',
    async isAvailable(): Promise<LLMProviderAvailability> {
      const settings = await settingsRepo.getAll();
      const gate = shouldAllowTier1(
        settings.preferredEngine,
        settings.aiProfile,
      );
      if (!gate.allowed) {
        return { available: false, reason: gate.reason };
      }
      const { provider } = await getOrCreateLlamaProvider();
      return provider.isAvailable();
    },
    async generate(req: LLMProviderRequest): Promise<LLMProviderResponse> {
      const { provider } = await getOrCreateLlamaProvider();
      return provider.generate(req);
    },
    async cancel(): Promise<void> {
      await gpuProviderCache?.provider.cancel();
    },
    async release(): Promise<void> {
      await gpuProviderCache?.provider.release();
    },
  };

  const osSttAdapter = createOsSttSpeechAdapter({
    bindings: createNativeOsSttBindings(),
  });

  const whisperAdapter = createWhisperRnSpeechAdapter({
    bindings: createNativeWhisperBindings({
      getModelUri: async () => {
        const settings = await settingsRepo.getAll();
        if (!settings.whisperEnabled) {
          return null;
        }
        const modelId =
          settings.activeWhisperModelId || 'whisper-tiny-en-q5_1';
        return modelManager.getLocalUri(modelId);
      },
    }),
  });

  const engine = createLocalActionEngine({
    registry: EXPENSE_ACTION_REGISTRY,
    tier0Provider,
    tier1Provider,
    tier2Plugin: expenseTier2Parser,
    speechAdapters: [osSttAdapter, whisperAdapter],
    modelManager,
    appleFMAvailabilityProbe,
    batteryLevelProvider: getDeviceBatteryLevel,
    tier0TimeoutMs: DEFAULT_TIER0_TIMEOUT_MS,
    tier1TimeoutMs: DEFAULT_TIER1_TIMEOUT_MS,
  });

  return {
    engine,
    modelManager,
    appleFMAvailabilityProbe,
  };
}
