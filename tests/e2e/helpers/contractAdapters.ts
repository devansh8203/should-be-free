import path from 'node:path';

const HELPER_DIR =
  typeof __dirname !== 'undefined'
    ? __dirname
    : path.resolve(process.cwd(), 'tests/e2e/helpers');

export const REPO_ROOT = path.resolve(HELPER_DIR, '../../..');

// ---------------------------------------------------------------------------
// Public Contract Structural Types (mirroring PROJECT.md § Interface Contracts)
// ---------------------------------------------------------------------------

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
  enum?: Array<string | number | boolean | null>;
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

export interface DomainRuntimeContext {
  referenceDateIso: string;
  timezone: string;
  locale: string;
  vocabularyHints?: string[];
  promptContextLines?: string[];
  metadata?: Record<string, unknown>;
}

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
  confidence: number;
  sourceTier: InferenceTier;
  rawTextSpan?: string;
}

export interface TierAttemptTrace {
  tier: InferenceTier;
  status: 'succeeded' | 'skipped' | 'failed';
  reason?: string;
  latencyMs: number;
  tokensPerSec?: number;
}

export interface EngineParseResult {
  transcript: string;
  proposals: ActionProposal[];
  tierUsed: InferenceTier;
  totalLatencyMs: number;
  trace: TierAttemptTrace[];
}

export interface Tier2FallbackPlugin {
  readonly id: string;
  parse(
    input: string,
    context: DomainRuntimeContext,
    registry: ActionRegistry,
  ): Promise<ActionProposal[]> | ActionProposal[];
}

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

export interface LLMProvider {
  readonly tier: Exclude<InferenceTier, 'tier2_deterministic'>;
  isAvailable(): Promise<{ available: boolean; reason?: string }>;
  generate(req: LLMProviderRequest): Promise<LLMProviderResponse>;
  cancel?(): Promise<void>;
  release?(): Promise<void>;
}

export interface SpeechStartOptions {
  locale: string;
  contextualStrings?: string[];
  preferOffline?: boolean;
  onPartialResult?: (transcript: string) => void;
  onVolumeChange?: (level: number) => void;
}

export interface SpeechAdapter {
  readonly kind: SpeechProviderKind;
  isAvailable(locale: string): Promise<boolean>;
  start(options: SpeechStartOptions): Promise<void>;
  stop(): Promise<{
    transcript: string;
    provider: SpeechProviderKind;
    durationMs: number;
  }>;
  abort(): Promise<void>;
}

export type ModelKind = 'llm_gguf' | 'whisper_ggml';
export type DeviceProfileTier = 'tier2_only' | 'light' | 'smart';

export interface ModelCatalogEntry {
  id: string;
  displayName: string;
  kind: ModelKind;
  profile: 'light' | 'smart' | 'stt';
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

export interface DatabaseDriver {
  execAsync(sql: string): Promise<void>;
  runAsync(
    sql: string,
    params?: unknown[],
  ): Promise<{ changes: number; lastInsertRowId?: number }>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
  withTransactionAsync<T>(fn: () => Promise<T>): Promise<T>;
  closeAsync(): Promise<void>;
}

export interface AppControllerContract {
  initialize(): Promise<unknown>;
  captureText(text: string, referenceDateIso?: string): Promise<unknown>;
  commitDrafts(drafts: unknown[]): Promise<unknown>;
  applyEditProposal(proposal: unknown): Promise<unknown>;
  applyDeleteProposal(proposal: unknown): Promise<unknown>;
  undoLastCommit(undoToken: string): Promise<unknown>;
  transactions: {
    list(filters?: Record<string, unknown>): Promise<unknown[]>;
    getById(id: string): Promise<unknown | null>;
    create(input: Record<string, unknown>): Promise<unknown>;
    update(id: string, patch: Record<string, unknown>): Promise<unknown>;
    delete(id: string): Promise<unknown>;
    getFilteredSummary(filters?: Record<string, unknown>): Promise<unknown>;
  };
  accounts: {
    list(includeArchived?: boolean): Promise<unknown[]>;
    create(input: Record<string, unknown>): Promise<unknown>;
    update(id: string, patch: Record<string, unknown>): Promise<unknown>;
    archive(id: string): Promise<unknown>;
    getLiveBalances(): Promise<unknown>;
    getNetWorth(): Promise<unknown>;
  };
  categories: {
    list(type?: string, includeArchived?: boolean): Promise<unknown[]>;
    create(input: Record<string, unknown>): Promise<unknown>;
    update(id: string, patch: Record<string, unknown>): Promise<unknown>;
    archive(id: string): Promise<unknown>;
    reorder(ids: string[]): Promise<unknown>;
  };
  budgets: {
    listForMonth(yearMonth: string): Promise<unknown[]>;
    setBudget(input: Record<string, unknown>): Promise<unknown>;
    deleteBudget(id: string): Promise<unknown>;
    getMonthlyAnalytics(yearMonth: string): Promise<unknown>;
  };
  recurring: {
    list(): Promise<unknown[]>;
    create(input: Record<string, unknown>): Promise<unknown>;
    update(id: string, patch: Record<string, unknown>): Promise<unknown>;
    pause(id: string, paused: boolean): Promise<unknown>;
    delete(id: string): Promise<unknown>;
    materializeDue(asOfDateIso?: string): Promise<unknown>;
    postNow(id: string, dateIso?: string): Promise<unknown>;
    skipNext(id: string): Promise<unknown>;
  };
  settings: {
    getAll(): Promise<unknown>;
    setDefaultCurrency(code: string): Promise<unknown>;
    setTheme(theme: string): Promise<unknown>;
    setAiProfile(profile: string): Promise<unknown>;
    setWhisperEnabled(enabled: boolean): Promise<unknown>;
  };
  portability: {
    exportCsv(filters?: Record<string, unknown>): Promise<unknown>;
    exportJsonBackup(): Promise<unknown>;
    validateBackup(jsonString: string): Promise<unknown>;
    restoreJsonBackup(jsonString: string): Promise<unknown>;
  };
  deepLink: {
    parseCaptureUrl(url: string): unknown;
  };
  widget: {
    getWidgetSnapshot(asOfDateIso?: string): Promise<unknown>;
  };
}

// ---------------------------------------------------------------------------
// Generic Resilient Field Accessors
// ---------------------------------------------------------------------------

export function asRecord(
  value: unknown,
  label = 'object',
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(
      `Contract error: expected ${label} to be a plain object, received ${value === null ? 'null' : typeof value}`,
    );
  }
  return value as Record<string, unknown>;
}

export function readField<T>(
  obj: unknown,
  keys: readonly string[],
  label: string,
): T {
  const rec = asRecord(obj, label);
  for (const key of keys) {
    if (key in rec && rec[key] !== undefined) {
      return rec[key] as T;
    }
  }
  throw new Error(
    `Contract error: missing required field "${label}" (tried [${keys.join(', ')}]); available keys: [${Object.keys(rec).join(', ')}]`,
  );
}

export function readOptionalField<T>(
  obj: unknown,
  keys: readonly string[],
): T | undefined {
  if (obj === null || typeof obj !== 'object') {
    return undefined;
  }
  const rec = obj as Record<string, unknown>;
  for (const key of keys) {
    if (key in rec && rec[key] !== undefined) {
      return rec[key] as T;
    }
  }
  return undefined;
}

export function parseBooleanFlag(value: unknown, label = 'boolean'): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  if (typeof value === 'string') {
    const norm = value.trim().toLowerCase();
    if (norm === 'true' || norm === '1' || norm === 'yes') {
      return true;
    }
    if (norm === 'false' || norm === '0' || norm === 'no') {
      return false;
    }
  }
  throw new Error(
    `Contract error: expected boolean flag for "${label}", received ${JSON.stringify(value)}`,
  );
}

function normalizeRatioOrPercent(
  rawPct: number,
  numerator: number,
  denominator: number,
): number {
  if (numerator > 0 && denominator > 0) {
    const expectedRatio = numerator / denominator;
    const expectedPct = expectedRatio * 100;
    if (
      Math.abs(rawPct - expectedRatio) < Math.abs(rawPct - expectedPct) &&
      Math.abs(rawPct - expectedRatio) <= Math.max(0.01, expectedRatio * 0.02)
    ) {
      return rawPct * 100;
    }
  }
  return rawPct;
}

const VALID_INFERENCE_TIERS = new Set<InferenceTier>([
  'tier0_apple_fm',
  'tier1_llama_rn',
  'tier2_deterministic',
]);

// ---------------------------------------------------------------------------
// Normalized DTO Types & Functions
// ---------------------------------------------------------------------------

export interface NormalizedDraft {
  raw: Record<string, unknown>;
  type: 'expense' | 'income' | 'transfer';
  amountMinor: number;
  currency: string;
  description: string;
  merchant?: string;
  categoryId?: string | null;
  categoryName?: string;
  accountId?: string | null;
  accountName?: string;
  toAccountId?: string | null;
  toAccountName?: string;
  occurredDate?: string;
  exchangeRate?: number;
  baseAmountMinor?: number;
  note?: string;
  sourceTier?: string;
  rawInput?: string;
}

export interface NormalizedCaptureResult {
  raw: Record<string, unknown>;
  transcript: string;
  drafts: NormalizedDraft[];
  rawDrafts: Record<string, unknown>[];
  editProposals: Record<string, unknown>[];
  rawEditProposals: Record<string, unknown>[];
  deleteProposals: Record<string, unknown>[];
  rawDeleteProposals: Record<string, unknown>[];
  proposals: ActionProposal[];
  tierUsed: InferenceTier;
  trace: TierAttemptTrace[];
  totalLatencyMs: number;
}

