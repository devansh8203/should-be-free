import {
  type ActionRegistry,
  type DomainRuntimeContext,
  type Tier2FallbackPlugin,
  createTestEngine,
  createTestSpeechCoordinator,
  loadLocalActionEngineModule,
  parseWithEngine,
  validateGbnfGrammar,
} from '../helpers/contractAdapters';
import {
  createFakeLlmProvider,
  createFakeSpeechAdapter,
  withOfflineNetworkGuard,
} from '../helpers/harness';

const CTX: DomainRuntimeContext = {
  referenceDateIso: '2026-03-18',
  timezone: 'Asia/Kolkata',
  locale: 'en-IN',
};

const EXPENSE_SAMPLE_REGISTRY: ActionRegistry = {
  domainName: 'expense_sample',
  systemPromptPreamble: 'Extract structured expense actions.',
  tools: [
    {
      name: 'log_transactions',
      description: 'Log expense items',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 5,
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
                amount: { type: 'number', minimum: 0.01 },
                description: { type: 'string', minLength: 1, maxLength: 80 },
              },
              required: ['type', 'amount', 'description'],
            },
          },
        },
        required: ['items'],
      },
    },
  ],
};

function createSimpleTier2(amount = 150, desc = 'chai'): Tier2FallbackPlugin {
  return {
    id: 'simple_tier2',
    parse() {
      return [
        {
          action: 'log_transactions',
          arguments: {
            items: [{ type: 'expense', amount, description: desc }],
          },
          confidence: 0.85,
          sourceTier: 'tier2_deterministic',
        },
      ];
    },
  };
}

