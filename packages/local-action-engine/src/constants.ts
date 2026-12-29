import type { InferenceTier } from './types';

export const ENGINE_PACKAGE_NAME = '@should-be-free/local-action-engine' as const;
export const ENGINE_CONTRACT_VERSION = '1.0.0' as const;

export const DEFAULT_TIER_ORDER: readonly InferenceTier[] = [
  'tier0_apple_fm',
  'tier1_llama_rn',
  'tier2_deterministic',
] as const;

export const DEFAULT_TIER0_TIMEOUT_MS = 4500 as const;
export const DEFAULT_TIER1_TIMEOUT_MS = 8000 as const;