function normalizeDraft(rawDraft: unknown): NormalizedDraft {
  const rec = asRecord(rawDraft, 'draft');
  const rawAmountMinor = readOptionalField<number>(rec, [
    'amountMinor',
    'amount_minor',
  ]);
  const rawAmountMajor = readOptionalField<number>(rec, ['amount']);
  const currency =
    readOptionalField<string>(rec, ['currency', 'currencyCode']) ?? 'INR';
  const exp = currency.toUpperCase() === 'JPY' ? 0 : 2;
  const amountMinor =
    typeof rawAmountMinor === 'number'
      ? rawAmountMinor
      : typeof rawAmountMajor === 'number'
        ? Math.round(rawAmountMajor * Math.pow(10, exp))
        : 0;

  return {
    raw: rec,
    type:
      readOptionalField<'expense' | 'income' | 'transfer'>(rec, [
        'type',
        'transactionType',
      ]) ?? 'expense',
    amountMinor,
    currency,
    description:
      readOptionalField<string>(rec, ['description', 'title', 'merchant']) ??
      '',
    merchant: readOptionalField<string>(rec, ['merchant']),
    categoryId: readOptionalField<string | null>(rec, [
      'categoryId',
      'category_id',
    ]),
    categoryName: readOptionalField<string>(rec, [
      'categoryName',
      'category_name',
      'category',
    ]),
    accountId: readOptionalField<string | null>(rec, [
      'accountId',
      'account_id',
    ]),
    accountName: readOptionalField<string>(rec, [
      'accountName',
      'account_name',
      'account',
    ]),
    toAccountId: readOptionalField<string | null>(rec, [
      'toAccountId',
      'to_account_id',
    ]),
    toAccountName: readOptionalField<string>(rec, [
      'toAccountName',
      'to_account_name',
      'toAccount',
    ]),
    occurredDate: readOptionalField<string>(rec, [
      'occurredDate',
      'occurred_date',
      'date',
    ]),
    exchangeRate: readOptionalField<number>(rec, [
      'exchangeRate',
      'exchange_rate',
    ]),
    baseAmountMinor: readOptionalField<number>(rec, [
      'baseAmountMinor',
      'base_amount_minor',
    ]),
    note: readOptionalField<string>(rec, ['note', 'notes']),
    sourceTier: readOptionalField<string>(rec, ['sourceTier', 'source_tier']),
    rawInput: readOptionalField<string>(rec, ['rawInput', 'raw_input']),
  };
}

export function normalizeCaptureResult(raw: unknown): NormalizedCaptureResult {
  const rec = asRecord(raw, 'captureResult');
  const engineRes = readOptionalField<Record<string, unknown>>(rec, [
    'engineResult',
    'engine',
    'parseResult',
  ]);

  const rawDraftList =
    readOptionalField<unknown[]>(rec, ['drafts', 'items', 'transactionDrafts']) ??
    [];
  const rawDrafts = rawDraftList.map((d) => asRecord(d, 'draft'));
  const drafts = rawDrafts.map(normalizeDraft);

  const editList: Record<string, unknown>[] = [];
  const rawEditArray = readOptionalField<unknown[]>(rec, ['editProposals']);
  if (Array.isArray(rawEditArray)) {
    for (const item of rawEditArray) {
      if (item && typeof item === 'object') {
        editList.push(item as Record<string, unknown>);
      }
    }
  } else {
    const singleEdit = readOptionalField<unknown>(rec, ['editProposal']);
    if (singleEdit && typeof singleEdit === 'object') {
      editList.push(singleEdit as Record<string, unknown>);
    }
  }

  const deleteList: Record<string, unknown>[] = [];
  const rawDeleteArray = readOptionalField<unknown[]>(rec, ['deleteProposals']);
  if (Array.isArray(rawDeleteArray)) {
    for (const item of rawDeleteArray) {
      if (item && typeof item === 'object') {
        deleteList.push(item as Record<string, unknown>);
      }
    }
  } else {
    const singleDelete = readOptionalField<unknown>(rec, ['deleteProposal']);
    if (singleDelete && typeof singleDelete === 'object') {
      deleteList.push(singleDelete as Record<string, unknown>);
    }
  }

  const proposals =
    readOptionalField<ActionProposal[]>(rec, ['proposals']) ??
    readOptionalField<ActionProposal[]>(engineRes, ['proposals']) ??
    [];

  // Also lift edit/delete proposals from generic proposals array if controller did not separate them
  if (editList.length === 0) {
    for (const p of proposals) {
      if (p.action === 'edit_transaction') {
        editList.push(p as unknown as Record<string, unknown>);
      }
    }
  }
  if (deleteList.length === 0) {
    for (const p of proposals) {
      if (p.action === 'delete_transaction') {
        deleteList.push(p as unknown as Record<string, unknown>);
      }
    }
  }

  const tierUsed =
    readOptionalField<InferenceTier>(rec, ['tierUsed', 'tier_used', 'tier']) ??
    readOptionalField<InferenceTier>(engineRes, ['tierUsed', 'tier_used', 'tier']);
  if (!tierUsed || !VALID_INFERENCE_TIERS.has(tierUsed)) {
    throw new Error(
      `Contract error: captureResult missing valid tierUsed (received ${JSON.stringify(tierUsed)}); keys=[${Object.keys(rec).join(', ')}]`,
    );
  }

  const trace =
    readOptionalField<TierAttemptTrace[]>(rec, ['trace']) ??
    readOptionalField<TierAttemptTrace[]>(engineRes, ['trace']);
  if (!Array.isArray(trace)) {
    throw new Error(
      `Contract error: captureResult missing trace array; keys=[${Object.keys(rec).join(', ')}]`,
    );
  }

  const totalLatencyMs =
    readOptionalField<number>(rec, [
      'totalLatencyMs',
      'total_latency_ms',
      'latencyMs',
      'latency_ms',
    ]) ??
    readOptionalField<number>(engineRes, [
      'totalLatencyMs',
      'total_latency_ms',
      'latencyMs',
      'latency_ms',
    ]);
  if (
    typeof totalLatencyMs !== 'number' ||
    !Number.isFinite(totalLatencyMs) ||
    totalLatencyMs < 0
  ) {
    throw new Error(
      `Contract error: captureResult missing valid non-negative totalLatencyMs (received ${JSON.stringify(totalLatencyMs)}); keys=[${Object.keys(rec).join(', ')}]`,
    );
  }

  const transcript =
    readOptionalField<string>(rec, ['transcript', 'rawInput', 'input']) ??
    readOptionalField<string>(engineRes, ['transcript']) ??
    '';

  return {
    raw: rec,
    transcript,
    drafts,
    rawDrafts,
    editProposals: editList,
    rawEditProposals: editList,
    deleteProposals: deleteList,
    rawDeleteProposals: deleteList,
    proposals,
    tierUsed,
    trace,
    totalLatencyMs,
  };
}

export interface NormalizedTransaction {
  raw: Record<string, unknown>;
  id: string;
  type: 'expense' | 'income' | 'transfer';
  amountMinor: number;
  baseAmountMinor: number;
  currency: string;
  exchangeRate: number;
  description: string;
  merchant: string | null;
  note: string | null;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  occurredDate: string;
  occurredAt: string;
  recurringRuleId: string | null;
  recurringOccurrenceDate: string | null;
  sourceTier: string | null;
  rawInput: string | null;
}

export function normalizeTransaction(raw: unknown): NormalizedTransaction {
  const rec = asRecord(raw, 'transaction');
  const amountMinor = readField<number>(
    rec,
    ['amountMinor', 'amount_minor'],
    'transaction.amountMinor',
  );
  const baseAmountMinor = readField<number>(
    rec,
    ['baseAmountMinor', 'base_amount_minor'],
    'transaction.baseAmountMinor',
  );
  const currency = readField<string>(
    rec,
    ['currency', 'currencyCode'],
    'transaction.currency',
  );
  const exchangeRate = readField<number>(
    rec,
    ['exchangeRate', 'exchange_rate'],
    'transaction.exchangeRate',
  );
  const occurredAt = readField<string>(
    rec,
    ['occurredAt', 'occurred_at'],
    'transaction.occurredAt',
  );

  return {
    raw: rec,
    id: String(readField<string | number>(rec, ['id'], 'transaction.id')),
    type: readField<'expense' | 'income' | 'transfer'>(
      rec,
      ['type'],
      'transaction.type',
    ),
    amountMinor,
    baseAmountMinor,
    currency,
    exchangeRate,
    description:
      readOptionalField<string>(rec, ['description', 'title']) ?? '',
    merchant: readOptionalField<string | null>(rec, ['merchant']) ?? null,
    note: readOptionalField<string | null>(rec, ['note', 'notes']) ?? null,
    categoryId:
      readOptionalField<string | null>(rec, ['categoryId', 'category_id']) ??
      null,
    accountId: String(
      readField<string | number>(
        rec,
        ['accountId', 'account_id'],
        'transaction.accountId',
      ),
    ),
    toAccountId:
      readOptionalField<string | null>(rec, ['toAccountId', 'to_account_id']) ??
      null,
    occurredDate: readField<string>(
      rec,
      ['occurredDate', 'occurred_date', 'date'],
      'transaction.occurredDate',
    ),
    occurredAt,
    recurringRuleId:
      readOptionalField<string | null>(rec, [
        'recurringRuleId',
        'recurring_rule_id',
      ]) ?? null,
    recurringOccurrenceDate:
      readOptionalField<string | null>(rec, [
        'recurringOccurrenceDate',
        'recurring_occurrence_date',
      ]) ?? null,
    sourceTier:
      readOptionalField<string | null>(rec, ['sourceTier', 'source_tier']) ??
      null,
    rawInput:
      readOptionalField<string | null>(rec, ['rawInput', 'raw_input']) ?? null,
  };
}

export interface NormalizedCommitResult {
  raw: Record<string, unknown>;
  undoToken?: string;
  ids: string[];
  transactions: NormalizedTransaction[];
}

