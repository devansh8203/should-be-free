import { create } from 'zustand';
import {
  MODEL_CATALOG,
  type AppleFMAvailability,
  type DeviceProfileInfo,
  type EngineCapabilities,
  type InstalledModelRecord,
  type ModelCatalogEntry,
  type ModelDownloadProgress,
  type TierAttemptTrace,
} from '@should-be-free/local-action-engine';

import type { ModelRegistryDto } from '../db/types';
import type { MappedCaptureResult } from '../domain/draftMapper';
import { getLocalDateIso } from '../theme/formatters';
import { getAppRuntime } from './appRuntime';
import { useSettingsStore } from './useSettingsStore';

export interface AiState {
  isRefreshing: boolean;
  capabilities: EngineCapabilities | null;
  deviceProfile: DeviceProfileInfo | null;
  appleFMAvailability: AppleFMAvailability | null;
  osSttLocales: string[];
  catalog: readonly ModelCatalogEntry[];
  installedModels: InstalledModelRecord[];
  registryRecords: ModelRegistryDto[];
  downloadProgressById: Record<string, ModelDownloadProgress>;
  downloadErrorById: Record<string, string | null>;
  isTestingSandbox: boolean;
  sandboxResult: MappedCaptureResult | null;
  lastSandboxTrace: TierAttemptTrace[];
  sandboxError: string | null;
  error: string | null;

  refreshCapabilities: () => Promise<void>;
  downloadModel: (modelId: string) => Promise<string | null>;
  pauseDownload: (modelId: string) => Promise<void>;
  resumeDownload: (modelId: string) => Promise<string | null>;
  cancelDownload: (modelId: string) => Promise<void>;
  deleteModel: (modelId: string) => Promise<void>;
  runSandboxTest: (
    input: string,
    referenceDateIso?: string,
  ) => Promise<MappedCaptureResult | null>;
  clearSandbox: () => void;
  resetForTesting: () => void;
}

const createInitialAiState = () => ({
  isRefreshing: false,
  capabilities: null as EngineCapabilities | null,
  deviceProfile: null as DeviceProfileInfo | null,
  appleFMAvailability: null as AppleFMAvailability | null,
  osSttLocales: [] as string[],
  catalog: MODEL_CATALOG,
  installedModels: [] as InstalledModelRecord[],
  registryRecords: [] as ModelRegistryDto[],
  downloadProgressById: {} as Record<string, ModelDownloadProgress>,
  downloadErrorById: {} as Record<string, string | null>,
  isTestingSandbox: false,
  sandboxResult: null as MappedCaptureResult | null,
  lastSandboxTrace: [] as TierAttemptTrace[],
  sandboxError: null as string | null,
  error: null as string | null,
});

