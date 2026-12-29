import { normalizeCurrencyCode } from '../../domain/currency';
import type { DatabaseDriver } from '../driver';
import type {
  CreateRecurringInput,
  RecurringFrequency,
  RecurringRuleDto,
  RecurringRuleRow,
  TransactionType,
  UpdateRecurringPatch,
} from '../types';
import { generateId, isValidCalendarDate } from '../utils';

const VALID_FREQUENCIES = new Set<RecurringFrequency>([
  'daily',
  'weekly',
  'monthly',
  'yearly',
]);

const VALID_TX_TYPES = new Set<TransactionType>([
  'expense',
  'income',
  'transfer',
]);

export function mapRecurringRowToDto(row: RecurringRuleRow): RecurringRuleDto {
  return {
    id: row.id,
    title: row.title,
    description: row.title,
    type: row.type,
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    categoryId: row.category_id,
    accountId: row.account_id,
    toAccountId: row.to_account_id,
    note: row.note,
    frequency: row.frequency,
    intervalCount: Number(row.interval_count),
    dayOfMonth:
      row.day_of_month !== null && row.day_of_month !== undefined
        ? Number(row.day_of_month)
        : null,
    dayOfWeek:
      row.day_of_week !== null && row.day_of_week !== undefined
        ? Number(row.day_of_week)
        : null,
    startDate: row.start_date,
    endDate: row.end_date,
    nextDueDate: row.next_due_date,
    nextRunDate: row.next_due_date,
    lastMaterializedDate: row.last_materialized_date,
    isPaused: row.is_paused === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface RecurringRepository {
  list(): Promise<RecurringRuleDto[]>;
  getById(id: string): Promise<RecurringRuleDto | null>;
  create(input: CreateRecurringInput): Promise<RecurringRuleDto>;
  update(id: string, patch: UpdateRecurringPatch): Promise<RecurringRuleDto>;
  pause(id: string, paused: boolean): Promise<RecurringRuleDto>;
  delete(id: string): Promise<{ deleted: true; id: string }>;
  listDue(asOfDateIso: string): Promise<RecurringRuleDto[]>;
}

export function createRecurringRepository(
  driver: DatabaseDriver,
  nowProvider: () => Date = () => new Date(),
): RecurringRepository {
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
          'Transfer recurring rule requires a distinct non-null destination account',
        );
      }
      const toAcc = await driver.getFirstAsync<{ id: string }>(
        'SELECT id FROM accounts WHERE id = ?',
        [toAccountId],
      );
      if (!toAcc) {
        throw new Error(`Destination account "${toAccountId}" does not exist`);
      }
    } else {
      if (toAccountId !== null) {
        throw new Error(
          `${type} recurring rule must not have a destination account`,
        );
      }
      if (!categoryId) {
        throw new Error(`${type} recurring rule requires a categoryId`);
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

  return {
    async list(): Promise<RecurringRuleDto[]> {
      const rows = await driver.getAllAsync<RecurringRuleRow>(
        'SELECT * FROM recurring_rules ORDER BY next_due_date ASC, created_at ASC',
      );
      return rows.map(mapRecurringRowToDto);
    },

    async getById(id: string): Promise<RecurringRuleDto | null> {
      const row = await driver.getFirstAsync<RecurringRuleRow>(
        'SELECT * FROM recurring_rules WHERE id = ?',
        [id],
      );
      return row ? mapRecurringRowToDto(row) : null;
    },

    async create(input: CreateRecurringInput): Promise<RecurringRuleDto> {
      const title = (input.title ?? input.description ?? '').trim();
      if (title.length === 0) {
        throw new Error('Recurring rule title/description cannot be empty');
      }
      if (!VALID_TX_TYPES.has(input.type)) {
        throw new Error(`Invalid recurring transaction type: "${String(input.type)}"`);
      }
      if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
        throw new Error(
          `Recurring amountMinor must be a positive integer, received ${String(input.amountMinor)}`,
        );
      }
      if (!VALID_FREQUENCIES.has(input.frequency)) {
        throw new Error(`Invalid recurring frequency: "${String(input.frequency)}"`);
      }
      const intervalCount = input.intervalCount ?? 1;
      if (!Number.isInteger(intervalCount) || intervalCount < 1) {
        throw new Error(
          `intervalCount must be an integer >= 1, received ${String(intervalCount)}`,
        );
      }
      if (!isValidCalendarDate(input.startDate)) {
        throw new Error(`Invalid startDate "${input.startDate}"`);
      }
      if (input.endDate !== undefined && input.endDate !== null) {
        if (!isValidCalendarDate(input.endDate)) {
          throw new Error(`Invalid endDate "${input.endDate}"`);
        }
        if (input.endDate < input.startDate) {
          throw new Error('endDate cannot be earlier than startDate');
        }
      }
      const nextDueDate =
        input.nextDueDate ?? input.nextRunDate ?? input.startDate;
      if (!isValidCalendarDate(nextDueDate)) {
        throw new Error(`Invalid nextDueDate "${nextDueDate}"`);
      }

      const currency = normalizeCurrencyCode(input.currency ?? 'INR');
      const accountId = input.accountId?.trim();
      if (!accountId) {
        throw new Error('Recurring rule accountId is required');
      }
      const toAccountId =
        input.type === 'transfer' ? (input.toAccountId?.trim() ?? null) : null;
      const categoryId =
        input.type === 'transfer'
          ? (input.categoryId ?? null)
          : (input.categoryId?.trim() ?? null);

      await validateReferences(input.type, accountId, toAccountId, categoryId);

      const startDay = Number(input.startDate.slice(8, 10));
      const dayOfMonth =
        input.dayOfMonth !== undefined
          ? input.dayOfMonth
          : input.frequency === 'monthly'
            ? startDay
            : null;
      const dayOfWeek = input.dayOfWeek ?? null;

      const id = input.id?.trim() || generateId('rec');
      const nowIso = nowProvider().toISOString();

      await driver.runAsync(
        `INSERT INTO recurring_rules (
          id, title, type, amount_minor, currency, category_id, account_id, to_account_id,
          note, frequency, interval_count, day_of_month, day_of_week, start_date, end_date,
          next_due_date, last_materialized_date, is_paused, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          id,
          title,
          input.type,
          input.amountMinor,
          currency,
          categoryId,
          accountId,
          toAccountId,
          input.note ?? null,
          input.frequency,
          intervalCount,
          dayOfMonth,
          dayOfWeek,
          input.startDate,
          input.endDate ?? null,
          nextDueDate,
          input.isPaused ? 1 : 0,
          nowIso,
          nowIso,
        ],
      );

      const created = await this.getById(id);
      if (!created) {
        throw new Error(`Failed to fetch created recurring rule ${id}`);
      }
      return created;
    },

    async update(
      id: string,
      patch: UpdateRecurringPatch,
    ): Promise<RecurringRuleDto> {
      const existing = await driver.getFirstAsync<RecurringRuleRow>(
        'SELECT * FROM recurring_rules WHERE id = ?',
        [id],
      );
      if (!existing) {
        throw new Error(`Recurring rule "${id}" not found`);
      }

      const nextTitle =
        (patch.title ?? patch.description ?? existing.title).trim();
      if (nextTitle.length === 0) {
        throw new Error('Recurring rule title/description cannot be empty');
      }
      const nextType = patch.type ?? existing.type;
      if (!VALID_TX_TYPES.has(nextType)) {
        throw new Error(`Invalid recurring transaction type: "${String(nextType)}"`);
      }
      const nextAmountMinor = patch.amountMinor ?? Number(existing.amount_minor);
      if (!Number.isInteger(nextAmountMinor) || nextAmountMinor <= 0) {
        throw new Error(
          `Recurring amountMinor must be a positive integer, received ${String(nextAmountMinor)}`,
        );
      }
      const nextFrequency = patch.frequency ?? existing.frequency;
      if (!VALID_FREQUENCIES.has(nextFrequency)) {
        throw new Error(`Invalid recurring frequency: "${String(nextFrequency)}"`);
      }
      const nextIntervalCount =
        patch.intervalCount ?? Number(existing.interval_count);
      if (!Number.isInteger(nextIntervalCount) || nextIntervalCount < 1) {
        throw new Error(
          `intervalCount must be >= 1, received ${String(nextIntervalCount)}`,
        );
      }
      const nextStartDate = patch.startDate ?? existing.start_date;
      if (!isValidCalendarDate(nextStartDate)) {
        throw new Error(`Invalid startDate "${nextStartDate}"`);
      }
      const nextEndDate =
        patch.endDate !== undefined ? patch.endDate : existing.end_date;
      if (nextEndDate !== null && !isValidCalendarDate(nextEndDate)) {
        throw new Error(`Invalid endDate "${nextEndDate}"`);
      }
      const nextDueDate =
        patch.nextDueDate ?? patch.nextRunDate ?? existing.next_due_date;
      if (!isValidCalendarDate(nextDueDate)) {
        throw new Error(`Invalid nextDueDate "${nextDueDate}"`);
      }

      const nextCurrency =
        patch.currency !== undefined
          ? normalizeCurrencyCode(patch.currency)
          : existing.currency;
      const nextAccountId = patch.accountId?.trim() ?? existing.account_id;
      const nextToAccountId =
        nextType === 'transfer'
          ? (patch.toAccountId !== undefined
              ? patch.toAccountId
              : existing.to_account_id)
          : null;
      const nextCategoryId =
        nextType === 'transfer'
          ? (patch.categoryId !== undefined
              ? patch.categoryId
              : existing.category_id)
          : (patch.categoryId !== undefined
              ? patch.categoryId
              : existing.category_id);

      await validateReferences(
        nextType,
        nextAccountId,
        nextToAccountId,
        nextCategoryId,
      );

      const nextDayOfMonth =
        patch.dayOfMonth !== undefined
          ? patch.dayOfMonth
          : existing.day_of_month;
      const nextDayOfWeek =
        patch.dayOfWeek !== undefined ? patch.dayOfWeek : existing.day_of_week;
      const nextNote = patch.note !== undefined ? patch.note : existing.note;
      const nextIsPaused =
        patch.isPaused !== undefined
          ? patch.isPaused
            ? 1
            : 0
          : existing.is_paused;
      const nowIso = nowProvider().toISOString();

      await driver.runAsync(
        `UPDATE recurring_rules
         SET title = ?, type = ?, amount_minor = ?, currency = ?, category_id = ?,
             account_id = ?, to_account_id = ?, note = ?, frequency = ?, interval_count = ?,
             day_of_month = ?, day_of_week = ?, start_date = ?, end_date = ?,
             next_due_date = ?, is_paused = ?, updated_at = ?
         WHERE id = ?`,
        [
          nextTitle,
          nextType,
          nextAmountMinor,
          nextCurrency,
          nextCategoryId,
          nextAccountId,
          nextToAccountId,
          nextNote,
          nextFrequency,
          nextIntervalCount,
          nextDayOfMonth,
          nextDayOfWeek,
          nextStartDate,
          nextEndDate,
          nextDueDate,
          nextIsPaused,
          nowIso,
          id,
        ],
      );

      const updated = await this.getById(id);
      if (!updated) {
        throw new Error(`Recurring rule "${id}" missing after update`);
      }
      return updated;
    },

    async pause(id: string, paused: boolean): Promise<RecurringRuleDto> {
      return this.update(id, { isPaused: paused });
    },

    async delete(id: string): Promise<{ deleted: true; id: string }> {
      const res = await driver.runAsync(
        'DELETE FROM recurring_rules WHERE id = ?',
        [id],
      );
      if (res.changes === 0) {
        throw new Error(`Recurring rule "${id}" not found`);
      }
      return { deleted: true, id };
    },

    async listDue(asOfDateIso: string): Promise<RecurringRuleDto[]> {
      if (!isValidCalendarDate(asOfDateIso)) {
        throw new Error(`Invalid asOfDateIso "${asOfDateIso}"`);
      }
      const rows = await driver.getAllAsync<RecurringRuleRow>(
        `SELECT * FROM recurring_rules
         WHERE is_paused = 0 AND next_due_date <= ?
         ORDER BY next_due_date ASC, created_at ASC`,
        [asOfDateIso],
      );
      return rows.map(mapRecurringRowToDto);
    },
  };
}
