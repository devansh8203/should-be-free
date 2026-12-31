import type { DatabaseDriver } from '../driver';
import type {
  AiProfileSetting,
  AppSettingRow,
  PreferredEngineSetting,
  PreferredSttEngineSetting,
  SettingsDto,
  ThemeMode,
} from '../types';

export interface SettingsRepository {
  getAll(): Promise<SettingsDto>;
  getRawAll(): Promise<AppSettingRow[]>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  return value === 'true' || value === '1';
}

function parseTheme(value: string | undefined): ThemeMode {
  if (value === 'light' || value === 'dark' || value === 'system') {
    return value;
  }
  return 'system';
}

function parseAiProfile(value: string | undefined): AiProfileSetting {
  if (value === 'tier2_only' || value === 'light' || value === 'smart') {
    return value;
  }
  return 'light';
}

function parsePreferredEngine(
  value: string | undefined,
): PreferredEngineSetting {
  if (
    value === 'auto' ||
    value === 'apple_fm' ||
    value === 'local_llm' ||
    value === 'rule_only'
  ) {
    return value;
  }
  return 'auto';
}

function parsePreferredSttEngine(
  value: string | undefined,
): PreferredSttEngineSetting {
  if (value === 'auto' || value === 'os_stt' || value === 'whisper') {
    return value;
  }
  return 'auto';
}

export function createSettingsRepository(
  driver: DatabaseDriver,
  nowProvider: () => Date = () => new Date(),
): SettingsRepository {
  return {
    async getRawAll(): Promise<AppSettingRow[]> {
      return driver.getAllAsync<AppSettingRow>(
        'SELECT key, value, updated_at FROM app_settings ORDER BY key ASC',
      );
    },

    async getAll(): Promise<SettingsDto> {
      const rows = await this.getRawAll();
      const map: Record<string, string> = {};
      for (const row of rows) {
        map[row.key] = row.value;
      }
      return {
        defaultCurrency: map.default_currency ?? 'INR',
        locale: map.locale ?? 'en-IN',
        theme: parseTheme(map.theme),
        hapticsEnabled: parseBool(map.haptics_enabled, true),
        aiProfile: parseAiProfile(map.ai_profile),
        preferredEngine: parsePreferredEngine(map.preferred_engine),
        activeLlmModelId: map.active_llm_model_id ?? '',
        whisperEnabled: parseBool(map.whisper_enabled, false),
        preferredSttEngine: parsePreferredSttEngine(map.preferred_stt_engine),
        activeWhisperModelId:
          map.active_whisper_model_id ?? 'whisper-tiny-en-q5_1',
        wifiOnlyDownloads: parseBool(map.wifi_only_downloads, true),
        gpuDisabled: parseBool(map.gpu_disabled, false),
      };
    },

    async get(key: string): Promise<string | null> {
      const row = await driver.getFirstAsync<{ value: string }>(
        'SELECT value FROM app_settings WHERE key = ?',
        [key],
      );
      return row ? row.value : null;
    },

    async set(key: string, value: string): Promise<void> {
      const nowIso = nowProvider().toISOString();
      await driver.runAsync(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, value, nowIso],
      );
    },
  };
}
