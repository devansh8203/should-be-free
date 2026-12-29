import type { DatabaseDriver } from '../db/driver';
import type { BudgetsRepository } from '../db/repositories/budgetsRepo';
import type { BudgetDto } from '../db/types';
import {
  daysInMonth,
  formatDateIsoFromDate,
  isValidYearMonth,
} from '../db/utils';

export type BudgetStatus = 'safe' | 'warning' | 'over';

export interface BudgetProgressDto {
  id: string;
  categoryId: string | null;
  yearMonth: string;
  limitMinor: number;
  currency: string;
  alertThresholdPct: number;
  spentMinor: number;
  remainingMinor: number;
  percentUsed: number;
  status: BudgetStatus;
  safeToSpendMinor: number;
  isInherited: boolean;
}

export interface CategoryBreakdownItem {
  categoryId: string | null;
  categoryName: string;
  color: string;
  icon: string;
  spentMinor: number;
  percentage: number;
}

export interface DailyTrendItem {
  date: string;
  expenseMinor: number;
  incomeMinor: number;
}

export interface WeeklyTrendItem {
  label: string;
  expenseMinor: number;
  incomeMinor: number;
}

export interface MonthlyAnalyticsDto {
  yearMonth: string;
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  netMinor: number;
  savingsRate: number | null;
  categoryBreakdown: CategoryBreakdownItem[];
  dailyTrends: DailyTrendItem[];
  weeklyTrends: WeeklyTrendItem[];
}

export interface BudgetsEngine {
  listForMonth(yearMonth: string): Promise<BudgetProgressDto[]>;
  getMonthlyAnalytics(yearMonth: string): Promise<MonthlyAnalyticsDto>;
}

function getMonthDateRange(yearMonth: string): {
  startDate: string;
  endDate: string;
  totalDays: number;
} {
  if (!isValidYearMonth(yearMonth)) {
    throw new Error(`Invalid yearMonth "${yearMonth}" (expected YYYY-MM)`);
  }
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  const totalDays = daysInMonth(year, month);
  return {
    startDate: `${yearMonth}-01`,
    endDate: `${yearMonth}-${String(totalDays).padStart(2, '0')}`,
    totalDays,
  };
}