export const useAiStore = create<AiState>()((set, get) => ({
  ...createInitialAiState(),

  async refreshCapabilities() {
    set({ isRefreshing: true, error: null });
    try {
      const runtime = getAppRuntime();
      const [
        rawCaps,
        deviceProfile,
        installedModels,
        registryRecords,
        settings,
        osSttLocales,
      ] = await Promise.all([
        runtime.engine.getCapabilities(),
        runtime.modelManager.getDeviceProfile(),
        runtime.modelManager.listInstalled(),
        runtime.modelRegistryRepo.list(),
        runtime.controller.settings.getAll(),
        runtime.getOsSttLocales().catch(() => []),
      ]);

      const capabilities: EngineCapabilities =
        settings.preferredEngine === 'rule_only' ||
        (settings.preferredEngine === 'auto' &&
          settings.aiProfile === 'tier2_only')
          ? { ...rawCaps, activeTier: 'tier2_deterministic' }
          : rawCaps;

      set({
        isRefreshing: false,
        capabilities,
        deviceProfile,
        appleFMAvailability: capabilities.appleFM,
        osSttLocales,
        catalog: runtime.modelManager.listCatalog(),
        installedModels,
        registryRecords,
      });
    } catch (err) {
      set({
        isRefreshing: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  async downloadModel(modelId: string) {
    const runtime = getAppRuntime();
    set((state) => ({
      downloadErrorById: { ...state.downloadErrorById, [modelId]: null },
    }));

    try {
      const localPath = await runtime.modelManager.download(
        modelId,
        (progress) => {
          set((state) => ({
            downloadProgressById: {
              ...state.downloadProgressById,
              [modelId]: progress,
            },
          }));
        },
      );

      const entry = runtime.modelManager
        .listCatalog()
        .find((m) => m.id === modelId);
      const settingsState = useSettingsStore.getState();
      if (entry?.kind === 'llm_gguf' && !settingsState.activeLlmModelId) {
        await settingsState.setActiveLlmModelId(modelId);
      } else if (entry?.kind === 'whisper_ggml') {
        await settingsState.setActiveWhisperModelId(modelId);
        if (!settingsState.whisperEnabled) {
          await settingsState.setWhisperEnabled(true);
        }
      }

      await get().refreshCapabilities();
      return localPath;
    } catch (err) {
      const isPaused = err instanceof Error && err.name === 'AbortError';
      if (!isPaused) {
        const message = err instanceof Error ? err.message : String(err);
        set((state) => ({
          downloadErrorById: { ...state.downloadErrorById, [modelId]: message },
        }));
      }
      await get().refreshCapabilities();
      return null;
    }
  },

  async pauseDownload(modelId: string) {
    const runtime = getAppRuntime();
    await runtime.modelManager.pauseDownload(modelId);
    set((state) => {
      const existing = state.downloadProgressById[modelId];
      return {
        downloadProgressById: {
          ...state.downloadProgressById,
          [modelId]: {
            modelId,
            bytesWritten: existing?.bytesWritten ?? 0,
            totalBytes: existing?.totalBytes ?? 0,
            progress: existing?.progress ?? 0,
            state: 'paused',
          },
        },
      };
    });
  },

  async resumeDownload(modelId: string) {
    const runtime = getAppRuntime();
    set((state) => ({
      downloadErrorById: { ...state.downloadErrorById, [modelId]: null },
    }));

    try {
      const localPath = await runtime.modelManager.resumeDownload(
        modelId,
        (progress) => {
          set((state) => ({
            downloadProgressById: {
              ...state.downloadProgressById,
              [modelId]: progress,
            },
          }));
        },
      );
      await get().refreshCapabilities();
      return localPath;
    } catch (err) {
      const isPaused = err instanceof Error && err.name === 'AbortError';
      if (!isPaused) {
        const message = err instanceof Error ? err.message : String(err);
        set((state) => ({
          downloadErrorById: { ...state.downloadErrorById, [modelId]: message },
        }));
      }
      await get().refreshCapabilities();
      return null;
    }
  },

  async cancelDownload(modelId: string) {
    const runtime = getAppRuntime();
    await runtime.modelManager.pauseDownload(modelId);
    await runtime.modelManager.deleteModel(modelId);
    set((state) => {
      const nextProgress = { ...state.downloadProgressById };
      delete nextProgress[modelId];
      const nextErrors = { ...state.downloadErrorById };
      delete nextErrors[modelId];
      return {
        downloadProgressById: nextProgress,
        downloadErrorById: nextErrors,
      };
    });
    await get().refreshCapabilities();
  },

  async deleteModel(modelId: string) {
    const runtime = getAppRuntime();
    const settingsState = useSettingsStore.getState();

    if (
      settingsState.activeLlmModelId === modelId ||
      settingsState.activeWhisperModelId === modelId
    ) {
      await runtime.engine.releaseResources().catch(() => undefined);
    }

    await runtime.modelManager.deleteModel(modelId);

    if (settingsState.activeLlmModelId === modelId) {
      await settingsState.setActiveLlmModelId('');
    }
    if (settingsState.activeWhisperModelId === modelId) {
      await settingsState.setWhisperEnabled(false);
    }

    set((state) => {
      const nextProgress = { ...state.downloadProgressById };
      delete nextProgress[modelId];
      const nextErrors = { ...state.downloadErrorById };
      delete nextErrors[modelId];
      return {
        downloadProgressById: nextProgress,
        downloadErrorById: nextErrors,
      };
    });

    await get().refreshCapabilities();
  },

  async runSandboxTest(input: string, referenceDateIso?: string) {
    const trimmed = input.trim();
    if (!trimmed) {
      set({
        sandboxError: 'Enter a sentence to test the parser.',
        sandboxResult: null,
        lastSandboxTrace: [],
      });
      return null;
    }

    set({ isTestingSandbox: true, sandboxError: null });
    try {
      const runtime = getAppRuntime();
      // Non-mutating parse only: never calls commitDrafts/applyEdit/applyDelete
      const res = await runtime.controller.captureText(
        trimmed,
        referenceDateIso ?? getLocalDateIso(),
      );
      set({
        isTestingSandbox: false,
        sandboxResult: res,
        lastSandboxTrace: res.trace,
        sandboxError: null,
      });
      return res;
    } catch (err) {
      set({
        isTestingSandbox: false,
        sandboxError: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  clearSandbox() {
    set({
      sandboxResult: null,
      lastSandboxTrace: [],
      sandboxError: null,
    });
  },

  resetForTesting() {
    set(createInitialAiState());
  },
}));
