import {
  buildAccountInput,
  buildBudgetInput,
  buildCategoryInput,
  buildRecurringInput,
  buildTransactionFilters,
  buildTransactionInput,
  findAccountByName,
  findCategoryByName,
  normalizeAccount,
  normalizeBackupValidation,
  normalizeBudget,
  normalizeCategory,
  normalizeCsvString,
  normalizeJsonBackupString,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeNetWorth,
  normalizeRecurringRule,
  normalizeSettings,
  normalizeTransaction,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 1 — F11: Idempotent Recurring Transactions Engine', () => {
  it('T1-F11-01: materializes daily, bi-weekly, monthly, and yearly schedules accurately', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const bank = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const cat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    const daily = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 5000,
          description: 'Daily milk',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'daily',
          intervalCount: 1,
          startDate: '2026-04-28',
        }),
      ),
    );
    const biweekly = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 20000,
          description: 'Biweekly maid',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'weekly',
          intervalCount: 2,
          startDate: '2026-04-01',
        }),
      ),
    );
    const monthly = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 100000,
          description: 'Monthly broadband',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          intervalCount: 1,
          startDate: '2026-03-10',
        }),
      ),
    );
    const yearly = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 149900,
          description: 'Yearly Prime',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'yearly',
          intervalCount: 1,
          startDate: '2025-04-15',
        }),
      ),
    );

    await app.controller.recurring.materializeDue('2026-04-30');
    const txs = (await app.controller.transactions.list()).map(normalizeTransaction);

    expect(txs.filter((t) => t.recurringRuleId === daily.id).map((t) => t.occurredDate).sort()).toEqual([
      '2026-04-28',
      '2026-04-29',
      '2026-04-30',
    ]);
    expect(txs.filter((t) => t.recurringRuleId === biweekly.id).map((t) => t.occurredDate).sort()).toEqual([
      '2026-04-01',
      '2026-04-15',
      '2026-04-29',
    ]);
    expect(txs.filter((t) => t.recurringRuleId === monthly.id).map((t) => t.occurredDate).sort()).toEqual([
      '2026-03-10',
      '2026-04-10',
    ]);
    expect(txs.filter((t) => t.recurringRuleId === yearly.id).map((t) => t.occurredDate).sort()).toEqual([
      '2025-04-15',
      '2026-04-15',
    ]);
  });

  it('T1-F11-02: catches up 3 missed monthly occurrences in a single materializeDue() pass', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const bank = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const cat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    const rent = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 2500000,
          description: 'House Rent',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-01-05',
        }),
      ),
    );

    await app.controller.recurring.materializeDue('2026-03-10');
    const dates = (await app.controller.transactions.list())
      .map(normalizeTransaction)
      .filter((t) => t.recurringRuleId === rent.id)
      .map((t) => t.occurredDate)
      .sort();

    expect(dates).toEqual(['2026-01-05', '2026-02-05', '2026-03-05']);
  });

  it('T1-F11-03: postNow(id, dateIso) posts immediately and advances nextRunDate', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const bank = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const cat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    const rule = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 64900,
          description: 'Netflix',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-04-01',
        }),
      ),
    );

    await app.controller.recurring.postNow(rule.id, '2026-03-18');
    const txs = (await app.controller.transactions.list())
      .map(normalizeTransaction)
      .filter((t) => t.recurringRuleId === rule.id);
    expect(txs).toHaveLength(1);
    expect(txs[0].amountMinor).toBe(64900);

    const updatedRule = (await app.controller.recurring.list())
      .map(normalizeRecurringRule)
      .find((r) => r.id === rule.id);
    expect(updatedRule?.nextRunDate).not.toBe('2026-04-01');
  });

  it('T1-F11-04: pause(id, true) halts materialization and pause(id, false) resumes it', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const bank = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const cat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    const rule = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 100000,
          description: 'Gym',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-03-01',
        }),
      ),
    );

    await app.controller.recurring.pause(rule.id, true);
    await app.controller.recurring.materializeDue('2026-04-15');
    expect(
      (await app.controller.transactions.list())
        .map(normalizeTransaction)
        .filter((t) => t.recurringRuleId === rule.id),
    ).toHaveLength(0);

    await app.controller.recurring.pause(rule.id, false);
    await app.controller.recurring.materializeDue('2026-04-15');
    expect(
      (await app.controller.transactions.list())
        .map(normalizeTransaction)
        .filter((t) => t.recurringRuleId === rule.id).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('T1-F11-05: skipNext(id) advances nextRunDate without creating a transaction', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const bank = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const cat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    const rule = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 150000,
          description: 'Magazine',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-03-05',
        }),
      ),
    );

    await app.controller.recurring.skipNext(rule.id);
    const updated = (await app.controller.recurring.list())
      .map(normalizeRecurringRule)
      .find((r) => r.id === rule.id);
    expect(updated?.nextRunDate).toBe('2026-04-05');

    await app.controller.recurring.materializeDue('2026-03-20');
    expect(
      (await app.controller.transactions.list())
        .map(normalizeTransaction)
        .filter((t) => t.recurringRuleId === rule.id),
    ).toHaveLength(0);
  });

  it('T1-F11-06: editing and deleting a recurring rule preserves historical materialized transactions', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const bank = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const cat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    const rule = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 100000,
          description: 'Internet',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-01-10',
        }),
      ),
    );

    await app.controller.recurring.materializeDue('2026-02-15');
    await app.controller.recurring.update(rule.id, { amountMinor: 120000 });
    await app.controller.recurring.materializeDue('2026-03-15');

    const beforeDelete = (await app.controller.transactions.list())
      .map(normalizeTransaction)
      .filter((t) => t.description === 'Internet')
      .sort((a, b) => a.occurredDate.localeCompare(b.occurredDate));
    expect(beforeDelete.map((t) => t.amountMinor)).toEqual([
      100000, 100000, 120000,
    ]);

    await app.controller.recurring.delete(rule.id);
    const afterDelete = (await app.controller.transactions.list())
      .map(normalizeTransaction)
      .filter((t) => t.description === 'Internet');
    expect(afterDelete).toHaveLength(3);
  });
});

