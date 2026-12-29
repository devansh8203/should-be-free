import { DEFAULT_TIER0_TIMEOUT_MS } from '../constants';
import type {
  AppleFMAvailability,
  AppleFMErrorCode,
  AppleFMGenerateRequest,
  AppleFMGenerateResult,
  LLMProvider,
  LLMProviderAvailability,
  LLMProviderRequest,
  LLMProviderResponse,
} from '../types';

export interface AppleFMGenerateCall
  extends AppleFMGenerateRequest {
  privateCloudCompute: false;
}

export interface AppleFMClient {
  checkAvailability(): Promise<AppleFMAvailability>;
  generate(request: AppleFMGenerateCall): Promise<AppleFMGenerateResult>;
  cancel?(): Promise<void>;
}

export interface AppleFMProviderConfig {
  client?: AppleFMClient;
  availabilityProbe?: () => Promise<AppleFMAvailability>;
  defaultTimeoutMs?: number;
  permissiveGuardrails?: boolean;
}

const VALID_APPLE_FM_ERROR_CODES: ReadonlySet<AppleFMErrorCode> = new Set([
  'unavailable',
  'guardrail_violation',
  'refusal',
  'context_exceeded',
  'unsupported_locale',
  'assets_unavailable',
  'rate_limited',
  'concurrent_request',
  'schema_error',
  'decoding_failure',
  'timeout',
  'unknown',
]);

function normalizeAppleFMErrorCode(
  code: unknown,
  message?: string,
): AppleFMErrorCode {
  if (
    typeof code === 'string' &&
    VALID_APPLE_FM_ERROR_CODES.has(code as AppleFMErrorCode)
  ) {
    return code as AppleFMErrorCode;
  }

  const combined = `${String(code ?? '')} ${message ?? ''}`.toLowerCase();
  if (combined.includes('guardrail')) {
    return 'guardrail_violation';
  }
  if (combined.includes('refus')) {
    return 'refusal';
  }
  if (combined.includes('locale') || combined.includes('language')) {
    return 'unsupported_locale';
  }
  if (combined.includes('context') || combined.includes('token limit')) {
    return 'context_exceeded';
  }
  if (combined.includes('asset')) {
    return 'assets_unavailable';
  }
  if (combined.includes('rate')) {
    return 'rate_limited';
  }
  if (combined.includes('concurrent')) {
    return 'concurrent_request';
  }
  if (combined.includes('schema')) {
    return 'schema_error';
  }
  if (combined.includes('decod')) {
    return 'decoding_failure';
  }
  if (combined.includes('timeout') || combined.includes('timed out')) {
    return 'timeout';
  }
  if (combined.includes('unavail') || combined.includes('not ready')) {
    return 'unavailable';
  }
  return 'unknown';
}

interface PendingAppleFMGeneration {
  timer: ReturnType<typeof setTimeout>;
  cancelResolve: () => void;
}

export class AppleFMProvider implements LLMProvider {
  public readonly tier = 'tier0_apple_fm' as const;
  private readonly client?: AppleFMClient;
  private readonly availabilityProbe?: () => Promise<AppleFMAvailability>;
  private readonly defaultTimeoutMs: number;
  private readonly permissiveGuardrails: boolean;
  private activeGenerations = new Set<PendingAppleFMGeneration>();

  constructor(config: AppleFMProviderConfig = {}) {
    this.client = config.client;
    this.availabilityProbe = config.availabilityProbe;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? DEFAULT_TIER0_TIMEOUT_MS;
    this.permissiveGuardrails = config.permissiveGuardrails ?? true;
  }

  public async isAvailable(): Promise<LLMProviderAvailability> {
    if (!this.client && !this.availabilityProbe) {
      return { available: false, reason: 'unavailable' };
    }

    try {
      const probe = this.availabilityProbe
        ? await this.availabilityProbe()
        : await this.client!.checkAvailability();

      if (!probe.localeSupported) {
        return { available: false, reason: 'unsupported_locale' };
      }
      if (!probe.available) {
        return { available: false, reason: probe.status };
      }
      if (!this.client) {
        return { available: false, reason: 'unavailable' };
      }
      return { available: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        available: false,
        reason: normalizeAppleFMErrorCode(undefined, message),
      };
    }
  }

