import {
  AppleFMProvider,
  LlamaRnProvider,
  OsSttSpeechAdapter,
  WhisperRnSpeechAdapter,
  createLocalActionEngine,
  type ActionRegistry,
  type DomainRuntimeContext,
  type LLMProvider,
  type SpeechAdapter,
  type Tier2FallbackPlugin,
} from '../index';

const expenseRegistry: ActionRegistry = {
  domainName: 'expense-tracker',
  systemPromptPreamble: 'Extract structured expense actions.',
  tools: [
    {
      name: 'log_transactions',
      description: 'Log transactions',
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
              additionalProperties: false,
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
  ],
};

const baseContext: DomainRuntimeContext = {
  referenceDateIso: '2026-12-27',
  timezone: 'Asia/Kolkata',
  locale: 'en-IN',
  vocabularyHints: ['Chai', 'UPI'],
};

describe('Providers and LocalActionEngine 3-tier orchestrator', () => {
  it('AppleFMProvider enforces privateCloudCompute=false, timeout guard, and silent error mapping', async () => {
    let seenPcc: boolean | undefined;
    const provider = new AppleFMProvider({
      client: {
        checkAvailability: async () => ({
          available: true,
          status: 'available',
          localeSupported: true,
        }),
        generate: async (req) => {
          seenPcc = req.privateCloudCompute;
          return {
            ok: false,
            latencyMs: 12,
            errorCode: 'guardrail_violation',
            errorMessage: 'Blocked by safety filter',
          };
        },
      },
    });

    expect(await provider.isAvailable()).toEqual({ available: true });
    const res = await provider.generate({
      systemPrompt: 'sys',
      userPrompt: 'user',
      jsonSchema: { type: 'object' },
      gbnfGrammar: 'root ::= "{}"',
    });
    expect(seenPcc).toBe(false);
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('guardrail_violation');

    // Timeout guard clears cleanly
    let cancelCalled = false;
    const hangingProvider = new AppleFMProvider({
      client: {
        checkAvailability: async () => ({
          available: true,
          status: 'available',
          localeSupported: true,
        }),
        generate: () => new Promise(() => undefined),
        cancel: async () => {
          cancelCalled = true;
        },
      },
    });

    const timeoutRes = await hangingProvider.generate({
      systemPrompt: 'sys',
      userPrompt: 'user',
      jsonSchema: { type: 'object' },
      gbnfGrammar: 'root ::= "{}"',
      timeoutMs: 15,
    });
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.errorCode).toBe('timeout');
    expect(cancelCalled).toBe(true);
  });

  it('LlamaRnProvider retries GPU->CPU once, invokes clearCache(true), and sets state_cache_budget_mb=0', async () => {
    const initCalls: number[] = [];
    const clearCacheCalls: boolean[] = [];
    let enableThinkingVal: boolean | undefined;
    let gpuFallbackInvoked = false;
    let released = false;

    const provider = new LlamaRnProvider({
      getModelUri: () => '/models/qwen3.5-0.8b.gguf',
      onGpuFallback: () => {
        gpuFallbackInvoked = true;
      },
      recommendedStopTokens: ['<|im_end|>'],
      bindings: {
        initLlama: async (params) => {
          initCalls.push(params.n_gpu_layers);
          expect(params.n_ctx).toBe(1024);
          expect(params.n_parallel).toBe(1);
          expect(params.n_batch).toBe(512);
          expect(params.flash_attn_type).toBe('auto');
          expect(params.cache_type_k).toBe('q8_0');
          expect(params.cache_type_v).toBe('q8_0');
          expect(params.use_mmap).toBe(true);
          expect(params.use_mlock).toBe(false);
          expect(params.state_cache_budget_mb).toBe(0);

          if (params.n_gpu_layers > 0) {
            throw new Error('OpenCL init failed');
          }
          return {
            clearCache: async (clearData = false) => {
              clearCacheCalls.push(clearData);
            },
            completion: async (comp) => {
              enableThinkingVal = comp.enable_thinking;
              return {
                text: '{"actions":[{"action":"log_transactions","arguments":{"items":[{"type":"expense","amount":120,"description":"chai"}]}}]}',
                timings: { predicted_per_second: 24.5 },
              };
            },
            release: async () => {
              released = true;
            },
          };
        },
      },
    });

    const gen = await provider.generate({
      systemPrompt: 'sys',
      userPrompt: '120 chai',
      jsonSchema: { type: 'object' },
      gbnfGrammar: 'root ::= "{}"',
    });

    expect(gen.ok).toBe(true);
    expect(gen.tokensPerSec).toBe(24.5);
    expect(initCalls).toEqual([99, 0]);
    expect(gpuFallbackInvoked).toBe(true);
    expect(provider.isGpuDisabled()).toBe(true);
    expect(clearCacheCalls).toEqual([true]);
    expect(enableThinkingVal).toBe(false);

    await provider.release();
    expect(released).toBe(true);
  });

  it('skips clearCache when skipClearCache is enabled and preloads context cleanly', async () => {
    const clearCacheCalls: boolean[] = [];
    let initCalls = 0;

    const provider = new LlamaRnProvider({
      getModelUri: () => '/models/functiongemma-270m-it-Q4_K_M.gguf',
      skipClearCache: true,
      bindings: {
        initLlama: async () => {
          initCalls += 1;
          return {
            clearCache: async (clearData = false) => {
              clearCacheCalls.push(clearData);
            },
            completion: async () => ({
              text: '{"actions":[{"action":"log_transactions","arguments":{"items":[{"type":"expense","amount":50,"description":"tea"}]}}]}',
            }),
            release: async () => undefined,
          };
        },
      },
    });

    await provider.preload();
    expect(initCalls).toBe(1);

    const gen = await provider.generate({
      systemPrompt: 'sys',
      userPrompt: '50 tea',
      jsonSchema: { type: 'object' },
      gbnfGrammar: 'root ::= "{}"',
    });

    expect(gen.ok).toBe(true);
    expect(initCalls).toBe(1);
    expect(clearCacheCalls).toEqual([]);
  });

  it('wraps OS STT and Whisper speech bindings cleanly without native imports', async () => {
    const listeners = new Map<string, ((ev: unknown) => void)[]>();
    const osAdapter = new OsSttSpeechAdapter({
      bindings: {
        isRecognitionAvailable: () => true,
        getSupportedLocales: () => ({ locales: ['en-US'], installedLocales: ['en-IN'] }),
        start: () => {
          for (const fn of listeners.get('result') ?? []) {
            fn({ results: [{ transcript: '60 auto' }], isFinal: true });
          }
        },
        stop: () => {
          for (const fn of listeners.get('end') ?? []) {
            fn(undefined);
          }
        },
        abort: () => undefined,
        addListener: (event, cb) => {
          const list = listeners.get(event) ?? [];
          list.push(cb as (ev: unknown) => void);
          listeners.set(event, list);
          return { remove: () => undefined };
        },
      },
    });

    expect(await osAdapter.isAvailable('en-IN')).toBe(true);
    await osAdapter.start({ locale: 'en-IN', preferOffline: true });
    const osResult = await osAdapter.stop();
    expect(osResult.transcript).toBe('60 auto');

    const whisperAdapter = new WhisperRnSpeechAdapter({
      bindings: {
        getModelUri: () => '/models/ggml-tiny.en-q5_1.bin',
        initWhisper: async (opts) => {
          expect(opts.useGpu).toBe(true);
          return {
            transcribe: async (_path, tOpts) => {
              expect(tOpts.audioCtx).toBe('auto');
              expect(tOpts.language).toBe('en');
              return { result: '  120 chai  ' };
            },
          };
        },
        recorder: {
          isAvailable: () => true,
          startRecording: async () => undefined,
          stopRecording: async () => ({ audioPath: '/tmp/rec.wav', durationMs: 950 }),
        },
      },
    });

    expect(await whisperAdapter.isAvailable('en-IN')).toBe(true);
    await whisperAdapter.start({ locale: 'en-IN', contextualStrings: ['chai'] });
    const wRes = await whisperAdapter.stop();
    expect(wRes).toEqual({
      transcript: '120 chai',
      provider: 'whisper_rn',
      durationMs: 950,
    });
  });

  it('cascades Tier 0 -> Tier 1 -> Tier 2, enforces low-battery gate, and avoids network calls', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');

    const tier0Refusal: LLMProvider = {
      tier: 'tier0_apple_fm',
      isAvailable: async () => ({ available: true }),
      generate: async () => ({
        ok: false,
        latencyMs: 5,
        errorCode: 'refusal',
        errorMessage: 'Refused',
      }),
    };

    let tier1Calls = 0;
    const tier1Valid: LLMProvider = {
      tier: 'tier1_llama_rn',
      isAvailable: async () => ({ available: true }),
      generate: async () => {
        tier1Calls++;
        return {
          ok: true,
          latencyMs: 18,
          tokensPerSec: 30,
          rawText:
            '{"actions":[{"action":"log_transactions","arguments":{"items":[{"type":"expense","amount":120,"description":"chai"}]}}]}',
        };
      },
    };

    const tier2Plugin: Tier2FallbackPlugin = {
      id: 'test-tier2',
      parse: () => [
        {
          action: 'log_transactions',
          arguments: { items: [{ type: 'expense', amount: 120, description: 'chai' }] },
          confidence: 0.85,
          sourceTier: 'tier2_deterministic',
        },
      ],
    };

    // Normal battery: Tier 0 fails -> Tier 1 succeeds
    const engineNormal = createLocalActionEngine({
      registry: expenseRegistry,
      tier0Provider: tier0Refusal,
      tier1Provider: tier1Valid,
      tier2Plugin,
      batteryLevelProvider: () => 0.8,
      lowBatteryThreshold: 0.15,
    });

    const normalRes = await engineNormal.parseText('120 chai', baseContext);
    expect(normalRes.tierUsed).toBe('tier1_llama_rn');
    expect(normalRes.trace.map((t) => [t.tier, t.status])).toEqual([
      ['tier0_apple_fm', 'failed'],
      ['tier1_llama_rn', 'succeeded'],
    ]);
    expect(tier1Calls).toBe(1);

    // Low battery (< 0.15): skips Tier 1 with reason 'low_battery' -> Tier 2 succeeds
    const engineLowBat = createLocalActionEngine({
      registry: expenseRegistry,
      tier0Provider: tier0Refusal,
      tier1Provider: tier1Valid,
      tier2Plugin,
      batteryLevelProvider: () => 0.1,
      lowBatteryThreshold: 0.15,
    });

    const lowBatRes = await engineLowBat.parseText('120 chai', baseContext);
    expect(lowBatRes.tierUsed).toBe('tier2_deterministic');
    expect(lowBatRes.trace[1]).toMatchObject({
      tier: 'tier1_llama_rn',
      status: 'skipped',
      reason: 'low_battery',
    });
    expect(tier1Calls).toBe(1); // Never called when battery is low!

    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('supports voice capture -> parseText bridge, cancel() without open handles, and v2 query_transactions extensibility', async () => {
    const speechAdapter: SpeechAdapter = {
      kind: 'expo_speech_recognition',
      isAvailable: async () => true,
      start: async () => undefined,
      stop: async () => ({
        transcript: 'how much did I spend this week',
        provider: 'expo_speech_recognition',
        durationMs: 1100,
      }),
      abort: async () => undefined,
    };

    const v2Registry: ActionRegistry = {
      domainName: 'expense-tracker-v2',
      systemPromptPreamble: 'Log or query transactions.',
      tools: [
        ...expenseRegistry.tools,
        {
          name: 'query_transactions',
          description: 'Query transactions',
          parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['metric'],
            properties: {
              metric: {
                type: 'string',
                enum: ['sum', 'count', 'list', 'top_categories'],
              },
            },
          },
        },
      ],
    };

    const hangingTier1: LLMProvider = {
      tier: 'tier1_llama_rn',
      isAvailable: async () => ({ available: true }),
      generate: () => new Promise(() => undefined),
      cancel: async () => undefined,
    };

    const v2Plugin: Tier2FallbackPlugin = {
      id: 'v2-plugin',
      parse: () => [
        {
          action: 'query_transactions',
          arguments: { metric: 'sum' },
          confidence: 0.9,
          sourceTier: 'tier2_deterministic',
        },
      ],
    };

    const engine = createLocalActionEngine({
      registry: v2Registry,
      tier1Provider: hangingTier1,
      tier2Plugin: v2Plugin,
      speechAdapters: [speechAdapter],
      tier1TimeoutMs: 5000,
    });

    await engine.warmup();
    const caps = await engine.getCapabilities();
    expect(caps.speechProvider).toBe('expo_speech_recognition');

    await engine.startVoiceCapture(baseContext);
    const parsePromise = engine.stopVoiceCaptureAndParse(baseContext);

    // Wait a tick so Tier 1 timer is armed, then cancel cleanly
    await new Promise((resolve) => setTimeout(resolve, 10));
    await engine.cancel();

    const voiceResult = await parsePromise;
    expect(voiceResult.transcript).toBe('how much did I spend this week');
    expect(voiceResult.tierUsed).toBe('tier2_deterministic');
    expect(voiceResult.proposals[0].action).toBe('query_transactions');

    await engine.releaseResources();
  });

  it('does not start Tier 1 after engine.cancel() is invoked during Tier 0, while allowing subsequent parseText calls', async () => {
    let tier0GenerateCount = 0;
    let tier1AvailableCalled = false;
    let tier1GenerateCalled = false;

    const tier0: LLMProvider = {
      tier: 'tier0_apple_fm',
      isAvailable: async () => ({ available: true }),
      generate: async () => {
        tier0GenerateCount++;
        if (tier0GenerateCount === 1) {
          return new Promise(() => undefined);
        }
        return {
          ok: true,
          latencyMs: 5,
          rawText:
            '{"actions":[{"action":"log_transactions","arguments":{"items":[{"type":"expense","amount":50,"description":"chai"}]}}]}',
        };
      },
      cancel: async () => undefined,
    };

    const tier1: LLMProvider = {
      tier: 'tier1_llama_rn',
      isAvailable: async () => {
        tier1AvailableCalled = true;
        return { available: true };
      },
      generate: async () => {
        tier1GenerateCalled = true;
        return {
          ok: true,
          latencyMs: 10,
          rawText:
            '{"actions":[{"action":"log_transactions","arguments":{"items":[{"type":"expense","amount":99,"description":"wrong"}]}}]}',
        };
      },
      cancel: async () => undefined,
    };

    const tier2Plugin: Tier2FallbackPlugin = {
      id: 'tier2-fallback',
      parse: () => [
        {
          action: 'log_transactions',
          arguments: { items: [{ type: 'expense', amount: 50, description: 'chai' }] },
          confidence: 0.8,
          sourceTier: 'tier2_deterministic',
        },
      ],
    };

    const engine = createLocalActionEngine({
      registry: expenseRegistry,
      tier0Provider: tier0,
      tier1Provider: tier1,
      tier2Plugin,
      tier0TimeoutMs: 5000,
    });

    const p = engine.parseText('50 chai', baseContext);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await engine.cancel();
    const cancelledRes = await p;

    expect(tier1AvailableCalled).toBe(false);
    expect(tier1GenerateCalled).toBe(false);
    expect(cancelledRes.trace).toEqual([
      expect.objectContaining({
        tier: 'tier0_apple_fm',
        status: 'failed',
        reason: 'cancelled',
      }),
      {
        tier: 'tier1_llama_rn',
        status: 'skipped',
        reason: 'cancelled',
        latencyMs: 0,
      },
      expect.objectContaining({
        tier: 'tier2_deterministic',
        status: 'succeeded',
      }),
    ]);

    // Subsequent parseText after cancel() must operate normally
    const nextRes = await engine.parseText('50 chai', baseContext);
    expect(nextRes.tierUsed).toBe('tier0_apple_fm');
  });

  it('settles standalone AppleFMProvider.generate() and LlamaRnProvider.generate() immediately on cancel()', async () => {
    const appleProvider = new AppleFMProvider({
      client: {
        checkAvailability: async () => ({
          available: true,
          status: 'available',
          localeSupported: true,
        }),
        generate: () => new Promise(() => undefined),
        cancel: async () => undefined,
      },
      defaultTimeoutMs: 5000,
    });

    const appleGen = appleProvider.generate({
      systemPrompt: 'sys',
      userPrompt: 'u',
      jsonSchema: { type: 'object' },
      gbnfGrammar: 'root ::= "{}"',
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await appleProvider.cancel();
    const appleRes = await appleGen;
    expect(appleRes).toMatchObject({
      ok: false,
      errorCode: 'cancelled',
      errorMessage: 'Cancelled',
    });
    expect(appleRes.latencyMs).toBeGreaterThanOrEqual(0);

    const llamaProvider = new LlamaRnProvider({
      getModelUri: () => '/models/test.gguf',
      defaultTimeoutMs: 5000,
      bindings: {
        initLlama: async () => ({
          clearCache: async () => undefined,
          completion: () => new Promise(() => undefined),
          stopCompletion: async () => undefined,
          release: async () => undefined,
        }),
      },
    });

    const llamaGen = llamaProvider.generate({
      systemPrompt: 'sys',
      userPrompt: 'u',
      jsonSchema: { type: 'object' },
      gbnfGrammar: 'root ::= "{}"',
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await llamaProvider.cancel();
    const llamaRes = await llamaGen;
    expect(llamaRes).toMatchObject({
      ok: false,
      errorCode: 'cancelled',
      errorMessage: 'Cancelled',
    });
    expect(llamaRes.latencyMs).toBeGreaterThanOrEqual(0);
    await llamaProvider.release();
  });
});
