import type { DeviceProfileTier } from '../types';

export const LIGHT_PROFILE_MIN_RAM_BYTES = 3_500_000_000;
export const SMART_PROFILE_MIN_RAM_BYTES = 5_500_000_000;

export function recommendDeviceProfile(
  totalRamBytes: number | null,
): DeviceProfileTier {
  if (
    totalRamBytes === null ||
    !Number.isFinite(totalRamBytes) ||
    totalRamBytes < LIGHT_PROFILE_MIN_RAM_BYTES
  ) {
    return 'tier2_only';
  }
  if (totalRamBytes < SMART_PROFILE_MIN_RAM_BYTES) {
    return 'light';
  }
  return 'smart';
}
