import {
  type ActionRegistry,
  type DomainRuntimeContext,
  type Tier2FallbackPlugin,
  createTestEngine,
  createTestSpeechCoordinator,
  expectRejectsOrFails,
  loadLocalActionEngineModule,
  parseWithEngine,
} from '../helpers/contractAdapters';
import {
  createFakeLlmProvider,
  createFakeSpeechAdapter,
} from '../helpers/harness';

const CTX: DomainRuntimeContext = {
  referenceDateIso: '2026-03-18',
  timezone: 'Asia/Kolkata',
  locale: 'en-IN',
};

const REGISTRY: ActionRegistry = {
  domainName: 'pipeline_edge_expenses',
  systemPromptPreamble: 'Extract structured expenses.',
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

const TIER2_SAFE: Tier2FallbackPlugin = {
  id: 'tier2_safe',
  parse() {
    return [
      {
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 220, description: 'safe fallback' }],
        },
        confidence: 0.85,
        sourceTier: 'tier2_deterministic',
      },
    ];
  },
};

describe('Tier 2 — F5: 3-Tier AI Pipeline Orchestrator Edge & Negative Cases', () => {
  it('T2-F05-01: silently cascades on Tier 0 Apple FM guardrail and refusal errors', async () => {
    for (const code of ['guardrail', 'refusal']) {
      const tier0 = createFakeLlmProvider({
        tier: 'tier0_apple_fm',
        available: true,
        behavior: {
          mode: 'fail',
          errorCode: code,
          errorMessage: `Apple FM ${code} triggered`,
        },
      });
      const tier1 = createFakeLlmProvider({
        tier: 'tier1_llama_rn',
        available: true,
        behavior: {
          mode: 'succeed',
          action: 'log_transactions',
          arguments: {
            items: [{ type: 'expense', amount: 850, description: 'kitchen knife' }],
          },
        },
      });

      const engine = createTestEngine({
        registry: REGISTRY,
        tier0,
        tier1,
        tier2: TIER2_SAFE,
      });
      const res = await parseWithEngine(engine, 'Paid 850 for kitchen knife', CTX);

      expect(res.tierUsed).toBe('tier1_llama_rn');
      expect(res.proposals).toHaveLength(1);
      expect(res.trace[0].tier).toBe('tier0_apple_fm');
      expect(res.trace[0].status).toBe('failed');
      expect((res.trace[0].reason ?? '').toLowerCase()).toMatch(/guardrail|refusal/);
    }
  });

  it('T2-F05-02: silently cascades to Tier 1 on Tier 0 unsupported_locale or unavailable state', async () => {
    const tier0Locale = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: true,
      behavior: { mode: 'fail', errorCode: 'unsupported_locale' },
    });
    const tier1A = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 180, description: 'masala dosa' }],
        },
      },
    });
    const resA = await parseWithEngine(
      createTestEngine({
        registry: REGISTRY,
        tier0: tier0Locale,
        tier1: tier1A,
        tier2: TIER2_SAFE,
      }),
      '180 masala dosa',
      CTX,
    );
    expect(resA.tierUsed).toBe('tier1_llama_rn');

    const tier0Unavail = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: false,
      unavailableReason: 'model_not_ready',
    });
    const tier1B = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 180, description: 'masala dosa' }],
        },
      },
    });
    const resB = await parseWithEngine(
      createTestEngine({
        registry: REGISTRY,
        tier0: tier0Unavail,
        tier1: tier1B,
        tier2: TIER2_SAFE,
      }),
      '180 masala dosa',
      CTX,
    );
    expect(resB.tierUsed).toBe('tier1_llama_rn');
    expect(resB.trace[0].status).toBe('skipped');
  });

  it('T2-F05-03: Tier 0 timeout triggers cancellation and cleanly falls back to Tier 1/Tier 2', async () => {
    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: true,
      behavior: { mode: 'delay_timeout', delayMs: 2500 },
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 300, description: 'cab' }],
        },
      },
    });

    const engine = createTestEngine({
      registry: REGISTRY,
      tier0,
      tier1,
      tier2: TIER2_SAFE,
      tier0TimeoutMs: 120,
    });

    const start = performance.now();
    let res: Awaited<ReturnType<typeof parseWithEngine>>;
    try {
      res = await parseWithEngine(engine, '300 cab', CTX);
      const elapsedMs = performance.now() - start;

      // Must abort well before the 2500ms fake provider delay and invoke provider cancel()
      expect(elapsedMs).toBeLessThan(1500);
      expect(tier0.cancelCount).toBeGreaterThanOrEqual(1);
      expect(res.tierUsed).toBe('tier1_llama_rn');
      expect(res.proposals).toHaveLength(1);
      const t0Trace = res.trace.find((t) => t.tier === 'tier0_apple_fm');
      expect(t0Trace?.status).toBe('failed');
      expect((t0Trace?.reason ?? '').toLowerCase()).toMatch(/timeout|cancel/);
    } finally {
      await tier0.cancel?.();
    }
  });

  it('T2-F05-04: Tier 1 timeout triggers cancellation (<1500ms) and conversational non-JSON refusal both fall back safely to Tier 2', async () => {
    const tier1Timeout = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'delay_timeout', delayMs: 2500 },
    });
    const start = performance.now();
    try {
      const res1 = await parseWithEngine(
        createTestEngine({
          registry: REGISTRY,
          tier1: tier1Timeout,
          tier2: TIER2_SAFE,
          tier1TimeoutMs: 120,
        }),
        '220 tea',
        CTX,
      );
      const elapsedMs = performance.now() - start;

      expect(elapsedMs).toBeLessThan(1500);
      expect(tier1Timeout.cancelCount).toBeGreaterThanOrEqual(1);
      expect(res1.tierUsed).toBe('tier2_deterministic');
      expect(res1.proposals).toHaveLength(1);
      const t1Trace = res1.trace.find((t) => t.tier === 'tier1_llama_rn');
      expect(t1Trace?.status).toBe('failed');
      expect((t1Trace?.reason ?? '').toLowerCase()).toMatch(/timeout|cancel/);
    } finally {
      await tier1Timeout.cancel?.();
    }

    const tier1Text = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'raw', rawText: 'I cannot help with that request.' },
    });
    const res2 = await parseWithEngine(
      createTestEngine({
        registry: REGISTRY,
        tier1: tier1Text,
        tier2: TIER2_SAFE,
      }),
      '220 tea',
      CTX,
    );
    expect(res2.tierUsed).toBe('tier2_deterministic');
    expect(res2.proposals).toHaveLength(1);
    expect(
      res2.trace.some((t) => t.tier === 'tier1_llama_rn' && t.status === 'failed'),
    ).toBe(true);
  });

  it('T2-F05-05: low-battery / power-saver gating skips heavy LLM tiers and resolves directly via Tier 2', async () => {
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 999, description: 'should_skip' }],
        },
      },
    });
    const engine = createTestEngine({
      registry: REGISTRY,
      tier1,
      tier2: TIER2_SAFE,
      lowBattery: true,
    });

    const res = await parseWithEngine(
      engine,
      '220 snacks',
      {
        ...CTX,
        metadata: { lowBattery: true, batteryLevel: 0.1 },
      },
      { lowBattery: true },
    );

    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(tier1.calls).toHaveLength(0);
    expect(
      res.trace.some((t) => t.tier === 'tier1_llama_rn' && t.status === 'skipped'),
    ).toBe(true);
  });

  it('T2-F05-06: recovers cleanly when Tier 0 throws synchronously/async and Tier 1 rejects with OOM', async () => {
    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: true,
      behavior: { mode: 'throw', error: new Error('Native bridge crashed') },
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'throw', error: new Error('Out of memory') },
    });
    const engine = createTestEngine({
      registry: REGISTRY,
      tier0,
      tier1,
      tier2: TIER2_SAFE,
    });

    const res = await parseWithEngine(engine, '220 lunch', CTX);
    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(res.proposals).toHaveLength(1);
    expect(res.trace.filter((t) => t.status === 'failed')).toHaveLength(2);
  });
});

