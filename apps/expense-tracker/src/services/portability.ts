import { z } from 'zod';

import type { DatabaseDriver } from '../db/driver';
import type { TransactionsRepository } from '../db/repositories/transactionsRepo';
import type {
  AccountRow,
  AppSettingRow,
  BudgetRow,
  CategoryRow,
  RecurringRuleRow,
  TransactionFilters,
  TransactionRow,
} from '../db/types';
import { isValidCalendarDate, isValidYearMonth } from '../db/utils';
import { isValidCurrencyCode, minorToDecimalString } from '../domain/currency';
import { sha256Hex } from './hash';

const CSV_HEADER = [
  'id',
  'occurred_date',
  'occurred_at',
  'type',
  'amount',
  'currency',
  'base_amount',
  'base_currency',
  'exchange_rate',
  'category',
  'account',
  'to_account',
  'description',
  'merchant',
  'note',
  'parse_tier',
  'raw_input',
] as const;

function sanitizeFormulaCell(value: string): string {
  if (value.length === 0) {
    return '';
  }
  const first = value[0];
  if (
    first === '=' ||
    first === '+' ||
    first === '-' ||
    first === '@' ||
    first === '\t' ||
    first === '\r'
  ) {
    return `'${value}`;
  }
  return value;
}

function escapeRfc4180Cell(raw: string): string {
  if (
    raw.includes(',') ||
    raw.includes('"') ||
    raw.includes('\n') ||
    raw.includes('\r')
  ) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function formatTextCsvCell(value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  return escapeRfc4180Cell(sanitizeFormulaCell(value));
}

function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const entries = keys
    .filter((k) => record[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(record[k])}`);
  return `{${entries.join(',')}}`;
}

const AppSettingRowSchema = z.object({
  key: z.string().min(1),
  value: z.string(),
  updated_at: z.string().min(1),
});

const AccountRowSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  type: z.enum(['cash', 'upi', 'bank', 'credit_card', 'savings', 'other']),
  currency: z.string().refine((c) => isValidCurrencyCode(c), 'Invalid currency'),
  initial_balance_minor: z.number().int(),
  icon: z.string().min(1),
  color: z.string().min(1),
  is_default: z.union([z.literal(0), z.literal(1)]),
  is_archived: z.union([z.literal(0), z.literal(1)]),
  sort_order: z.number().int(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

const CategoryRowSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  type: z.enum(['expense', 'income', 'transfer']),
  icon: z.string().min(1),
  color: z.string().min(1),
  keywords_json: z.string(),
  is_system: z.union([z.literal(0), z.literal(1)]),
  is_archived: z.union([z.literal(0), z.literal(1)]),
  sort_order: z.number().int(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

const RecurringRuleRowSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1),
  type: z.enum(['expense', 'income', 'transfer']),
  amount_minor: z.number().int().positive(),
  currency: z.string().refine((c) => isValidCurrencyCode(c), 'Invalid currency'),
  category_id: z.string().nullable(),
  account_id: z.string().min(1),
  to_account_id: z.string().nullable(),
  note: z.string().nullable(),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  interval_count: z.number().int().min(1),
  day_of_month: z.number().int().min(1).max(31).nullable(),
  day_of_week: z.number().int().min(0).max(6).nullable(),
  start_date: z.string().refine((d) => isValidCalendarDate(d), 'Invalid start_date'),
  end_date: z
    .string()
    .refine((d) => isValidCalendarDate(d), 'Invalid end_date')
    .nullable(),
  next_due_date: z
    .string()
    .refine((d) => isValidCalendarDate(d), 'Invalid next_due_date'),
  last_materialized_date: z.string().nullable(),
  is_paused: z.union([z.literal(0), z.literal(1)]),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

const TransactionRowSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['expense', 'income', 'transfer']),
  amount_minor: z.number().int().positive(),
  currency: z.string().refine((c) => isValidCurrencyCode(c), 'Invalid currency'),
  base_currency: z
    .string()
    .refine((c) => isValidCurrencyCode(c), 'Invalid base_currency'),
  exchange_rate: z.number().finite().positive(),
  base_amount_minor: z.number().int().positive(),
  category_id: z.string().nullable(),
  account_id: z.string().min(1),
  to_account_id: z.string().nullable(),
  occurred_at: z.string().min(1),
  occurred_date: z
    .string()
    .refine((d) => isValidCalendarDate(d), 'Invalid occurred_date'),
  description: z.string().nullable().optional().default(null),
  merchant: z.string().nullable(),
  note: z.string().nullable(),
  raw_input: z.string().nullable(),
  parse_tier: z.enum([
    'manual',
    'tier0_apple_fm',
    'tier1_llama_rn',
    'tier2_deterministic',
    'recurring',
    'import',
  ]),
  parse_confidence: z.number().min(0).max(1).nullable(),
  recurring_rule_id: z.string().nullable(),
  recurring_occurrence_date: z.string().nullable(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

const BudgetRowSchema = z.object({
  id: z.string().min(1),
  category_id: z.string().nullable(),
  year_month: z
    .string()
    .refine(
      (ym) => ym === 'DEFAULT' || isValidYearMonth(ym),
      'Invalid year_month',
    ),
  limit_minor: z.number().int().positive(),
  currency: z.string().refine((c) => isValidCurrencyCode(c), 'Invalid currency'),
  alert_threshold_pct: z.number().int().min(1).max(100),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

const BackupEnvelopeSchema = z.object({
  schemaVersion: z.literal(1),
  dbSchemaVersion: z.number().int().positive().optional(),
  appVersion: z.string().optional(),
  exportedAt: z.string().min(1),
  checksum: z.string().regex(/^[0-9a-f]{64}$/i, 'Invalid SHA-256 checksum'),
  data: z.object({
    settings: z.array(AppSettingRowSchema),
    accounts: z.array(AccountRowSchema),
    categories: z.array(CategoryRowSchema),
    recurringRules: z.array(RecurringRuleRowSchema),
    transactions: z.array(TransactionRowSchema),
    budgets: z.array(BudgetRowSchema),
  }),
});

export interface BackupDataPayload {
  settings: AppSettingRow[];
  accounts: AccountRow[];
  categories: CategoryRow[];
  recurringRules: RecurringRuleRow[];
  transactions: TransactionRow[];
  budgets: BudgetRow[];
}

export interface BackupEnvelope {
  schemaVersion: 1;
  dbSchemaVersion: number;
  appVersion: string;
  exportedAt: string;
  checksum: string;
  data: BackupDataPayload;
}

export interface BackupCounts {
  settings: number;
  accounts: number;
  categories: number;
  recurringRules: number;
  transactions: number;
  budgets: number;
}

export interface BackupValidationResult {
  valid: boolean;
  errors: string[];
  counts?: BackupCounts;
  envelope?: BackupEnvelope;
}

export interface RestoreResult {
  restored: boolean;
  counts: BackupCounts;
}

export interface PortabilityService {
  exportCsv(filters?: TransactionFilters): Promise<string>;
  exportJsonBackup(): Promise<string>;
  validateBackup(jsonString: string): Promise<BackupValidationResult>;
  restoreJsonBackup(jsonString: string): Promise<RestoreResult>;
}

export function createPortabilityService(
  driver: DatabaseDriver,
  transactionsRepo: TransactionsRepository,
  nowProvider: () => Date = () => new Date(),
): PortabilityService {
  function validateInternal(jsonString: string): BackupValidationResult {
    if (typeof jsonString !== 'string' || jsonString.trim().length === 0) {
      return { valid: false, errors: ['Backup JSON cannot be empty'] };
    }

    let rawParsed: unknown;
    try {
      rawParsed = JSON.parse(jsonString);
    } catch {
      return { valid: false, errors: ['Malformed JSON syntax'] };
    }

    if (
      rawParsed === null ||
      typeof rawParsed !== 'object' ||
      Array.isArray(rawParsed)
    ) {
      return {
        valid: false,
        errors: ['Backup root must be a JSON object'],
      };
    }

    const zodResult = BackupEnvelopeSchema.safeParse(rawParsed);
    if (!zodResult.success) {
      return {
        valid: false,
        errors: zodResult.error.issues.map(
          (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`,
        ),
      };
    }

    const envelope = zodResult.data as BackupEnvelope;
    const expectedChecksum = sha256Hex(canonicalJsonStringify(envelope.data));
    if (envelope.checksum.toLowerCase() !== expectedChecksum) {
      return {
        valid: false,
        errors: [
          'Checksum verification failed: backup data has been modified or corrupted',
        ],
      };
    }

    const errors: string[] = [];
    const accountIds = new Set(envelope.data.accounts.map((a) => a.id));
    const categoryIds = new Set(envelope.data.categories.map((c) => c.id));
    const recurringIds = new Set(envelope.data.recurringRules.map((r) => r.id));

    if (accountIds.size !== envelope.data.accounts.length) {
      errors.push('Duplicate account IDs detected');
    }
    if (categoryIds.size !== envelope.data.categories.length) {
      errors.push('Duplicate category IDs detected');
    }

    for (const rule of envelope.data.recurringRules) {
      if (!accountIds.has(rule.account_id)) {
        errors.push(`Recurring rule "${rule.id}" references missing account "${rule.account_id}"`);
      }
      if (rule.type === 'transfer') {
        if (!rule.to_account_id || rule.to_account_id === rule.account_id) {
          errors.push(`Transfer recurring rule "${rule.id}" has invalid to_account_id`);
        } else if (!accountIds.has(rule.to_account_id)) {
          errors.push(`Recurring rule "${rule.id}" references missing to_account "${rule.to_account_id}"`);
        }
      } else {
        if (rule.to_account_id !== null || !rule.category_id) {
          errors.push(`Recurring rule "${rule.id}" violates category/to_account invariant`);
        } else if (!categoryIds.has(rule.category_id)) {
          errors.push(`Recurring rule "${rule.id}" references missing category "${rule.category_id}"`);
        }
      }
    }

    for (const tx of envelope.data.transactions) {
      if (!accountIds.has(tx.account_id)) {
        errors.push(`Transaction "${tx.id}" references missing account "${tx.account_id}"`);
      }
      if (tx.type === 'transfer') {
        if (!tx.to_account_id || tx.to_account_id === tx.account_id) {
          errors.push(`Transfer transaction "${tx.id}" has invalid to_account_id`);
        } else if (!accountIds.has(tx.to_account_id)) {
          errors.push(`Transaction "${tx.id}" references missing to_account "${tx.to_account_id}"`);
        }
      } else {
        if (tx.to_account_id !== null || !tx.category_id) {
          errors.push(`Transaction "${tx.id}" violates category/to_account invariant`);
        } else if (!categoryIds.has(tx.category_id)) {
          errors.push(`Transaction "${tx.id}" references missing category "${tx.category_id}"`);
        }
      }
      if (
        tx.recurring_rule_id !== null &&
        !recurringIds.has(tx.recurring_rule_id)
      ) {
        errors.push(`Transaction "${tx.id}" references missing recurring rule "${tx.recurring_rule_id}"`);
      }
    }

    for (const budget of envelope.data.budgets) {
      if (budget.category_id !== null && !categoryIds.has(budget.category_id)) {
        errors.push(`Budget "${budget.id}" references missing category "${budget.category_id}"`);
      }
    }

    if (errors.length > 0) {
      return { valid: false, errors };
    }

    return {
      valid: true,
      errors: [],
      counts: {
        settings: envelope.data.settings.length,
        accounts: envelope.data.accounts.length,
        categories: envelope.data.categories.length,
        recurringRules: envelope.data.recurringRules.length,
        transactions: envelope.data.transactions.length,
        budgets: envelope.data.budgets.length,
      },
      envelope,
    };
  }

  return {
    async exportCsv(filters?: TransactionFilters): Promise<string> {
      const txs = await transactionsRepo.list(filters);
      const lines: string[] = [CSV_HEADER.join(',')];

      for (const tx of txs) {
        const row = [
          escapeRfc4180Cell(tx.id),
          escapeRfc4180Cell(tx.occurredDate),
          escapeRfc4180Cell(tx.occurredAt),
          escapeRfc4180Cell(tx.type),
          escapeRfc4180Cell(minorToDecimalString(tx.amountMinor, tx.currency)),
          escapeRfc4180Cell(tx.currency),
          escapeRfc4180Cell(
            minorToDecimalString(tx.baseAmountMinor, tx.baseCurrency),
          ),
          escapeRfc4180Cell(tx.baseCurrency),
          escapeRfc4180Cell(String(tx.exchangeRate)),
          formatTextCsvCell(tx.categoryName),
          formatTextCsvCell(tx.accountName),
          formatTextCsvCell(tx.toAccountName),
          formatTextCsvCell(tx.description),
          formatTextCsvCell(tx.merchant),
          formatTextCsvCell(tx.note),
          escapeRfc4180Cell(tx.parseTier),
          formatTextCsvCell(tx.rawInput),
        ];
        lines.push(row.join(','));
      }

      return `${lines.join('\r\n')}\r\n`;
    },

    async exportJsonBackup(): Promise<string> {
      const versionRow = await driver.getFirstAsync<{ user_version: number }>(
        'PRAGMA user_version',
      );
      const dbSchemaVersion = Number(versionRow?.user_version ?? 1);

      const [
        settings,
        accounts,
        categories,
        recurringRules,
        transactions,
        budgets,
      ] = await Promise.all([
        driver.getAllAsync<AppSettingRow>(
          'SELECT key, value, updated_at FROM app_settings ORDER BY key ASC',
        ),
        driver.getAllAsync<AccountRow>(
          'SELECT * FROM accounts ORDER BY sort_order ASC, id ASC',
        ),
        driver.getAllAsync<CategoryRow>(
          'SELECT * FROM categories ORDER BY sort_order ASC, id ASC',
        ),
        driver.getAllAsync<RecurringRuleRow>(
          'SELECT * FROM recurring_rules ORDER BY created_at ASC, id ASC',
        ),
        driver.getAllAsync<TransactionRow>(
          'SELECT * FROM transactions ORDER BY occurred_date ASC, created_at ASC, id ASC',
        ),
        driver.getAllAsync<BudgetRow>(
          'SELECT * FROM budgets ORDER BY year_month ASC, id ASC',
        ),
      ]);

      const data: BackupDataPayload = {
        settings,
        accounts,
        categories,
        recurringRules,
        transactions,
        budgets,
      };
      const checksum = sha256Hex(canonicalJsonStringify(data));

      const envelope: BackupEnvelope = {
        schemaVersion: 1,
        dbSchemaVersion,
        appVersion: '0.1.0',
        exportedAt: nowProvider().toISOString(),
        checksum,
        data,
      };

      return JSON.stringify(envelope, null, 2);
    },

    async validateBackup(jsonString: string): Promise<BackupValidationResult> {
      const res = validateInternal(jsonString);
      return {
        valid: res.valid,
        errors: res.errors,
        ...(res.counts ? { counts: res.counts } : {}),
      };
    },

    async restoreJsonBackup(jsonString: string): Promise<RestoreResult> {
      const validation = validateInternal(jsonString);
      if (!validation.valid || !validation.envelope || !validation.counts) {
        throw new Error(
          `Invalid backup: ${validation.errors.join('; ') || 'validation failed'}`,
        );
      }

      const { data } = validation.envelope;
      const counts = validation.counts;

      await driver.withTransactionAsync(async () => {
        // Delete child-to-parent
        await driver.runAsync('DELETE FROM transactions');
        await driver.runAsync('DELETE FROM budgets');
        await driver.runAsync('DELETE FROM recurring_rules');
        await driver.runAsync('DELETE FROM categories');
        await driver.runAsync('DELETE FROM accounts');
        await driver.runAsync('DELETE FROM app_settings');

        // Insert parent-to-child
        for (const s of data.settings) {
          await driver.runAsync(
            'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
            [s.key, s.value, s.updated_at],
          );
        }

        for (const a of data.accounts) {
          await driver.runAsync(
            `INSERT INTO accounts (
              id, name, type, currency, initial_balance_minor, icon, color,
              is_default, is_archived, sort_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              a.id,
              a.name,
              a.type,
              a.currency,
              a.initial_balance_minor,
              a.icon,
              a.color,
              a.is_default,
              a.is_archived,
              a.sort_order,
              a.created_at,
              a.updated_at,
            ],
          );
        }

        for (const c of data.categories) {
          await driver.runAsync(
            `INSERT INTO categories (
              id, name, type, icon, color, keywords_json,
              is_system, is_archived, sort_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              c.id,
              c.name,
              c.type,
              c.icon,
              c.color,
              c.keywords_json,
              c.is_system,
              c.is_archived,
              c.sort_order,
              c.created_at,
              c.updated_at,
            ],
          );
        }

        for (const r of data.recurringRules) {
          await driver.runAsync(
            `INSERT INTO recurring_rules (
              id, title, type, amount_minor, currency, category_id, account_id, to_account_id,
              note, frequency, interval_count, day_of_month, day_of_week, start_date, end_date,
              next_due_date, last_materialized_date, is_paused, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              r.id,
              r.title,
              r.type,
              r.amount_minor,
              r.currency,
              r.category_id,
              r.account_id,
              r.to_account_id,
              r.note,
              r.frequency,
              r.interval_count,
              r.day_of_month,
              r.day_of_week,
              r.start_date,
              r.end_date,
              r.next_due_date,
              r.last_materialized_date,
              r.is_paused,
              r.created_at,
              r.updated_at,
            ],
          );
        }

        for (const b of data.budgets) {
          await driver.runAsync(
            `INSERT INTO budgets (
              id, category_id, year_month, limit_minor, currency, alert_threshold_pct, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              b.id,
              b.category_id,
              b.year_month,
              b.limit_minor,
              b.currency,
              b.alert_threshold_pct,
              b.created_at,
              b.updated_at,
            ],
          );
        }

        for (const t of data.transactions) {
          await driver.runAsync(
            `INSERT INTO transactions (
              id, type, amount_minor, currency, base_currency, exchange_rate, base_amount_minor,
              category_id, account_id, to_account_id, occurred_at, occurred_date,
              description, merchant, note, raw_input, parse_tier, parse_confidence,
              recurring_rule_id, recurring_occurrence_date, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              t.id,
              t.type,
              t.amount_minor,
              t.currency,
              t.base_currency,
              t.exchange_rate,
              t.base_amount_minor,
              t.category_id,
              t.account_id,
              t.to_account_id,
              t.occurred_at,
              t.occurred_date,
              t.description ?? null,
              t.merchant,
              t.note,
              t.raw_input,
              t.parse_tier,
              t.parse_confidence,
              t.recurring_rule_id,
              t.recurring_occurrence_date,
              t.created_at,
              t.updated_at,
            ],
          );
        }

        const fkViolations = await driver.getAllAsync<Record<string, unknown>>(
          'PRAGMA foreign_key_check',
        );
        if (fkViolations.length > 0) {
          throw new Error(
            `Foreign key check failed after restore: ${JSON.stringify(fkViolations)}`,
          );
        }
      });

      return { restored: true, counts };
    },
  };
}
