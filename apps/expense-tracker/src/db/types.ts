export type AccountType =
  | 'cash'
  | 'upi'
  | 'bank'
  | 'credit_card'
  | 'savings'
  | 'other';

export type AccountTypeInput = AccountType | 'wallet';

export type CategoryType = 'expense' | 'income' | 'transfer';

export type TransactionType = 'expense' | 'income' | 'transfer';

export type ParseTier =
  | 'manual'
  | 'tier0_apple_fm'
  | 'tier1_llama_rn'
  | 'tier2_deterministic'
  | 'recurring'
  | 'import';

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type ModelKind = 'llm_gguf' | 'whisper_ggml';
export type ModelProfile = 'light' | 'smart' | 'stt';
export type ModelStatus =
  | 'not_downloaded'
  | 'downloading'
  | 'ready'
  | 'corrupted'
  | 'error';

export type ThemeMode = 'system' | 'light' | 'dark';
export type AiProfileSetting = 'tier2_only' | 'light' | 'smart';
export type PreferredEngineSetting =
  | 'auto'
  | 'apple_fm'
  | 'local_llm'
  | 'rule_only';
export type PreferredSttEngineSetting = 'auto' | 'os_stt' | 'whisper';

export interface SchemaMigrationRow {
  version: number;
  name: string;
  applied_at: string;
}

export interface AppSettingRow {
  key: string;
  value: string;
  updated_at: string;
}

