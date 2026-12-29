import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  DEFAULT_TIER0_TIMEOUT_MS,
  DEFAULT_TIER1_TIMEOUT_MS,
  DEFAULT_TIER_ORDER,
  ENGINE_CONTRACT_VERSION,
  ENGINE_PACKAGE_NAME,
  type ActionProposal,
  type ActionRegistry,
  type AppleFMAvailability,
  type DomainRuntimeContext,
  type EngineCapabilities,
  type EngineParseResult,
  type LLMProvider,
  type LocalActionEngineConfig,
  type ModelCatalogEntry,
  type ModelManager,
  type SpeechAdapter,
  type Tier2FallbackPlugin,
} from '../index';

describe('@should-be-free/local-action-engine M1 contract smoke tests', () => {
  it('exports canonical package metadata and default tier constants', () => {
    expect(ENGINE_PACKAGE_NAME).toBe('@should-be-free/local-action-engine');
    expect(ENGINE_CONTRACT_VERSION).toBe('1.0.0');
    expect(DEFAULT_TIER_ORDER).toEqual([
      'tier0_apple_fm',
      'tier1_llama_rn',
      'tier2_deterministic',
    ]);
    expect(DEFAULT_TIER0_TIMEOUT_MS).toBe(4500);
    expect(DEFAULT_TIER1_TIMEOUT_MS).toBe(8000);
  });

  it('supports arbitrary multi-tool ActionRegistry including future v2 query tool', () => {
    const registry: ActionRegistry = {
      domainName: 'expense-tracker',
      systemPromptPreamble: 'Convert natural language into structured actions.',
      tools: [
        {
          name: 'log_transactions',
          description: 'Log one or more financial transactions',
          parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                minItems: 1,
                maxItems: 8,
                items: {
                  type: 'object',
                  required: ['type', 'amount', 'description'],
                  properties: {
                    type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
                    amount: { type: 'number', minimum: 0.01 },
                    description: { type: 'string', minLength: 1 },
                    date: { type: 'string', format: 'date' },
                  },
                },
              },
            },
          },
        },
        {
          name: 'edit_transaction',
          description: 'Edit an existing transaction',
          parameters: {
            type: 'object',
            required: ['target', 'patch'],
            properties: {
              target: { type: 'object', properties: { selector: { type: 'string', enum: ['last', 'by_description'] } } },
              patch: { type: 'object', properties: { amount: { type: 'number', minimum: 0.01 } } },
            },
          },
        },
        {
          name: 'delete_transaction',
          description: 'Delete an existing transaction',
          parameters: {
            type: 'object',
            required: ['target'],
            properties: {
              target: { type: 'object', properties: { selector: { type: 'string', enum: ['last', 'by_description'] } } },
            },
          },
        },
        {
          name: 'query_transactions',
          description: 'v2 natural-language ledger query tool',
          parameters: {
            type: 'object',
            required: ['metric'],
            properties: {
              metric: { type: 'string', enum: ['sum', 'count', 'list', 'top_categories'] },
            },
          },
        },
      ],
    };

    const context: DomainRuntimeContext = {
      referenceDateIso: '2026-12-27',
      timezone: 'Asia/Kolkata',
      locale: 'en-IN',
      vocabularyHints: ['Swiggy', 'Zomato', 'UPI', 'Chai'],
      promptContextLines: ['Default currency: INR', 'Default account: UPI'],
      metadata: { defaultCurrency: 'INR' },
    };

    const proposal: ActionProposal<{ items: { amount: number }[] }> = {
      action: 'log_transactions',
      arguments: { items: [{ amount: 120 }] },
      confidence: 0.95,
      sourceTier: 'tier2_deterministic',
      rawTextSpan: 'Paid 120 for chai via UPI',
    };

    const parseResult: EngineParseResult = {
      transcript: 'Paid 120 for chai via UPI',
      proposals: [proposal],
      tierUsed: 'tier2_deterministic',
      totalLatencyMs: 3,
      trace: [
        { tier: 'tier0_apple_fm', status: 'skipped', reason: 'os_unsupported', latencyMs: 0 },
        { tier: 'tier1_llama_rn', status: 'skipped', reason: 'model_not_downloaded', latencyMs: 0 },
        { tier: 'tier2_deterministic', status: 'succeeded', latencyMs: 3 },
      ],
    };

    const catalogEntry: ModelCatalogEntry = {
      id: 'qwen3.5-0.8b-q4km',
      displayName: 'Qwen3.5 0.8B (Light Default)',
      kind: 'llm_gguf',
      profile: 'light',
      repo: 'unsloth/Qwen3.5-0.8B-GGUF',
      filename: 'Qwen3.5-0.8B-Q4_K_M.gguf',
      downloadUrl:
        'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf',
      sizeBytes: 533_000_000,
      minRamBytes: 3_500_000_000,
      supportsThinking: true,
      isHybridRecurrent: true,
    };

    const tier0Provider: LLMProvider = {
      tier: 'tier0_apple_fm',
      isAvailable: async () => ({ available: false, reason: 'os_unsupported' }),
      generate: async () => ({ ok: false, latencyMs: 1, errorCode: 'unavailable' }),
    };

    const tier2Plugin: Tier2FallbackPlugin = {
      id: 'test-deterministic-plugin',
      parse: () => [proposal],
    };

    const speechAdapter: SpeechAdapter = {
      kind: 'expo_speech_recognition',
      isAvailable: async () => true,
      start: async () => undefined,
      stop: async () => ({
        transcript: 'Paid 120 for chai',
        provider: 'expo_speech_recognition',
        durationMs: 900,
      }),
      abort: async () => undefined,
    };

    const modelManager: ModelManager = {
      getDeviceProfile: async () => ({ totalRamBytes: 6_000_000_000, recommendedProfile: 'smart' }),
      listCatalog: () => [catalogEntry],
      listInstalled: async () => [],
      download: async () => '/tmp/model.gguf',
      pauseDownload: async () => undefined,
      resumeDownload: async () => '/tmp/model.gguf',
      deleteModel: async () => undefined,
      getLocalUri: async () => null,
    };

    const appleFM: AppleFMAvailability = {
      available: false,
      status: 'os_unsupported',
      localeSupported: true,
    };

    const capabilities: EngineCapabilities = {
      appleFM,
      installedModels: [],
      activeTier: 'tier2_deterministic',
      speechProvider: 'expo_speech_recognition',
    };

    const config: LocalActionEngineConfig = {
      registry,
      tier0Provider,
      tier2Plugin,
      speechAdapters: [speechAdapter],
      modelManager,
      preferredTierOrder: [...DEFAULT_TIER_ORDER],
      tier0TimeoutMs: DEFAULT_TIER0_TIMEOUT_MS,
      tier1TimeoutMs: DEFAULT_TIER1_TIMEOUT_MS,
      lowBatteryThreshold: 0.15,
    };

    expect(config.registry.tools).toHaveLength(4);
    expect(context.locale).toBe('en-IN');
    expect(parseResult.proposals[0]?.action).toBe('log_transactions');
    expect(capabilities.activeTier).toBe('tier2_deterministic');
  });

  it('validates runtime payloads cleanly with Zod v4', () => {
    const proposalSchema = z.object({
      action: z.string().min(1),
      confidence: z.number().min(0).max(1),
      sourceTier: z.enum(['tier0_apple_fm', 'tier1_llama_rn', 'tier2_deterministic']),
    });

    const parsed = proposalSchema.parse({
      action: 'log_transactions',
      confidence: 0.9,
      sourceTier: 'tier2_deterministic',
    });

    expect(parsed.action).toBe('log_transactions');
    expect(() =>
      proposalSchema.parse({
        action: '',
        confidence: 1.5,
        sourceTier: 'tier2_deterministic',
      }),
    ).toThrow();
  });

  it('enforces zero UI, SQLite, or app dependencies in package.json', () => {
    const pkgPath = path.resolve(__dirname, '../../package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const deps = Object.keys(pkg.dependencies ?? {});
    const forbidden = [
      'react',
      'react-dom',
      'react-native',
      'expo',
      'expo-sqlite',
      'expo-router',
      'zustand',
      '@should-be-free/expense-tracker',
    ];

    for (const pkgName of forbidden) {
      expect(deps).not.toContain(pkgName);
    }
    expect(deps).toContain('zod');
  });
});
