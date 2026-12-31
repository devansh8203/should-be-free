import { DEFAULT_TIER1_TIMEOUT_MS } from '../constants';
import type {
  LLMProvider,
  LLMProviderAvailability,
  LLMProviderRequest,
  LLMProviderResponse,
} from '../types';

export interface LlamaContextInitParams {
  model: string;
  n_ctx: number;
  n_batch?: number;
  n_parallel?: number;
  n_gpu_layers: number;
  flash_attn_type?: 'auto' | 'on' | 'off';
  cache_type_k: 'q8_0';
  cache_type_v: 'q8_0';
  use_mmap: boolean;
  use_mlock: boolean;
  state_cache_budget_mb: number;
}

export interface LlamaCompletionMessage {
  role: 'system' | 'user';
  content: string;
}

export interface LlamaCompletionParams {
  messages: LlamaCompletionMessage[];
  grammar: string;
  enable_thinking: false;
  reasoning_format?: 'none';
  temperature: number;
  n_predict: number;
  stop?: string[];
}

export interface LlamaCompletionResult {
  text: string;
  timings?: {
    predicted_per_second?: number;
    predicted_ms?: number;
    predicted_n?: number;
  };
}

export interface LlamaContextLike {
  clearCache(clearData?: boolean): Promise<void>;
  completion(params: LlamaCompletionParams): Promise<LlamaCompletionResult>;
  stopCompletion?(): Promise<void>;
  release(): Promise<void>;
}

export interface LlamaRnBindings {
  initLlama(params: LlamaContextInitParams): Promise<LlamaContextLike>;
}

export interface LlamaRnProviderConfig {
  bindings?: LlamaRnBindings;
  getModelUri?: () => Promise<string | null> | string | null;
  gpuDisabled?: boolean;
  onGpuFallback?: () => Promise<void> | void;
  recommendedStopTokens?: string[];
  defaultTimeoutMs?: number;
  /** Skip clearCache(true) for non-hybrid pure-attention models to reuse KV prefix cache. */
  skipClearCache?: boolean;
}

interface PendingLlamaCompletion {
  timer: ReturnType<typeof setTimeout>;
  cancelResolve: () => void;
}

export class LlamaRnProvider implements LLMProvider {
  public readonly tier = 'tier1_llama_rn' as const;
  private readonly bindings?: LlamaRnBindings;
  private readonly getModelUri?: () => Promise<string | null> | string | null;
  private gpuDisabled: boolean;
  private readonly onGpuFallback?: () => Promise<void> | void;
  private readonly recommendedStopTokens?: string[];
  private readonly defaultTimeoutMs: number;
  private readonly skipClearCache: boolean;
  private ctx: LlamaContextLike | null = null;
  private loadedModelUri: string | null = null;
  private preloadPromise: Promise<void> | null = null;
  private activeCompletions = new Set<PendingLlamaCompletion>();
  private cancelEpoch = 0;

  constructor(config: LlamaRnProviderConfig = {}) {
    this.bindings = config.bindings;
    this.getModelUri = config.getModelUri;
    this.gpuDisabled = config.gpuDisabled ?? false;
    this.onGpuFallback = config.onGpuFallback;
    this.recommendedStopTokens = config.recommendedStopTokens;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? DEFAULT_TIER1_TIMEOUT_MS;
    this.skipClearCache = config.skipClearCache ?? false;
  }

  public isGpuDisabled(): boolean {
    return this.gpuDisabled;
  }

  public async preload(): Promise<void> {
    if (!this.bindings || !this.getModelUri) {
      return;
    }
    if (this.preloadPromise) {
      return this.preloadPromise;
    }
    this.preloadPromise = (async () => {
      try {
        const uri = await this.getModelUri?.();
        if (uri) {
          await this.ensureContext(uri);
        }
      } catch {
        // Best-effort warmup; real errors surface during generate()
      } finally {
        this.preloadPromise = null;
      }
    })();
    return this.preloadPromise;
  }

  public async isAvailable(): Promise<LLMProviderAvailability> {
    if (!this.bindings) {
      return { available: false, reason: 'bindings_unavailable' };
    }
    if (!this.getModelUri) {
      return { available: false, reason: 'model_not_downloaded' };
    }
    try {
      const uri = await this.getModelUri();
      if (!uri) {
        return { available: false, reason: 'model_not_downloaded' };
      }
      return { available: true };
    } catch {
      return { available: false, reason: 'model_lookup_failed' };
    }
  }

  private async ensureContext(modelUri: string): Promise<LlamaContextLike> {
    if (!this.bindings) {
      throw new Error('llama.rn bindings are not configured.');
    }

    if (this.ctx && this.loadedModelUri === modelUri) {
      return this.ctx;
    }

    if (this.ctx) {
      await this.release();
    }

    const baseParams: Omit<LlamaContextInitParams, 'n_gpu_layers'> = {
      model: modelUri,
      n_ctx: 1024,
      n_batch: 512,
      n_parallel: 1,
      flash_attn_type: 'auto',
      cache_type_k: 'q8_0',
      cache_type_v: 'q8_0',
      use_mmap: true,
      use_mlock: false,
      state_cache_budget_mb: 0,
    };

    const initialGpuLayers = this.gpuDisabled ? 0 : 99;
    try {
      this.ctx = await this.bindings.initLlama({
        ...baseParams,
        n_gpu_layers: initialGpuLayers,
      });
      this.loadedModelUri = modelUri;
      return this.ctx;
    } catch (err) {
      if (initialGpuLayers === 0) {
        throw err;
      }
      this.gpuDisabled = true;
      await this.onGpuFallback?.();
      this.ctx = await this.bindings.initLlama({
        ...baseParams,
        n_gpu_layers: 0,
      });
      this.loadedModelUri = modelUri;
      return this.ctx;
    }
  }

