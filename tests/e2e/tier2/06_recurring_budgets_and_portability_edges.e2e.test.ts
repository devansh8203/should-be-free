import {
  buildBudgetInput,
  buildRecurringInput,
  buildTransactionInput,
  expectRejectsOrFails,
  findAccountByName,
  findCategoryByName,
  normalizeAccount,
  normalizeBackupValidation,
  normalizeBudget,
  normalizeCategory,
  normalizeCsvString,
  normalizeJsonBackupString,
  normalizeMonthlyAnalytics,
  normalizeNetWorth,
  normalizeRecurringRule,
  normalizeTransaction,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 2 — F11: Recurring Engine Boundary, Clamping & Idempotency Edge Cases', () => {
  it('T2-F11-01: clamps month-end 31st in non-leap year (Jan 31 -> Feb 28 -> Mar 31 -> Apr 30 -> May 31)', async () => {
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
          description: 'Month-end rent 2025',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2025-01-31',
        }),
      ),
    );

    await app.controller.recurring.materializeDue('2025-05-31');
    const dates = (await app.controller.transactions.list())
      .map(normalizeTransaction)
      .filter((t) => t.recurringRuleId === rule.id)
      .map((t) => t.occurredDate)
      .sort();

    expect(dates).toEqual([
      '2025-01-31',
      '2025-02-28',
      '2025-03-31',
      '2025-04-30',
      '2025-05-31',
    ]);
  });

  it('T2-F11-02: handles leap-year Feb 29 clamping for both monthly (Jan 31 -> Feb 29 -> Mar 31) and yearly Feb 29 rules', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const bank = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const cat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    const monthlyLeap = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 50000,
          description: 'Leap monthly',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2024-01-31',
        }),
      ),
    );
    const yearlyLeap = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 90000,
          description: 'Leap yearly',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'yearly',
          startDate: '2024-02-29',
        }),
      ),
    );

    await app.controller.recurring.materializeDue('2025-03-01');
    const txs = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );

    const monthlyFirst3 = txs
      .filter((t) => t.recurringRuleId === monthlyLeap.id)
      .map((t) => t.occurredDate)
      .sort()
      .slice(0, 3);
    expect(monthlyFirst3).toEqual(['2024-01-31', '2024-02-29', '2024-03-31']);

    const yearlyDates = txs
      .filter((t) => t.recurringRuleId === yearlyLeap.id)
      .map((t) => t.occurredDate)
      .sort();
    expect(yearlyDates).toEqual(['2024-02-29', '2025-02-28']);
  });

  it('T2-F11-03: guarantees strict idempotency under repeated sequential and concurrent materializeDue() calls', async () => {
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
          description: 'Idempotent bill',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-04-10',
        }),
      ),
    );

    await app.controller.recurring.materializeDue('2026-06-15');
    await app.controller.recurring.materializeDue('2026-06-15');
    await Promise.all([
      app.controller.recurring.materializeDue('2026-06-15'),
      app.controller.recurring.materializeDue('2026-06-15'),
    ]);

    const txs = (await app.controller.transactions.list())
      .map(normalizeTransaction)
      .filter((t) => t.recurringRuleId === rule.id);
    expect(txs).toHaveLength(3);
    expect(new Set(txs.map((t) => t.occurredDate)).size).toBe(3);
  });

  it('T2-F11-04: respects endDate cutoff strictly with zero occurrences after endDate', async () => {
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
          amountMinor: 120000,
          description: '3-month EMI',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-01-15',
          endDate: '2026-03-15',
        }),
      ),
    );

    await app.controller.recurring.materializeDue('2026-06-30');
    const dates = (await app.controller.transactions.list())
      .map(normalizeTransaction)
      .filter((t) => t.recurringRuleId === rule.id)
      .map((t) => t.occurredDate)
      .sort();

    expect(dates).toEqual(['2026-01-15', '2026-02-15', '2026-03-15']);
  });

  it('T2-F11-05: rejects invalid recurring rule parameters (intervalCount <= 0, amountMinor <= 0, invalid frequency)', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const bank = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const cat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    await expectRejectsOrFails(() =>
      app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 10000,
          description: 'Zero interval',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          intervalCount: 0,
          startDate: '2026-03-01',
        }),
      ),
    );
    await expectRejectsOrFails(() =>
      app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 10000,
          description: 'Neg interval',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          intervalCount: -1,
          startDate: '2026-03-01',
        }),
      ),
    );
    await expectRejectsOrFails(() =>
      app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 0,
          description: 'Zero amount',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-03-01',
        }),
      ),
    );
    await expectRejectsOrFails(() =>
      app.controller.recurring.create({
        ...buildRecurringInput({
          type: 'expense',
          amountMinor: 10000,
          description: 'Bad freq',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-03-01',
        }),
        frequency: 'hourly',
      }),
    );
  });

  it('T2-F11-06: future startDate is a clean no-op leaving nextRunDate intact', async () => {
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
          amountMinor: 50000,
          description: 'Future rule',
          accountId: bank.id,
          categoryId: cat.id,
          frequency: 'monthly',
          startDate: '2026-05-01',
        }),
      ),
    );

    await app.controller.recurring.materializeDue('2026-03-18');
    expect(await app.controller.transactions.list()).toHaveLength(0);
    const reloaded = (await app.controller.recurring.list())
      .map(normalizeRecurringRule)
      .find((r) => r.id === rule.id);
    expect(reloaded?.nextRunDate).toBe('2026-05-01');
  });
});

