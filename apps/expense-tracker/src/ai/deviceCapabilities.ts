import { Platform } from 'react-native';
import {
  recommendDeviceProfile,
  type DeviceProfileTier,
} from '@should-be-free/local-action-engine';

import {
  getCachedExpoLocalization,
  loadExpoDevice,
  loadExpoLocalization,
  safeRequireOptionalNativeModule,
} from './nativeGuards';

export interface HardwareDeviceInfo {
  isDevice: boolean;
  totalRamBytes: number | null;
  recommendedProfile: DeviceProfileTier;
  modelName: string | null;
  osName: string | null;
  osVersion: string | null;
  platform: string;
}

interface OptionalBatteryNativeModule {
  getBatteryLevelAsync?: () => Promise<number>;
}

export async function getTotalRamBytes(): Promise<number | null> {
  const device = await loadExpoDevice();
  const mem = device?.totalMemory;
  if (typeof mem !== 'number' || !Number.isFinite(mem) || mem <= 0) {
    return null;
  }
  return mem;
}

export async function getDeviceHardwareInfo(): Promise<HardwareDeviceInfo> {
  const device = await loadExpoDevice();
  const totalRamBytes = await getTotalRamBytes();
  return {
    isDevice: Boolean(device?.isDevice),
    totalRamBytes,
    recommendedProfile: recommendDeviceProfile(totalRamBytes),
    modelName: device?.modelName ?? null,
    osName: device?.osName ?? null,
    osVersion: device?.osVersion ?? null,
    platform: Platform.OS,
  };
}

export async function getDeviceBatteryLevel(): Promise<number | null> {
  const batteryMod =
    await safeRequireOptionalNativeModule<OptionalBatteryNativeModule>(
      'ExpoBattery',
    );
  if (!batteryMod || typeof batteryMod.getBatteryLevelAsync !== 'function') {
    return null;
  }
  try {
    const level = await batteryMod.getBatteryLevelAsync();
    if (typeof level !== 'number' || !Number.isFinite(level) || level < 0) {
      return null;
    }
    return Math.min(1, Math.max(0, level));
  } catch {
    return null;
  }
}

function resolveTimezoneFallback(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

export function getDeviceLocaleAndTimezone(): {
  locale: string;
  timezone: string;
} {
  const loc = getCachedExpoLocalization();
  const locale = loc?.getLocales?.()?.[0]?.languageTag || 'en-IN';
  const timezone =
    loc?.getCalendars?.()?.[0]?.timeZone || resolveTimezoneFallback();
  return { locale, timezone };
}

export async function getDeviceLocaleAndTimezoneAsync(): Promise<{
  locale: string;
  timezone: string;
}> {
  const loc = await loadExpoLocalization();
  const locale = loc?.getLocales?.()?.[0]?.languageTag || 'en-IN';
  const timezone =
    loc?.getCalendars?.()?.[0]?.timeZone || resolveTimezoneFallback();
  return { locale, timezone };
}
