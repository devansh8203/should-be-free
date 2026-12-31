import { create } from 'zustand';
import { getModelById } from '@should-be-free/local-action-engine';

import type {
  AiProfileSetting,
  PreferredEngineSetting,
  PreferredSttEngineSetting,
  SettingsDto,
  ThemeMode,
} from '../db/types';
import { getAppRuntime } from './appRuntime';

export interface SettingsState {
  isLoaded: boolean;
  isSaving: boolean;
  error: string | null;
  defaultCurrency: string;
  locale: string;
  theme: ThemeMode;
  hapticsEnabled: boolean;
  aiProfile: AiProfileSetting;
  preferredEngine: PreferredEngineSetting;
  activeLlmModelId: string;
  whisperEnabled: boolean;
  preferredSttEngine: PreferredSttEngineSetting;
  activeWhisperModelId: string;
  wifiOnlyDownloads: boolean;
  gpuDisabled: boolean;
  load: () => Promise<SettingsDto>;
  setDefaultCurrency: (code: string) => Promise<SettingsDto>;
  setTheme: (theme: ThemeMode) => Promise<SettingsDto>;
  setHapticsEnabled: (enabled: boolean) => Promise<SettingsDto>;
  toggleHaptics: () => Promise<SettingsDto>;
  setAiProfile: (profile: AiProfileSetting) => Promise<SettingsDto>;
  setPreferredEngine: (
    engine: PreferredEngineSetting,
  ) => Promise<SettingsDto>;
  setActiveLlmModelId: (modelId: string) => Promise<SettingsDto>;
  setWhisperEnabled: (enabled: boolean) => Promise<SettingsDto>;
  setPreferredSttEngine: (
    engine: PreferredSttEngineSetting,
  ) => Promise<SettingsDto>;
  setActiveWhisperModelId: (modelId: string) => Promise<SettingsDto>;
  setWifiOnlyDownloads: (enabled: boolean) => Promise<SettingsDto>;
  setGpuDisabled: (disabled: boolean) => Promise<SettingsDto>;
  setLocale: (locale: string) => Promise<SettingsDto>;
  resetForTesting: () => void;
}

const INITIAL_SETTINGS = {
  isLoaded: false,
  isSaving: false,
  error: null as string | null,
  defaultCurrency: 'INR',
  locale: 'en-IN',
  theme: 'system' as ThemeMode,
  hapticsEnabled: true,
  aiProfile: 'light' as AiProfileSetting,
  preferredEngine: 'auto' as PreferredEngineSetting,
  activeLlmModelId: '',
  whisperEnabled: false,
  preferredSttEngine: 'auto' as PreferredSttEngineSetting,
  activeWhisperModelId: 'whisper-tiny-en-q5_1',
  wifiOnlyDownloads: true,
  gpuDisabled: false,
};

function dtoToPatch(dto: SettingsDto) {
  return {
    defaultCurrency: dto.defaultCurrency,
    locale: dto.locale,
    theme: dto.theme,
    hapticsEnabled: dto.hapticsEnabled,
    aiProfile: dto.aiProfile,
    preferredEngine: dto.preferredEngine,
    activeLlmModelId: dto.activeLlmModelId,
    whisperEnabled: dto.whisperEnabled,
    preferredSttEngine: dto.preferredSttEngine,
    activeWhisperModelId: dto.activeWhisperModelId,
    wifiOnlyDownloads: dto.wifiOnlyDownloads,
    gpuDisabled: dto.gpuDisabled,
    isLoaded: true,
    isSaving: false,
    error: null,
  };
}

export const useSettingsStore = create<SettingsState>()((set, get) => {
  const runUpdate = async (
    updater: () => Promise<SettingsDto>,
  ): Promise<SettingsDto> => {
    set({ isSaving: true, error: null });
    try {
      const dto = await updater();
      set(dtoToPatch(dto));
      return dto;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ isSaving: false, error: message });
      throw err;
    }
  };

  return {
    ...INITIAL_SETTINGS,

    async load() {
      const { controller } = getAppRuntime();
      const dto = await controller.settings.getAll();
      set(dtoToPatch(dto));
      return dto;
    },

    async setDefaultCurrency(code: string) {
      return runUpdate(() =>
        getAppRuntime().controller.settings.setDefaultCurrency(code),
      );
    },

    async setTheme(theme: ThemeMode) {
      return runUpdate(() =>
        getAppRuntime().controller.settings.setTheme(theme),
      );
    },

    async setHapticsEnabled(enabled: boolean) {
      return runUpdate(async () => {
        const { settingsRepo, controller } = getAppRuntime();
        await settingsRepo.set('haptics_enabled', enabled ? 'true' : 'false');
        return controller.settings.getAll();
      });
    },

    async toggleHaptics() {
      return get().setHapticsEnabled(!get().hapticsEnabled);
    },

    async setAiProfile(profile: AiProfileSetting) {
      return runUpdate(() =>
        getAppRuntime().controller.settings.setAiProfile(profile),
      );
    },

    async setPreferredEngine(engine: PreferredEngineSetting) {
      return runUpdate(() =>
        getAppRuntime().controller.settings.setPreferredEngine(engine),
      );
    },

    async setActiveLlmModelId(modelId: string) {
      if (modelId !== '' && !getModelById(modelId)) {
        throw new Error(`Unknown LLM model ID: ${modelId}`);
      }
      return runUpdate(async () => {
        const { settingsRepo, controller } = getAppRuntime();
        await settingsRepo.set('active_llm_model_id', modelId);
        return controller.settings.getAll();
      });
    },

    async setWhisperEnabled(enabled: boolean) {
      return runUpdate(() =>
        getAppRuntime().controller.settings.setWhisperEnabled(enabled),
      );
    },

    async setPreferredSttEngine(engine: PreferredSttEngineSetting) {
      return runUpdate(() =>
        getAppRuntime().controller.settings.setPreferredSttEngine(engine),
      );
    },

    async setActiveWhisperModelId(modelId: string) {
      if (!getModelById(modelId)) {
        throw new Error(`Unknown Whisper model ID: ${modelId}`);
      }
      return runUpdate(async () => {
        const { settingsRepo, controller } = getAppRuntime();
        await settingsRepo.set('active_whisper_model_id', modelId);
        return controller.settings.getAll();
      });
    },

    async setWifiOnlyDownloads(enabled: boolean) {
      return runUpdate(async () => {
        const { settingsRepo, controller } = getAppRuntime();
        await settingsRepo.set(
          'wifi_only_downloads',
          enabled ? 'true' : 'false',
        );
        return controller.settings.getAll();
      });
    },

    async setGpuDisabled(disabled: boolean) {
      return runUpdate(async () => {
        const { settingsRepo, controller } = getAppRuntime();
        await settingsRepo.set('gpu_disabled', disabled ? 'true' : 'false');
        return controller.settings.getAll();
      });
    },

    async setLocale(locale: string) {
      const trimmed = locale.trim();
      if (!trimmed) {
        throw new Error('Locale must be a non-empty string');
      }
      return runUpdate(async () => {
        const { settingsRepo, controller } = getAppRuntime();
        await settingsRepo.set('locale', trimmed);
        return controller.settings.getAll();
      });
    },

    resetForTesting() {
      set({ ...INITIAL_SETTINGS });
    },
  };
});