describe('Tier 1 — F12: Monthly Category Budgets & Deterministic Analytics', () => {
  it('T1-F12-01: tracks per-category and overall monthly budget spent and remaining minor units', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const categories = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const food = findCategoryByName(categories, /food/i);
    const transport = findCategoryByName(categories, /transport/i);

    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: '2026-03', limitMinor: 500000 }),
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: null, yearMonth: '2026-03', limitMinor: 3000000 }),
    );

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 200000,
        description: 'Food spend',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-05',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 300000,
        description: 'Transport spend',
        accountId: upi.id,
        categoryId: transport.id,
        occurredDate: '2026-03-06',
      }),
    );

    const budgets = (await app.controller.budgets.listForMonth('2026-03')).map(
      normalizeBudget,
    );
    const foodBudget = budgets.find((b) => b.categoryId === food.id);
    const overallBudget = budgets.find((b) => b.categoryId === null);

    expect(foodBudget?.spentMinor).toBe(200000);
    expect(foodBudget?.remainingMinor).toBe(300000);
    expect(overallBudget?.spentMinor).toBe(500000);
    expect(overallBudget?.remainingMinor).toBe(2500000);
  });

  it('T1-F12-02: DEFAULT carry-forward budget template applies across months unless overridden', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: 'DEFAULT', limitMinor: 500000 }),
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: '2026-04', limitMinor: 700000 }),
    );

    const mar = (await app.controller.budgets.listForMonth('2026-03'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    const apr = (await app.controller.budgets.listForMonth('2026-04'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    const may = (await app.controller.budgets.listForMonth('2026-05'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);

    expect(mar?.limitMinor).toBe(500000);
    expect(apr?.limitMinor).toBe(700000);
    expect(may?.limitMinor).toBe(500000);
  });

  it('T1-F12-03: computes Safe (<80%), Warning (80-100%), Over (>100%) states and daily safe-to-spend', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-03-16T06:00:00.000Z',
    });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: '2026-03', limitMinor: 100000 }),
    );

    // 50% -> safe
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 50000,
        description: 'Meal 1',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-10',
      }),
    );
    const bSafe = (await app.controller.budgets.listForMonth('2026-03'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    expect(bSafe).toBeDefined();
    expect(bSafe!.status).toBe('safe');
    expect(typeof bSafe!.safeToSpendMinor).toBe('number');
    expect(Number.isInteger(bSafe!.safeToSpendMinor)).toBe(true);
    expect(bSafe!.safeToSpendMinor).toBeGreaterThan(0);
    expect(bSafe!.safeToSpendMinor).toBeLessThanOrEqual(50000);

    // 85% -> warning
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 35000,
        description: 'Meal 2',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-12',
      }),
    );
    const bWarn = (await app.controller.budgets.listForMonth('2026-03'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    expect(bWarn?.status).toBe('warning');

    // 110% -> over
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 25000,
        description: 'Meal 3',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-14',
      }),
    );
    const bOver = (await app.controller.budgets.listForMonth('2026-03'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    expect(bOver?.status).toBe('over');
  });

  it('T1-F12-04: calculates monthly cashflow and savings rate while strictly excluding transfers', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const upi = findAccountByName(accounts, 'UPI');
    const expCat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];
    const incCat = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    )[0];

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'income',
        amountMinor: 10000000,
        description: 'Monthly Salary',
        accountId: bank.id,
        categoryId: incCat.id,
        occurredDate: '2026-03-01',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 2500000,
        description: 'Living expenses',
        accountId: upi.id,
        categoryId: expCat.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'transfer',
        amountMinor: 1500000,
        description: 'Bank to UPI',
        accountId: bank.id,
        toAccountId: upi.id,
        occurredDate: '2026-03-11',
      }),
    );

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(analytics.incomeMinor).toBe(10000000);
    expect(analytics.expenseMinor).toBe(2500000);
    expect(analytics.netMinor).toBe(7500000);
    expect(analytics.savingsRate).not.toBeNull();
    const rate = analytics.savingsRate ?? 0;
    const normalizedRate = rate > 1 ? rate / 100 : rate;
    expect(normalizedRate).toBeCloseTo(0.75, 2);
  });

  it('T1-F12-05: returns descending category breakdown and chronological daily/weekly spending trends', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const categories = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const food = findCategoryByName(categories, /food/i);
    const transport = findCategoryByName(categories, /transport/i);

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 100000,
        description: 'Cab',
        accountId: upi.id,
        categoryId: transport.id,
        occurredDate: '2026-03-04',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 400000,
        description: 'Dining',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-12',
      }),
    );

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(analytics.categoryBreakdown).toHaveLength(2);
    expect(analytics.categoryBreakdown[0].spentMinor).toBe(400000);
    expect(analytics.categoryBreakdown[1].spentMinor).toBe(100000);
    expect(
      analytics.categoryBreakdown.reduce((s, c) => s + c.spentMinor, 0),
    ).toBe(500000);

    expect(analytics.dailyTrends.length).toBeGreaterThanOrEqual(2);
    const dailyDates = analytics.dailyTrends.map((d) => d.date).filter(Boolean);
    expect(dailyDates.length).toBeGreaterThanOrEqual(2);
    expect(dailyDates).toEqual([...dailyDates].sort());
    expect(analytics.dailyTrends.reduce((s, d) => s + d.expenseMinor, 0)).toBe(
      500000,
    );

    expect(analytics.weeklyTrends.length).toBeGreaterThanOrEqual(2);
    expect(analytics.weeklyTrends.reduce((s, w) => s + w.expenseMinor, 0)).toBe(
      500000,
    );
  });
});

