import type { ModelCatalogEntry, ModelProfile } from '../types';

function hfResolveUrl(repo: string, filename: string): string {
  return `https://huggingface.co/${repo}/resolve/main/${filename}`;
}

export const MODEL_CATALOG: readonly ModelCatalogEntry[] = Object.freeze([
  {
    id: 'qwen3.5-0.8b-q4km',
    displayName: 'Qwen3.5 0.8B (Light Default)',
    kind: 'llm_gguf',
    profile: 'light',
    repo: 'unsloth/Qwen3.5-0.8B-GGUF',
    filename: 'Qwen3.5-0.8B-Q4_K_M.gguf',
    downloadUrl: hfResolveUrl(
      'unsloth/Qwen3.5-0.8B-GGUF',
      'Qwen3.5-0.8B-Q4_K_M.gguf',
    ),
    sizeBytes: 533_000_000,
    minRamBytes: 3_500_000_000,
    supportsThinking: true,
    isHybridRecurrent: true,
    recommendedStopTokens: ['<|im_end|>', '<|endoftext|>'],
  },
  {
    id: 'qwen3-0.6b-q4km',
    displayName: 'Qwen3 0.6B (Compact Alt)',
    kind: 'llm_gguf',
    profile: 'light',
    repo: 'Qwen/Qwen3-0.6B-GGUF',
    filename: 'Qwen3-0.6B-Q4_K_M.gguf',
    downloadUrl: hfResolveUrl('Qwen/Qwen3-0.6B-GGUF', 'Qwen3-0.6B-Q4_K_M.gguf'),
    sizeBytes: 397_000_000,
    minRamBytes: 3_000_000_000,
    supportsThinking: true,
    isHybridRecurrent: false,
    recommendedStopTokens: ['<|im_end|>', '<|endoftext|>'],
  },
  {
    id: 'functiongemma-270m-q4km',
    displayName: 'FunctionGemma 270M (Ultra-Light)',
    kind: 'llm_gguf',
    profile: 'light',
    repo: 'unsloth/functiongemma-270m-it-GGUF',
    filename: 'functiongemma-270m-it-Q4_K_M.gguf',
    downloadUrl: hfResolveUrl(
      'unsloth/functiongemma-270m-it-GGUF',
      'functiongemma-270m-it-Q4_K_M.gguf',
    ),
    sizeBytes: 253_000_000,
    minRamBytes: 2_500_000_000,
    supportsThinking: false,
    isHybridRecurrent: false,
    recommendedStopTokens: ['<end_of_turn>', '<eos>'],
  },
  {
    id: 'qwen3.5-2b-q4km',
    displayName: 'Qwen3.5 2B (Smart Default)',
    kind: 'llm_gguf',
    profile: 'smart',
    repo: 'unsloth/Qwen3.5-2B-GGUF',
    filename: 'Qwen3.5-2B-Q4_K_M.gguf',
    downloadUrl: hfResolveUrl(
      'unsloth/Qwen3.5-2B-GGUF',
      'Qwen3.5-2B-Q4_K_M.gguf',
    ),
    sizeBytes: 1_280_000_000,
    minRamBytes: 5_500_000_000,
    supportsThinking: true,
    isHybridRecurrent: true,
    recommendedStopTokens: ['<|im_end|>', '<|endoftext|>'],
  },
  {
    id: 'qwen3-1.7b-q4km',
    displayName: 'Qwen3 1.7B (Pure-Attn Alt)',
    kind: 'llm_gguf',
    profile: 'smart',
    repo: 'Qwen/Qwen3-1.7B-GGUF',
    filename: 'Qwen3-1.7B-Q4_K_M.gguf',
    downloadUrl: hfResolveUrl('Qwen/Qwen3-1.7B-GGUF', 'Qwen3-1.7B-Q4_K_M.gguf'),
    sizeBytes: 1_110_000_000,
    minRamBytes: 5_500_000_000,
    supportsThinking: true,
    isHybridRecurrent: false,
    recommendedStopTokens: ['<|im_end|>', '<|endoftext|>'],
  },
  {
    id: 'qwen2.5-1.5b-q4km',
    displayName: 'Qwen2.5 1.5B (Legacy Proven)',
    kind: 'llm_gguf',
    profile: 'smart',
    repo: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF',
    filename: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    downloadUrl: hfResolveUrl(
      'Qwen/Qwen2.5-1.5B-Instruct-GGUF',
      'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    ),
    sizeBytes: 1_120_000_000,
    minRamBytes: 5_500_000_000,
    supportsThinking: false,
    isHybridRecurrent: false,
    recommendedStopTokens: ['<|im_end|>', '<|endoftext|>'],
  },
  {
    id: 'whisper-tiny-en-q5_1',
    displayName: 'Whisper Tiny EN Q5_1 (Compact STT)',
    kind: 'whisper_ggml',
    profile: 'stt',
    repo: 'ggerganov/whisper.cpp',
    filename: 'ggml-tiny.en-q5_1.bin',
    downloadUrl: hfResolveUrl('ggerganov/whisper.cpp', 'ggml-tiny.en-q5_1.bin'),
    sizeBytes: 32_200_000,
    minRamBytes: 2_000_000_000,
    supportsThinking: false,
    isHybridRecurrent: false,
  },
  {
    id: 'whisper-tiny-en',
    displayName: 'Whisper Tiny EN (Standard / NPU)',
    kind: 'whisper_ggml',
    profile: 'stt',
    repo: 'ggerganov/whisper.cpp',
    filename: 'ggml-tiny.en.bin',
    downloadUrl: hfResolveUrl('ggerganov/whisper.cpp', 'ggml-tiny.en.bin'),
    sizeBytes: 77_700_000,
    minRamBytes: 3_500_000_000,
    supportsThinking: false,
    isHybridRecurrent: false,
  },
  {
    id: 'whisper-base-en-q5_1',
    displayName: 'Whisper Base EN Q5_1 (English)',
    kind: 'whisper_ggml',
    profile: 'stt',
    repo: 'ggerganov/whisper.cpp',
    filename: 'ggml-base.en-q5_1.bin',
    downloadUrl: hfResolveUrl('ggerganov/whisper.cpp', 'ggml-base.en-q5_1.bin'),
    sizeBytes: 59_700_000,
    minRamBytes: 3_500_000_000,
    supportsThinking: false,
    isHybridRecurrent: false,
  },
  {
    id: 'whisper-base-q5_1',
    displayName: 'Whisper Base Q5_1 (Multilingual / Accents)',
    kind: 'whisper_ggml',
    profile: 'stt',
    repo: 'ggerganov/whisper.cpp',
    filename: 'ggml-base-q5_1.bin',
    downloadUrl: hfResolveUrl('ggerganov/whisper.cpp', 'ggml-base-q5_1.bin'),
    sizeBytes: 59_700_000,
    minRamBytes: 3_500_000_000,
    supportsThinking: false,
    isHybridRecurrent: false,
  },
  {
    id: 'whisper-small-q5_1',
    displayName: 'Whisper Small Q5_1 (Best for Accents)',
    kind: 'whisper_ggml',
    profile: 'stt',
    repo: 'ggerganov/whisper.cpp',
    filename: 'ggml-small-q5_1.bin',
    downloadUrl: hfResolveUrl('ggerganov/whisper.cpp', 'ggml-small-q5_1.bin'),
    sizeBytes: 190_000_000,
    minRamBytes: 4_000_000_000,
    supportsThinking: false,
    isHybridRecurrent: false,
  },
  {
    id: 'whisper-small-en-q5_1',
    displayName: 'Whisper Small EN Q5_1 (English High Acc.)',
    kind: 'whisper_ggml',
    profile: 'stt',
    repo: 'ggerganov/whisper.cpp',
    filename: 'ggml-small.en-q5_1.bin',
    downloadUrl: hfResolveUrl('ggerganov/whisper.cpp', 'ggml-small.en-q5_1.bin'),
    sizeBytes: 190_000_000,
    minRamBytes: 4_000_000_000,
    supportsThinking: false,
    isHybridRecurrent: false,
  },
  {
    id: 'whisper-large-v3-turbo-q5_0',
    displayName: 'Whisper Large v3 Turbo Q5 (Max Accuracy)',
    kind: 'whisper_ggml',
    profile: 'stt',
    repo: 'ggerganov/whisper.cpp',
    filename: 'ggml-large-v3-turbo-q5_0.bin',
    downloadUrl: hfResolveUrl(
      'ggerganov/whisper.cpp',
      'ggml-large-v3-turbo-q5_0.bin',
    ),
    sizeBytes: 574_000_000,
    minRamBytes: 5_500_000_000,
    supportsThinking: false,
    isHybridRecurrent: false,
  },
]);

export function getModelById(id: string): ModelCatalogEntry | undefined {
  return MODEL_CATALOG.find((entry) => entry.id === id);
}

const DEFAULT_MODEL_IDS_BY_PROFILE: Record<ModelProfile, string> = {
  light: 'qwen3.5-0.8b-q4km',
  smart: 'qwen3.5-2b-q4km',
  stt: 'whisper-tiny-en-q5_1',
};

export function getDefaultModelForProfile(
  profile: ModelProfile,
): ModelCatalogEntry {
  const defaultId = DEFAULT_MODEL_IDS_BY_PROFILE[profile];
  const found = getModelById(defaultId);
  if (!found) {
    throw new Error(`Missing default model catalog entry for profile "${profile}".`);
  }
  return found;
}
