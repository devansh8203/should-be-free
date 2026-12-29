import { Platform } from 'react-native';
import type {
  AppleFMAvailability,
  AppleFMAvailabilityStatus,
  AppleFMClient,
  AppleFMErrorCode,
  AppleFMGenerateCall,
  AppleFMGenerateResult,
} from '@should-be-free/local-action-engine';

import { loadAppleAi } from './nativeGuards';

function mapAppleAvailabilityStatus(
  availability: string | undefined,
): AppleFMAvailabilityStatus {
  switch (availability) {
    case 'available':
      return 'available';
    case 'deviceNotEligible':
      return 'device_not_eligible';
    case 'appleIntelligenceNotEnabled':
      return 'apple_intelligence_not_enabled';
    case 'modelNotReady':
    case 'systemNotReady':
      return 'model_not_ready';
    case 'missingEntitlement':
    case 'unknown':
    default:
      return 'os_unsupported';
  }
}

function mapAppleErrorCode(code: unknown, message?: string): AppleFMErrorCode {
  switch (code) {
    case 'GUARDRAIL_VIOLATION':
      return 'guardrail_violation';
    case 'REFUSAL':
      return 'refusal';
    case 'CONTEXT_WINDOW_EXCEEDED':
      return 'context_exceeded';
    case 'UNSUPPORTED_LANGUAGE':
      return 'unsupported_locale';
    case 'ASSETS_UNAVAILABLE':
      return 'assets_unavailable';
    case 'RATE_LIMITED':
      return 'rate_limited';
    case 'CONCURRENT_REQUESTS':
      return 'concurrent_request';
    case 'INVALID_SCHEMA':
      return 'schema_error';
    case 'DECODING_FAILURE':
      return 'decoding_failure';
    case 'TIMEOUT':
      return 'timeout';
    case 'MODEL_UNAVAILABLE':
    case 'UNSUPPORTED_OS':
    case 'SERVICE_UNAVAILABLE':
      return 'unavailable';
    default: {
      const text = `${String(code ?? '')} ${message ?? ''}`.toLowerCase();
      if (text.includes('guardrail')) return 'guardrail_violation';
      if (text.includes('refus')) return 'refusal';
      if (text.includes('locale') || text.includes('language'))
        return 'unsupported_locale';
      if (text.includes('timeout')) return 'timeout';
      if (text.includes('unavail')) return 'unavailable';
      return 'unknown';
    }
  }
}

export async function probeNativeAppleFMAvailability(
  locale = 'en-IN',
): Promise<AppleFMAvailability> {
  if (Platform.OS !== 'ios') {
    return {
      available: false,
      status: 'os_unsupported',
      localeSupported: false,
    };
  }
  const appleAi = await loadAppleAi();
  if (!appleAi) {
    return {
      available: false,
      status: 'os_unsupported',
      localeSupported: false,
    };
  }

  try {
    const info = await appleAi.apple.getModelInfo({
      locale,
      model: 'system',
    });
    const status = mapAppleAvailabilityStatus(info.availability);
    const localeSupported = Boolean(info.supportsLocale);
    return {
      available: status === 'available' && localeSupported,
      status,
      localeSupported,
    };
  } catch {
    return {
      available: false,
      status: 'os_unsupported',
      localeSupported: false,
    };
  }
}

export function normalizeSchemaForAppleFM(
  node: unknown,
): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => normalizeSchemaForAppleFM(item));
  }
  if (node === null || typeof node !== 'object') {
    return node;
  }

  const input = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(input)) {
    if (key === 'oneOf' && Array.isArray(value)) {
      const existingAnyOf = Array.isArray(out.anyOf) ? out.anyOf : [];
      out.anyOf = [
        ...existingAnyOf,
        ...value.map((variant) => normalizeSchemaForAppleFM(variant)),
      ];
    } else if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      const propsOut: Record<string, unknown> = {};
      for (const [propName, propSchema] of Object.entries(value as Record<string, unknown>)) {
        propsOut[propName] = normalizeSchemaForAppleFM(propSchema);
      }
      out.properties = propsOut;
    } else if (
      (key === '$defs' || key === 'definitions') &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      const defsOut: Record<string, unknown> = {};
      for (const [defName, defSchema] of Object.entries(value as Record<string, unknown>)) {
        defsOut[defName] = normalizeSchemaForAppleFM(defSchema);
      }
      out[key] = defsOut;
    } else if (key === 'items' || key === 'anyOf') {
      out[key] = normalizeSchemaForAppleFM(value);
    } else {
      out[key] = value;
    }
  }

  // @react-native-ai/apple's Swift AppleLLMSchemaParser requires an explicit
  // "type" on const/enum nodes (unlike GBNF/JSON Schema Draft 2020-12).
  if (out.type === undefined) {
    if (typeof out.const === 'string') {
      out.type = 'string';
    } else if (typeof out.const === 'number') {
      out.type = Number.isInteger(out.const) ? 'integer' : 'number';
    } else if (typeof out.const === 'boolean') {
      out.type = 'boolean';
    } else if (Array.isArray(out.enum) && out.enum.length > 0) {
      if (out.enum.every((v) => typeof v === 'string')) {
        out.type = 'string';
      } else if (out.enum.every((v) => typeof v === 'number')) {
        out.type = 'number';
      } else if (out.enum.every((v) => typeof v === 'boolean')) {
        out.type = 'boolean';
      }
    }
  }

  return out;
}