describe('Tier 1 — F5: 3-Tier AI Pipeline Orchestrator', () => {
  it('T1-F05-01: Tier 0 (Apple FM) success short-circuits Tier 1 and Tier 2', async () => {
    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 120, description: 'chai' }],
        },
      },
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'fail', errorCode: 'should_not_run' },
    });
    let tier2Calls = 0;
    const tier2: Tier2FallbackPlugin = {
      id: 'spy_tier2',
      parse() {
        tier2Calls += 1;
        return [];
      },
    };

    const engine = createTestEngine({
      registry: EXPENSE_SAMPLE_REGISTRY,
      tier0,
      tier1,
      tier2,
    });
    const res = await parseWithEngine(engine, 'Paid 120 for chai', CTX);

    expect(res.tierUsed).toBe('tier0_apple_fm');
    expect(tier0.calls).toHaveLength(1);
    expect(tier1.calls).toHaveLength(0);
    expect(tier2Calls).toBe(0);
    expect(res.trace[0]).toMatchObject({
      tier: 'tier0_apple_fm',
      status: 'succeeded',
    });
  });

  it('T1-F05-02: cascades to Tier 1 when Tier 0 unavailable, forwarding GBNF and recording tokensPerSec', async () => {
    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: false,
      unavailableReason: 'not_ios26',
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 350, description: 'lunch' }],
        },
        tokensPerSec: 34.5,
      },
    });

    const engine = createTestEngine({
      registry: EXPENSE_SAMPLE_REGISTRY,
      tier0,
      tier1,
      tier2: createSimpleTier2(),
    });
    const res = await parseWithEngine(engine, 'Paid 350 for lunch', CTX);

    expect(res.tierUsed).toBe('tier1_llama_rn');
    expect(tier1.calls).toHaveLength(1);
    expect(validateGbnfGrammar(tier1.calls[0].gbnfGrammar).valid).toBe(true);
    expect(res.trace.some((t) => t.tier === 'tier0_apple_fm' && t.status === 'skipped')).toBe(true);
    const t1Trace = res.trace.find((t) => t.tier === 'tier1_llama_rn');
    expect(t1Trace?.status).toBe('succeeded');
    expect(t1Trace?.tokensPerSec).toBeCloseTo(34.5, 1);
  });

  it('T1-F05-03: Tier 2 zero-LLM path resolves fast (<50ms) when Tier 0 and Tier 1 are unavailable', async () => {
    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: false,
      unavailableReason: 'unsupported',
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: false,
      unavailableReason: 'model_not_downloaded',
    });

    const engine = createTestEngine({
      registry: EXPENSE_SAMPLE_REGISTRY,
      tier0,
      tier1,
      tier2: createSimpleTier2(450, 'uber'),
    });
    const res = await parseWithEngine(engine, '450 uber', CTX);

    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(res.totalLatencyMs).toBeLessThan(50);
    expect(res.proposals).toHaveLength(1);
    expect(res.trace.map((t) => `${t.tier}:${t.status}`)).toEqual(
      expect.arrayContaining([
        'tier0_apple_fm:skipped',
        'tier1_llama_rn:skipped',
        'tier2_deterministic:succeeded',
      ]),
    );
  });

  it('T1-F05-04: full 3-tier recovery chain (Tier 0 refusal -> Tier 1 invalid JSON -> Tier 2 recovery)', async () => {
    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: true,
      behavior: {
        mode: 'fail',
        errorCode: 'guardrail',
        errorMessage: 'Safety guardrail triggered',
      },
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'raw', rawText: '{ broken json' },
    });

    const engine = createTestEngine({
      registry: EXPENSE_SAMPLE_REGISTRY,
      tier0,
      tier1,
      tier2: createSimpleTier2(250, 'chai and samosa'),
    });
    const res = await parseWithEngine(engine, 'chai and samosa 250', CTX);

    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(res.proposals).toHaveLength(1);
    expect(res.trace.map((t) => `${t.tier}:${t.status}`)).toEqual([
      'tier0_apple_fm:failed',
      'tier1_llama_rn:failed',
      'tier2_deterministic:succeeded',
    ]);
  });

  it('T1-F05-05: passes deterministic inference defaults (low temperature, schema, GBNF) and propagates release() to providers', async () => {
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 99, description: 'pen' }],
        },
      },
    });
    const engine = createTestEngine({
      registry: EXPENSE_SAMPLE_REGISTRY,
      tier1,
    });
    const res = await parseWithEngine(engine, '99 pen', CTX);

    expect(res.tierUsed).toBe('tier1_llama_rn');
    expect(tier1.calls).toHaveLength(1);
    const req = tier1.calls[0];
    expect(req.systemPrompt.length).toBeGreaterThan(0);
    expect(req.userPrompt).toContain('99 pen');
    expect(
      req.temperature === undefined ||
        (req.temperature >= 0 && req.temperature <= 0.2),
    ).toBe(true);
    expect(req.jsonSchema).toBeDefined();
    expect(validateGbnfGrammar(req.gbnfGrammar).valid).toBe(true);

    const releaseFn = (engine.release ?? engine.dispose) as
      | (() => Promise<void>)
      | undefined;
    expect(typeof releaseFn).toBe('function');
    await (releaseFn as () => Promise<void>).call(engine);
    expect(tier1.releaseCount).toBeGreaterThanOrEqual(1);
  });

  it('T1-F05-06: produces telemetry-free local execution trace with zero network calls', async () => {
    await withOfflineNetworkGuard(async () => {
      const engine = createTestEngine({
        registry: EXPENSE_SAMPLE_REGISTRY,
        tier2: createSimpleTier2(100, 'bus'),
      });
      const res = await parseWithEngine(engine, '100 bus', CTX);
      const allowedKeys = new Set([
        'tier',
        'status',
        'reason',
        'latencyMs',
        'tokensPerSec',
      ]);
      for (const entry of res.trace) {
        for (const key of Object.keys(entry)) {
          expect(allowedKeys.has(key)).toBe(true);
        }
      }
    });
  });
});

