import {
  getModelById,
  type LlamaCompletionParams,
  type LlamaCompletionResult,
  type LlamaContextInitParams,
  type LlamaContextLike,
  type LlamaRnBindings,
} from '@should-be-free/local-action-engine';

import { loadLlamaRn } from './nativeGuards';

export function getRecommendedStopTokensForModel(
  modelId: string,
): string[] | undefined {
  const entry = getModelById(modelId);
  return entry?.recommendedStopTokens
    ? [...entry.recommendedStopTokens]
    : undefined;
}

export function createNativeLlamaRnBindings(): LlamaRnBindings {
  return {
    async initLlama(
      params: LlamaContextInitParams,
    ): Promise<LlamaContextLike> {
      const llama = await loadLlamaRn();
      if (!llama || typeof llama.initLlama !== 'function') {
        throw new Error('llama.rn native module is unavailable.');
      }

      const ctx = await llama.initLlama({
        model: params.model,
        n_ctx: params.n_ctx,
        ...(params.n_batch !== undefined ? { n_batch: params.n_batch } : {}),
        ...(params.n_parallel !== undefined
          ? { n_parallel: params.n_parallel }
          : {}),
        n_gpu_layers: params.n_gpu_layers,
        ...(params.flash_attn_type
          ? { flash_attn_type: params.flash_attn_type }
          : {}),
        cache_type_k: params.cache_type_k,
        cache_type_v: params.cache_type_v,
        use_mmap: params.use_mmap,
        use_mlock: params.use_mlock,
        state_cache_budget_mb: params.state_cache_budget_mb,
      });

      return {
        async clearCache(clearData = true): Promise<void> {
          await ctx.clearCache(clearData);
        },

        async completion(
          completionParams: LlamaCompletionParams,
        ): Promise<LlamaCompletionResult> {
          const res = await ctx.completion({
            messages: completionParams.messages,
            grammar: completionParams.grammar,
            enable_thinking: completionParams.enable_thinking,
            ...(completionParams.reasoning_format
              ? { reasoning_format: completionParams.reasoning_format }
              : {}),
            temperature: completionParams.temperature,
            n_predict: completionParams.n_predict,
            ...(completionParams.stop && completionParams.stop.length > 0
              ? { stop: completionParams.stop }
              : {}),
          });
          return {
            text: res.text || res.content || '',
            timings: res.timings,
          };
        },

        async stopCompletion(): Promise<void> {
          await ctx.stopCompletion();
        },

        async release(): Promise<void> {
          await ctx.release();
        },
      };
    },
  };
}