export function normalizeCommitResult(raw: unknown): NormalizedCommitResult {
  if (Array.isArray(raw)) {
    const txs = raw.map(normalizeTransaction);
    return {
      raw: { transactions: raw },
      ids: txs.map((t) => t.id),
      transactions: txs,
    };
  }
  const rec = asRecord(raw, 'commitResult');
  const undoToken = readOptionalField<string>(rec, [
    'undoToken',
    'undo_token',
    'token',
  ]);
  const list = readOptionalField<unknown[]>(rec, [
    'transactions',
    'created',
    'saved',
    'items',
  ]);
  const single = readOptionalField<unknown>(rec, ['transaction', 'updated', 'deleted']);
  const transactions: NormalizedTransaction[] = [];
  if (Array.isArray(list)) {
    for (const item of list) {
      if (item && typeof item === 'object') {
        transactions.push(normalizeTransaction(item));
      }
    }
  } else if (single && typeof single === 'object') {
    transactions.push(normalizeTransaction(single));
  }
  const explicitIds = readOptionalField<string[]>(rec, [
    'ids',
    'transactionIds',
  ]);
  const ids = explicitIds ?? transactions.map((t) => t.id);
  return { raw: rec, undoToken, ids, transactions };
}

export interface NormalizedAccount {
  raw: Record<string, unknown>;
  id: string;
  name: string;
  type: string;
  currency: string;
  openingBalanceMinor: number;
  isDefault: boolean;
  isArchived: boolean;
}

export function normalizeAccount(raw: unknown): NormalizedAccount {
  const rec = asRecord(raw, 'account');
  return {
    raw: rec,
    id: String(readField<string | number>(rec, ['id'], 'account.id')),
    name: readField<string>(rec, ['name'], 'account.name'),
    type: readOptionalField<string>(rec, ['type', 'kind']) ?? 'other',
    currency:
      readOptionalField<string>(rec, ['currency', 'currencyCode']) ?? 'INR',
    openingBalanceMinor:
      readOptionalField<number>(rec, [
        'openingBalanceMinor',
        'opening_balance_minor',
        'initialBalanceMinor',
      ]) ?? 0,
    isDefault: (() => {
      const rawDefault = readOptionalField<boolean | string | number>(rec, [
        'isDefault',
        'is_default',
      ]);
      return rawDefault !== undefined
        ? parseBooleanFlag(rawDefault, 'account.isDefault')
        : false;
    })(),
    isArchived: (() => {
      const rawArchived = readOptionalField<boolean | string | number>(rec, [
        'isArchived',
        'is_archived',
        'archived',
      ]);
      return rawArchived !== undefined
        ? parseBooleanFlag(rawArchived, 'account.isArchived')
        : false;
    })(),
  };
}

export interface NormalizedCategory {
  raw: Record<string, unknown>;
  id: string;
  name: string;
  type: string;
  icon: string;
  color: string;
  keywords: string[];
  sortOrder: number;
  isArchived: boolean;
}

export function normalizeCategory(raw: unknown): NormalizedCategory {
  const rec = asRecord(raw, 'category');
  const rawKeywords = readOptionalField<unknown>(rec, [
    'keywords',
    'nlKeywords',
    'nl_keywords',
  ]);
  let keywords: string[] = [];
  if (Array.isArray(rawKeywords)) {
    keywords = rawKeywords.map(String);
  } else if (typeof rawKeywords === 'string' && rawKeywords.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawKeywords);
      keywords = Array.isArray(parsed)
        ? parsed.map(String)
        : rawKeywords.split(',').map((s) => s.trim());
    } catch {
      keywords = rawKeywords
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }

  return {
    raw: rec,
    id: String(readField<string | number>(rec, ['id'], 'category.id')),
    name: readField<string>(rec, ['name'], 'category.name'),
    type: readOptionalField<string>(rec, ['type', 'kind']) ?? 'expense',
    icon: readOptionalField<string>(rec, ['icon']) ?? '',
    color: readOptionalField<string>(rec, ['color']) ?? '',
    keywords,
    sortOrder:
      readOptionalField<number>(rec, ['sortOrder', 'sort_order', 'position']) ??
      0,
    isArchived: (() => {
      const rawArchived = readOptionalField<boolean | string | number>(rec, [
        'isArchived',
        'is_archived',
        'archived',
      ]);
      return rawArchived !== undefined
        ? parseBooleanFlag(rawArchived, 'category.isArchived')
        : false;
    })(),
  };
}

export interface NormalizedBudget {
  raw: Record<string, unknown>;
  id: string;
  categoryId: string | null;
  yearMonth: string;
  limitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  percentUsed: number;
  status: 'safe' | 'warning' | 'over';
  safeToSpendMinor?: number;
}

export function normalizeBudget(raw: unknown): NormalizedBudget {
  const rec = asRecord(raw, 'budget');
  const limitMinor = readField<number>(
    rec,
    ['limitMinor', 'limit_minor'],
    'budget.limitMinor',
  );
  const spentMinor = readField<number>(
    rec,
    ['spentMinor', 'spent_minor', 'spent'],
    'budget.spentMinor',
  );
  const remainingMinor = readField<number>(
    rec,
    ['remainingMinor', 'remaining_minor', 'remaining'],
    'budget.remainingMinor',
  );
  const rawPct = readField<number>(
    rec,
    ['percentUsed', 'percent_used', 'percentage', 'utilizationPct', 'utilization'],
    'budget.percentUsed',
  );
  if (typeof rawPct !== 'number' || !Number.isFinite(rawPct)) {
    throw new Error(
      `Contract error: budget.percentUsed must be a finite number, received ${JSON.stringify(rawPct)}`,
    );
  }
  const percentUsed = normalizeRatioOrPercent(rawPct, spentMinor, limitMinor);

  const rawStatusVal = readField<string>(rec, ['status', 'state'], 'budget.status');
  if (typeof rawStatusVal !== 'string') {
    throw new Error(
      `Contract error: budget.status must be a string, received ${JSON.stringify(rawStatusVal)}`,
    );
  }
  const rawStatus = rawStatusVal.trim().toLowerCase();
  let status: 'safe' | 'warning' | 'over';
  if (rawStatus === 'over' || rawStatus === 'exceeded') {
    status = 'over';
  } else if (rawStatus === 'warning' || rawStatus === 'warn') {
    status = 'warning';
  } else if (rawStatus === 'safe' || rawStatus === 'ok') {
    status = 'safe';
  } else {
    throw new Error(
      `Contract error: unrecognized budget.status ${JSON.stringify(rawStatusVal)}; expected safe|warning|over`,
    );
  }

  return {
    raw: rec,
    id: String(
      readOptionalField<string | number>(rec, ['id', 'budgetId', 'budget_id']) ??
        '',
    ),
    categoryId:
      readOptionalField<string | null>(rec, ['categoryId', 'category_id']) ??
      null,
    yearMonth:
      readOptionalField<string>(rec, ['yearMonth', 'year_month', 'month']) ??
      '',
    limitMinor,
    spentMinor,
    remainingMinor,
    percentUsed,
    status,
    safeToSpendMinor: readOptionalField<number>(rec, [
      'safeToSpendMinor',
      'safe_to_spend_minor',
      'dailySafeToSpendMinor',
      'daily_safe_to_spend_minor',
    ]),
  };
}

export interface NormalizedRecurringRule {
  raw: Record<string, unknown>;
  id: string;
  type: string;
  amountMinor: number;
  currency: string;
  description: string;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  frequency: string;
  intervalCount: number;
  startDate: string;
  endDate: string | null;
  nextRunDate: string;
  isPaused: boolean;
}

export function normalizeRecurringRule(raw: unknown): NormalizedRecurringRule {
  const rec = asRecord(raw, 'recurringRule');
  return {
    raw: rec,
    id: String(readField<string | number>(rec, ['id'], 'recurringRule.id')),
    type: readOptionalField<string>(rec, ['type']) ?? 'expense',
    amountMinor: readField<number>(
      rec,
      ['amountMinor', 'amount_minor'],
      'recurringRule.amountMinor',
    ),
    currency: readOptionalField<string>(rec, ['currency']) ?? 'INR',
    description: readOptionalField<string>(rec, ['description']) ?? '',
    categoryId:
      readOptionalField<string | null>(rec, ['categoryId', 'category_id']) ??
      null,
    accountId: String(
      readField<string | number>(
        rec,
        ['accountId', 'account_id'],
        'recurringRule.accountId',
      ),
    ),
    toAccountId:
      readOptionalField<string | null>(rec, ['toAccountId', 'to_account_id']) ??
      null,
    frequency: readField<string>(
      rec,
      ['frequency', 'cadence'],
      'recurringRule.frequency',
    ),
    intervalCount:
      readOptionalField<number>(rec, ['intervalCount', 'interval_count']) ?? 1,
    startDate:
      readOptionalField<string>(rec, ['startDate', 'start_date']) ?? '',
    endDate:
      readOptionalField<string | null>(rec, ['endDate', 'end_date']) ?? null,
    nextRunDate: readField<string>(
      rec,
      ['nextRunDate', 'next_run_date'],
      'recurringRule.nextRunDate',
    ),
    isPaused: (() => {
      const rawPaused = readOptionalField<boolean | string | number>(rec, [
        'isPaused',
        'is_paused',
        'paused',
      ]);
      return rawPaused !== undefined
        ? parseBooleanFlag(rawPaused, 'recurringRule.isPaused')
        : false;
    })(),
  };
}

export interface NormalizedBalance {
  accountId: string;
  name?: string;
  balanceMinor: number;
  currency?: string;
}

