// ============================================================================
// @should-be-free/local-action-engine — Core Public Type Contracts
// Domain-agnostic, zero-UI, zero-SQLite on-device Audio/Text -> Action SDK.
// ============================================================================

// 1. JSON Schema Subset (shared across Tier 0 DynamicGenerationSchema,
//    Tier 1 GBNF compiler, and runtime schema output validator)
export type JsonSchemaType =
  | 'object'
  | 'array'
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'null';

export interface JsonSchema {
  type?: JsonSchemaType | JsonSchemaType[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  enum?: (string | number | boolean | null)[];
  const?: string | number | boolean | null;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  format?: 'date' | 'date-time';
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  $defs?: Record<string, JsonSchema>;
  $ref?: string;
}

// 2. Domain Action / Tool Registry
export interface ActionExample {
  input: string;
  output: Record<string, unknown>;
}

export interface ToolDefinition<
  TArgs extends Record<string, unknown> = Record<string, unknown>,
> {
  name: string;
  description: string;
  parameters: JsonSchema;
  examples?: ActionExample[];
  validate?: (args: unknown) => args is TArgs;
}

export interface ActionRegistry {
  domainName: string;
  systemPromptPreamble: string;
  tools: ToolDefinition[];
}

// 3. Per-Invocation Runtime Context (domain-supplied hints & date anchor)
export interface DomainRuntimeContext {
  /** Local calendar date anchor in YYYY-MM-DD format (e.g. '2026-12-27'). */
  referenceDateIso: string;
  /** IANA timezone identifier (e.g. 'Asia/Kolkata'). */
  timezone: string;
  /** BCP-47 locale tag (e.g. 'en-IN'). */
  locale: string;
  /** Domain vocabulary hints forwarded to OS STT contextualStrings & Whisper prompt. */
  vocabularyHints?: string[];
  /** Compact key-value lines appended to LLM system prompt (categories, accounts, etc.). */
  promptContextLines?: string[];
  /** Opaque domain-specific structured metadata forwarded to Tier2FallbackPlugin. */
  metadata?: Record<string, unknown>;
}

// 4. Tiers, Proposals, Traces & Parse Result
export type InferenceTier =
  | 'tier0_apple_fm'
  | 'tier1_llama_rn'
  | 'tier2_deterministic';

export type SpeechProviderKind =
  | 'ios_speech_analyzer'
  | 'expo_speech_recognition'
  | 'whisper_rn';

export interface ActionProposal<TArgs = Record<string, unknown>> {
  action: string;
  arguments: TArgs;
  /** Normalized confidence score in [0.0, 1.0]. */
  confidence: number;
  sourceTier: InferenceTier;
  rawTextSpan?: string;
}

export type TierAttemptStatus = 'succeeded' | 'skipped' | 'failed';

export interface TierAttemptTrace {
  tier: InferenceTier;
  status: TierAttemptStatus;
  reason?: string;
  latencyMs: number;
  tokensPerSec?: number;
}

export type ExecutionTrace = TierAttemptTrace[];

export interface EngineParseResult {
  transcript: string;
  proposals: ActionProposal[];
  tierUsed: InferenceTier;
  totalLatencyMs: number;
  trace: TierAttemptTrace[];
  warnings?: string[];
}

// 5. Tier 2 Deterministic Fallback Plugin Hook
export interface Tier2FallbackPlugin {
  readonly id: string;
  parse(
    input: string,
    context: DomainRuntimeContext,
    registry: ActionRegistry,
  ): Promise<ActionProposal[]> | ActionProposal[];
}

// 6. Tier 0 / Tier 1 LLM Provider Abstraction
export interface LLMProviderRequest {
  systemPrompt: string;
  userPrompt: string;
  jsonSchema: JsonSchema;
  gbnfGrammar: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export interface LLMProviderResponse {
  ok: boolean;
  rawText?: string;
  latencyMs: number;
  tokensPerSec?: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface LLMProviderAvailability {
  available: boolean;
  reason?: string;
}

export interface LLMProvider {
  readonly tier: Exclude<InferenceTier, 'tier2_deterministic'>;
  isAvailable(): Promise<LLMProviderAvailability>;
  generate(req: LLMProviderRequest): Promise<LLMProviderResponse>;
  cancel?(): Promise<void>;
  release?(): Promise<void>;
}

// 7. Tier 0 — Apple Foundation Models Native Contract (iOS 26+)
export type AppleFMAvailabilityStatus =
  | 'available'
  | 'device_not_eligible'
  | 'apple_intelligence_not_enabled'
  | 'model_not_ready'
  | 'os_unsupported';

export interface AppleFMAvailability {
  available: boolean;
  status: AppleFMAvailabilityStatus;
  localeSupported: boolean;
}

export type AppleFMErrorCode =
  | 'unavailable'
  | 'guardrail_violation'
  | 'refusal'
  | 'context_exceeded'
  | 'unsupported_locale'
  | 'assets_unavailable'
  | 'rate_limited'
  | 'concurrent_request'
  | 'schema_error'
  | 'decoding_failure'
  | 'timeout'
  | 'unknown';

export interface AppleFMGenerateRequest {
  instructions: string;
  prompt: string;
  /** JSON-stringified root ActionOutputSchema. */
  jsonSchema: string;
  temperature?: number;
  maxTokens?: number;
  permissiveGuardrails?: boolean;
}

export interface AppleFMGenerateResult {
  ok: boolean;
  jsonString?: string;
  latencyMs: number;
  errorCode?: AppleFMErrorCode;
  errorMessage?: string;
}

// 8. Speech Layer Contracts
export interface SpeechStartOptions {
  locale: string;
  contextualStrings?: string[];
  /** Default true — enforce strictly on-device recognition. */
  preferOffline?: boolean;
  onPartialResult?: (transcript: string) => void;
  onVolumeChange?: (level: number) => void;
}

export interface SpeechCaptureResult {
  transcript: string;
  provider: SpeechProviderKind;
  durationMs: number;
}

export interface SpeechAdapter {
  readonly kind: SpeechProviderKind;
  isAvailable(locale: string): Promise<boolean>;
  start(options: SpeechStartOptions): Promise<void>;
  stop(): Promise<SpeechCaptureResult>;
  abort(): Promise<void>;
}

export interface VoiceCaptureCallbacks {
  onPartial?: (transcript: string) => void;
  onVolume?: (level: number) => void;
}

// 9. Model Catalog, RAM Profiler & Model Manager Contracts
export type ModelKind = 'llm_gguf' | 'whisper_ggml';
export type ModelProfile = 'light' | 'smart' | 'stt';
export type DeviceProfileTier = 'tier2_only' | 'light' | 'smart';

export interface ModelCatalogEntry {
  id: string;
  displayName: string;
  kind: ModelKind;
  profile: ModelProfile;
  repo: string;
  filename: string;
  downloadUrl: string;
  sizeBytes: number;
  minRamBytes: number;
  sha256?: string;
  supportsThinking?: boolean;
  isHybridRecurrent?: boolean;
  recommendedStopTokens?: string[];
}

export type ModelDownloadState =
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface ModelDownloadProgress {
  modelId: string;
  bytesWritten: number;
  totalBytes: number;
  /** Normalized progress in [0.0, 1.0]. */
  progress: number;
  state: ModelDownloadState;
}

export interface InstalledModelRecord {
  id: string;
  localUri: string;
  sizeBytes: number;
  verified: boolean;
  downloadedAt?: string;
}

export interface DeviceProfileInfo {
  totalRamBytes: number | null;
  recommendedProfile: DeviceProfileTier;
}

export interface ModelManager {
  getDeviceProfile(): Promise<DeviceProfileInfo>;
  listCatalog(): readonly ModelCatalogEntry[];
  listInstalled(): Promise<InstalledModelRecord[]>;
  download(
    modelId: string,
    onProgress?: (progress: ModelDownloadProgress) => void,
    signal?: AbortSignal,
  ): Promise<string>;
  pauseDownload(modelId: string): Promise<void>;
  resumeDownload(
    modelId: string,
    onProgress?: (progress: ModelDownloadProgress) => void,
  ): Promise<string>;
  deleteModel(modelId: string): Promise<void>;
  getLocalUri(modelId: string): Promise<string | null>;
}

// 10. Main Engine Capabilities, Config & Facade
export interface EngineCapabilities {
  appleFM: AppleFMAvailability;
  installedModels: string[];
  activeTier: InferenceTier;
  speechProvider: SpeechProviderKind | null;
}

export type BatteryLevelProvider = () => Promise<number | null> | number | null;

export interface LocalActionEngineConfig {
  registry: ActionRegistry;
  tier0Provider?: LLMProvider;
  tier1Provider?: LLMProvider;
  tier2Plugin?: Tier2FallbackPlugin;
  speechAdapters?: SpeechAdapter[];
  modelManager?: ModelManager;
  appleFMAvailabilityProbe?: () => Promise<AppleFMAvailability>;
  batteryLevelProvider?: BatteryLevelProvider;
  /** Default: ['tier0_apple_fm', 'tier1_llama_rn', 'tier2_deterministic']. */
  preferredTierOrder?: InferenceTier[];
  activeLlmModelId?: string;
  activeWhisperModelId?: string;
  /** Default: 4500 ms. */
  tier0TimeoutMs?: number;
  /** Default: 8000 ms. */
  tier1TimeoutMs?: number;
  /** Normalized [0.0, 1.0] battery floor below which Tier 1 LLM is skipped (e.g. 0.15). */
  lowBatteryThreshold?: number;
}

export interface LocalActionEngine {
  parseText(
    input: string,
    context: DomainRuntimeContext,
  ): Promise<EngineParseResult>;
  startVoiceCapture(
    context: DomainRuntimeContext,
    callbacks?: VoiceCaptureCallbacks,
  ): Promise<void>;
  stopVoiceCaptureAndParse(
    context: DomainRuntimeContext,
  ): Promise<EngineParseResult>;
  cancel(): Promise<void>;
  warmup(): Promise<void>;
  releaseResources(): Promise<void>;
  getCapabilities(): Promise<EngineCapabilities>;
}
