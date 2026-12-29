import {
  computeBaseAmountMinor,
  normalizeCurrencyCode,
} from '../../domain/currency';
import type { DatabaseDriver } from '../driver';
import type {
  CreateTransactionInput,
  FilteredSummaryDto,
  ParseTier,
  TransactionDto,
  TransactionFilters,
  TransactionRow,
  TransactionType,
  UpdateTransactionPatch,
} from '../types';
import {
  formatDateIsoFromDate,
  generateId,
  isValidCalendarDate,
} from '../utils';

const VALID_TX_TYPES = new Set<TransactionType>([
  'expense',
  'income',
  'transfer',
]);

const VALID_PARSE_TIERS = new Set<ParseTier>([
  'manual',
  'tier0_apple_fm',
  'tier1_llama_rn',
  'tier2_deterministic',
  'recurring',
  'import',
]);

interface JoinedTransactionRow extends TransactionRow {
  category_name: string | null;
  account_name: string | null;
  to_account_name: string | null;
}

function mapTransactionRowToDto(row: JoinedTransactionRow): TransactionDto {
  const description =
    row.description ?? row.merchant ?? row.note ?? row.raw_input ?? '';
  return {
    id: row.id,
    type: row.type,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    baseCurrency: row.base_currency,
    exchangeRate: Number(row.exchange_rate),
    baseAmountMinor: Number(row.base_amount_minor),
    categoryId: row.category_id,
    categoryName: row.category_name ?? null,
    accountId: row.account_id,
    accountName: row.account_name ?? null,
    toAccountId: row.to_account_id,
    toAccountName: row.to_account_name ?? null,
    occurredAt: row.occurred_at,
    occurredDate: row.occurred_date,
    description,
    merchant: row.merchant,
    note: row.note,
    rawInput: row.raw_input,
    parseTier: row.parse_tier,
    sourceTier: row.parse_tier,
    parseConfidence:
      row.parse_confidence !== null && row.parse_confidence !== undefined
        ? Number(row.parse_confidence)
        : null,
    recurringRuleId: row.recurring_rule_id,
    recurringOccurrenceDate: row.recurring_occurrence_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function escapeLikePattern(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}

function buildFilterWhere(filters?: TransactionFilters): {
  whereSql: string;
  params: unknown[];
} {
  if (!filters) {
    return { whereSql: '', params: [] };
  }

  const clauses: string[] = [];
  const params: unknown[] = [];

  const dateFrom = filters.dateFrom ?? filters.startDate;
  if (dateFrom !== undefined && dateFrom.trim().length > 0) {
    clauses.push('t.occurred_date >= ?');
    params.push(dateFrom.trim());
  }

  const dateTo = filters.dateTo ?? filters.endDate;
  if (dateTo !== undefined && dateTo.trim().length > 0) {
    clauses.push('t.occurred_date <= ?');
    params.push(dateTo.trim());
  }

  if (filters.types && filters.types.length > 0) {
    const placeholders = filters.types.map(() => '?').join(', ');
    clauses.push(`t.type IN (${placeholders})`);
    params.push(...filters.types);
  } else if (filters.type !== undefined) {
    clauses.push('t.type = ?');
    params.push(filters.type);
  }

  if (filters.categoryIds && filters.categoryIds.length > 0) {
    const placeholders = filters.categoryIds.map(() => '?').join(', ');
    clauses.push(`t.category_id IN (${placeholders})`);
    params.push(...filters.categoryIds);
  }

  if (filters.accountIds && filters.accountIds.length > 0) {
    const placeholders = filters.accountIds.map(() => '?').join(', ');
    clauses.push(
      `(t.account_id IN (${placeholders}) OR t.to_account_id IN (${placeholders}))`,
    );
    params.push(...filters.accountIds, ...filters.accountIds);
  }

  if (filters.currency !== undefined && filters.currency.trim().length > 0) {
    clauses.push('UPPER(t.currency) = ?');
    params.push(filters.currency.trim().toUpperCase());
  }

  if (
    filters.minAmountMinor !== undefined &&
    Number.isFinite(filters.minAmountMinor)
  ) {
    clauses.push('t.amount_minor >= ?');
    params.push(filters.minAmountMinor);
  }

  if (
    filters.maxAmountMinor !== undefined &&
    Number.isFinite(filters.maxAmountMinor)
  ) {
    clauses.push('t.amount_minor <= ?');
    params.push(filters.maxAmountMinor);
  }

  if (filters.search !== undefined) {
    const trimmed = filters.search.trim();
    if (trimmed.length > 0) {
      const lowered = trimmed.toLowerCase();
      const pattern = `%${escapeLikePattern(lowered)}%`;
      const numericCandidate = trimmed.replace(/[₹$€£,\s]/g, '');
      const isPositiveNum = /^\d+(?:\.\d{1,2})?$/.test(numericCandidate);

      const searchFields = [
        "LOWER(COALESCE(t.description, '')) LIKE ? ESCAPE '\\'",
        "LOWER(COALESCE(t.merchant, '')) LIKE ? ESCAPE '\\'",
        "LOWER(COALESCE(t.note, '')) LIKE ? ESCAPE '\\'",
        "LOWER(COALESCE(t.raw_input, '')) LIKE ? ESCAPE '\\'",
        "LOWER(COALESCE(c.name, '')) LIKE ? ESCAPE '\\'",
        "LOWER(COALESCE(a.name, '')) LIKE ? ESCAPE '\\'",
        "LOWER(COALESCE(ta.name, '')) LIKE ? ESCAPE '\\'",
        "CAST(t.amount_minor AS TEXT) LIKE ? ESCAPE '\\'",
      ];
      for (let i = 0; i < 8; i += 1) {
        params.push(pattern);
      }

      if (isPositiveNum) {
        const numVal = Number(numericCandidate);
        const minor2 = Math.round(numVal * 100);
        const minor0 = Math.round(numVal);
        searchFields.push('(t.amount_minor = ? OR t.amount_minor = ?)');
        params.push(minor2, minor0);
      }

      clauses.push(`(${searchFields.join(' OR ')})`);
    }
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

const BASE_SELECT_SQL = `
  SELECT
    t.*,
    c.name AS category_name,
    a.name AS account_name,
    ta.name AS to_account_name
  FROM transactions t
  LEFT JOIN categories c ON t.category_id = c.id
  LEFT JOIN accounts a ON t.account_id = a.id
  LEFT JOIN accounts ta ON t.to_account_id = ta.id
`;

export interface TransactionsRepository {
  list(filters?: TransactionFilters): Promise<TransactionDto[]>;
  getById(id: string): Promise<TransactionDto | null>;
  create(input: CreateTransactionInput): Promise<TransactionDto>;
  createInTx(input: CreateTransactionInput): Promise<TransactionDto>;
  createBatch(inputs: CreateTransactionInput[]): Promise<TransactionDto[]>;
  update(id: string, patch: UpdateTransactionPatch): Promise<TransactionDto>;
  updateInTx(
    id: string,
    patch: UpdateTransactionPatch,
  ): Promise<TransactionDto>;
  delete(id: string): Promise<{ deleted: true; id: string }>;
  deleteInTx(id: string): Promise<{ deleted: true; id: string }>;
  getFilteredSummary(filters?: TransactionFilters): Promise<FilteredSummaryDto>;
  findLast(): Promise<TransactionDto | null>;
  findByDescription(query: string): Promise<TransactionDto | null>;
}

export function createTransactionsRepository(
  driver: DatabaseDriver,
  nowProvider: () => Date = () => new Date(),
): TransactionsRepository {
  async function getDefaultBaseCurrency(): Promise<string> {
    const row = await driver.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_settings WHERE key = 'default_currency'",
    );
    return row?.value ? normalizeCurrencyCode(row.value) : 'INR';
  }

  async function validateReferences(
    type: TransactionType,
    accountId: string,
    toAccountId: string | null,
    categoryId: string | null,
  ): Promise<void> {
    const acc = await driver.getFirstAsync<{ id: string }>(
      'SELECT id FROM accounts WHERE id = ?',
      [accountId],
    );
    if (!acc) {
      throw new Error(`Account "${accountId}" does not exist`);
    }

    if (type === 'transfer') {
      if (!toAccountId || toAccountId === accountId) {
        throw new Error(
          'Transfer transactions require a distinct non-null destination account (toAccountId)',
        );
      }
      const toAcc = await driver.getFirstAsync<{ id: string }>(
        'SELECT id FROM accounts WHERE id = ?',
        [toAccountId],
      );
      if (!toAcc) {
        throw new Error(`Destination account "${toAccountId}" does not exist`);
      }
      if (categoryId !== null) {
        const cat = await driver.getFirstAsync<{ id: string }>(
          'SELECT id FROM categories WHERE id = ?',
          [categoryId],
        );
        if (!cat) {
          throw new Error(`Category "${categoryId}" does not exist`);
        }
      }
    } else {
      if (toAccountId !== null) {
        throw new Error(
          `${type} transactions must not have a destination account (toAccountId)`,
        );
      }
      if (!categoryId) {
        throw new Error(`${type} transactions require a non-null categoryId`);
      }
      const cat = await driver.getFirstAsync<{ id: string }>(
        'SELECT id FROM categories WHERE id = ?',
        [categoryId],
      );
      if (!cat) {
        throw new Error(`Category "${categoryId}" does not exist`);
      }
    }
  }

  async function getByIdInternal(id: string): Promise<TransactionDto | null> {
    const row = await driver.getFirstAsync<JoinedTransactionRow>(
      `${BASE_SELECT_SQL} WHERE t.id = ?`,
      [id],
    );
    return row ? mapTransactionRowToDto(row) : null;
  }

  async function createInternal(
    input: CreateTransactionInput,
  ): Promise<TransactionDto> {
    if (!VALID_TX_TYPES.has(input.type)) {
      throw new Error(`Invalid transaction type: "${String(input.type)}"`);
    }
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new Error(
        `Transaction amountMinor must be a positive integer, received ${String(input.amountMinor)}`,
      );
    }

    const nowDate = nowProvider();
    const nowIso = nowDate.toISOString();
    const defaultDate = formatDateIsoFromDate(nowDate);
    const occurredDate = input.occurredDate?.trim() || defaultDate;
    if (!isValidCalendarDate(occurredDate)) {
      throw new Error(`Invalid calendar date occurredDate: "${occurredDate}"`);
    }
    const occurredAt =
      input.occurredAt?.trim() || `${occurredDate}T${nowIso.slice(11)}`;

    const currency = normalizeCurrencyCode(input.currency ?? 'INR');
    const baseCurrency = normalizeCurrencyCode(
      input.baseCurrency ?? (await getDefaultBaseCurrency()),
    );

    const computed = computeBaseAmountMinor(
      input.amountMinor,
      currency,
      baseCurrency,
      input.exchangeRate,
    );
    const exchangeRate = computed.exchangeRate;
    const baseAmountMinor =
      input.baseAmountMinor !== undefined
        ? input.baseAmountMinor
        : computed.baseAmountMinor;
    if (!Number.isInteger(baseAmountMinor) || baseAmountMinor <= 0) {
      throw new Error(
        `baseAmountMinor must be a positive integer, received ${String(baseAmountMinor)}`,
      );
    }

    const accountId = input.accountId?.trim();
    if (!accountId) {
      throw new Error('Transaction accountId is required');
    }
    const toAccountId = input.toAccountId?.trim() || null;
    const categoryId =
      input.type === 'transfer'
        ? (input.categoryId ?? null)
        : (input.categoryId?.trim() || null);

    await validateReferences(input.type, accountId, toAccountId, categoryId);

    const parseTier: ParseTier = input.parseTier ?? 'manual';
    if (!VALID_PARSE_TIERS.has(parseTier)) {
      throw new Error(`Invalid parseTier: "${String(parseTier)}"`);
    }
    if (
      input.parseConfidence !== undefined &&
      input.parseConfidence !== null &&
      (!Number.isFinite(input.parseConfidence) ||
        input.parseConfidence < 0 ||
        input.parseConfidence > 1)
    ) {
      throw new Error(
        `parseConfidence must be between 0 and 1, received ${String(input.parseConfidence)}`,
      );
    }

    const id = input.id?.trim() || generateId('tx');
    const description =
      input.description !== undefined
        ? input.description
        : (input.merchant ?? input.note ?? '');

    await driver.runAsync(
      `INSERT INTO transactions (
        id, type, amount_minor, currency, base_currency, exchange_rate, base_amount_minor,
        category_id, account_id, to_account_id, occurred_at, occurred_date,
        description, merchant, note, raw_input, parse_tier, parse_confidence,
        recurring_rule_id, recurring_occurrence_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.type,
        input.amountMinor,
        currency,
        baseCurrency,
        exchangeRate,
        baseAmountMinor,
        categoryId,
        accountId,
        toAccountId,
        occurredAt,
        occurredDate,
        description,
        input.merchant ?? null,
        input.note ?? null,
        input.rawInput ?? null,
        parseTier,
        input.parseConfidence ?? null,
        input.recurringRuleId ?? null,
        input.recurringOccurrenceDate ?? null,
        nowIso,
        nowIso,
      ],
    );

    const created = await getByIdInternal(id);
    if (!created) {
      throw new Error(`Failed to fetch created transaction ${id}`);
    }
    return created;
  }

  async function updateInternal(
    id: string,
    patch: UpdateTransactionPatch,
  ): Promise<TransactionDto> {
    const existing = await driver.getFirstAsync<TransactionRow>(
      'SELECT * FROM transactions WHERE id = ?',
      [id],
    );
    if (!existing) {
      throw new Error(`Transaction "${id}" not found`);
    }

    const nextType = patch.type ?? existing.type;
    if (!VALID_TX_TYPES.has(nextType)) {
      throw new Error(`Invalid transaction type: "${String(nextType)}"`);
    }

    const nextAmountMinor = patch.amountMinor ?? Number(existing.amount_minor);
    if (!Number.isInteger(nextAmountMinor) || nextAmountMinor <= 0) {
      throw new Error(
        `Transaction amountMinor must be a positive integer, received ${String(nextAmountMinor)}`,
      );
    }

    const nextCurrency =
      patch.currency !== undefined
        ? normalizeCurrencyCode(patch.currency)
        : existing.currency;
    const nextBaseCurrency =
      patch.baseCurrency !== undefined
        ? normalizeCurrencyCode(patch.baseCurrency)
        : existing.base_currency;

    const rateArg =
      patch.exchangeRate !== undefined
        ? patch.exchangeRate
        : patch.currency !== undefined && patch.currency !== existing.currency
          ? undefined
          : Number(existing.exchange_rate);

    const computed = computeBaseAmountMinor(
      nextAmountMinor,
      nextCurrency,
      nextBaseCurrency,
      rateArg,
    );
    const nextExchangeRate = computed.exchangeRate;
    const nextBaseAmountMinor =
      patch.baseAmountMinor !== undefined
        ? patch.baseAmountMinor
        : computed.baseAmountMinor;
    if (!Number.isInteger(nextBaseAmountMinor) || nextBaseAmountMinor <= 0) {
      throw new Error(
        `baseAmountMinor must be a positive integer, received ${String(nextBaseAmountMinor)}`,
      );
    }

    const nextAccountId = patch.accountId?.trim() ?? existing.account_id;
    let nextToAccountId: string | null;
    if (nextType === 'transfer') {
      nextToAccountId =
        patch.toAccountId !== undefined
          ? patch.toAccountId
          : existing.to_account_id;
    } else {
      nextToAccountId = null;
    }

    let nextCategoryId: string | null;
    if (nextType === 'transfer') {
      nextCategoryId =
        patch.categoryId !== undefined
          ? patch.categoryId
          : existing.category_id;
    } else {
      nextCategoryId =
        patch.categoryId !== undefined
          ? patch.categoryId
          : existing.category_id;
    }

    await validateReferences(
      nextType,
      nextAccountId,
      nextToAccountId,
      nextCategoryId,
    );

    const nextOccurredDate =
      patch.occurredDate !== undefined
        ? patch.occurredDate.trim()
        : existing.occurred_date;
    if (!isValidCalendarDate(nextOccurredDate)) {
      throw new Error(
        `Invalid calendar date occurredDate: "${nextOccurredDate}"`,
      );
    }

    const nextOccurredAt =
      patch.occurredAt !== undefined
        ? patch.occurredAt.trim()
        : patch.occurredDate !== undefined
          ? `${nextOccurredDate}T${existing.occurred_at.slice(11)}`
          : existing.occurred_at;

    const nextDescription =
      patch.description !== undefined
        ? patch.description
        : existing.description;
    const nextMerchant =
      patch.merchant !== undefined ? patch.merchant : existing.merchant;
    const nextNote = patch.note !== undefined ? patch.note : existing.note;
    const nowIso = nowProvider().toISOString();

    await driver.runAsync(
      `UPDATE transactions
       SET type = ?, amount_minor = ?, currency = ?, base_currency = ?, exchange_rate = ?,
           base_amount_minor = ?, category_id = ?, account_id = ?, to_account_id = ?,
           occurred_at = ?, occurred_date = ?, description = ?, merchant = ?, note = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextType,
        nextAmountMinor,
        nextCurrency,
        nextBaseCurrency,
        nextExchangeRate,
        nextBaseAmountMinor,
        nextCategoryId,
        nextAccountId,
        nextToAccountId,
        nextOccurredAt,
        nextOccurredDate,
        nextDescription,
        nextMerchant,
        nextNote,
        nowIso,
        id,
      ],
    );

    const updated = await getByIdInternal(id);
    if (!updated) {
      throw new Error(`Transaction "${id}" not found after update`);
    }
    return updated;
  }

  async function deleteInternal(
    id: string,
  ): Promise<{ deleted: true; id: string }> {
    const res = await driver.runAsync('DELETE FROM transactions WHERE id = ?', [
      id,
    ]);
    if (res.changes === 0) {
      throw new Error(`Transaction "${id}" not found`);
    }
    return { deleted: true, id };
  }

  return {
    async list(filters?: TransactionFilters): Promise<TransactionDto[]> {
      const { whereSql, params } = buildFilterWhere(filters);
      let limitSql = '';
      if (filters?.limit !== undefined && Number.isInteger(filters.limit)) {
        limitSql += ` LIMIT ${Math.max(0, filters.limit)}`;
        if (filters.offset !== undefined && Number.isInteger(filters.offset)) {
          limitSql += ` OFFSET ${Math.max(0, filters.offset)}`;
        }
      }

      const rows = await driver.getAllAsync<JoinedTransactionRow>(
        `${BASE_SELECT_SQL}
         ${whereSql}
         ORDER BY t.occurred_date DESC, t.occurred_at DESC, t.created_at DESC, t.rowid DESC
         ${limitSql}`,
        params,
      );
      return rows.map(mapTransactionRowToDto);
    },

    getById: getByIdInternal,

    create(input: CreateTransactionInput): Promise<TransactionDto> {
      return driver.withTransactionAsync(() => createInternal(input));
    },

    createInTx: createInternal,

    createBatch(inputs: CreateTransactionInput[]): Promise<TransactionDto[]> {
      return driver.withTransactionAsync(async () => {
        const created: TransactionDto[] = [];
        for (const item of inputs) {
          created.push(await createInternal(item));
        }
        return created;
      });
    },

    update(
      id: string,
      patch: UpdateTransactionPatch,
    ): Promise<TransactionDto> {
      return driver.withTransactionAsync(() => updateInternal(id, patch));
    },

    updateInTx: updateInternal,

    delete(id: string): Promise<{ deleted: true; id: string }> {
      return driver.withTransactionAsync(() => deleteInternal(id));
    },

    deleteInTx: deleteInternal,

    async getFilteredSummary(
      filters?: TransactionFilters,
    ): Promise<FilteredSummaryDto> {
      const { whereSql, params } = buildFilterWhere(filters);
      interface SummaryRow {
        cnt: number;
        total_income_minor: number;
        total_expense_minor: number;
      }
      const row = await driver.getFirstAsync<SummaryRow>(
        `SELECT
           COUNT(*) AS cnt,
           COALESCE(SUM(CASE WHEN t.type = 'income'  THEN t.base_amount_minor ELSE 0 END), 0) AS total_income_minor,
           COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.base_amount_minor ELSE 0 END), 0) AS total_expense_minor
         FROM transactions t
         LEFT JOIN categories c ON t.category_id = c.id
         LEFT JOIN accounts a ON t.account_id = a.id
         LEFT JOIN accounts ta ON t.to_account_id = ta.id
         ${whereSql}`,
        params,
      );

      const totalIncomeMinor = Number(row?.total_income_minor ?? 0);
      const totalExpenseMinor = Number(row?.total_expense_minor ?? 0);
      return {
        count: Number(row?.cnt ?? 0),
        totalIncomeMinor,
        totalExpenseMinor,
        netMinor: totalIncomeMinor - totalExpenseMinor,
      };
    },

    async findLast(): Promise<TransactionDto | null> {
      const row = await driver.getFirstAsync<JoinedTransactionRow>(
        `${BASE_SELECT_SQL}
         ORDER BY t.occurred_date DESC, t.occurred_at DESC, t.created_at DESC, t.rowid DESC
         LIMIT 1`,
      );
      return row ? mapTransactionRowToDto(row) : null;
    },

    async findByDescription(query: string): Promise<TransactionDto | null> {
      const trimmed = query.trim().toLowerCase();
      if (trimmed.length === 0) {
        return null;
      }

      const candidates = await this.list({ search: trimmed, limit: 25 });
      if (candidates.length > 0) {
        const exact = candidates.find(
          (tx) =>
            tx.description.toLowerCase() === trimmed ||
            (tx.merchant?.toLowerCase() ?? '') === trimmed,
        );
        return exact ?? candidates[0];
      }

      // Fallback: match any significant token (>= 3 chars)
      const tokens = trimmed
        .split(/\s+/)
        .filter((tok) => tok.length >= 3);
      for (const token of tokens) {
        const partial = await this.list({ search: token, limit: 10 });
        if (partial.length > 0) {
          return partial[0];
        }
      }
      return null;
    },
  };
}
