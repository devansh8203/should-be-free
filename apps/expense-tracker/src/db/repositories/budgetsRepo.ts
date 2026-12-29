import { normalizeCurrencyCode } from '../../domain/currency';
import type { DatabaseDriver } from '../driver';
import type { BudgetDto, BudgetRow, SetBudgetInput } from '../types';
import { generateId, isValidYearMonth } from '../utils';

function mapBudgetRowToDto(row: BudgetRow): BudgetDto {
  return {
    id: row.id,
    categoryId: row.category_id,
    yearMonth: row.year_month,
    limitMinor: Number(row.limit_minor),
    currency: row.currency,
    alertThresholdPct: Number(row.alert_threshold_pct),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface BudgetsRepository {
  listRawForMonthAndDefault(yearMonth: string): Promise<BudgetDto[]>;
  setBudget(input: SetBudgetInput): Promise<BudgetDto>;
  deleteBudget(id: string): Promise<{ deleted: true; id: string }>;
}

export function createBudgetsRepository(
  driver: DatabaseDriver,
  nowProvider: () => Date = () => new Date(),
): BudgetsRepository {
  return {
    async listRawForMonthAndDefault(yearMonth: string): Promise<BudgetDto[]> {
      if (!isValidYearMonth(yearMonth)) {
        throw new Error(
          `Invalid yearMonth "${yearMonth}" (expected YYYY-MM)`,
        );
      }
      const rows = await driver.getAllAsync<BudgetRow>(
        `SELECT * FROM budgets WHERE year_month IN (?, 'DEFAULT') ORDER BY year_month DESC, created_at ASC`,
        [yearMonth],
      );
      return rows.map(mapBudgetRowToDto);
    },

    async setBudget(input: SetBudgetInput): Promise<BudgetDto> {
      const yearMonth = input.yearMonth?.trim();
      if (yearMonth !== 'DEFAULT' && !isValidYearMonth(yearMonth)) {
        throw new Error(
          `Invalid budget yearMonth "${String(input.yearMonth)}" (expected YYYY-MM or DEFAULT)`,
        );
      }

      if (!Number.isInteger(input.limitMinor) || input.limitMinor <= 0) {
        throw new Error(
          `Budget limitMinor must be a positive integer, received ${String(input.limitMinor)}`,
        );
      }

      const alertThresholdPct = input.alertThresholdPct ?? 80;
      if (
        !Number.isInteger(alertThresholdPct) ||
        alertThresholdPct < 1 ||
        alertThresholdPct > 100
      ) {
        throw new Error(
          `alertThresholdPct must be an integer between 1 and 100, received ${String(alertThresholdPct)}`,
        );
      }

      const currency = normalizeCurrencyCode(input.currency ?? 'INR');
      const categoryId = input.categoryId ?? null;
      const nowIso = nowProvider().toISOString();

      return driver.withTransactionAsync(async () => {
        if (categoryId !== null) {
          const cat = await driver.getFirstAsync<{ id: string }>(
            'SELECT id FROM categories WHERE id = ?',
            [categoryId],
          );
          if (!cat) {
            throw new Error(`Budget category "${categoryId}" does not exist`);
          }
        }

        const existing =
          categoryId === null
            ? await driver.getFirstAsync<BudgetRow>(
                'SELECT * FROM budgets WHERE category_id IS NULL AND year_month = ?',
                [yearMonth],
              )
            : await driver.getFirstAsync<BudgetRow>(
                'SELECT * FROM budgets WHERE category_id = ? AND year_month = ?',
                [categoryId, yearMonth],
              );

        const targetId = existing ? existing.id : (input.id?.trim() || generateId('bud'));

        if (existing) {
          await driver.runAsync(
            `UPDATE budgets
             SET limit_minor = ?, currency = ?, alert_threshold_pct = ?, updated_at = ?
             WHERE id = ?`,
            [
              input.limitMinor,
              currency,
              alertThresholdPct,
              nowIso,
              targetId,
            ],
          );
        } else {
          await driver.runAsync(
            `INSERT INTO budgets (
              id, category_id, year_month, limit_minor, currency, alert_threshold_pct, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              targetId,
              categoryId,
              yearMonth,
              input.limitMinor,
              currency,
              alertThresholdPct,
              nowIso,
              nowIso,
            ],
          );
        }

        const saved = await driver.getFirstAsync<BudgetRow>(
          'SELECT * FROM budgets WHERE id = ?',
          [targetId],
        );
        if (!saved) {
          throw new Error(`Failed to fetch saved budget ${targetId}`);
        }
        return mapBudgetRowToDto(saved);
      });
    },

    async deleteBudget(id: string): Promise<{ deleted: true; id: string }> {
      const res = await driver.runAsync('DELETE FROM budgets WHERE id = ?', [
        id,
      ]);
      if (res.changes === 0) {
        throw new Error(`Budget "${id}" not found`);
      }
      return { deleted: true, id };
    },
  };
}