export function normalizeLiveBalances(raw: unknown): NormalizedBalance[] {
  let balances: NormalizedBalance[];
  if (Array.isArray(raw)) {
    balances = raw.map((item) => {
      const rec = asRecord(item, 'liveBalance');
      return {
        accountId: String(
          readField<string | number>(
            rec,
            ['accountId', 'account_id', 'id'],
            'liveBalance.accountId',
          ),
        ),
        name: readOptionalField<string>(rec, ['name', 'accountName']),
        balanceMinor: readField<number>(
          rec,
          [
            'balanceMinor',
            'balance_minor',
            'currentBalanceMinor',
            'current_balance_minor',
            'liveBalanceMinor',
          ],
          'liveBalance.balanceMinor',
        ),
        currency: readOptionalField<string>(rec, ['currency']),
      };
    });
  } else {
    const rec = asRecord(raw, 'liveBalances');
    const inner = readOptionalField<unknown[]>(rec, ['balances', 'accounts']);
    if (Array.isArray(inner)) {
      return normalizeLiveBalances(inner);
    }
    balances = Object.entries(rec).map(([accountId, val]) => ({
      accountId,
      balanceMinor:
        typeof val === 'number'
          ? val
          : readField<number>(
              val,
              ['balanceMinor', 'currentBalanceMinor', 'balance_minor'],
              `liveBalances[${accountId}]`,
            ),
    }));
  }
  return balances.sort((a, b) => a.accountId.localeCompare(b.accountId));
}

export function normalizeNetWorth(raw: unknown): number {
  if (typeof raw === 'number') {
    return raw;
  }
  return readField<number>(
    raw,
    [
      'netWorthMinor',
      'net_worth_minor',
      'totalMinor',
      'total_minor',
      'netWorth',
    ],
    'netWorth',
  );
}

export interface NormalizedMonthlyAnalytics {
  raw: Record<string, unknown>;
  yearMonth?: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  savingsRate: number | null;
  categoryBreakdown: Array<{
    categoryId: string | null;
    categoryName: string;
    color?: string;
    spentMinor: number;
    percentage: number;
  }>;
  dailyTrends: Array<{
    date: string;
    expenseMinor: number;
    incomeMinor?: number;
  }>;
  weeklyTrends: Array<{
    label: string;
    expenseMinor: number;
    incomeMinor?: number;
  }>;
}

export function normalizeMonthlyAnalytics(
  raw: unknown,
): NormalizedMonthlyAnalytics {
  const rec = asRecord(raw, 'monthlyAnalytics');
  const cashflow = readOptionalField<Record<string, unknown>>(rec, ['cashflow']);
  const incomeMinor =
    readOptionalField<number>(rec, [
      'totalIncomeMinor',
      'incomeMinor',
      'total_income_minor',
      'income_minor',
    ]) ??
    readOptionalField<number>(cashflow, [
      'totalIncomeMinor',
      'incomeMinor',
      'income',
    ]);
  if (typeof incomeMinor !== 'number' || !Number.isFinite(incomeMinor)) {
    throw new Error(
      `Contract error: monthlyAnalytics missing numeric incomeMinor; keys=[${Object.keys(rec).join(', ')}]`,
    );
  }
  const expenseMinor =
    readOptionalField<number>(rec, [
      'totalExpenseMinor',
      'expenseMinor',
      'total_expense_minor',
      'expense_minor',
    ]) ??
    readOptionalField<number>(cashflow, [
      'totalExpenseMinor',
      'expenseMinor',
      'expense',
    ]);
  if (typeof expenseMinor !== 'number' || !Number.isFinite(expenseMinor)) {
    throw new Error(
      `Contract error: monthlyAnalytics missing numeric expenseMinor; keys=[${Object.keys(rec).join(', ')}]`,
    );
  }
  const netMinor =
    readOptionalField<number>(rec, ['netMinor', 'net_minor', 'netCashflowMinor']) ??
    readOptionalField<number>(cashflow, ['netMinor', 'net']);
  if (typeof netMinor !== 'number' || !Number.isFinite(netMinor)) {
    throw new Error(
      `Contract error: monthlyAnalytics missing numeric netMinor; keys=[${Object.keys(rec).join(', ')}]`,
    );
  }
  const rawSavings =
    readOptionalField<number | null>(rec, ['savingsRate', 'savings_rate']) ??
    readOptionalField<number | null>(cashflow, ['savingsRate', 'savings_rate']) ??
    null;

  const rawBreakdown =
    readOptionalField<unknown[]>(rec, [
      'categoryBreakdown',
      'category_breakdown',
      'categories',
      'byCategory',
    ]) ?? [];
  const categoryBreakdown = rawBreakdown.map((entry) => {
    const e = asRecord(entry, 'categoryBreakdownItem');
    const spentMinor = readField<number>(
      e,
      ['spentMinor', 'amountMinor', 'totalMinor', 'spent_minor', 'amount_minor'],
      'categoryBreakdown.spentMinor',
    );
    const rawPct = readField<number>(
      e,
      ['percentage', 'percent', 'sharePct', 'share'],
      'categoryBreakdown.percentage',
    );
    if (typeof rawPct !== 'number' || !Number.isFinite(rawPct)) {
      throw new Error(
        `Contract error: categoryBreakdown.percentage must be a finite number, received ${JSON.stringify(rawPct)}`,
      );
    }
    const percentage = normalizeRatioOrPercent(rawPct, spentMinor, expenseMinor);
    return {
      categoryId:
        readOptionalField<string | null>(e, ['categoryId', 'category_id', 'id']) ??
        null,
      categoryName:
        readOptionalField<string>(e, ['categoryName', 'category_name', 'name']) ??
        '',
      color: readOptionalField<string>(e, ['color']),
      spentMinor,
      percentage,
    };
  });

  const rawDaily =
    readOptionalField<unknown[]>(rec, [
      'dailyTrend',
      'dailyTrends',
      'daily_trend',
      'daily_trends',
      'trends',
    ]) ?? [];
  const dailyTrends = rawDaily.map((entry) => {
    const e = asRecord(entry, 'dailyTrendItem');
    return {
      date:
        readOptionalField<string>(e, ['date', 'day', 'occurredDate', 'label']) ??
        '',
      expenseMinor:
        readOptionalField<number>(e, [
          'expenseMinor',
          'totalExpenseMinor',
          'amountMinor',
          'spentMinor',
          'expense_minor',
        ]) ?? 0,
      incomeMinor: readOptionalField<number>(e, [
        'incomeMinor',
        'totalIncomeMinor',
        'income_minor',
      ]),
    };
  });

  const rawWeekly =
    readOptionalField<unknown[]>(rec, [
      'weeklyTrend',
      'weeklyTrends',
      'weekly_trend',
      'weekly_trends',
    ]) ?? [];
  const weeklyTrends = rawWeekly.map((entry) => {
    const e = asRecord(entry, 'weeklyTrendItem');
    return {
      label:
        readOptionalField<string>(e, ['label', 'week', 'weekStart', 'startDate']) ??
        '',
      expenseMinor:
        readOptionalField<number>(e, [
          'expenseMinor',
          'totalExpenseMinor',
          'amountMinor',
          'spentMinor',
        ]) ?? 0,
      incomeMinor: readOptionalField<number>(e, [
        'incomeMinor',
        'totalIncomeMinor',
      ]),
    };
  });

  return {
    raw: rec,
    yearMonth: readOptionalField<string>(rec, ['yearMonth', 'year_month']),
    incomeMinor,
    expenseMinor,
    netMinor,
    savingsRate: rawSavings,
    categoryBreakdown,
    dailyTrends,
    weeklyTrends,
  };
}

export interface NormalizedFilteredSummary {
  raw: Record<string, unknown>;
  count: number;
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  netMinor: number;
}

export function normalizeFilteredSummary(
  raw: unknown,
): NormalizedFilteredSummary {
  const rec = asRecord(raw, 'filteredSummary');
  const totalIncomeMinor = readField<number>(
    rec,
    ['totalIncomeMinor', 'incomeMinor', 'total_income_minor'],
    'filteredSummary.totalIncomeMinor',
  );
  const totalExpenseMinor = readField<number>(
    rec,
    ['totalExpenseMinor', 'expenseMinor', 'total_expense_minor'],
    'filteredSummary.totalExpenseMinor',
  );
  const netMinor = readField<number>(
    rec,
    ['netMinor', 'net_minor'],
    'filteredSummary.netMinor',
  );
  const count = readField<number>(
    rec,
    ['count', 'totalCount', 'transactionCount'],
    'filteredSummary.count',
  );
  for (const [label, value] of [
    ['count', count],
    ['totalIncomeMinor', totalIncomeMinor],
    ['totalExpenseMinor', totalExpenseMinor],
    ['netMinor', netMinor],
  ] as const) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(
        `Contract error: filteredSummary.${label} must be a finite number, received ${JSON.stringify(value)}`,
      );
    }
  }
  return { raw: rec, count, totalIncomeMinor, totalExpenseMinor, netMinor };
}

export function normalizeJsonBackupString(raw: unknown): string {
  if (typeof raw === 'string') {
    return raw;
  }
  const rec = asRecord(raw, 'jsonBackup');
  const str = readOptionalField<string>(rec, ['json', 'content', 'payload']);
  if (typeof str === 'string') {
    return str;
  }
  return JSON.stringify(rec);
}

export function normalizeCsvString(raw: unknown): string {
  if (typeof raw === 'string') {
    return raw;
  }
  const rec = asRecord(raw, 'csvExport');
  return readField<string>(rec, ['csv', 'content', 'data'], 'csvExport.csv');
}

export interface NormalizedBackupValidation {
  raw: Record<string, unknown>;
  valid: boolean;
  errors: string[];
  counts?: Record<string, number>;
}

export function normalizeBackupValidation(
  raw: unknown,
): NormalizedBackupValidation {
  const rec = asRecord(raw, 'backupValidation');
  const rawValid = readField<boolean | string | number>(
    rec,
    ['valid', 'ok', 'isValid'],
    'backupValidation.valid',
  );
  const valid = parseBooleanFlag(rawValid, 'backupValidation.valid');
  const rawErrors = readOptionalField<unknown>(rec, ['errors', 'issues']);
  const singleError = readOptionalField<string>(rec, ['error', 'message']);
  const errors: string[] = Array.isArray(rawErrors)
    ? rawErrors.map((e) =>
        typeof e === 'string' ? e : JSON.stringify(e),
      )
    : singleError
      ? [singleError]
      : [];
  const counts = readOptionalField<Record<string, number>>(rec, [
    'counts',
    'preview',
    'summary',
  ]);
  return { raw: rec, valid, errors, counts };
}

