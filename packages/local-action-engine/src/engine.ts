import {
  DEFAULT_TIER0_TIMEOUT_MS,
  DEFAULT_TIER1_TIMEOUT_MS,
  DEFAULT_TIER_ORDER,
} from './constants';
import {
  compileActionRegistryToRootSchema,
  compileSchemaToGbnf,
} from './gbnf';
import { createSpeechCoordinator, type SpeechCoordinator } from './speech';
import type {
  ActionProposal,
  ActionRegistry,
  AppleFMAvailability,
  AppleFMAvailabilityStatus,
  DomainRuntimeContext,
  EngineCapabilities,
  EngineParseResult,
  InferenceTier,
  JsonSchema,
  LLMProvider,
  LLMProviderRequest,
  LLMProviderResponse,
  LocalActionEngine,
  LocalActionEngineConfig,
  TierAttemptTrace,
  VoiceCaptureCallbacks,
} from './types';
import {
  validateAndNormalizeEngineOutput,
  validateJsonAgainstSchema,
} from './validation';

const VALID_APPLE_FM_STATUSES: ReadonlySet<AppleFMAvailabilityStatus> = new Set([
  'available',
  'device_not_eligible',
  'apple_intelligence_not_enabled',
  'model_not_ready',
  'os_unsupported',
]);

interface PendingTimeoutEntry {
  timer: ReturnType<typeof setTimeout>;
  cancelResolve: (response: LLMProviderResponse) => void;
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function buildSystemPrompt(
  registry: ActionRegistry,
  context: DomainRuntimeContext,
): string {
  const lines: string[] = [
    registry.systemPromptPreamble,
    `Domain: ${registry.domainName}`,
    `Reference date: ${context.referenceDateIso}`,
    `Timezone: ${context.timezone}`,
    `Locale: ${context.locale}`,
  ];

  if (context.promptContextLines && context.promptContextLines.length > 0) {
    lines.push('Context:');
    for (const ctxLine of context.promptContextLines) {
      lines.push(`- ${ctxLine}`);
    }
  }

  lines.push('Available tools:');
  for (const tool of registry.tools) {
    lines.push(`- ${tool.name}: ${tool.description}`);
    if (tool.examples && tool.examples.length > 0) {
      const sample = tool.examples[0];
      lines.push(
        `  Example "${sample.input}" -> ${JSON.stringify(sample.output)}`,
      );
    }
  }

  lines.push(
    'Respond ONLY with valid JSON matching { "actions": [{ "action": "<tool_name>", "arguments": { ... } }] }.',
  );
  return lines.join('\n');
}

export class LocalActionEngineImpl implements LocalActionEngine {
  private readonly config: LocalActionEngineConfig;
  private readonly rootSchema: JsonSchema;
  private readonly gbnfGrammar: string;
  private readonly speechCoordinator: SpeechCoordinator;
  private readonly pendingTimeouts = new Set<PendingTimeoutEntry>();
  private cancelEpoch = 0;

  constructor(config: LocalActionEngineConfig) {
    this.config = config;
    this.rootSchema = compileActionRegistryToRootSchema(config.registry);
    this.gbnfGrammar = compileSchemaToGbnf(this.rootSchema);
    this.speechCoordinator = createSpeechCoordinator(
      config.speechAdapters ?? [],
    );
  }

  public getCompiledRootSchema(): JsonSchema {
    return this.rootSchema;
  }

  public getCompiledGbnfGrammar(): string {
    return this.gbnfGrammar;
  }

