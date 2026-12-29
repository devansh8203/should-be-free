import {
  buildBudgetInput,
  buildCategoryInput,
  buildRecurringInput,
  buildTransactionFilters,
  buildTransactionInput,
  expectRejectsOrFails,
  findAccountByName,
  findCategoryByName,
  normalizeAccount,
  normalizeBackupValidation,
  normalizeCategory,
  normalizeCsvString,
  normalizeFilteredSummary,
  normalizeJsonBackupString,
  normalizeLiveBalances,
  normalizeNetWorth,
  normalizeTransaction,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 3 — Portability, Filtered CSV & Atomic Backup/Restore Parity', () => {
  it('T3-25: rejects 4 classes of corrupt/tampered/schema-invalid backups while preserving 100% of existing state', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const bank = findAccountByName(accounts, /bank/i);
    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 5000000 });

    const cat1 = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({ name: 'Books', keywords: ['kindle'] }),
      ),
    );
    const cat2 = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({ name: 'Coffee Beans', keywords: ['espresso'] }),
      ),
    );
    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'expense',
        amountMinor: 50000,
        description: 'Monthly Book Club',
        accountId: bank.id,
        categoryId: cat1.id,
        frequency: 'monthly',
        startDate: '2026-06-01',
      }),
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: cat1.id, yearMonth: '2026-06', limitMinor: 200000 }),
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: cat2.id, yearMonth: '2026-06', limitMinor: 150000 }),
    );

    for (const [desc, minor] of [
      ['Book 1', 45000],
      ['Beans 1', 65000],
      ['Book 2', 30000],
    ] as const) {
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: minor,
          description: desc,
          accountId: upi.id,
          categoryId: cat1.id,
          occurredDate: '2026-06-10',
        }),
      );
    }

    const validBackup = normalizeJsonBackupString(
      await app.controller.portability.exportJsonBackup(),
    );
    const preNetWorth = normalizeNetWorth(await app.controller.accounts.getNetWorth());
    const preBalances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    const preTxCount = (await app.controller.transactions.list()).length;
    const preBudgetCount = (await app.controller.budgets.listForMonth('2026-06')).length;
    const preRecCount = (await app.controller.recurring.list()).length;

    const parsedValid = JSON.parse(validBackup) as Record<string, unknown>;
    const hasDataWrapper =
      parsedValid.data !== null &&
      typeof parsedValid.data === 'object' &&
      !Array.isArray(parsedValid.data);
    const dataContainer = (
      hasDataWrapper ? parsedValid.data : parsedValid
    ) as Record<string, unknown>;
    const exportedTxs = dataContainer.transactions as Array<
      Record<string, unknown>
    >;
    expect(Array.isArray(exportedTxs)).toBe(true);
    expect(exportedTxs.length).toBeGreaterThanOrEqual(1);

    const tamperedBackup = validBackup.replace('45000', '45001');
    expect(tamperedBackup).not.toBe(validBackup);

    const futureVersionObj: Record<string, unknown> = { ...parsedValid };
    if ('schemaVersion' in futureVersionObj) {
      futureVersionObj.schemaVersion = 999;
    }
    if ('version' in futureVersionObj) {
      futureVersionObj.version = 999;
    }
    if (
      !('schemaVersion' in futureVersionObj) &&
      !('version' in futureVersionObj)
    ) {
      futureVersionObj.schemaVersion = 999;
    }

    // Clone an exported transaction preserving the implementation's actual key casing
    const clonedNegTx: Record<string, unknown> = { ...exportedTxs[0] };
    let mutatedAmountKey = false;
    for (const key of [
      'amountMinor',
      'amount_minor',
      'baseAmountMinor',
      'base_amount_minor',
    ]) {
      if (key in clonedNegTx) {
        clonedNegTx[key] = -100;
        mutatedAmountKey = true;
      }
    }
    expect(mutatedAmountKey).toBe(true);

    const negAmountObj: Record<string, unknown> = hasDataWrapper
      ? {
          ...parsedValid,
          data: { ...dataContainer, transactions: [clonedNegTx] },
        }
      : {
          ...parsedValid,
          transactions: [clonedNegTx],
        };

    const badPayloads = [
      // (a) Truncated syntax
      '{ broken',
      // (b) Checksum tampered
      tamperedBackup,
      // (c) Future version
      JSON.stringify(futureVersionObj),
      // (d) Schema-invalid negative amount (preserving actual exported keys)
      JSON.stringify(negAmountObj),
    ];

    for (const bad of badPayloads) {
      expect(
        normalizeBackupValidation(
          await app.controller.portability.validateBackup(bad),
        ).valid,
      ).toBe(false);
      await expectRejectsOrFails(() =>
        app.controller.portability.restoreJsonBackup(bad),
      );
    }

    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(
      preNetWorth,
    );
    expect(
      normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
    ).toEqual(preBalances);
    expect((await app.controller.transactions.list()).length).toBe(preTxCount);
    expect((await app.controller.budgets.listForMonth('2026-06')).length).toBe(
      preBudgetCount,
    );
    expect((await app.controller.recurring.list()).length).toBe(preRecCount);
  });

  it('T3-26: filtered CSV export achieves exact parity with getFilteredSummary and preserves RFC-4180 special chars', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const cash = findAccountByName(accounts, 'Cash');
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    const incCat = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    )[0];

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 25000,
        description: 'Special chai',
        merchant: 'Joe\'s "Best" Chai, Cafe',
        note: 'Line 1\nLine 2, "quoted"',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-06-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 50000,
        description: '₹500 — चाय',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-06-15',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 5000,
        description: 'Below min filter',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-06-12',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 30000,
        description: 'Wrong account cash',
        accountId: cash.id,
        categoryId: food.id,
        occurredDate: '2026-06-12',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 40000,
        description: 'Out of date range',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-06-25',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'income',
        amountMinor: 90000,
        description: 'Cashback income',
        accountId: upi.id,
        categoryId: incCat.id,
        occurredDate: '2026-06-12',
      }),
    );

    const filter = buildTransactionFilters({
      dateFrom: '2026-06-05',
      dateTo: '2026-06-20',
      type: 'expense',
      types: ['expense'],
      accountIds: [upi.id],
      minAmountMinor: 10000,
    });

    const list = (await app.controller.transactions.list(filter)).map(
      normalizeTransaction,
    );
    const summary = normalizeFilteredSummary(
      await app.controller.transactions.getFilteredSummary(filter),
    );
    const csv = normalizeCsvString(
      await app.controller.portability.exportCsv(filter),
    );
    const parsed = parseRfc4180Csv(csv);

    expect(list).toHaveLength(2);
    expect(parsed.rows).toHaveLength(2);
    expect(summary.totalExpenseMinor).toBe(75000);

    const allCells = parsed.rawRows.flat();
    expect(allCells.some((c) => c.includes('Joe\'s "Best" Chai, Cafe'))).toBe(true);
    expect(allCells.some((c) => c.includes('Line 1\nLine 2, "quoted"'))).toBe(true);
    expect(allCells.some((c) => c.includes('₹500 — चाय'))).toBe(true);
  });

  it('T3-27: cross-database file-backed JSON restore achieves 100% parity and preserves post-restore recurring idempotency', async () => {
    const db1 = await createTestApp({ storage: 'temp-file' });
    const bank = findAccountByName(
      (await db1.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const food = findCategoryByName(
      (await db1.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await db1.controller.recurring.create(
      buildRecurringInput({
        type: 'expense',
        amountMinor: 2000000,
        description: 'Apartment Rent',
        accountId: bank.id,
        categoryId: food.id,
        frequency: 'monthly',
        startDate: '2026-06-01',
      }),
    );
    await db1.controller.recurring.materializeDue('2026-06-05');
    await db1.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 35000,
        description: 'Manual dinner',
        accountId: bank.id,
        categoryId: food.id,
        occurredDate: '2026-06-03',
      }),
    );

    const backup = normalizeJsonBackupString(
      await db1.controller.portability.exportJsonBackup(),
    );
    const db1NetWorth = normalizeNetWorth(await db1.controller.accounts.getNetWorth());
    const db1TxCount = (await db1.controller.transactions.list()).length;

    const db2 = await createTestApp({ storage: 'temp-file' });
    await db2.controller.portability.restoreJsonBackup(backup);

    // Post-restore recurring materialization MUST NOT duplicate 2026-06-01 rent
    await db2.controller.recurring.materializeDue('2026-06-05');
    expect((await db2.controller.transactions.list()).length).toBe(db1TxCount);
    expect(normalizeNetWorth(await db2.controller.accounts.getNetWorth())).toBe(
      db1NetWorth,
    );
  });
});