export function createNativeAppleFMClient(
  localeProvider: () => string = () => 'en-IN',
): AppleFMClient | undefined {
  if (Platform.OS !== 'ios') {
    return undefined;
  }

  let activeAbortController: AbortController | null = null;

  return {
    async checkAvailability(): Promise<AppleFMAvailability> {
      return probeNativeAppleFMAvailability(localeProvider());
    },

    async generate(call: AppleFMGenerateCall): Promise<AppleFMGenerateResult> {
      const startMs = Date.now();

      // Hard invariant: never allow Private Cloud Compute
      if (call.privateCloudCompute !== false) {
        return {
          ok: false,
          latencyMs: 0,
          errorCode: 'unavailable',
          errorMessage: 'Private Cloud Compute is strictly disabled.',
        };
      }

      const appleAi = await loadAppleAi();
      if (!appleAi) {
        return {
          ok: false,
          latencyMs: Math.max(0, Date.now() - startMs),
          errorCode: 'unavailable',
          errorMessage: 'Apple Foundation Models unavailable on this device.',
        };
      }

      const abortController = new AbortController();
      activeAbortController = abortController;

      try {
        const parsedSchema = normalizeSchemaForAppleFM(
          JSON.parse(call.jsonSchema),
        ) as Record<string, unknown>;
        const provider = appleAi.createAppleProvider({
          model: 'system',
          guardrails: call.permissiveGuardrails
            ? 'permissiveContentTransformations'
            : 'default',
        });
        const languageModel = provider('system');

        const result = await languageModel.doGenerate({
          prompt: [
            { role: 'system', content: call.instructions },
            { role: 'user', content: [{ type: 'text', text: call.prompt }] },
          ],
          responseFormat: {
            type: 'json',
            schema: parsedSchema,
          },
          temperature: call.temperature,
          maxOutputTokens: call.maxTokens,
          abortSignal: abortController.signal,
        });

        const latencyMs = Math.max(0, Date.now() - startMs);
        if (result.finishReason?.unified === 'content-filter') {
          const isRefusal = result.finishReason.raw === 'REFUSAL';
          return {
            ok: false,
            latencyMs,
            errorCode: isRefusal ? 'refusal' : 'guardrail_violation',
            errorMessage: `Apple Foundation Models filtered output (${result.finishReason.raw ?? 'content-filter'}).`,
          };
        }

        const textPart = result.content.find(
          (part): part is { type: 'text'; text: string } =>
            part.type === 'text' && typeof part.text === 'string',
        );
        if (!textPart || textPart.text.trim().length === 0) {
          return {
            ok: false,
            latencyMs,
            errorCode: 'decoding_failure',
            errorMessage: 'Apple Foundation Models returned empty content.',
          };
        }

        return {
          ok: true,
          jsonString: textPart.text,
          latencyMs,
        };
      } catch (err) {
        const errObj =
          typeof err === 'object' && err !== null
            ? (err as { code?: unknown; message?: unknown })
            : undefined;
        const message =
          err instanceof Error
            ? err.message
            : typeof errObj?.message === 'string'
              ? errObj.message
              : String(err);
        return {
          ok: false,
          latencyMs: Math.max(0, Date.now() - startMs),
          errorCode: mapAppleErrorCode(errObj?.code, message),
          errorMessage: message,
        };
      } finally {
        if (activeAbortController === abortController) {
          activeAbortController = null;
        }
      }
    },

    async cancel(): Promise<void> {
      activeAbortController?.abort();
      activeAbortController = null;
    },
  };
}