  public async parseText(
    input: string,
    context: DomainRuntimeContext,
  ): Promise<EngineParseResult> {
    const overallStart = Date.now();
    const startCancelEpoch = this.cancelEpoch;
    const isCancelled = (): boolean => this.cancelEpoch !== startCancelEpoch;
    const tierOrder = this.config.preferredTierOrder ?? DEFAULT_TIER_ORDER;
    const trace: TierAttemptTrace[] = [];
    const warnings: string[] = [];

    const systemPrompt = buildSystemPrompt(this.config.registry, context);
    const userPrompt = input.trim();
    if (userPrompt.length === 0) {
      return {
        transcript: input,
        proposals: [],
        tierUsed: tierOrder[tierOrder.length - 1] ?? 'tier2_deterministic',
        totalLatencyMs: Math.max(0, Date.now() - overallStart),
        trace,
      };
    }

    for (const tier of tierOrder) {
      if (tier === 'tier0_apple_fm') {
        if (isCancelled()) {
          trace.push({
            tier: 'tier0_apple_fm',
            status: 'skipped',
            reason: 'cancelled',
            latencyMs: 0,
          });
          continue;
        }
        const result = await this.tryLlmTier(
          'tier0_apple_fm',
          this.config.tier0Provider,
          this.config.tier0TimeoutMs ?? DEFAULT_TIER0_TIMEOUT_MS,
          systemPrompt,
          userPrompt,
          trace,
          isCancelled,
        );
        if (result) {
          return {
            transcript: input,
            proposals: result.proposals,
            tierUsed: 'tier0_apple_fm',
            totalLatencyMs: Math.max(0, Date.now() - overallStart),
            trace,
          };
        }
        continue;
      }

      if (tier === 'tier1_llama_rn') {
        if (isCancelled()) {
          trace.push({
            tier: 'tier1_llama_rn',
            status: 'skipped',
            reason: 'cancelled',
            latencyMs: 0,
          });
          continue;
        }
        if (this.config.batteryLevelProvider) {
          try {
            const battery = await this.config.batteryLevelProvider();
            const threshold = this.config.lowBatteryThreshold ?? 0.15;
            if (
              battery !== null &&
              Number.isFinite(battery) &&
              battery < threshold
            ) {
              trace.push({
                tier: 'tier1_llama_rn',
                status: 'skipped',
                reason: 'low_battery',
                latencyMs: 0,
              });
              continue;
            }
          } catch {
            // If battery probe fails, proceed rather than blocking inference
          }
        }
        if (isCancelled()) {
          trace.push({
            tier: 'tier1_llama_rn',
            status: 'skipped',
            reason: 'cancelled',
            latencyMs: 0,
          });
          continue;
        }

        const result = await this.tryLlmTier(
          'tier1_llama_rn',
          this.config.tier1Provider,
          this.config.tier1TimeoutMs ?? DEFAULT_TIER1_TIMEOUT_MS,
          systemPrompt,
          userPrompt,
          trace,
          isCancelled,
        );
        if (result) {
          return {
            transcript: input,
            proposals: result.proposals,
            tierUsed: 'tier1_llama_rn',
            totalLatencyMs: Math.max(0, Date.now() - overallStart),
            trace,
          };
        }
        continue;
      }

      if (tier === 'tier2_deterministic') {
        if (!this.config.tier2Plugin) {
          trace.push({
            tier: 'tier2_deterministic',
            status: 'skipped',
            reason: 'not_configured',
            latencyMs: 0,
          });
          continue;
        }

        const tierStart = Date.now();
        try {
          const rawProposals = await this.config.tier2Plugin.parse(
            input,
            context,
            this.config.registry,
          );
          const validatedProposals = this.validateTier2Proposals(rawProposals);
          trace.push({
            tier: 'tier2_deterministic',
            status: 'succeeded',
            latencyMs: Math.max(0, Date.now() - tierStart),
          });
          return {
            transcript: input,
            proposals: validatedProposals,
            tierUsed: 'tier2_deterministic',
            totalLatencyMs: Math.max(0, Date.now() - overallStart),
            trace,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          trace.push({
            tier: 'tier2_deterministic',
            status: 'failed',
            reason: msg || 'tier2_error',
            latencyMs: Math.max(0, Date.now() - tierStart),
          });
          warnings.push(`Tier 2 deterministic plugin failed: ${msg}`);
        }
      }
    }

    warnings.push('No inference tier produced a validated proposal.');
    return {
      transcript: input,
      proposals: [],
      tierUsed: tierOrder[tierOrder.length - 1] ?? 'tier2_deterministic',
      totalLatencyMs: Math.max(0, Date.now() - overallStart),
      trace,
      warnings,
    };
  }

  public async startVoiceCapture(
    context: DomainRuntimeContext,
    callbacks?: VoiceCaptureCallbacks,
  ): Promise<void> {
    await this.speechCoordinator.start({
      locale: context.locale,
      contextualStrings: context.vocabularyHints,
      preferOffline: true,
      onPartialResult: callbacks?.onPartial,
      onVolumeChange: callbacks?.onVolume,
    });
  }

  public async stopVoiceCaptureAndParse(
    context: DomainRuntimeContext,
  ): Promise<EngineParseResult> {
    const capture = await this.speechCoordinator.stop();
    return this.parseText(capture.transcript, context);
  }

  public async cancel(): Promise<void> {
    this.cancelEpoch++;
    for (const entry of this.pendingTimeouts) {
      clearTimeout(entry.timer);
      entry.cancelResolve({
        ok: false,
        latencyMs: 0,
        errorCode: 'cancelled',
        errorMessage: 'Inference cancelled.',
      });
    }
    this.pendingTimeouts.clear();

    await Promise.allSettled([
      this.speechCoordinator.abort(),
      this.config.tier0Provider?.cancel?.() ?? Promise.resolve(),
      this.config.tier1Provider?.cancel?.() ?? Promise.resolve(),
    ]);
  }

  public async warmup(): Promise<void> {
    await Promise.allSettled([
      this.config.tier0Provider?.isAvailable() ?? Promise.resolve(),
      this.config.tier1Provider?.isAvailable() ?? Promise.resolve(),
      this.speechCoordinator.detectAvailableProvider(),
    ]);
  }

  public async releaseResources(): Promise<void> {
    await this.cancel();
    await Promise.allSettled([
      this.config.tier0Provider?.release?.() ?? Promise.resolve(),
      this.config.tier1Provider?.release?.() ?? Promise.resolve(),
    ]);
  }

  public async getCapabilities(): Promise<EngineCapabilities> {
    const appleFM = await this.probeAppleFM();

    let installedModels: string[] = [];
    if (this.config.modelManager) {
      try {
        const records = await this.config.modelManager.listInstalled();
        installedModels = records.map((r) => r.id);
      } catch {
        installedModels = [];
      }
    }

    const speechProvider = await this.speechCoordinator.detectAvailableProvider();
    const activeTier = await this.detectActiveTier();

    return {
      appleFM,
      installedModels,
      activeTier,
      speechProvider,
    };
  }

  private async tryLlmTier(
    tier: Exclude<InferenceTier, 'tier2_deterministic'>,
    provider: LLMProvider | undefined,
    timeoutMs: number,
    systemPrompt: string,
    userPrompt: string,
    trace: TierAttemptTrace[],
    isCancelled: () => boolean,
  ): Promise<{ proposals: ActionProposal[] } | null> {
    if (!provider) {
      trace.push({
        tier,
        status: 'skipped',
        reason: 'not_configured',
        latencyMs: 0,
      });
      return null;
    }

    const availStart = Date.now();
    try {
      const avail = await provider.isAvailable();
      if (isCancelled()) {
        trace.push({
          tier,
          status: 'skipped',
          reason: 'cancelled',
          latencyMs: 0,
        });
        return null;
      }
      if (!avail.available) {
        trace.push({
          tier,
          status: 'skipped',
          reason: avail.reason ?? 'unavailable',
          latencyMs: Math.max(0, Date.now() - availStart),
        });
        return null;
      }
    } catch (err) {
      if (isCancelled()) {
        trace.push({
          tier,
          status: 'skipped',
          reason: 'cancelled',
          latencyMs: 0,
        });
        return null;
      }
      const msg = err instanceof Error ? err.message : String(err);
      trace.push({
        tier,
        status: 'failed',
        reason: msg || 'availability_check_failed',
        latencyMs: Math.max(0, Date.now() - availStart),
      });
      return null;
    }

    const req: LLMProviderRequest = {
      systemPrompt,
      userPrompt,
      jsonSchema: this.rootSchema,
      gbnfGrammar: this.gbnfGrammar,
      maxTokens: 384,
      temperature: 0.1,
      timeoutMs,
    };

    const genStart = Date.now();
    const res = await this.runProviderWithTimeout(provider, req, timeoutMs);
    const latencyMs =
      Number.isFinite(res.latencyMs) && res.latencyMs > 0
        ? res.latencyMs
        : Math.max(0, Date.now() - genStart);

    if (!res.ok || !res.rawText) {
      trace.push({
        tier,
        status: 'failed',
        reason: res.errorCode ?? 'generation_failed',
        latencyMs,
        ...(res.tokensPerSec !== undefined
          ? { tokensPerSec: res.tokensPerSec }
          : {}),
      });
      return null;
    }

    const validated = validateAndNormalizeEngineOutput(
      res.rawText,
      this.config.registry,
      tier,
    );

    if (!validated.ok || validated.proposals.length === 0) {
      trace.push({
        tier,
        status: 'failed',
        reason: 'validation_failed',
        latencyMs,
        ...(res.tokensPerSec !== undefined
          ? { tokensPerSec: res.tokensPerSec }
          : {}),
      });
      return null;
    }

    trace.push({
      tier,
      status: 'succeeded',
      latencyMs,
      ...(res.tokensPerSec !== undefined
        ? { tokensPerSec: res.tokensPerSec }
        : {}),
    });
    return { proposals: validated.proposals };
  }

  private async runProviderWithTimeout(
    provider: LLMProvider,
    req: LLMProviderRequest,
    timeoutMs: number,
  ): Promise<LLMProviderResponse> {
    const startMs = Date.now();
    let entry: PendingTimeoutEntry | undefined;

    try {
      const timeoutPromise = new Promise<LLMProviderResponse>((resolve) => {
        const timer = setTimeout(() => {
          void provider.cancel?.().catch(() => undefined);
          resolve({
            ok: false,
            latencyMs: Date.now() - startMs,
            errorCode: 'timeout',
            errorMessage: `${provider.tier} timed out after ${timeoutMs}ms.`,
          });
        }, timeoutMs);

        entry = {
          timer,
          cancelResolve: resolve,
        };
        this.pendingTimeouts.add(entry);
      });

      const genPromise = provider.generate(req).catch((err): LLMProviderResponse => {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          latencyMs: Date.now() - startMs,
          errorCode: 'provider_exception',
          errorMessage: msg,
        };
      });

      return await Promise.race([genPromise, timeoutPromise]);
    } finally {
      if (entry) {
        clearTimeout(entry.timer);
        this.pendingTimeouts.delete(entry);
      }
    }
  }