describe('Tier 1 — F6: Speech Layer Coordinator & Verified Model Catalog', () => {
  it('T1-F06-01: MODEL_CATALOG includes verified Light, Smart, and Whisper HuggingFace entries', () => {
    const { MODEL_CATALOG } = loadLocalActionEngineModule();
    const ids = new Set<string>();
    for (const entry of MODEL_CATALOG) {
      expect(ids.has(entry.id)).toBe(false);
      ids.add(entry.id);
      expect(entry.downloadUrl).toMatch(/^https:\/\/huggingface\.co\//);
      expect(entry.sizeBytes).toBeGreaterThan(0);
      expect(entry.minRamBytes).toBeGreaterThan(0);
      expect(['llm_gguf', 'whisper_ggml']).toContain(entry.kind);
      expect(['light', 'smart', 'stt']).toContain(entry.profile);
    }

    const matchEntry = (pattern: RegExp) =>
      MODEL_CATALOG.some(
        (m) =>
          pattern.test(m.filename) ||
          pattern.test(m.displayName) ||
          pattern.test(m.id),
      );

    expect(matchEntry(/qwen3\.5.*0\.8b/i)).toBe(true);
    expect(matchEntry(/qwen3.*0\.6b/i)).toBe(true);
    expect(matchEntry(/functiongemma.*270m/i)).toBe(true);
    expect(matchEntry(/qwen3\.5.*2b/i)).toBe(true);
    expect(matchEntry(/qwen3.*1\.7b/i)).toBe(true);
    expect(matchEntry(/qwen2\.5.*1\.5b/i)).toBe(true);
    expect(matchEntry(/ggml-tiny\.en-q5_1\.bin/i)).toBe(true);
    expect(matchEntry(/ggml-tiny\.en\.bin/i)).toBe(true);
  });

  it('T1-F06-02: recommendDeviceProfile maps 2 GB -> tier2_only, 4 GB -> light, 6/8 GB -> smart', () => {
    const { recommendDeviceProfile } = loadLocalActionEngineModule();
    const GiB = 1024 ** 3;
    expect(recommendDeviceProfile(2 * GiB)).toBe('tier2_only');
    expect(recommendDeviceProfile(4 * GiB)).toBe('light');
    expect(recommendDeviceProfile(6 * GiB)).toBe('smart');
    expect(recommendDeviceProfile(8 * GiB)).toBe('smart');
  });

  it('T1-F06-03: SpeechCoordinator prefers OS offline STT, forwards locale/contextualStrings, and streams partials', async () => {
    const osStt = createFakeSpeechAdapter({
      kind: 'expo_speech_recognition',
      available: true,
      partials: ['Paid 120', 'Paid 120 for chai'],
      transcript: 'Paid 120 for chai via UPI',
      durationMs: 1450,
    });
    const whisper = createFakeSpeechAdapter({
      kind: 'whisper_rn',
      available: true,
      transcript: 'whisper should not run',
    });

    const coordinator = createTestSpeechCoordinator([osStt, whisper]);
    const partials: string[] = [];
    await coordinator.start({
      locale: 'en-IN',
      preferOffline: true,
      contextualStrings: ['UPI', 'Swiggy'],
      onPartialResult: (t) => partials.push(t),
    });
    const stopped = await coordinator.stop();

    expect(stopped.provider).toBe('expo_speech_recognition');
    expect(stopped.transcript).toBe('Paid 120 for chai via UPI');
    expect(stopped.durationMs).toBeGreaterThan(0);
    expect(partials).toEqual(['Paid 120', 'Paid 120 for chai']);
    expect(osStt.startCalls[0].locale).toBe('en-IN');
    expect(osStt.startCalls[0].preferOffline).toBe(true);
    expect(osStt.startCalls[0].contextualStrings).toEqual(['UPI', 'Swiggy']);
    expect(whisper.startCalls).toHaveLength(0);
  });

  it('T1-F06-04: SpeechCoordinator falls back automatically to whisper_rn when OS offline STT unavailable', async () => {
    const osStt = createFakeSpeechAdapter({
      kind: 'expo_speech_recognition',
      available: false,
    });
    const whisper = createFakeSpeechAdapter({
      kind: 'whisper_rn',
      available: true,
      transcript: 'Paid 280 for dosa via UPI',
      durationMs: 2050,
    });

    const coordinator = createTestSpeechCoordinator([osStt, whisper]);
    await coordinator.start({ locale: 'en-IN', preferOffline: true });
    const stopped = await coordinator.stop();

    expect(stopped.provider).toBe('whisper_rn');
    expect(stopped.transcript).toBe('Paid 280 for dosa via UPI');
    expect(stopped.durationMs).toBeGreaterThan(0);
    expect(osStt.startCalls).toHaveLength(0);
    expect(whisper.startCalls).toHaveLength(1);
  });

  it('T1-F06-05: Qwen3/3.5 and Whisper catalog entries declare valid extensions and thinking metadata', () => {
    const { MODEL_CATALOG } = loadLocalActionEngineModule();
    const llmEntries = MODEL_CATALOG.filter((m) => m.kind === 'llm_gguf');
    const sttEntries = MODEL_CATALOG.filter((m) => m.kind === 'whisper_ggml');
    expect(llmEntries.length).toBeGreaterThanOrEqual(6);
    expect(sttEntries.length).toBeGreaterThanOrEqual(2);

    for (const llm of llmEntries) {
      expect(llm.filename.endsWith('.gguf')).toBe(true);
    }
    for (const stt of sttEntries) {
      expect(stt.filename.endsWith('.bin')).toBe(true);
    }
    const qwen3Entries = llmEntries.filter((m) => /qwen3/i.test(m.filename));
    expect(qwen3Entries.length).toBeGreaterThanOrEqual(2);
    expect(qwen3Entries.some((m) => m.supportsThinking === true)).toBe(true);
  });
});