export interface AccountRow {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  initial_balance_minor: number;
  icon: string;
  color: string;
  is_default: number;
  is_archived: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface CategoryRow {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  keywords_json: string;
  is_system: number;
  is_archived: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface RecurringRuleRow {
  id: string;
  title: string;
  type: TransactionType;
  amount_minor: number;
  currency: string;
  category_id: string | null;
  account_id: string;
  to_account_id: string | null;
  note: string | null;
  frequency: RecurringFrequency;
  interval_count: number;
  day_of_month: number | null;
  day_of_week: number | null;
  start_date: string;
  end_date: string | null;
  next_due_date: string;
  last_materialized_date: string | null;
  is_paused: number;
  created_at: string;
  updated_at: string;
}

export interface TransactionRow {
  id: string;
  type: TransactionType;
  amount_minor: number;
  currency: string;
  base_currency: string;
  exchange_rate: number;
  base_amount_minor: number;
  category_id: string | null;
  account_id: string;
  to_account_id: string | null;
  occurred_at: string;
  occurred_date: string;
  description: string | null;
  merchant: string | null;
  note: string | null;
  raw_input: string | null;
  parse_tier: ParseTier;
  parse_confidence: number | null;
  recurring_rule_id: string | null;
  recurring_occurrence_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface BudgetRow {
  id: string;
  category_id: string | null;
  year_month: string;
  limit_minor: number;
  currency: string;
  alert_threshold_pct: number;
  created_at: string;
  updated_at: string;
}

export interface ModelRegistryRow {
  model_id: string;
  kind: ModelKind;
  profile: ModelProfile;
  display_name: string;
  local_path: string | null;
  size_bytes: number;
  sha256: string | null;
  status: ModelStatus;
  downloaded_at: string | null;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Application / Controller DTOs (camelCase)
// ---------------------------------------------------------------------------

export interface AccountDto {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  initialBalanceMinor: number;
  openingBalanceMinor: number;
  icon: string;
  color: string;
  isDefault: boolean;
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AccountWithBalanceDto {
  id: string;
  accountId: string;
  name: string;
  type: AccountType;
  currency: string;
  icon: string;
  color: string;
  isDefault: boolean;
  initialBalanceMinor: number;
  balanceMinor: number;
  liveBalanceMinor: number;
}

export interface CreateAccountInput {
  id?: string;
  name: string;
  type?: AccountTypeInput;
  currency?: string;
  initialBalanceMinor?: number;
  openingBalanceMinor?: number;
  icon?: string;
  color?: string;
  isDefault?: boolean;
  sortOrder?: number;
}

export interface UpdateAccountPatch {
  name?: string;
  type?: AccountTypeInput;
  currency?: string;
  initialBalanceMinor?: number;
  openingBalanceMinor?: number;
  icon?: string;
  color?: string;
  isDefault?: boolean;
  isArchived?: boolean;
  sortOrder?: number;
}

export interface CategoryDto {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  keywords: string[];
  isSystem: boolean;
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCategoryInput {
  id?: string;
  name: string;
  type?: CategoryType;
  icon?: string;
  color?: string;
  keywords?: string[];
  sortOrder?: number;
}

export interface UpdateCategoryPatch {
  name?: string;
  icon?: string;
  color?: string;
  keywords?: string[];
  isArchived?: boolean;
  sortOrder?: number;
}

export interface TransactionDto {
  id: string;
  type: TransactionType;
  amountMinor: number;
  currency: string;
  baseCurrency: string;
  exchangeRate: number;
  baseAmountMinor: number;
  categoryId: string | null;
  categoryName?: string | null;
  accountId: string;
  accountName?: string | null;
  toAccountId: string | null;
  toAccountName?: string | null;
  occurredAt: string;
  occurredDate: string;
  description: string;
  merchant: string | null;
  note: string | null;
  rawInput: string | null;
  parseTier: ParseTier;
  sourceTier: ParseTier;
  parseConfidence: number | null;
  recurringRuleId: string | null;
  recurringOccurrenceDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTransactionInput {
  id?: string;
  type: TransactionType;
  amountMinor: number;
  currency?: string;
  baseCurrency?: string;
  exchangeRate?: number;
  baseAmountMinor?: number;
  categoryId?: string | null;
  accountId: string;
  toAccountId?: string | null;
  occurredAt?: string;
  occurredDate?: string;
  description?: string;
  merchant?: string | null;
  note?: string | null;
  rawInput?: string | null;
  parseTier?: ParseTier;
  parseConfidence?: number | null;
  recurringRuleId?: string | null;
  recurringOccurrenceDate?: string | null;
}

export interface UpdateTransactionPatch {
  type?: TransactionType;
  amountMinor?: number;
  currency?: string;
  baseCurrency?: string;
  exchangeRate?: number;
  baseAmountMinor?: number;
  categoryId?: string | null;
  accountId?: string;
  toAccountId?: string | null;
  occurredAt?: string;
  occurredDate?: string;
  description?: string;
  merchant?: string | null;
  note?: string | null;
}

export interface TransactionFilters {
  search?: string;
  dateFrom?: string;
  startDate?: string;
  dateTo?: string;
  endDate?: string;
  type?: TransactionType;
  types?: TransactionType[];
  categoryIds?: string[];
  accountIds?: string[];
  currency?: string;
  minAmountMinor?: number;
  maxAmountMinor?: number;
  limit?: number;
  offset?: number;
}

export interface FilteredSummaryDto {
  count: number;
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  netMinor: number;
}

export interface BudgetDto {
  id: string;
  categoryId: string | null;
  yearMonth: string;
  limitMinor: number;
  currency: string;
  alertThresholdPct: number;
  createdAt: string;
  updatedAt: string;
}

export interface SetBudgetInput {
  id?: string;
  categoryId: string | null;
  yearMonth: string;
  limitMinor: number;
  currency?: string;
  alertThresholdPct?: number;
}

export interface RecurringRuleDto {
  id: string;
  title: string;
  description: string;
  type: TransactionType;
  amountMinor: number;
  currency: string;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  note: string | null;
  frequency: RecurringFrequency;
  intervalCount: number;
  dayOfMonth: number | null;
  dayOfWeek: number | null;
  startDate: string;
  endDate: string | null;
  nextDueDate: string;
  nextRunDate: string;
  lastMaterializedDate: string | null;
  isPaused: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRecurringInput {
  id?: string;
  title?: string;
  description?: string;
  type: TransactionType;
  amountMinor: number;
  currency?: string;
  categoryId?: string | null;
  accountId: string;
  toAccountId?: string | null;
  note?: string | null;
  frequency: RecurringFrequency;
  intervalCount?: number;
  dayOfMonth?: number | null;
  dayOfWeek?: number | null;
  startDate: string;
  endDate?: string | null;
  nextDueDate?: string;
  nextRunDate?: string;
  isPaused?: boolean;
}

export interface UpdateRecurringPatch {
  title?: string;
  description?: string;
  type?: TransactionType;
  amountMinor?: number;
  currency?: string;
  categoryId?: string | null;
  accountId?: string;
  toAccountId?: string | null;
  note?: string | null;
  frequency?: RecurringFrequency;
  intervalCount?: number;
  dayOfMonth?: number | null;
  dayOfWeek?: number | null;
  startDate?: string;
  endDate?: string | null;
  nextDueDate?: string;
  nextRunDate?: string;
  isPaused?: boolean;
}

export interface SettingsDto {
  defaultCurrency: string;
  locale: string;
  theme: ThemeMode;
  hapticsEnabled: boolean;
  aiProfile: AiProfileSetting;
  preferredEngine: PreferredEngineSetting;
  activeLlmModelId: string;
  whisperEnabled: boolean;
  preferredSttEngine: PreferredSttEngineSetting;
  activeWhisperModelId: string;
  wifiOnlyDownloads: boolean;
  gpuDisabled: boolean;
}

export interface ModelRegistryDto {
  modelId: string;
  kind: ModelKind;
  profile: ModelProfile;
  displayName: string;
  localPath: string | null;
  sizeBytes: number;
  sha256: string | null;
  status: ModelStatus;
  downloadedAt: string | null;
  updatedAt: string;
}