  public async generate(req: LLMProviderRequest): Promise<LLMProviderResponse> {
    const startMs = Date.now();
    if (!this.bindings) {
      return {
        ok: false,
        latencyMs: 0,
        errorCode: 'bindings_unavailable',
        errorMessage: 'llama.rn bindings are not configured.',
      };
    }

    const startCancelEpoch = this.cancelEpoch;
    const isCancelled = (): boolean => this.cancelEpoch !== startCancelEpoch;
    const modelUri = this.getModelUri ? await this.getModelUri() : null;
    if (isCancelled()) {
      return {
        ok: false,
        latencyMs: Math.max(0, Date.now() - startMs),
        errorCode: 'cancelled',
        errorMessage: 'Cancelled',
      };
    }
    if (!modelUri) {
      return {
        ok: false,
        latencyMs: Math.max(0, Date.now() - startMs),
        errorCode: 'model_not_downloaded',
        errorMessage: 'No GGUF model URI available.',
      };
    }

    const timeoutMs = req.timeoutMs ?? this.defaultTimeoutMs;
    let entry: PendingLlamaCompletion | undefined;

    try {
      const ctx = await this.ensureContext(modelUri);
      if (isCancelled()) {
        return {
          ok: false,
          latencyMs: Math.max(0, Date.now() - startMs),
          errorCode: 'cancelled',
          errorMessage: 'Cancelled',
        };
      }
      if (!this.skipClearCache) {
        await ctx.clearCache(true);
      }
      if (isCancelled()) {
        return {
          ok: false,
          latencyMs: Math.max(0, Date.now() - startMs),
          errorCode: 'cancelled',
          errorMessage: 'Cancelled',
        };
      }

      const completionParams: LlamaCompletionParams = {
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: req.userPrompt },
        ],
        grammar: req.gbnfGrammar,
        enable_thinking: false,
        reasoning_format: 'none',
        temperature: req.temperature ?? 0.1,
        n_predict: req.maxTokens ?? 320,
        ...(this.recommendedStopTokens && this.recommendedStopTokens.length > 0
          ? { stop: this.recommendedStopTokens }
          : {}),
      };

      type CompletionRaceOutcome =
        | { status: 'completed'; res: LlamaCompletionResult }
        | { status: 'timeout' }
        | { status: 'cancelled' };

      const completionPromise: Promise<CompletionRaceOutcome> = ctx
        .completion(completionParams)
        .then((res) => ({
          status: 'completed' as const,
          res,
        }));

      const timeoutPromise = new Promise<CompletionRaceOutcome>((resolve) => {
        const timer = setTimeout(() => {
          void ctx.stopCompletion?.().catch(() => undefined);
          resolve({ status: 'timeout' });
        }, timeoutMs);
        entry = {
          timer,
          cancelResolve: () => resolve({ status: 'cancelled' }),
        };
        this.activeCompletions.add(entry);
      });

      const outcome = await Promise.race([completionPromise, timeoutPromise]);
      const latencyMs = Math.max(0, Date.now() - startMs);

      if (outcome.status === 'timeout') {
        return {
          ok: false,
          latencyMs,
          errorCode: 'timeout',
          errorMessage: `llama.rn completion timed out after ${timeoutMs}ms.`,
        };
      }

      if (outcome.status === 'cancelled') {
        return {
          ok: false,
          latencyMs,
          errorCode: 'cancelled',
          errorMessage: 'Cancelled',
        };
      }

      return {
        ok: true,
        rawText: outcome.res.text,
        latencyMs,
        tokensPerSec: outcome.res.timings?.predicted_per_second,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isOomOrFatal =
        /oom|out of memory|alloc|context|metal|opencl|vulkan/i.test(message);
      if (isOomOrFatal) {
        await this.release().catch(() => undefined);
      }
      return {
        ok: false,
        latencyMs: Math.max(0, Date.now() - startMs),
        errorCode: isOomOrFatal ? 'native_context_error' : 'completion_failed',
        errorMessage: message,
      };
    } finally {
      if (entry !== undefined) {
        clearTimeout(entry.timer);
        this.activeCompletions.delete(entry);
      }
    }
  }

  public async cancel(): Promise<void> {
    this.cancelEpoch++;
    for (const entry of this.activeCompletions) {
      clearTimeout(entry.timer);
      entry.cancelResolve();
    }
    this.activeCompletions.clear();
    await this.ctx?.stopCompletion?.();
  }

  public async release(): Promise<void> {
    await this.cancel();
    const current = this.ctx;
    this.ctx = null;
    this.loadedModelUri = null;
    if (current) {
      await current.release();
    }
  }
}

export function createLlamaRnProvider(
  config: LlamaRnProviderConfig = {},
): LlamaRnProvider {
  return new LlamaRnProvider(config);
}
