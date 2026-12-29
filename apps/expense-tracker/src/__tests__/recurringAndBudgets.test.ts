import {
  createNodeSqliteDriver,
  createRecurringRepository,
  createSettingsRepository,
  createTransactionsRepository,
  createBudgetsRepository,
  runMigrations,
  seedDefaults,
  type DatabaseDriver,
} from '../db';
import {
  advanceDueDate,
  createBudgetsEngine,
  createRecurringEngine,
} from '../domain';

describe('Recurring Engine & Monthly Budgets / Analytics', () => {
  let driver: DatabaseDriver;
  let currentNow = new Date('2026-03-18T08:00:00.000Z');
  const nowProvider = () => currentNow;

  beforeEach(async () => {
    currentNow = new Date('2026-03-18T08:00:00.000Z');
    driver = await createNodeSqliteDriver(':memory:');
    await runMigrations(driver, nowProvider);
    await seedDefaults(driver, nowProvider);
  });

  afterEach(async () => {
    await driver.closeAsync();
  });

  it('clamps month-end and leap-year dates accurately in advanceDueDate', () => {
    // Non-leap 2025: Jan 31 -> Feb 28 -> Mar 31
    expect(advanceDueDate('monthly', 1, '2025-01-31', 31)).toBe('2025-02-28');
    expect(advanceDueDate('monthly', 1, '2025-02-28', 31)).toBe('2025-03-31');

    // Leap 2024: Jan 31 -> Feb 29 -> Mar 31
    expect(advanceDueDate('monthly', 1, '2024-01-31', 31)).toBe('2024-02-29');
    expect(advanceDueDate('monthly', 1, '2024-02-29', 31)).toBe('2024-03-31');

    // Yearly leap-day clamping
    expect(advanceDueDate('yearly', 1, '2024-02-29', 29)).toBe('2025-02-28');
  });

  it('materializes due recurring rules idempotently even under concurrent Promise.all', async () => {
    const recurringRepo = createRecurringRepository(driver, nowProvider);
    const settingsRepo = createSettingsRepository(driver, nowProvider);
    const txRepo = createTransactionsRepository(driver, nowProvider);
    const engine = createRecurringEngine(
      driver,
      recurringRepo,
      settingsRepo,
      nowProvider,
    );

    const rule = await recurringRepo.create({
      description: 'House Rent',
      type: 'expense',
      amountMinor: 2000000,
      categoryId: 'cat_rent',
      accountId: 'acc_bank',
      frequency: 'monthly',
      intervalCount: 1,
      startDate: '2026-01-01',
    });

    const [res1, res2] = await Promise.all([
      engine.materializeDue('2026-03-18'),
      engine.materializeDue('2026-03-18'),
    ]);

    expect(res1.materializedCount + res2.materializedCount).toBe(3);

    const txs = await txRepo.list();
    expect(txs).toHaveLength(3);
    expect(txs.map((t) => t.occurredDate).sort()).toEqual([
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
    ]);

    // Deleting rule preserves historical materialized transactions
    await recurringRepo.delete(rule.id);
    const afterDelete = await txRepo.list();
    expect(afterDelete).toHaveLength(3);
    expect(afterDelete[0].recurringRuleId).toBeNull();
  });

  it('supports postNow, pause, and skipNext cleanly', async () => {
    const recurringRepo = createRecurringRepository(driver, nowProvider);
    const settingsRepo = createSettingsRepository(driver, nowProvider);
    const txRepo = createTransactionsRepository(driver, nowProvider);
    const engine = createRecurringEngine(
      driver,
      recurringRepo,
      settingsRepo,
      nowProvider,
    );

    const rule = await recurringRepo.create({
      description: 'Netflix',
      type: 'expense',
      amountMinor: 64900,
      categoryId: 'cat_subscriptions',
      accountId: 'acc_credit_card',
      frequency: 'monthly',
      startDate: '2026-04-01',
    });

    const postRes = await engine.postNow(rule.id, '2026-03-18');
    expect(postRes.created).toBe(true);
    expect(postRes.rule.nextRunDate).toBe('2026-05-01');

    // Calling postNow again for the same occurrence date must be a no-op
    const dupPostRes = await engine.postNow(rule.id, '2026-03-18');
    expect(dupPostRes.created).toBe(false);
    expect(dupPostRes.transaction).toBeNull();
    expect(dupPostRes.rule.nextRunDate).toBe('2026-05-01');

    const skipped = await engine.skipNext(rule.id);
    expect(skipped.nextRunDate).toBe('2026-06-01');

    const paused = await engine.pause(rule.id, true);
    expect(paused.isPaused).toBe(true);
    const matWhilePaused = await engine.materializeDue('2026-07-01');
    expect(matWhilePaused.materializedCount).toBe(0);
    expect((await txRepo.list()).length).toBe(1);
  });

  it('resolves DEFAULT budget carry-forward, status thresholds, safeToSpendMinor >= 0, and monthly analytics', async () => {
    const budgetsRepo = createBudgetsRepository(driver, nowProvider);
    const txRepo = createTransactionsRepository(driver, nowProvider);
    const budgetsEngine = createBudgetsEngine(driver, budgetsRepo, nowProvider);

    await budgetsRepo.setBudget({
      categoryId: null,
      yearMonth: 'DEFAULT',
      limitMinor: 100000,
    });
    await budgetsRepo.setBudget({
      categoryId: 'cat_food_dining',
      yearMonth: 'DEFAULT',
      limitMinor: 20000,
    });
    await budgetsRepo.setBudget({
      categoryId: 'cat_chai_snacks',
      yearMonth: '2026-03',
      limitMinor: 10000,
    });

    await txRepo.create({
      type: 'income',
      amountMinor: 200000,
      categoryId: 'cat_salary',
      accountId: 'acc_bank',
      description: 'Salary',
      occurredDate: '2026-03-01',
    });
    await txRepo.create({
      type: 'expense',
      amountMinor: 17000, // 85% of 20000 -> warning
      categoryId: 'cat_food_dining',
      accountId: 'acc_upi',
      description: 'Dinner',
      occurredDate: '2026-03-10',
    });
    await txRepo.create({
      type: 'expense',
      amountMinor: 12000, // 120% of 10000 -> over
      categoryId: 'cat_chai_snacks',
      accountId: 'acc_upi',
      description: 'Coffee',
      occurredDate: '2026-03-18',
    });
    // Transfer must be excluded from analytics income/expense
    await txRepo.create({
      type: 'transfer',
      amountMinor: 50000,
      accountId: 'acc_bank',
      toAccountId: 'acc_upi',
      description: 'Self transfer',
      occurredDate: '2026-03-18',
    });

    const marchBudgets = await budgetsEngine.listForMonth('2026-03');
    expect(marchBudgets).toHaveLength(3);

    const overall = marchBudgets.find((b) => b.categoryId === null);
    expect(overall?.status).toBe('safe');
    expect(overall?.spentMinor).toBe(29000);
    expect(overall?.isInherited).toBe(true);
    expect(overall?.safeToSpendMinor).toBeGreaterThan(0);

    const food = marchBudgets.find((b) => b.categoryId === 'cat_food_dining');
    expect(food?.status).toBe('warning');
    expect(food?.percentUsed).toBe(85);

    const chai = marchBudgets.find((b) => b.categoryId === 'cat_chai_snacks');
    expect(chai?.status).toBe('over');
    expect(chai?.safeToSpendMinor).toBe(0);

    // Carry-forward to April inherits DEFAULT (overall + food), not March-only chai
    const aprilBudgets = await budgetsEngine.listForMonth('2026-04');
    expect(aprilBudgets).toHaveLength(2);
    expect(aprilBudgets.every((b) => b.isInherited)).toBe(true);

    const analytics = await budgetsEngine.getMonthlyAnalytics('2026-03');
    expect(analytics.totalIncomeMinor).toBe(200000);
    expect(analytics.totalExpenseMinor).toBe(29000);
    expect(analytics.netMinor).toBe(171000);
    expect(analytics.savingsRate).toBe(86);

    const pctSum = analytics.categoryBreakdown.reduce(
      (s, c) => s + c.percentage,
      0,
    );
    expect(pctSum).toBeCloseTo(100, 1);

    const dailyExpenseSum = analytics.dailyTrends.reduce(
      (s, d) => s + d.expenseMinor,
      0,
    );
    const weeklyExpenseSum = analytics.weeklyTrends.reduce(
      (s, w) => s + w.expenseMinor,
      0,
    );
    expect(dailyExpenseSum).toBe(29000);
    expect(weeklyExpenseSum).toBe(29000);
  });
});