describe('Tier 2 — F12: Budgets & Analytics Edge & Negative Cases', () => {
  it('T2-F12-01: empty month analytics handles zero division safely without NaN', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-09'),
    );
    expect(analytics.incomeMinor).toBe(0);
    expect(analytics.expenseMinor).toBe(0);
    expect(analytics.netMinor).toBe(0);
    expect(analytics.categoryBreakdown).toEqual([]);
    expect(
      analytics.savingsRate === null || Number.isFinite(analytics.savingsRate),
    ).toBe(true);
  });

  it('T2-F12-02: zero income with positive expenses produces finite/null savingsRate (never -Infinity or NaN)', async () => {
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
        amountMinor: 500000,
        description: 'Zero-income month spend',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-08-10',
      }),
    );

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-08'),
    );
    expect(analytics.netMinor).toBe(-500000);
    expect(
      analytics.savingsRate === null || Number.isFinite(analytics.savingsRate),
    ).toBe(true);
  });

  it('T2-F12-03: over-budget clamps daily safeToSpendMinor at 0 instead of suggesting negative spend', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-03-15T06:00:00.000Z',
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
      buildBudgetInput({ categoryId: food.id, yearMonth: '2026-03', limitMinor: 500000 }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 750000,
        description: 'Big splurge',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-10',
      }),
    );

    const b = (await app.controller.budgets.listForMonth('2026-03'))
      .map(normalizeBudget)
      .find((entry) => entry.categoryId === food.id);
    expect(b).toBeDefined();
    expect(b!.status).toBe('over');
    expect(b!.percentUsed).toBeGreaterThanOrEqual(150);
    expect(b!.safeToSpendMinor).toBe(0);
  });

  it('T2-F12-04: rejects invalid budget inputs (limitMinor <= 0, malformed yearMonth, unknown categoryId)', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await expectRejectsOrFails(() =>
      app.controller.budgets.setBudget(
        buildBudgetInput({ categoryId: food.id, yearMonth: '2026-03', limitMinor: -100 }),
      ),
    );
    for (const badMonth of ['2026-13', '2026-00', 'March']) {
      await expectRejectsOrFails(() =>
        app.controller.budgets.setBudget(
          buildBudgetInput({ categoryId: food.id, yearMonth: badMonth, limitMinor: 50000 }),
        ),
      );
    }
    await expectRejectsOrFails(() =>
      app.controller.budgets.setBudget(
        buildBudgetInput({
          categoryId: 'non-existent-cat',
          yearMonth: '2026-03',
          limitMinor: 50000,
        }),
      ),
    );
  });

  it('T2-F12-05: strictly isolates month boundaries (Feb 28 and Apr 1 excluded from 2026-03)', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    for (const [date, minor] of [
      ['2026-02-28', 11100],
      ['2026-03-01', 20000],
      ['2026-03-31', 30000],
      ['2026-04-01', 44400],
    ] as const) {
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: minor,
          description: `tx-${date}`,
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: date,
        }),
      );
    }

    const mar = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(mar.expenseMinor).toBe(50000);
  });
});