  private validateTier2Proposals(
    proposals: ActionProposal[],
  ): ActionProposal[] {
    const toolMap = new Map(this.config.registry.tools.map((t) => [t.name, t]));
    const validated: ActionProposal[] = [];

    for (const item of proposals) {
      const tool = toolMap.get(item.action);
      if (!tool) {
        continue;
      }
      const schemaRes = validateJsonAgainstSchema(
        item.arguments,
        tool.parameters,
        tool.parameters,
      );
      if (!schemaRes.valid) {
        continue;
      }
      if (tool.validate && !tool.validate(item.arguments)) {
        continue;
      }
      validated.push({
        action: item.action,
        arguments: item.arguments,
        confidence: clampConfidence(item.confidence),
        sourceTier: 'tier2_deterministic',
        ...(item.rawTextSpan !== undefined
          ? { rawTextSpan: item.rawTextSpan }
          : {}),
      });
    }

    return validated;
  }

  private async probeAppleFM(): Promise<AppleFMAvailability> {
    if (this.config.appleFMAvailabilityProbe) {
      try {
        return await this.config.appleFMAvailabilityProbe();
      } catch {
        return {
          available: false,
          status: 'os_unsupported',
          localeSupported: false,
        };
      }
    }

    if (this.config.tier0Provider) {
      try {
        const avail = await this.config.tier0Provider.isAvailable();
        if (avail.available) {
          return {
            available: true,
            status: 'available',
            localeSupported: true,
          };
        }
        const status: AppleFMAvailabilityStatus =
          avail.reason &&
          VALID_APPLE_FM_STATUSES.has(avail.reason as AppleFMAvailabilityStatus)
            ? (avail.reason as AppleFMAvailabilityStatus)
            : 'os_unsupported';
        return {
          available: false,
          status,
          localeSupported: avail.reason !== 'unsupported_locale',
        };
      } catch {
        return {
          available: false,
          status: 'os_unsupported',
          localeSupported: false,
        };
      }
    }

    return {
      available: false,
      status: 'os_unsupported',
      localeSupported: false,
    };
  }

  private async detectActiveTier(): Promise<InferenceTier> {
    const tierOrder = this.config.preferredTierOrder ?? DEFAULT_TIER_ORDER;
    for (const tier of tierOrder) {
      if (tier === 'tier0_apple_fm' && this.config.tier0Provider) {
        try {
          const avail = await this.config.tier0Provider.isAvailable();
          if (avail.available) {
            return 'tier0_apple_fm';
          }
        } catch {
          // Continue checking next tier
        }
      } else if (tier === 'tier1_llama_rn' && this.config.tier1Provider) {
        try {
          const avail = await this.config.tier1Provider.isAvailable();
          if (avail.available) {
            return 'tier1_llama_rn';
          }
        } catch {
          // Continue checking next tier
        }
      } else if (tier === 'tier2_deterministic' && this.config.tier2Plugin) {
        return 'tier2_deterministic';
      }
    }
    return 'tier2_deterministic';
  }
}

export function createLocalActionEngine(
  config: LocalActionEngineConfig,
): LocalActionEngine {
  return new LocalActionEngineImpl(config);
}
