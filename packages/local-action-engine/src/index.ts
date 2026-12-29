export * from './types';
export {
  DEFAULT_TIER0_TIMEOUT_MS,
  DEFAULT_TIER1_TIMEOUT_MS,
  DEFAULT_TIER_ORDER,
  ENGINE_CONTRACT_VERSION,
  ENGINE_PACKAGE_NAME,
} from './constants';

export {
  JsonSchemaToGbnfCompiler,
  SchemaCompilationError,
  compileActionRegistryToRootSchema,
  compileSchemaToGbnf,
} from './gbnf';

export {
  repairJsonText,
  validateAndNormalizeEngineOutput,
  validateJsonAgainstSchema,
  type EngineOutputValidationResult,
  type SchemaValidationResult,
} from './validation';

export {
  addDaysIso,
  expandSpokenNumbers,
  extractAmountAndCurrency,
  extractDateWithSpans,
  formatIsoDate,
  isValidCalendarDate,
  normalizeUtterance,
  parseIsoDateParts,
  splitClausesGuarded,
  stripConversationalFillers,
  type AmountCurrencyResult,
  type DateExtractionResult,
  type DateMatchSpan,
  type NormalizeUtteranceOptions,
  type SplitClausesOptions,
} from './nlp';

export {
  LIGHT_PROFILE_MIN_RAM_BYTES,
  MODEL_CATALOG,
  SMART_PROFILE_MIN_RAM_BYTES,
  getDefaultModelForProfile,
  getModelById,
  recommendDeviceProfile,
} from './models';

export {
  SpeechCoordinator,
  SpeechUnavailableError,
  createSpeechCoordinator,
  type SpeechCoordinatorOptions,
} from './speech';

export {
  AppleFMProvider,
  LlamaRnProvider,
  OsSttSpeechAdapter,
  WhisperRnSpeechAdapter,
  createAppleFMProvider,
  createLlamaRnProvider,
  createOsSttSpeechAdapter,
  createWhisperRnSpeechAdapter,
  type AppleFMClient,
  type AppleFMGenerateCall,
  type AppleFMProviderConfig,
  type LlamaCompletionMessage,
  type LlamaCompletionParams,
  type LlamaCompletionResult,
  type LlamaContextInitParams,
  type LlamaContextLike,
  type LlamaRnBindings,
  type LlamaRnProviderConfig,
  type OsSttBindings,
  type OsSttErrorEvent,
  type OsSttResultEvent,
  type OsSttSpeechAdapterConfig,
  type OsSttStartParams,
  type OsSttSubscription,
  type OsSttVolumeEvent,
  type WhisperAudioRecorder,
  type WhisperContextLike,
  type WhisperRnBindings,
  type WhisperRnSpeechAdapterConfig,
  type WhisperTranscribeOptions,
} from './providers';

export {
  LocalActionEngineImpl,
  createLocalActionEngine,
} from './engine';