export interface NormalizedDeepLink {
  raw: unknown;
  valid: boolean;
  route?: string;
  mode?: string;
}

export function normalizeDeepLink(raw: unknown): NormalizedDeepLink {
  if (raw === null || raw === undefined) {
    return { raw, valid: false };
  }
  const rec = asRecord(raw, 'deepLink');
  const explicitValid = readOptionalField<boolean>(rec, ['valid', 'ok', 'isValid']);
  const mode = readOptionalField<string>(rec, ['mode', 'captureMode']);
  const route = readOptionalField<string>(rec, ['route', 'screen', 'path']);
  const valid =
    typeof explicitValid === 'boolean'
      ? explicitValid
      : Boolean(mode || route);
  return { raw: rec, valid, route, mode };
}

export interface NormalizedWidgetSnapshot {
  raw: Record<string, unknown>;
  todaySpendMinor: number;
  monthSpendMinor: number;
  currency: string;
  recentTransactions: NormalizedTransaction[];
  deepLinks: { voice?: string; text?: string };
}

export function normalizeWidgetSnapshot(raw: unknown): NormalizedWidgetSnapshot {
  const rec = asRecord(raw, 'widgetSnapshot');
  const todaySpendMinor = readField<number>(
    rec,
    [
      'todaySpendMinor',
      'todaySpentMinor',
      'todayExpenseMinor',
      'today_spend_minor',
    ],
    'widgetSnapshot.todaySpendMinor',
  );
  const monthSpendMinor = readField<number>(
    rec,
    [
      'monthSpendMinor',
      'monthSpentMinor',
      'monthlySpendMinor',
      'monthExpenseMinor',
      'month_spend_minor',
    ],
    'widgetSnapshot.monthSpendMinor',
  );
  const currency = readField<string>(
    rec,
    ['currency', 'defaultCurrency', 'default_currency'],
    'widgetSnapshot.currency',
  );
  if (typeof todaySpendMinor !== 'number' || !Number.isFinite(todaySpendMinor)) {
    throw new Error(
      `Contract error: widgetSnapshot.todaySpendMinor must be a finite number, received ${JSON.stringify(todaySpendMinor)}`,
    );
  }
  if (typeof monthSpendMinor !== 'number' || !Number.isFinite(monthSpendMinor)) {
    throw new Error(
      `Contract error: widgetSnapshot.monthSpendMinor must be a finite number, received ${JSON.stringify(monthSpendMinor)}`,
    );
  }
  if (typeof currency !== 'string' || currency.trim().length === 0) {
    throw new Error(
      `Contract error: widgetSnapshot.currency must be a non-empty string, received ${JSON.stringify(currency)}`,
    );
  }
  const rawRecent =
    readOptionalField<unknown[]>(rec, [
      'recentTransactions',
      'recentItems',
      'recent',
    ]) ?? [];
  const recentTransactions = rawRecent.map((item) => {
    const r = asRecord(item, 'widgetRecentTx');
    return {
      raw: r,
      id: String(readOptionalField<string | number>(r, ['id']) ?? ''),
      type:
        readOptionalField<'expense' | 'income' | 'transfer'>(r, ['type']) ??
        'expense',
      amountMinor:
        readOptionalField<number>(r, ['amountMinor', 'amount_minor']) ?? 0,
      baseAmountMinor:
        readOptionalField<number>(r, [
          'baseAmountMinor',
          'base_amount_minor',
          'amountMinor',
          'amount_minor',
        ]) ?? 0,
      currency: readOptionalField<string>(r, ['currency']) ?? currency,
      exchangeRate:
        readOptionalField<number>(r, ['exchangeRate', 'exchange_rate']) ?? 1,
      description:
        readOptionalField<string>(r, ['description', 'merchant', 'title']) ??
        '',
      merchant: readOptionalField<string | null>(r, ['merchant']) ?? null,
      note: readOptionalField<string | null>(r, ['note']) ?? null,
      categoryId:
        readOptionalField<string | null>(r, ['categoryId', 'category_id']) ??
        null,
      accountId: String(
        readOptionalField<string | number>(r, ['accountId', 'account_id']) ??
          '',
      ),
      toAccountId:
        readOptionalField<string | null>(r, ['toAccountId', 'to_account_id']) ??
        null,
      occurredDate:
        readOptionalField<string>(r, ['occurredDate', 'occurred_date', 'date']) ??
        '',
      occurredAt:
        readOptionalField<string>(r, ['occurredAt', 'occurred_at']) ?? '',
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      sourceTier: null,
      rawInput: null,
    };
  });

  const deepLinksRec = readOptionalField<Record<string, unknown>>(rec, [
    'deepLinks',
    'quickActions',
    'actions',
    'links',
  ]);
  const voice =
    readOptionalField<string>(deepLinksRec, [
      'voice',
      'voiceUrl',
      'voiceCaptureUrl',
    ]) ?? readOptionalField<string>(rec, ['voiceCaptureUrl', 'voiceDeepLink']);
  const text =
    readOptionalField<string>(deepLinksRec, [
      'text',
      'textUrl',
      'textCaptureUrl',
    ]) ?? readOptionalField<string>(rec, ['textCaptureUrl', 'textDeepLink']);

  return {
    raw: rec,
    todaySpendMinor,
    monthSpendMinor,
    currency,
    recentTransactions,
    deepLinks: { voice, text },
  };
}

export interface NormalizedSettings {
  raw: Record<string, unknown>;
  defaultCurrency: string;
  theme: string;
  aiProfile: string;
  whisperEnabled: boolean;
}

export function normalizeSettings(raw: unknown): NormalizedSettings {
  const rec = asRecord(raw, 'settings');
  const defaultCurrency = readField<string>(
    rec,
    ['defaultCurrency', 'default_currency', 'currency'],
    'settings.defaultCurrency',
  );
  const theme = readField<string>(
    rec,
    ['theme', 'appearance'],
    'settings.theme',
  );
  const aiProfile = readField<string>(
    rec,
    ['aiProfile', 'ai_profile', 'profile'],
    'settings.aiProfile',
  );
  const rawWhisper = readField<boolean | string | number>(
    rec,
    ['whisperEnabled', 'whisper_enabled', 'whisperFallbackEnabled'],
    'settings.whisperEnabled',
  );
  return {
    raw: rec,
    defaultCurrency,
    theme,
    aiProfile,
    whisperEnabled: parseBooleanFlag(rawWhisper, 'settings.whisperEnabled'),
  };
}

// ---------------------------------------------------------------------------
// Entity Lookup & Failure Helpers
// ---------------------------------------------------------------------------

export function findAccountByName(
  accounts: NormalizedAccount[],
  nameOrPattern: string | RegExp,
): NormalizedAccount {
  const match = accounts.find((a) =>
    typeof nameOrPattern === 'string'
      ? a.name.toLowerCase().includes(nameOrPattern.toLowerCase())
      : nameOrPattern.test(a.name),
  );
  if (!match) {
    throw new Error(
      `Account matching ${String(nameOrPattern)} not found in [${accounts.map((a) => a.name).join(', ')}]`,
    );
  }
  return match;
}

export function findCategoryByName(
  categories: NormalizedCategory[],
  nameOrPattern: string | RegExp,
): NormalizedCategory {
  const match = categories.find((c) =>
    typeof nameOrPattern === 'string'
      ? c.name.toLowerCase().includes(nameOrPattern.toLowerCase())
      : nameOrPattern.test(c.name),
  );
  if (!match) {
    throw new Error(
      `Category matching ${String(nameOrPattern)} not found in [${categories.map((c) => c.name).join(', ')}]`,
    );
  }
  return match;
}

export function getBalanceForAccount(
  balances: NormalizedBalance[],
  accountId: string,
): number {
  const entry = balances.find((b) => b.accountId === accountId);
  if (!entry) {
    throw new Error(
      `Balance for account "${accountId}" not found in [${balances.map((b) => b.accountId).join(', ')}]`,
    );
  }
  return entry.balanceMinor;
}

export function isResultRejected(raw: unknown): boolean {
  if (raw === null || raw === false) {
    return true;
  }
  if (typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    if (
      rec.ok === false ||
      rec.valid === false ||
      rec.success === false ||
      rec.applied === false ||
      rec.undone === false ||
      rec.expired === true
    ) {
      return true;
    }
  }
  return false;
}