export function createBudgetsEngine(
  driver: DatabaseDriver,
  budgetsRepo: BudgetsRepository,
  nowProvider: () => Date = () => new Date(),
): BudgetsEngine {
  return {
    async listForMonth(yearMonth: string): Promise<BudgetProgressDto[]> {
      const { startDate, endDate, totalDays } = getMonthDateRange(yearMonth);
      const rawBudgets = await budgetsRepo.listRawForMonthAndDefault(yearMonth);

      // Resolve exact month overriding 'DEFAULT' per categoryId (including null overall cap)
      const resolvedMap = new Map<string, { budget: BudgetDto; isInherited: boolean }>();
      for (const b of rawBudgets) {
        const key = b.categoryId ?? '__OVERALL__';
        const existing = resolvedMap.get(key);
        if (!existing) {
          resolvedMap.set(key, {
            budget: b,
            isInherited: b.yearMonth === 'DEFAULT',
          });
        } else if (b.yearMonth === yearMonth && existing.isInherited) {
          resolvedMap.set(key, { budget: b, isInherited: false });
        }
      }

      interface SpentRow {
        category_id: string | null;
        spent_minor: number;
      }
      const spentRows = await driver.getAllAsync<SpentRow>(
        `SELECT category_id, COALESCE(SUM(base_amount_minor), 0) AS spent_minor
         FROM transactions
         WHERE type = 'expense' AND occurred_date >= ? AND occurred_date <= ?
         GROUP BY category_id`,
        [startDate, endDate],
      );

      const spentByCategory = new Map<string, number>();
      let totalSpentMinor = 0;
      for (const row of spentRows) {
        const amt = Number(row.spent_minor ?? 0);
        totalSpentMinor += amt;
        if (row.category_id) {
          spentByCategory.set(row.category_id, amt);
        }
      }

      const todayIso = formatDateIsoFromDate(nowProvider());
      const currentMonth = todayIso.slice(0, 7);
      const isCurrentMonth = yearMonth === currentMonth;
      const todayDay = Number(todayIso.slice(8, 10));
      const daysRemainingInclusive = Math.max(1, totalDays - todayDay + 1);

      const results: BudgetProgressDto[] = [];
      for (const { budget, isInherited } of resolvedMap.values()) {
        const spentMinor =
          budget.categoryId === null
            ? totalSpentMinor
            : (spentByCategory.get(budget.categoryId) ?? 0);
        const limitMinor = budget.limitMinor;
        const remainingMinor = limitMinor - spentMinor;
        const percentUsed =
          limitMinor > 0 ? Math.round((spentMinor / limitMinor) * 100) : 0;

        let status: BudgetStatus;
        if (spentMinor >= limitMinor) {
          status = 'over';
        } else if (percentUsed >= budget.alertThresholdPct) {
          status = 'warning';
        } else {
          status = 'safe';
        }

        const safeToSpendMinor =
          isCurrentMonth && remainingMinor > 0
            ? Math.floor(remainingMinor / daysRemainingInclusive)
            : 0;

        results.push({
          id: budget.id,
          categoryId: budget.categoryId,
          yearMonth,
          limitMinor,
          currency: budget.currency,
          alertThresholdPct: budget.alertThresholdPct,
          spentMinor,
          remainingMinor,
          percentUsed,
          status,
          safeToSpendMinor,
          isInherited,
        });
      }

      return results.sort((a, b) => {
        if (a.categoryId === null && b.categoryId !== null) return -1;
        if (a.categoryId !== null && b.categoryId === null) return 1;
        return b.percentUsed - a.percentUsed;
      });
    },

    async getMonthlyAnalytics(yearMonth: string): Promise<MonthlyAnalyticsDto> {
      const { startDate, endDate, totalDays } = getMonthDateRange(yearMonth);

      interface TotalsRow {
        total_income_minor: number;
        total_expense_minor: number;
      }
      const totalsRow = await driver.getFirstAsync<TotalsRow>(
        `SELECT
           COALESCE(SUM(CASE WHEN type = 'income'  THEN base_amount_minor ELSE 0 END), 0) AS total_income_minor,
           COALESCE(SUM(CASE WHEN type = 'expense' THEN base_amount_minor ELSE 0 END), 0) AS total_expense_minor
         FROM transactions
         WHERE occurred_date >= ? AND occurred_date <= ?`,
        [startDate, endDate],
      );

      const totalIncomeMinor = Number(totalsRow?.total_income_minor ?? 0);
      const totalExpenseMinor = Number(totalsRow?.total_expense_minor ?? 0);
      const netMinor = totalIncomeMinor - totalExpenseMinor;
      const savingsRate =
        totalIncomeMinor > 0
          ? Math.round((netMinor / totalIncomeMinor) * 100)
          : null;

      interface BreakdownRow {
        category_id: string | null;
        category_name: string | null;
        color: string | null;
        icon: string | null;
        spent_minor: number;
      }
      const breakdownRows = await driver.getAllAsync<BreakdownRow>(
        `SELECT
           t.category_id,
           COALESCE(c.name, 'Other') AS category_name,
           COALESCE(c.color, '#64748B') AS color,
           COALESCE(c.icon, 'circle-ellipsis') AS icon,
           COALESCE(SUM(t.base_amount_minor), 0) AS spent_minor
         FROM transactions t
         LEFT JOIN categories c ON t.category_id = c.id
         WHERE t.type = 'expense' AND t.occurred_date >= ? AND t.occurred_date <= ?
         GROUP BY t.category_id
         ORDER BY spent_minor DESC, category_name ASC`,
        [startDate, endDate],
      );

      const categoryBreakdown: CategoryBreakdownItem[] = breakdownRows.map(
        (row) => {
          const spentMinor = Number(row.spent_minor);
          const percentage =
            totalExpenseMinor > 0
              ? Math.round((spentMinor / totalExpenseMinor) * 10000) / 100
              : 0;
          return {
            categoryId: row.category_id,
            categoryName: row.category_name ?? 'Other',
            color: row.color ?? '#64748B',
            icon: row.icon ?? 'circle-ellipsis',
            spentMinor,
            percentage,
          };
        },
      );

      interface DailyRow {
        occurred_date: string;
        expense_minor: number;
        income_minor: number;
      }
      const dailyRows = await driver.getAllAsync<DailyRow>(
        `SELECT
           occurred_date,
           COALESCE(SUM(CASE WHEN type = 'expense' THEN base_amount_minor ELSE 0 END), 0) AS expense_minor,
           COALESCE(SUM(CASE WHEN type = 'income'  THEN base_amount_minor ELSE 0 END), 0) AS income_minor
         FROM transactions
         WHERE occurred_date >= ? AND occurred_date <= ?
         GROUP BY occurred_date
         ORDER BY occurred_date ASC`,
        [startDate, endDate],
      );

      const dailyMap = new Map<
        string,
        { expenseMinor: number; incomeMinor: number }
      >();
      for (const row of dailyRows) {
        dailyMap.set(row.occurred_date, {
          expenseMinor: Number(row.expense_minor),
          incomeMinor: Number(row.income_minor),
        });
      }

      const dailyTrends: DailyTrendItem[] = [];
      const weeklyBuckets: WeeklyTrendItem[] = [
        { label: 'W1', expenseMinor: 0, incomeMinor: 0 },
        { label: 'W2', expenseMinor: 0, incomeMinor: 0 },
        { label: 'W3', expenseMinor: 0, incomeMinor: 0 },
        { label: 'W4', expenseMinor: 0, incomeMinor: 0 },
        { label: 'W5', expenseMinor: 0, incomeMinor: 0 },
      ];

      for (let day = 1; day <= totalDays; day += 1) {
        const dateIso = `${yearMonth}-${String(day).padStart(2, '0')}`;
        const entry = dailyMap.get(dateIso) ?? {
          expenseMinor: 0,
          incomeMinor: 0,
        };
        dailyTrends.push({
          date: dateIso,
          expenseMinor: entry.expenseMinor,
          incomeMinor: entry.incomeMinor,
        });

        const weekIdx = Math.min(4, Math.floor((day - 1) / 7));
        weeklyBuckets[weekIdx].expenseMinor += entry.expenseMinor;
        weeklyBuckets[weekIdx].incomeMinor += entry.incomeMinor;
      }

      return {
        yearMonth,
        totalIncomeMinor,
        totalExpenseMinor,
        netMinor,
        savingsRate,
        categoryBreakdown,
        dailyTrends,
        weeklyTrends: weeklyBuckets,
      };
    },
  };
}
