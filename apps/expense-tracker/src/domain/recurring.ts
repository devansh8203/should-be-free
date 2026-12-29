import type { DatabaseDriver } from '../db/driver';
import type { RecurringRepository } from '../db/repositories/recurringRepo';
import type { SettingsRepository } from '../db/repositories/settingsRepo';
import type {
  RecurringFrequency,
  RecurringRuleDto,
  RecurringRuleRow,
  TransactionDto,
} from '../db/types';
import {
  addCalendarDays,
  daysInMonth,
  formatDateIsoFromDate,
  generateId,
  isValidCalendarDate,
} from '../db/utils';
import { computeBaseAmountMinor } from './currency';

const MAX_MATERIALIZE_ITERATIONS_PER_RULE = 3660;

export function advanceDueDate(
  frequency: RecurringFrequency,
  intervalCount: number,
  currentDueDateIso: string,
  dayOfMonth?: number | null,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(currentDueDateIso);
  if (!match) {
    throw new Error(`Invalid currentDueDateIso "${currentDueDateIso}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (frequency === 'daily') {
    return addCalendarDays(currentDueDateIso, intervalCount);
  }
  if (frequency === 'weekly') {
    return addCalendarDays(currentDueDateIso, 7 * intervalCount);
  }
  if (frequency === 'monthly') {
    const anchorDay = dayOfMonth ?? day;
    const totalMonths = year * 12 + (month - 1) + intervalCount;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = (totalMonths % 12) + 1;
    const maxDay = daysInMonth(targetYear, targetMonth);
    const clampedDay = Math.min(anchorDay, maxDay);
    return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }
  // yearly
  const targetYear = year + intervalCount;
  const maxDay = daysInMonth(targetYear, month);
  const clampedDay = Math.min(dayOfMonth ?? day, maxDay);
  return `${targetYear}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export interface MaterializeResult {
  asOfDateIso: string;
  materializedCount: number;
  createdIds: string[];
}

export interface RecurringEngine {
  materializeDue(asOfDateIso?: string): Promise<MaterializeResult>;
  postNow(
    id: string,
    dateIso?: string,
  ): Promise<{ rule: RecurringRuleDto; transaction: TransactionDto | null; created: boolean }>;
  pause(id: string, paused: boolean): Promise<RecurringRuleDto>;
  skipNext(id: string): Promise<RecurringRuleDto>;
}

export function createRecurringEngine(
  driver: DatabaseDriver,
  recurringRepo: RecurringRepository,
  settingsRepo: SettingsRepository,
  nowProvider: () => Date = () => new Date(),
): RecurringEngine {
  async function insertOccurrenceIfAbsent(
    rule: RecurringRuleRow,
    occDate: string,
    baseCurrency: string,
    nowIso: string,
  ): Promise<{ inserted: boolean; id: string | null }> {
    const computed = computeBaseAmountMinor(
      Number(rule.amount_minor),
      rule.currency,
      baseCurrency,
    );
    const txId = generateId('tx_rec');
    const occurredAt = `${occDate}T09:00:00.000Z`;
    const res = await driver.runAsync(
      `INSERT OR IGNORE INTO transactions (
        id, type, amount_minor, currency, base_currency, exchange_rate, base_amount_minor,
        category_id, account_id, to_account_id, occurred_at, occurred_date,
        description, merchant, note, raw_input, parse_tier, parse_confidence,
        recurring_rule_id, recurring_occurrence_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'recurring', NULL, ?, ?, ?, ?)`,
      [
        txId,
        rule.type,
        Number(rule.amount_minor),
        rule.currency,
        baseCurrency,
        computed.exchangeRate,
        computed.baseAmountMinor,
        rule.category_id,
        rule.account_id,
        rule.to_account_id,
        occurredAt,
        occDate,
        rule.title,
        rule.title,
        rule.note ?? null,
        rule.id,
        occDate,
        nowIso,
        nowIso,
      ],
    );
    return { inserted: res.changes > 0, id: res.changes > 0 ? txId : null };
  }

  return {
    async materializeDue(asOfDateIso?: string): Promise<MaterializeResult> {
      const nowDate = nowProvider();
      const targetDate = asOfDateIso?.trim() || formatDateIsoFromDate(nowDate);
      if (!isValidCalendarDate(targetDate)) {
        throw new Error(`Invalid asOfDateIso "${targetDate}"`);
      }

      const settings = await settingsRepo.getAll();
      const baseCurrency = settings.defaultCurrency || 'INR';
      const nowIso = nowDate.toISOString();
      const createdIds: string[] = [];

      await driver.withTransactionAsync(async () => {
        const dueRules = await driver.getAllAsync<RecurringRuleRow>(
          `SELECT * FROM recurring_rules
           WHERE is_paused = 0 AND next_due_date <= ?
           ORDER BY next_due_date ASC, created_at ASC`,
          [targetDate],
        );

        for (const rule of dueRules) {
          let dueDate = rule.next_due_date;
          let lastMat = rule.last_materialized_date;
          let iterations = 0;
          let changed = false;

          while (
            dueDate <= targetDate &&
            (rule.end_date === null || dueDate <= rule.end_date) &&
            iterations < MAX_MATERIALIZE_ITERATIONS_PER_RULE
          ) {
            iterations += 1;
            const res = await insertOccurrenceIfAbsent(
              rule,
              dueDate,
              baseCurrency,
              nowIso,
            );
            if (res.inserted && res.id) {
              createdIds.push(res.id);
            }
            lastMat = dueDate;
            dueDate = advanceDueDate(
              rule.frequency,
              Number(rule.interval_count),
              dueDate,
              rule.day_of_month !== null ? Number(rule.day_of_month) : null,
            );
            changed = true;
          }

          if (changed) {
            await driver.runAsync(
              `UPDATE recurring_rules
               SET next_due_date = ?, last_materialized_date = ?, updated_at = ?
               WHERE id = ?`,
              [dueDate, lastMat, nowIso, rule.id],
            );
          }
        }
      });

      return {
        asOfDateIso: targetDate,
        materializedCount: createdIds.length,
        createdIds,
      };
    },

    async postNow(
      id: string,
      dateIso?: string,
    ): Promise<{
      rule: RecurringRuleDto;
      transaction: TransactionDto | null;
      created: boolean;
    }> {
      const nowDate = nowProvider();
      const nowIso = nowDate.toISOString();
      const settings = await settingsRepo.getAll();
      const baseCurrency = settings.defaultCurrency || 'INR';

      let createdTxId: string | null = null;
      let created = false;
      let occDate = '';

      await driver.withTransactionAsync(async () => {
        const rule = await driver.getFirstAsync<RecurringRuleRow>(
          'SELECT * FROM recurring_rules WHERE id = ?',
          [id],
        );
        if (!rule) {
          throw new Error(`Recurring rule "${id}" not found`);
        }

        occDate = dateIso?.trim() || rule.next_due_date;
        if (!isValidCalendarDate(occDate)) {
          throw new Error(`Invalid postNow dateIso "${occDate}"`);
        }

        const res = await insertOccurrenceIfAbsent(
          rule,
          occDate,
          baseCurrency,
          nowIso,
        );
        created = res.inserted;
        createdTxId = res.id;

        if (res.inserted) {
          const nextDue = advanceDueDate(
            rule.frequency,
            Number(rule.interval_count),
            rule.next_due_date,
            rule.day_of_month !== null ? Number(rule.day_of_month) : null,
          );

          await driver.runAsync(
            `UPDATE recurring_rules
             SET next_due_date = ?, last_materialized_date = ?, updated_at = ?
             WHERE id = ?`,
            [nextDue, occDate, nowIso, rule.id],
          );
        }
      });

      const updatedRule = await recurringRepo.getById(id);
      if (!updatedRule) {
        throw new Error(`Recurring rule "${id}" missing after postNow`);
      }

      let tx: TransactionDto | null = null;
      if (createdTxId) {
        const row = await driver.getFirstAsync<{
          id: string;
          type: RecurringRuleRow['type'];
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
          parse_tier: 'recurring';
          parse_confidence: number | null;
          recurring_rule_id: string | null;
          recurring_occurrence_date: string | null;
          created_at: string;
          updated_at: string;
        }>('SELECT * FROM transactions WHERE id = ?', [createdTxId]);
        if (row) {
          tx = {
            id: row.id,
            type: row.type,
            amountMinor: Number(row.amount_minor),
            currency: row.currency,
            baseCurrency: row.base_currency,
            exchangeRate: Number(row.exchange_rate),
            baseAmountMinor: Number(row.base_amount_minor),
            categoryId: row.category_id,
            accountId: row.account_id,
            toAccountId: row.to_account_id,
            occurredAt: row.occurred_at,
            occurredDate: row.occurred_date,
            description: row.description ?? row.merchant ?? '',
            merchant: row.merchant,
            note: row.note,
            rawInput: row.raw_input,
            parseTier: row.parse_tier,
            sourceTier: row.parse_tier,
            parseConfidence: row.parse_confidence,
            recurringRuleId: row.recurring_rule_id,
            recurringOccurrenceDate: row.recurring_occurrence_date,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          };
        }
      }

      return { rule: updatedRule, transaction: tx, created };
    },

    async pause(id: string, paused: boolean): Promise<RecurringRuleDto> {
      return recurringRepo.pause(id, paused);
    },

    async skipNext(id: string): Promise<RecurringRuleDto> {
      const rule = await recurringRepo.getById(id);
      if (!rule) {
        throw new Error(`Recurring rule "${id}" not found`);
      }
      const nextDue = advanceDueDate(
        rule.frequency,
        rule.intervalCount,
        rule.nextDueDate,
        rule.dayOfMonth,
      );
      return recurringRepo.update(id, { nextDueDate: nextDue });
    },
  };
}