  public async generate(req: LLMProviderRequest): Promise<LLMProviderResponse> {
    const startMs = Date.now();
    if (!this.client) {
      return {
        ok: false,
        latencyMs: 0,
        errorCode: 'unavailable',
        errorMessage: 'Apple Foundation Models client is not configured.',
      };
    }

    const timeoutMs = req.timeoutMs ?? this.defaultTimeoutMs;
    const callPayload: AppleFMGenerateCall = {
      instructions: req.systemPrompt,
      prompt: req.userPrompt,
      jsonSchema: JSON.stringify(req.jsonSchema),
      temperature: req.temperature,
      maxTokens: req.maxTokens,
      permissiveGuardrails: this.permissiveGuardrails,
      privateCloudCompute: false,
    };

    let entry: PendingAppleFMGeneration | undefined;
    try {
      type RaceOutcome =
        | { kind: 'result'; result: AppleFMGenerateResult }
        | { kind: 'timeout' }
        | { kind: 'cancelled' };

      const timeoutPromise = new Promise<RaceOutcome>((resolve) => {
        const timer = setTimeout(() => {
          void this.client?.cancel?.().catch(() => undefined);
          resolve({ kind: 'timeout' });
        }, timeoutMs);
        entry = {
          timer,
          cancelResolve: () => resolve({ kind: 'cancelled' }),
        };
        this.activeGenerations.add(entry);
      });

      const genPromise: Promise<RaceOutcome> = this.client
        .generate(callPayload)
        .then((result) => ({ kind: 'result', result }));

      const outcome = await Promise.race([genPromise, timeoutPromise]);

      if (outcome.kind === 'timeout') {
        return {
          ok: false,
          latencyMs: Math.max(0, Date.now() - startMs),
          errorCode: 'timeout',
          errorMessage: `Apple Foundation Models timed out after ${timeoutMs}ms.`,
        };
      }

      if (outcome.kind === 'cancelled') {
        return {
          ok: false,
          latencyMs: Math.max(0, Date.now() - startMs),
          errorCode: 'cancelled',
          errorMessage: 'Cancelled',
        };
      }

      const { result } = outcome;
      const latencyMs =
        Number.isFinite(result.latencyMs) && result.latencyMs >= 0
          ? result.latencyMs
          : Math.max(0, Date.now() - startMs);

      if (!result.ok || !result.jsonString) {
        const errorCode = normalizeAppleFMErrorCode(
          result.errorCode,
          result.errorMessage,
        );
        return {
          ok: false,
          latencyMs,
          errorCode,
          errorMessage: result.errorMessage ?? errorCode,
        };
      }

      return {
        ok: true,
        rawText: result.jsonString,
        latencyMs,
      };
    } catch (err) {
      const errObj =
        typeof err === 'object' && err !== null
          ? (err as { code?: unknown; errorCode?: unknown; message?: unknown })
          : undefined;
      const message =
        err instanceof Error
          ? err.message
          : typeof errObj?.message === 'string'
            ? errObj.message
            : String(err);
      const errorCode = normalizeAppleFMErrorCode(
        errObj?.errorCode ?? errObj?.code,
        message,
      );
      return {
        ok: false,
        latencyMs: Math.max(0, Date.now() - startMs),
        errorCode,
        errorMessage: message,
      };
    } finally {
      if (entry !== undefined) {
        clearTimeout(entry.timer);
        this.activeGenerations.delete(entry);
      }
    }
  }

  public async cancel(): Promise<void> {
    for (const entry of this.activeGenerations) {
      clearTimeout(entry.timer);
      entry.cancelResolve();
    }
    this.activeGenerations.clear();
    await this.client?.cancel?.();
  }
}

export function createAppleFMProvider(
  config: AppleFMProviderConfig = {},
): AppleFMProvider {
  return new AppleFMProvider(config);
}