export async function expectRejectsOrFails(
  fn: () => Promise<unknown>,
): Promise<void> {
  let threw = false;
  let result: unknown;
  try {
    result = await fn();
  } catch (err) {
    if (err instanceof TypeError || err instanceof ReferenceError) {
      throw err;
    }
    threw = true;
  }
  if (!threw && !isResultRejected(result)) {
    throw new Error(
      `Expected operation to reject or return failure status, but succeeded with: ${JSON.stringify(result)}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Centralized Canonical Input Builders (PROJECT.md § 4 & TEST_INFRA.md § 2)
// ---------------------------------------------------------------------------

export interface TransactionInputParams {
  type: 'expense' | 'income' | 'transfer';
  amountMinor: number;
  currency?: string;
  exchangeRate?: number;
  baseAmountMinor?: number;
  description: string;
  merchant?: string;
  note?: string;
  categoryId?: string | null;
  accountId: string;
  toAccountId?: string | null;
  occurredDate: string;
  occurredAt?: string;
}

export function buildTransactionInput(
  params: TransactionInputParams,
): Record<string, unknown> {
  const input: Record<string, unknown> = {
    type: params.type,
    amountMinor: params.amountMinor,
    currency: params.currency ?? 'INR',
    description: params.description,
    accountId: params.accountId,
    occurredDate: params.occurredDate,
  };
  if (params.occurredAt !== undefined) {
    input.occurredAt = params.occurredAt;
  } else {
    input.occurredAt = `${params.occurredDate}T06:30:00.000Z`;
  }
  if (params.exchangeRate !== undefined) {
    input.exchangeRate = params.exchangeRate;
  }
  if (params.baseAmountMinor !== undefined) {
    input.baseAmountMinor = params.baseAmountMinor;
  }
  if (params.merchant !== undefined) {
    input.merchant = params.merchant;
  }
  if (params.note !== undefined) {
    input.note = params.note;
  }
  if (params.categoryId !== undefined) {
    input.categoryId = params.categoryId;
  }
  if (params.toAccountId !== undefined) {
    input.toAccountId = params.toAccountId;
  }
  return input;
}

export interface AccountInputParams {
  name: string;
  type?: 'upi' | 'cash' | 'bank' | 'credit_card' | 'savings' | 'wallet';
  currency?: string;
  openingBalanceMinor?: number;
  isDefault?: boolean;
}

export function buildAccountInput(
  params: AccountInputParams,
): Record<string, unknown> {
  return {
    name: params.name,
    type: params.type ?? 'bank',
    currency: params.currency ?? 'INR',
    openingBalanceMinor: params.openingBalanceMinor ?? 0,
    ...(params.isDefault !== undefined ? { isDefault: params.isDefault } : {}),
  };
}

export interface CategoryInputParams {
  name: string;
  type?: 'expense' | 'income';
  icon?: string;
  color?: string;
  keywords?: string[];
}

export function buildCategoryInput(
  params: CategoryInputParams,
): Record<string, unknown> {
  return {
    name: params.name,
    type: params.type ?? 'expense',
    icon: params.icon ?? 'tag',
    color: params.color ?? '#4F46E5',
    keywords: params.keywords ?? [],
  };
}

export interface BudgetInputParams {
  categoryId: string | null;
  yearMonth: string;
  limitMinor: number;
}

export function buildBudgetInput(
  params: BudgetInputParams,
): Record<string, unknown> {
  return {
    categoryId: params.categoryId,
    yearMonth: params.yearMonth,
    limitMinor: params.limitMinor,
  };
}

export interface RecurringInputParams {
  type: 'expense' | 'income' | 'transfer';
  amountMinor: number;
  currency?: string;
  description: string;
  categoryId?: string | null;
  accountId: string;
  toAccountId?: string | null;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  intervalCount?: number;
  startDate: string;
  endDate?: string | null;
}

export function buildRecurringInput(
  params: RecurringInputParams,
): Record<string, unknown> {
  return {
    type: params.type,
    amountMinor: params.amountMinor,
    currency: params.currency ?? 'INR',
    description: params.description,
    categoryId: params.categoryId ?? null,
    accountId: params.accountId,
    toAccountId: params.toAccountId ?? null,
    frequency: params.frequency,
    intervalCount: params.intervalCount ?? 1,
    startDate: params.startDate,
    nextRunDate: params.startDate,
    ...(params.endDate !== undefined ? { endDate: params.endDate } : {}),
  };
}

export interface TransactionFilterParams {
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  type?: 'expense' | 'income' | 'transfer';
  types?: Array<'expense' | 'income' | 'transfer'>;
  categoryIds?: string[];
  accountIds?: string[];
  currency?: string;
  minAmountMinor?: number;
  maxAmountMinor?: number;
}

export function buildTransactionFilters(
  params: TransactionFilterParams,
): Record<string, unknown> {
  const filters: Record<string, unknown> = {};
  if (params.search !== undefined) filters.search = params.search;
  if (params.dateFrom !== undefined) {
    filters.dateFrom = params.dateFrom;
    filters.startDate = params.dateFrom;
  }
  if (params.dateTo !== undefined) {
    filters.dateTo = params.dateTo;
    filters.endDate = params.dateTo;
  }
  if (params.type !== undefined) filters.type = params.type;
  if (params.types !== undefined) filters.types = params.types;
  if (params.categoryIds !== undefined) filters.categoryIds = params.categoryIds;
  if (params.accountIds !== undefined) filters.accountIds = params.accountIds;
  if (params.currency !== undefined) filters.currency = params.currency;
  if (params.minAmountMinor !== undefined)
    filters.minAmountMinor = params.minAmountMinor;
  if (params.maxAmountMinor !== undefined)
    filters.maxAmountMinor = params.maxAmountMinor;
  return filters;
}

// ---------------------------------------------------------------------------
// Engine & ActionRegistry Dynamic Public-Contract Adapters
// ---------------------------------------------------------------------------

export interface LocalActionEngineModule {
  compileActionRegistryToRootSchema(registry: ActionRegistry): JsonSchema;
  compileSchemaToGbnf(schema: JsonSchema): string;
  createLocalActionEngine(config: Record<string, unknown>): Record<string, unknown>;
  recommendDeviceProfile(totalRamBytes: number | null): DeviceProfileTier;
  MODEL_CATALOG: readonly ModelCatalogEntry[];
  createSpeechCoordinator?: (
    adapters: readonly SpeechAdapter[],
    options?: Record<string, unknown>,
  ) => Record<string, unknown>;
  SpeechCoordinator?: new (
    adapters: readonly SpeechAdapter[],
    options?: Record<string, unknown>,
  ) => Record<string, unknown>;
}

export function loadLocalActionEngineModule(): LocalActionEngineModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@should-be-free/local-action-engine') as LocalActionEngineModule;
}

export interface CreateTestEngineOptions {
  registry: ActionRegistry;
  tier0?: LLMProvider;
  tier1?: LLMProvider;
  tier2?: Tier2FallbackPlugin;
  tier0TimeoutMs?: number;
  tier1TimeoutMs?: number;
  lowBattery?: boolean;
  ruleOnly?: boolean;
  extraConfig?: Record<string, unknown>;
}

export function createTestEngine(
  options: CreateTestEngineOptions,
): Record<string, unknown> {
  const mod = loadLocalActionEngineModule();
  const providers: LLMProvider[] = [];
  if (options.tier0) providers.push(options.tier0);
  if (options.tier1) providers.push(options.tier1);

  const config: Record<string, unknown> = {
    registry: options.registry,
    providers,
    tier0Provider: options.tier0,
    tier1Provider: options.tier1,
    tier2Fallback: options.tier2,
    tier2Plugin: options.tier2,
    ...(options.tier0TimeoutMs !== undefined
      ? { tier0TimeoutMs: options.tier0TimeoutMs }
      : {}),
    ...(options.tier1TimeoutMs !== undefined
      ? { tier1TimeoutMs: options.tier1TimeoutMs }
      : {}),
    ...(options.lowBattery !== undefined
      ? {
          lowBattery: options.lowBattery,
          batteryLevelProvider: () => (options.lowBattery ? 0.1 : 1.0),
        }
      : {}),
    ...(options.ruleOnly !== undefined
      ? {
          ruleOnly: options.ruleOnly,
          ...(options.ruleOnly === true ? { profile: 'tier2_only' } : {}),
        }
      : {}),
    ...(options.extraConfig ?? {}),
  };
  const engine = mod.createLocalActionEngine(config);
  if (
    typeof engine.releaseResources === 'function' &&
    typeof engine.release !== 'function'
  ) {
    engine.release = () =>
      (engine.releaseResources as () => Promise<void>)();
  }
  return engine;
}

export async function parseWithEngine(
  engine: Record<string, unknown>,
  input: string,
  context: DomainRuntimeContext,
  opts?: Record<string, unknown>,
): Promise<EngineParseResult> {
  const fn = (engine.parseText ?? engine.parse) as
    | ((
        text: string,
        ctx: DomainRuntimeContext,
        options?: Record<string, unknown>,
      ) => Promise<EngineParseResult>)
    | undefined;
  if (typeof fn !== 'function') {
    throw new Error(
      `Contract error: LocalActionEngine exposes neither parseText() nor parse(); keys=[${Object.keys(engine).join(', ')}]`,
    );
  }
  return fn.call(engine, input, context, opts);
}

export interface SpeechCoordinatorContract {
  start(options: SpeechStartOptions): Promise<void>;
  stop(): Promise<{
    transcript: string;
    provider: SpeechProviderKind;
    durationMs: number;
  }>;
  abort(): Promise<void>;
}

export function createTestSpeechCoordinator(
  adapters: SpeechAdapter[],
  opts?: Record<string, unknown>,
): SpeechCoordinatorContract {
  const mod = loadLocalActionEngineModule();
  const primary = adapters.find(
    (a) =>
      a.kind === 'ios_speech_analyzer' || a.kind === 'expo_speech_recognition',
  );
  const fallback = adapters.find((a) => a.kind === 'whisper_rn');
  const cfg: Record<string, unknown> = {
    adapters,
    primary,
    fallback,
    osAdapter: primary,
    whisperAdapter: fallback,
    ...(opts ?? {}),
  };

  if (typeof mod.createSpeechCoordinator === 'function') {
    return mod.createSpeechCoordinator(
      adapters,
      opts,
    ) as unknown as SpeechCoordinatorContract;
  }
  if (typeof mod.SpeechCoordinator === 'function') {
    return new mod.SpeechCoordinator(
      adapters,
      opts,
    ) as unknown as SpeechCoordinatorContract;
  }
  throw new Error(
    `Contract error: @should-be-free/local-action-engine exports neither createSpeechCoordinator nor SpeechCoordinator; exports=[${Object.keys(mod).join(', ')}]`,
  );
}

export function loadExpenseActionRegistry(): ActionRegistry {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('@expense-tracker/domain/expenseActions') as Record<
    string,
    unknown
  >;
  for (const value of Object.values(mod)) {
    if (
      value &&
      typeof value === 'object' &&
      'domainName' in value &&
      'tools' in value &&
      Array.isArray((value as ActionRegistry).tools)
    ) {
      return value as ActionRegistry;
    }
  }
  for (const [key, value] of Object.entries(mod)) {
    if (typeof value === 'function' && /registry/i.test(key)) {
      const produced = (value as () => unknown)();
      if (
        produced &&
        typeof produced === 'object' &&
        'domainName' in produced &&
        'tools' in produced &&
        Array.isArray((produced as ActionRegistry).tools)
      ) {
        return produced as ActionRegistry;
      }
    }
  }
  throw new Error(
    `Contract error: could not locate ActionRegistry export in @expense-tracker/domain/expenseActions; keys=[${Object.keys(mod).join(', ')}]`,
  );
}

// ---------------------------------------------------------------------------
// Schema-Aware Fake JSON Generator (for Fake LLMProvider)
// ---------------------------------------------------------------------------

function resolveLocalRef(
  schema: JsonSchema | undefined,
  rootSchema: JsonSchema,
  visited = new Set<string>(),
): JsonSchema | undefined {
  if (!schema || typeof schema !== 'object') {
    return schema;
  }
  if (typeof schema.$ref !== 'string' || !schema.$ref.startsWith('#/')) {
    return schema;
  }
  if (visited.has(schema.$ref)) {
    return schema;
  }
  visited.add(schema.$ref);
  const pointer = schema.$ref.slice(2).split('/');
  let current: unknown = rootSchema;
  for (const rawSeg of pointer) {
    const seg = rawSeg.replace(/~1/g, '/').replace(/~0/g, '~');
    if (current && typeof current === 'object' && seg in current) {
      current = (current as Record<string, unknown>)[seg];
    } else {
      return schema;
    }
  }
  if (current && typeof current === 'object') {
    return resolveLocalRef(current as JsonSchema, rootSchema, visited);
  }
  return schema;
}

function extractCallKeys(
  candidateSchema: JsonSchema | undefined,
  rootSchema: JsonSchema,
  targetAction: string,
): { actionKey: string; argsKey: string } {
  const resolved = resolveLocalRef(candidateSchema, rootSchema);
  let matched = resolved;

  const variants = resolved?.oneOf ?? resolved?.anyOf;
  if (Array.isArray(variants) && variants.length > 0) {
    const resolvedVariants = variants
      .map((v) => resolveLocalRef(v, rootSchema))
      .filter((v): v is JsonSchema => Boolean(v));
    const exactMatch = resolvedVariants.find((v) => {
      const p = v.properties ?? {};
      for (const k of ['action', 'tool', 'name']) {
        const field = resolveLocalRef(p[k], rootSchema);
        if (field?.const === targetAction) {
          return true;
        }
        if (Array.isArray(field?.enum) && field.enum.includes(targetAction)) {
          return true;
        }
      }
      return false;
    });
    matched =
      exactMatch ??
      resolvedVariants.find((v) => Boolean(v.properties)) ??
      resolvedVariants[0];
  }

  const props = matched?.properties ?? {};
  const actionKey =
    'action' in props
      ? 'action'
      : 'tool' in props
        ? 'tool'
        : 'name' in props
          ? 'name'
          : 'action';
  const argsKey =
    'arguments' in props
      ? 'arguments'
      : 'args' in props
        ? 'args'
        : 'parameters' in props
          ? 'parameters'
          : 'arguments';
  return { actionKey, argsKey };
}

export function buildSchemaAwareFakeJson(
  rootSchema: JsonSchema,
  action: string,
  args: Record<string, unknown>,
  extraProposals?: Array<{ action: string; arguments: Record<string, unknown> }>,
): string {
  const allCalls = [{ action, arguments: args }, ...(extraProposals ?? [])];
  const resolvedRoot = resolveLocalRef(rootSchema, rootSchema) ?? rootSchema;

  // Case 1: Top-level array schema
  if (resolvedRoot.type === 'array') {
    return JSON.stringify(
      allCalls.map((c) => {
        const { actionKey, argsKey } = extractCallKeys(
          resolvedRoot.items,
          rootSchema,
          c.action,
        );
        return { [actionKey]: c.action, [argsKey]: c.arguments };
      }),
    );
  }

  const props = resolvedRoot.properties ?? {};

  // Case 2: Object wrapper with array field (e.g. { proposals: [...] }, { actions: [...] }, { calls: [...] })
  for (const arrayKey of [
    'proposals',
    'actions',
    'calls',
    'toolCalls',
    'tool_calls',
  ]) {
    const propSchema = resolveLocalRef(props[arrayKey], rootSchema);
    if (propSchema?.type === 'array') {
      return JSON.stringify({
        [arrayKey]: allCalls.map((c) => {
          const { actionKey, argsKey } = extractCallKeys(
            propSchema.items,
            rootSchema,
            c.action,
          );
          return { [actionKey]: c.action, [argsKey]: c.arguments };
        }),
      });
    }
  }

  // Case 3: Top-level discriminated union (oneOf / anyOf)
  const variants = resolvedRoot.oneOf ?? resolvedRoot.anyOf;
  if (Array.isArray(variants) && variants.length > 0) {
    if (extraProposals && extraProposals.length > 0) {
      throw new Error(
        'buildSchemaAwareFakeJson: single-call union rootSchema cannot represent extraProposals',
      );
    }
    const { actionKey, argsKey } = extractCallKeys(
      resolvedRoot,
      rootSchema,
      action,
    );
    return JSON.stringify({ [actionKey]: action, [argsKey]: args });
  }

  // Case 4: Flat single-call object envelope ({ action, arguments } or { tool, arguments })
  if (extraProposals && extraProposals.length > 0) {
    throw new Error(
      'buildSchemaAwareFakeJson: single-call object rootSchema cannot represent extraProposals',
    );
  }
  const { actionKey, argsKey } = extractCallKeys(
    resolvedRoot,
    rootSchema,
    action,
  );
  return JSON.stringify({ [actionKey]: action, [argsKey]: args });
}

// ---------------------------------------------------------------------------
// GBNF Grammar Structural Validator
// ---------------------------------------------------------------------------

export interface GbnfValidationReport {
  valid: boolean;
  hasRoot: boolean;
  definedRules: string[];
  undefinedReferences: string[];
  syntaxErrors: string[];
}

function stripGbnfInlineComment(line: string): string {
  let inString = false;
  let inCharClass = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inString) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (inCharClass) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === ']') inCharClass = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      inCharClass = true;
    } else if (ch === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

const VALID_GBNF_IDENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

export function validateGbnfGrammar(gbnf: string): GbnfValidationReport {
  const syntaxErrors: string[] = [];
  if (typeof gbnf !== 'string' || gbnf.trim().length === 0) {
    return {
      valid: false,
      hasRoot: false,
      definedRules: [],
      undefinedReferences: [],
      syntaxErrors: ['GBNF grammar is empty'],
    };
  }

  const defined = new Set<string>();
  const rules: Array<{ name: string; rhs: string }> = [];
  const lines = gbnf.split(/\r?\n/);

  let currentName: string | null = null;
  let currentRhs: string[] = [];

  for (const rawLine of lines) {
    const line = stripGbnfInlineComment(rawLine).trim();
    if (line.length === 0) {
      continue;
    }
    const defMatch = /^([^\s:]+)\s*::=(.*)$/.exec(line);
    if (defMatch) {
      if (currentName !== null) {
        rules.push({ name: currentName, rhs: currentRhs.join(' ') });
      }
      const ruleName = defMatch[1];
      if (!VALID_GBNF_IDENT.test(ruleName)) {
        syntaxErrors.push(`Invalid rule name "${ruleName}"`);
      } else if (defined.has(ruleName)) {
        syntaxErrors.push(`Duplicate rule definition "${ruleName}"`);
      } else {
        defined.add(ruleName);
      }
      currentName = ruleName;
      currentRhs = [defMatch[2]];
    } else if (currentName !== null) {
      currentRhs.push(line);
    } else {
      syntaxErrors.push(`Orphan line before first rule: ${line.slice(0, 60)}`);
    }
  }
  if (currentName !== null) {
    rules.push({ name: currentName, rhs: currentRhs.join(' ') });
  }

  const hasRoot = defined.has('root');
  if (!hasRoot) {
    syntaxErrors.push('Missing required "root ::=" production');
  }

  const referenced = new Set<string>();

  for (const rule of rules) {
    const rhs = rule.rhs.trim();
    if (rhs.length === 0) {
      syntaxErrors.push(`Empty right-hand side in rule "${rule.name}"`);
      continue;
    }

    let inString = false;
    let inCharClass = false;
    let parenDepth = 0;
    let i = 0;

    while (i < rhs.length) {
      const ch = rhs[i];
      if (inString) {
        if (ch === '\\') {
          if (i + 1 >= rhs.length) {
            break;
          }
          i += 2;
          continue;
        }
        if (ch === '"') {
          inString = false;
        }
        i += 1;
        continue;
      }
      if (inCharClass) {
        if (ch === '\\') {
          if (i + 1 >= rhs.length) {
            break;
          }
          i += 2;
          continue;
        }
        if (ch === ']') {
          inCharClass = false;
        }
        i += 1;
        continue;
      }
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if (ch === '|' || ch === '*' || ch === '+' || ch === '?') {
        i += 1;
        continue;
      }
      if (ch === '"') {
        inString = true;
        i += 1;
        continue;
      }
      if (ch === '[') {
        inCharClass = true;
        i += 1;
        continue;
      }
      if (ch === ']') {
        syntaxErrors.push(`Unmatched "]" in rule "${rule.name}"`);
        i += 1;
        continue;
      }
      if (ch === '(') {
        parenDepth += 1;
        i += 1;
        continue;
      }
      if (ch === ')') {
        parenDepth -= 1;
        if (parenDepth < 0) {
          syntaxErrors.push(`Unmatched ")" in rule "${rule.name}"`);
        }
        i += 1;
        continue;
      }
      if (ch === '}') {
        syntaxErrors.push(`Unmatched "}" in rule "${rule.name}"`);
        i += 1;
        continue;
      }
      if (ch === '{') {
        const closeBrace = rhs.indexOf('}', i + 1);
        if (closeBrace === -1) {
          syntaxErrors.push(`Unclosed "{" repetition in rule "${rule.name}"`);
          break;
        }
        const quant = rhs.slice(i + 1, closeBrace);
        const qMatch = /^(\d+)(?:,(\d*))?$/.exec(quant);
        if (!qMatch) {
          syntaxErrors.push(
            `Invalid repetition quantifier "{${quant}}" in rule "${rule.name}"`,
          );
        } else if (qMatch[2] !== undefined && qMatch[2].length > 0) {
          const min = Number(qMatch[1]);
          const max = Number(qMatch[2]);
          if (max < min) {
            syntaxErrors.push(
              `Invalid repetition range "{${quant}}" (max < min) in rule "${rule.name}"`,
            );
          }
        }
        i = closeBrace + 1;
        continue;
      }
      if (/[a-zA-Z_]/.test(ch)) {
        let end = i + 1;
        while (end < rhs.length && /[a-zA-Z0-9_-]/.test(rhs[end])) {
          end += 1;
        }
        referenced.add(rhs.slice(i, end));
        i = end;
        continue;
      }
      syntaxErrors.push(`Invalid token "${ch}" in rule "${rule.name}"`);
      i += 1;
    }

    if (inString) {
      syntaxErrors.push(`Unclosed string literal in rule "${rule.name}"`);
    }
    if (inCharClass) {
      syntaxErrors.push(`Unclosed character class "[...]" in rule "${rule.name}"`);
    }
    if (parenDepth !== 0) {
      syntaxErrors.push(`Unbalanced parentheses in rule "${rule.name}"`);
    }
  }

  const undefinedReferences = Array.from(referenced).filter(
    (ref) => !defined.has(ref),
  );
  if (undefinedReferences.length > 0) {
    syntaxErrors.push(
      `Undefined non-terminal references: ${undefinedReferences.join(', ')}`,
    );
  }

  return {
    valid: syntaxErrors.length === 0 && hasRoot,
    hasRoot,
    definedRules: Array.from(defined),
    undefinedReferences,
    syntaxErrors,
  };
}

// ---------------------------------------------------------------------------
// Strict RFC-4180 CSV Parser
// ---------------------------------------------------------------------------

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  rawRows: string[][];
}

export function parseRfc4180Csv(csvText: string): ParsedCsv {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const records: Array<{ cells: string[]; hasQuoted: boolean }> = [];
  let currentRecord: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let fieldWasQuoted = false;
  let justClosedQuote = false;
  let recordHasQuoted = false;
  let i = 0;

  const pushRecord = () => {
    currentRecord.push(currentField);
    records.push({ cells: currentRecord, hasQuoted: recordHasQuoted });
    currentRecord = [];
    currentField = '';
    fieldWasQuoted = false;
    justClosedQuote = false;
    recordHasQuoted = false;
  };

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentField += '"';
          i += 2;
        } else {
          inQuotes = false;
          justClosedQuote = true;
          i += 1;
        }
      } else {
        currentField += ch;
        i += 1;
      }
      continue;
    }

    if (justClosedQuote) {
      if (ch === ',') {
        currentRecord.push(currentField);
        currentField = '';
        fieldWasQuoted = false;
        justClosedQuote = false;
        i += 1;
      } else if (ch === '\r') {
        pushRecord();
        i += cleaned[i + 1] === '\n' ? 2 : 1;
      } else if (ch === '\n') {
        pushRecord();
        i += 1;
      } else {
        throw new Error(
          `Malformed RFC-4180 CSV: unexpected character "${ch}" after closing quote at offset ${i}`,
        );
      }
      continue;
    }

    if (ch === '"') {
      if (currentField.length > 0) {
        throw new Error(
          `Malformed RFC-4180 CSV: unescaped quote inside unquoted field at offset ${i}`,
        );
      }
      inQuotes = true;
      fieldWasQuoted = true;
      recordHasQuoted = true;
      i += 1;
    } else if (ch === ',') {
      currentRecord.push(currentField);
      currentField = '';
      fieldWasQuoted = false;
      i += 1;
    } else if (ch === '\r') {
      pushRecord();
      i += cleaned[i + 1] === '\n' ? 2 : 1;
    } else if (ch === '\n') {
      pushRecord();
      i += 1;
    } else {
      currentField += ch;
      i += 1;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed RFC-4180 CSV: unclosed quoted field');
  }

  if (currentField.length > 0 || currentRecord.length > 0 || fieldWasQuoted) {
    pushRecord();
  }

  // Drop trailing unquoted blank lines only (preserve quoted empty rows like h1\n""\n)
  while (
    records.length > 0 &&
    !records[records.length - 1].hasQuoted &&
    records[records.length - 1].cells.length === 1 &&
    records[records.length - 1].cells[0] === ''
  ) {
    records.pop();
  }

  if (records.length === 0) {
    return { headers: [], rows: [], rawRows: [] };
  }

  const headers = records[0].cells;
  const rawRows = records.slice(1).map((r) => r.cells);
  const rows = rawRows.map((cells, rowIdx) => {
    if (cells.length !== headers.length) {
      throw new Error(
        `Malformed RFC-4180 CSV: row ${rowIdx + 1} has ${cells.length} columns, expected ${headers.length}`,
      );
    }
    const obj: Record<string, string> = {};
    for (let idx = 0; idx < headers.length; idx += 1) {
      obj[headers[idx]] = cells[idx];
    }
    return obj;
  });

  return { headers, rows, rawRows };
}

// ---------------------------------------------------------------------------
// Global Accounting Invariants Verifier (Tier 3 & Tier 4)
// ---------------------------------------------------------------------------

export async function assertAccountingInvariants(
  controller: AppControllerContract,
  yearMonth: string,
): Promise<void> {
  const rawTxs = await controller.transactions.list();
  const txs = rawTxs.map(normalizeTransaction);

  for (const tx of txs) {
    if (!Number.isInteger(tx.amountMinor) || tx.amountMinor <= 0) {
      throw new Error(
        `Invariant violation on tx ${tx.id}: amountMinor must be positive integer, got ${tx.amountMinor}`,
      );
    }
    if (!Number.isInteger(tx.baseAmountMinor) || tx.baseAmountMinor <= 0) {
      throw new Error(
        `Invariant violation on tx ${tx.id}: baseAmountMinor must be positive integer, got ${tx.baseAmountMinor}`,
      );
    }
    if (!Number.isFinite(tx.exchangeRate) || tx.exchangeRate <= 0) {
      throw new Error(
        `Invariant violation on tx ${tx.id}: exchangeRate must be > 0, got ${tx.exchangeRate}`,
      );
    }
    if (tx.type === 'transfer') {
      if (!tx.toAccountId || tx.toAccountId === tx.accountId) {
        throw new Error(
          `Invariant violation on transfer tx ${tx.id}: toAccountId must be non-null and distinct from accountId`,
        );
      }
    } else {
      if (tx.toAccountId !== null) {
        throw new Error(
          `Invariant violation on ${tx.type} tx ${tx.id}: toAccountId must be null`,
        );
      }
      if (!tx.categoryId) {
        throw new Error(
          `Invariant violation on ${tx.type} tx ${tx.id}: categoryId must be non-null`,
        );
      }
    }
  }

  const balances = normalizeLiveBalances(
    await controller.accounts.getLiveBalances(),
  );
  const netWorth = normalizeNetWorth(await controller.accounts.getNetWorth());
  const sumBalances = balances.reduce((acc, b) => acc + b.balanceMinor, 0);
  if (netWorth !== sumBalances) {
    throw new Error(
      `Invariant violation: netWorth (${netWorth}) !== sum(liveBalances) (${sumBalances})`,
    );
  }

  const analytics = normalizeMonthlyAnalytics(
    await controller.budgets.getMonthlyAnalytics(yearMonth),
  );
  if (analytics.netMinor !== analytics.incomeMinor - analytics.expenseMinor) {
    throw new Error(
      `Invariant violation for ${yearMonth}: netMinor (${analytics.netMinor}) !== income (${analytics.incomeMinor}) - expense (${analytics.expenseMinor})`,
    );
  }

  const breakdownSum = analytics.categoryBreakdown.reduce(
    (acc, item) => acc + item.spentMinor,
    0,
  );
  if (breakdownSum !== analytics.expenseMinor) {
    throw new Error(
      `Invariant violation for ${yearMonth}: sum(categoryBreakdown) (${breakdownSum}) !== expenseMinor (${analytics.expenseMinor})`,
    );
  }

  if (analytics.expenseMinor > 0 && analytics.dailyTrends.length === 0) {
    throw new Error(
      `Invariant violation for ${yearMonth}: dailyTrends must be non-empty when expenseMinor (${analytics.expenseMinor}) > 0`,
    );
  }
  if (analytics.dailyTrends.length > 0) {
    const dailySum = analytics.dailyTrends.reduce(
      (acc, d) => acc + d.expenseMinor,
      0,
    );
    if (dailySum !== analytics.expenseMinor) {
      throw new Error(
        `Invariant violation for ${yearMonth}: sum(dailyTrends) (${dailySum}) !== expenseMinor (${analytics.expenseMinor})`,
      );
    }
  }

  // Verify transfers contribute 0 to monthly income & expense
  const monthPrefix = `${yearMonth}-`;
  const monthTxs = txs.filter((t) => t.occurredDate.startsWith(monthPrefix));
  const expectedExpense = monthTxs
    .filter((t) => t.type === 'expense')
    .reduce((acc, t) => acc + t.baseAmountMinor, 0);
  const expectedIncome = monthTxs
    .filter((t) => t.type === 'income')
    .reduce((acc, t) => acc + t.baseAmountMinor, 0);

  if (analytics.expenseMinor !== expectedExpense) {
    throw new Error(
      `Invariant violation for ${yearMonth}: analytics.expenseMinor (${analytics.expenseMinor}) !== sum(month expenses) (${expectedExpense})`,
    );
  }
  if (analytics.incomeMinor !== expectedIncome) {
    throw new Error(
      `Invariant violation for ${yearMonth}: analytics.incomeMinor (${analytics.incomeMinor}) !== sum(month income) (${expectedIncome})`,
    );
  }
}