describe('Tier 1 — F13: Data Portability (CSV Export, JSON Backup & Validated Restore)', () => {
  it('T1-F13-01: exports diverse transactions as valid RFC-4180 UTF-8 CSV', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const upi = findAccountByName(accounts, 'UPI');
    const expCat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];
    const incCat = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    )[0];

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 12550,
        description: 'Masala Chai',
        accountId: upi.id,
        categoryId: expCat.id,
        occurredDate: '2026-03-05',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'income',
        amountMinor: 500000,
        description: 'Bonus',
        accountId: bank.id,
        categoryId: incCat.id,
        occurredDate: '2026-03-06',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'transfer',
        amountMinor: 100000,
        description: 'Self transfer',
        accountId: bank.id,
        toAccountId: upi.id,
        occurredDate: '2026-03-07',
      }),
    );

    const csv = normalizeCsvString(await app.controller.portability.exportCsv());
    const parsed = parseRfc4180Csv(csv);
    expect(parsed.headers.length).toBeGreaterThanOrEqual(5);
    expect(parsed.rows).toHaveLength(3);
    expect(csv).toContain('2026-03-05');
    expect(csv).toContain('Masala Chai');
  });

  it('T1-F13-02: filtered CSV export matches transactions.list(filters) row count exactly', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const expCat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];
    const incCat = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    )[0];

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 10000,
        description: 'In-window expense',
        accountId: upi.id,
        categoryId: expCat.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 20000,
        description: 'Out-of-window expense',
        accountId: upi.id,
        categoryId: expCat.id,
        occurredDate: '2026-03-25',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'income',
        amountMinor: 50000,
        description: 'In-window income',
        accountId: upi.id,
        categoryId: incCat.id,
        occurredDate: '2026-03-12',
      }),
    );

    const filter = buildTransactionFilters({
      type: 'expense',
      dateFrom: '2026-03-01',
      dateTo: '2026-03-15',
    });
    const list = await app.controller.transactions.list(filter);
    const csv = normalizeCsvString(
      await app.controller.portability.exportCsv(filter),
    );
    const parsed = parseRfc4180Csv(csv);
    expect(list).toHaveLength(1);
    expect(parsed.rows).toHaveLength(1);
    expect(csv).toContain('In-window expense');
    expect(csv).not.toContain('Out-of-window expense');
  });

  it('T1-F13-03: JSON backup envelope includes schemaVersion, exportedAt, checksum, and all entity sections', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const rawBackup = normalizeJsonBackupString(
      await app.controller.portability.exportJsonBackup(),
    );
    const parsed = JSON.parse(rawBackup) as Record<string, unknown>;

    expect(parsed.schemaVersion ?? parsed.version).toBeDefined();
    expect(parsed.exportedAt ?? parsed.exported_at).toBeDefined();
    expect(typeof (parsed.checksum ?? parsed.sha256)).toBe('string');
    expect(String(parsed.checksum ?? parsed.sha256).length).toBeGreaterThan(8);

    const data = (parsed.data as Record<string, unknown> | undefined) ?? parsed;
    expect(Array.isArray(data.accounts)).toBe(true);
    expect(Array.isArray(data.categories)).toBe(true);
    expect(Array.isArray(data.transactions)).toBe(true);
    expect(Array.isArray(data.budgets)).toBe(true);
    expect(Array.isArray(data.recurringRules ?? data.recurring_rules)).toBe(true);
    expect(data.settings ?? data.appSettings ?? data.app_settings).toBeDefined();
  });

  it('T1-F13-04: validateBackup() reports valid: true with accurate preview counts', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 15000,
        description: 'Preview item',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-18',
      }),
    );

    const json = normalizeJsonBackupString(
      await app.controller.portability.exportJsonBackup(),
    );
    const validation = normalizeBackupValidation(
      await app.controller.portability.validateBackup(json),
    );
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    expect(validation.counts).toBeDefined();
    const counts = validation.counts!;
    expect(counts.transactions ?? counts.transactionCount).toBe(1);
    expect(counts.accounts ?? counts.accountCount).toBe(5);
    expect(counts.categories ?? counts.categoryCount).toBe(16);
  });

  it('T1-F13-05: full JSON backup -> fresh DB restore achieves 100% parity across all state', async () => {
    const appA = await createTestApp({ storage: 'memory' });
    const customCat = normalizeCategory(
      await appA.controller.categories.create(
        buildCategoryInput({ name: 'Hobbies', keywords: ['chess', 'guitar'] }),
      ),
    );
    const customAcc = normalizeAccount(
      await appA.controller.accounts.create(
        buildAccountInput({
          name: 'Axis Atlas',
          type: 'credit_card',
          openingBalanceMinor: 500000,
        }),
      ),
    );
    await appA.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 2500,
        currency: 'USD',
        exchangeRate: 84,
        baseAmountMinor: 210000,
        description: 'Guitar strings',
        accountId: customAcc.id,
        categoryId: customCat.id,
        occurredDate: '2026-03-15',
      }),
    );
    await appA.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: customCat.id,
        yearMonth: '2026-03',
        limitMinor: 400000,
      }),
    );
    await appA.controller.recurring.create(
      buildRecurringInput({
        type: 'expense',
        amountMinor: 50000,
        description: 'Chess club',
        accountId: customAcc.id,
        categoryId: customCat.id,
        frequency: 'monthly',
        startDate: '2026-04-01',
      }),
    );
    await appA.controller.settings.setTheme('dark');

    const backupJson = normalizeJsonBackupString(
      await appA.controller.portability.exportJsonBackup(),
    );

    const appB = await createTestApp({ storage: 'memory' });
    await appB.controller.portability.restoreJsonBackup(backupJson);

    expect(normalizeNetWorth(await appB.controller.accounts.getNetWorth())).toBe(
      normalizeNetWorth(await appA.controller.accounts.getNetWorth()),
    );
    expect(
      normalizeLiveBalances(await appB.controller.accounts.getLiveBalances()).length,
    ).toBe(
      normalizeLiveBalances(await appA.controller.accounts.getLiveBalances()).length,
    );
    expect((await appB.controller.transactions.list()).length).toBe(
      (await appA.controller.transactions.list()).length,
    );
    expect((await appB.controller.budgets.listForMonth('2026-03')).length).toBe(
      (await appA.controller.budgets.listForMonth('2026-03')).length,
    );
    expect((await appB.controller.recurring.list()).length).toBe(
      (await appA.controller.recurring.list()).length,
    );
    expect(normalizeSettings(await appB.controller.settings.getAll()).theme).toBe('dark');
  });
});