describe('Tier 2 — F6: Speech Coordinator & Model Catalog Edge & Negative Cases', () => {
  it('T2-F06-01: recommendDeviceProfile handles null, 0, and negative RAM without throwing', () => {
    const { recommendDeviceProfile } = loadLocalActionEngineModule();
    for (const ram of [null, 0, -1, -4096]) {
      const profile = recommendDeviceProfile(ram);
      expect(['tier2_only', 'light']).toContain(profile);
    }
  });

  it('T2-F06-02: recommendDeviceProfile progresses monotonically across exact RAM tier boundaries', () => {
    const { recommendDeviceProfile } = loadLocalActionEngineModule();
    const GiB = 1024 ** 3;
    const rank: Record<string, number> = {
      tier2_only: 0,
      light: 1,
      smart: 2,
    };

    const probes = [2, 3, 3.5, 4, 5, 5.5, 6, 8, 12];
    const ranks = probes.map((gb) => rank[recommendDeviceProfile(gb * GiB)]);
    for (let i = 1; i < ranks.length; i += 1) {
      expect(ranks[i]).toBeGreaterThanOrEqual(ranks[i - 1]);
    }
    expect(recommendDeviceProfile(4 * GiB)).toBe('light');
    expect(recommendDeviceProfile(6 * GiB)).toBe('smart');
  });

  it('T2-F06-03: SpeechCoordinator rejects cleanly when zero offline speech adapters are available', async () => {
    const osStt = createFakeSpeechAdapter({
      kind: 'expo_speech_recognition',
      available: false,
    });
    const whisper = createFakeSpeechAdapter({
      kind: 'whisper_rn',
      available: false,
    });
    const coordinator = createTestSpeechCoordinator([osStt, whisper]);

    await expectRejectsOrFails(() =>
      coordinator.start({ locale: 'en-IN', preferOffline: true }),
    );
  });

  it('T2-F06-04: mid-capture abort() cleans up active adapter and allows subsequent start/stop capture', async () => {
    const osStt = createFakeSpeechAdapter({
      kind: 'expo_speech_recognition',
      available: true,
      transcript: 'Paid 100 for tea',
    });
    const coordinator = createTestSpeechCoordinator([osStt]);

    await coordinator.start({ locale: 'en-IN', preferOffline: true });
    await coordinator.abort();
    expect(osStt.abortCount).toBe(1);

    await coordinator.start({ locale: 'en-IN', preferOffline: true });
    const stopped = await coordinator.stop();
    expect(stopped.transcript).toBe('Paid 100 for tea');
  });

  it('T2-F06-05: OS STT runtime start() failure cascades to whisper_rn fallback cleanly', async () => {
    const osStt = createFakeSpeechAdapter({
      kind: 'expo_speech_recognition',
      available: true,
      startError: new Error('Offline en-IN speech pack missing'),
    });
    const whisper = createFakeSpeechAdapter({
      kind: 'whisper_rn',
      available: true,
      transcript: 'Paid 320 for uber via cash',
      durationMs: 1800,
    });
    const coordinator = createTestSpeechCoordinator([osStt, whisper]);

    await coordinator.start({ locale: 'en-IN', preferOffline: true });
    const stopped = await coordinator.stop();
    expect(stopped.provider).toBe('whisper_rn');
    expect(stopped.transcript).toBe('Paid 320 for uber via cash');
  });
});