describe('Tier 2 — F13: Data Portability & Restore Atomicity Edge Cases', () => {
  it('T2-F13-01: RFC-4180 escapes commas, quotes, newlines, Unicode, and neutralizes CSV formula injection', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    const tricky = [
      'chai, samosa',
      'Cafe "Blue"',
      'line1\nline2',
      '₹ चाय',
      '=SUM(A1)',
      '+1+1',
      '-2+3',
      '@CMD',
    ];
    for (const desc of tricky) {
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 10000,
          description: desc,
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      );
    }

    const csv = normalizeCsvString(await app.controller.portability.exportCsv());
    const parsed = parseRfc4180Csv(csv);
    expect(parsed.rows).toHaveLength(tricky.length);

    const allCellValues = parsed.rawRows.flat();
    expect(allCellValues.some((v) => v.includes('chai, samosa'))).toBe(true);
    expect(allCellValues.some((v) => v.includes('Cafe "Blue"'))).toBe(true);
    expect(allCellValues.some((v) => v.includes('line1\nline2'))).toBe(true);
    expect(allCellValues.some((v) => v.includes('₹ चाय'))).toBe(true);
    // Formula prefixes must be neutralized (e.g. prefixed with ' or space) rather than raw =SUM(A1)
    expect(allCellValues).not.toContain('=SUM(A1)');
    expect(allCellValues).not.toContain('@CMD');
  });

  it('T2-F13-02: rejects malformed or non-object JSON backup payloads cleanly', async () => {
    const app = await createTestApp({ storage: 'memory' });
    for (const bad of ['{broken json', '', 'null', '[]']) {
      const val = normalizeBackupValidation(
        await app.controller.portability.validateBackup(bad),
      );
      expect(val.valid).toBe(false);
      await expectRejectsOrFails(() =>
        app.controller.portability.restoreJsonBackup(bad),
      );
    }
  });

  it('T2-F13-03: rejects JSON backup whose payload was tampered without matching checksum', async () => {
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
        amountMinor: 12345,
        description: 'Tamper target',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-18',
      }),
    );

    const backup = normalizeJsonBackupString(
      await app.controller.portability.exportJsonBackup(),
    );
    const tampered = backup.replace('12345', '99999');
    expect(tampered).not.toBe(backup);

    const val = normalizeBackupValidation(
      await app.controller.portability.validateBackup(tampered),
    );
    expect(val.valid).toBe(false);
    await expectRejectsOrFails(() =>
      app.controller.portability.restoreJsonBackup(tampered),
    );
  });

  it('T2-F13-04: rejects JSON backups with unsupported schemaVersion 999, negative amounts, broken foreign keys, or missing checksum', async () => {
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
        amountMinor: 10000,
        description: 'Valid backup seed',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-18',
      }),
    );

    const baseStr = normalizeJsonBackupString(
      await app.controller.portability.exportJsonBackup(),
    );
    const baseObj = JSON.parse(baseStr) as Record<string, unknown>;
    const getData = (obj: Record<string, unknown>) =>
      (obj.data as Record<string, unknown> | undefined) ?? obj;
    const baseTxs = getData(baseObj).transactions as Record<string, unknown>[];
    expect(Array.isArray(baseTxs)).toBe(true);
    expect(baseTxs).toHaveLength(1);

    const templateTx = baseTxs[0];
    const amountKey =
      'amountMinor' in templateTx ? 'amountMinor' : 'amount_minor';
    const baseAmountKey =
      'baseAmountMinor' in templateTx
        ? 'baseAmountMinor'
        : 'base_amount_minor' in templateTx
          ? 'base_amount_minor'
          : null;
    const accountKey =
      'accountId' in templateTx ? 'accountId' : 'account_id';

    const buildMutatedBackup = (
      mutator: (
        root: Record<string, unknown>,
        txs: Record<string, unknown>[],
      ) => void,
    ): string => {
      const cloned = JSON.parse(baseStr) as Record<string, unknown>;
      const txs = getData(cloned).transactions as Record<string, unknown>[];
      mutator(cloned, txs);
      return JSON.stringify(cloned);
    };

    // Case 1: Unsupported future schemaVersion
    const futureVersion = buildMutatedBackup((root) => {
      if ('schemaVersion' in root) root.schemaVersion = 999;
      if ('version' in root) root.version = 999;
      if (!('schemaVersion' in root) && !('version' in root)) {
        root.schemaVersion = 999;
      }
    });

    // Case 2: Negative amount on cloned real row (valid FKs preserved)
    const negativeAmount = buildMutatedBackup((_root, txs) => {
      txs[0][amountKey] = -100;
      if (baseAmountKey) {
        txs[0][baseAmountKey] = -100;
      }
    });

    // Case 3: Broken account foreign key on cloned real row (valid positive amount preserved)
    const brokenFk = buildMutatedBackup((_root, txs) => {
      txs[0][accountKey] = 'non-existent-account-fk';
    });

    // Case 4: Missing checksum envelope field
    const missingChecksum = buildMutatedBackup((root) => {
      delete root.checksum;
      delete root.sha256;
    });

    for (const invalidPayload of [
      futureVersion,
      negativeAmount,
      brokenFk,
      missingChecksum,
    ]) {
      const validation = normalizeBackupValidation(
        await app.controller.portability.validateBackup(invalidPayload),
      );
      expect(validation.valid).toBe(false);
      expect(validation.errors.length).toBeGreaterThanOrEqual(1);
      await expectRejectsOrFails(() =>
        app.controller.portability.restoreJsonBackup(invalidPayload),
      );
    }

    // Seeded transaction must remain intact after all rejected restores
    expect(await app.controller.transactions.list()).toHaveLength(1);
  });

  it('T2-F13-05: handles empty ledger CSV export (header-only) and empty JSON backup round-trip cleanly', async () => {
    const appA = await createTestApp({ storage: 'memory' });
    const csv = normalizeCsvString(await appA.controller.portability.exportCsv());
    const parsed = parseRfc4180Csv(csv);
    expect(parsed.headers.length).toBeGreaterThanOrEqual(4);
    expect(parsed.rows).toHaveLength(0);

    const emptyBackup = normalizeJsonBackupString(
      await appA.controller.portability.exportJsonBackup(),
    );
    const appB = await createTestApp({ storage: 'memory' });
    await appB.controller.portability.restoreJsonBackup(emptyBackup);
    expect(await appB.controller.transactions.list()).toHaveLength(0);
    expect((await appB.controller.accounts.list()).length).toBe(5);
  });

  it('T2-F13-06: failed restore rolls back atomically, preserving all pre-existing transactions and balances', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    for (const minor of [10000, 20000, 30000]) {
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: minor,
          description: `Keep-${minor}`,
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      );
    }
    const netBefore = normalizeNetWorth(await app.controller.accounts.getNetWorth());

    await expectRejectsOrFails(() =>
      app.controller.portability.restoreJsonBackup('{"schemaVersion":999,"bad":true}'),
    );

    const txsAfter = await app.controller.transactions.list();
    expect(txsAfter).toHaveLength(3);
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(
      netBefore,
    );
  });
});
