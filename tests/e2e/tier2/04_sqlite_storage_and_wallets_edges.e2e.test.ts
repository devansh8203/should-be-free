import {
  buildAccountInput,
  buildBudgetInput,
  buildCategoryInput,
  buildTransactionInput,
  expectRejectsOrFails,
  findAccountByName,
  findCategoryByName,
  getBalanceForAccount,
  normalizeAccount,
  normalizeBudget,
  normalizeCategory,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeNetWorth,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 2 — F7: Local SQLite Storage & Constraints Edge Cases', () => {
  it('T2-F07-01: rejects amount_minor <= 0 at both AppController and SQLite CHECK layers', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 0,
          description: 'Zero',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: -500,
          description: 'Negative',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );

    const seed = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 10000,
          description: 'Valid seed for amount CHECK',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    await expect(
      app.driver.runAsync(
        'UPDATE transactions SET amount_minor = 0 WHERE id = ?',
        [seed.id],
      ),
    ).rejects.toThrow(/CHECK/i);
    await expect(
      app.driver.runAsync(
        'UPDATE transactions SET amount_minor = -100 WHERE id = ?',
        [seed.id],
      ),
    ).rejects.toThrow(/CHECK/i);
    expect(
      normalizeTransaction(await app.controller.transactions.getById(seed.id))
        .amountMinor,
    ).toBe(10000);
  });

  it('T2-F07-02: rejects transfer with same account or NULL destination at controller and SQLite CHECK layers', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const bank = findAccountByName(accounts, /bank/i);

    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'transfer',
          amountMinor: 10000,
          description: 'Self transfer',
          accountId: upi.id,
          toAccountId: upi.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'transfer',
          amountMinor: 10000,
          description: 'Missing dest',
          accountId: upi.id,
          toAccountId: null,
          occurredDate: '2026-03-18',
        }),
      ),
    );

    const seedTransfer = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'transfer',
          amountMinor: 10000,
          description: 'Valid transfer for CHECK',
          accountId: bank.id,
          toAccountId: upi.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    await expect(
      app.driver.runAsync(
        'UPDATE transactions SET to_account_id = account_id WHERE id = ?',
        [seedTransfer.id],
      ),
    ).rejects.toThrow(/CHECK/i);
    await expect(
      app.driver.runAsync(
        'UPDATE transactions SET to_account_id = NULL WHERE id = ?',
        [seedTransfer.id],
      ),
    ).rejects.toThrow(/CHECK/i);
  });

  it('T2-F07-03: rejects expense with non-null to_account_id or NULL category_id', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const cash = findAccountByName(accounts, 'Cash');
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 10000,
          description: 'Expense with dest',
          accountId: upi.id,
          toAccountId: cash.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );

    const seedExp = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 10000,
          description: 'Valid expense for CHECK',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    await expect(
      app.driver.runAsync(
        'UPDATE transactions SET category_id = NULL WHERE id = ?',
        [seedExp.id],
      ),
    ).rejects.toThrow(/CHECK/i);
    await expect(
      app.driver.runAsync(
        'UPDATE transactions SET to_account_id = ? WHERE id = ?',
        [cash.id, seedExp.id],
      ),
    ).rejects.toThrow(/CHECK/i);
  });

  it('T2-F07-04: rejects transaction referencing non-existent account_id or category_id via foreign keys', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 10000,
          description: 'Ghost account',
          accountId: 'non-existent-account-id',
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 10000,
          description: 'Ghost category',
          accountId: upi.id,
          categoryId: 'non-existent-category-id',
          occurredDate: '2026-03-18',
        }),
      ),
    );
  });

  it('T2-F07-05: rejects budget limit_minor <= 0, exchange_rate <= 0, and base_amount_minor <= 0', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await expectRejectsOrFails(() =>
      app.controller.budgets.setBudget(
        buildBudgetInput({ categoryId: food.id, yearMonth: '2026-03', limitMinor: 0 }),
      ),
    );
    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 1000,
          currency: 'USD',
          exchangeRate: 0,
          description: 'Zero rate',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    const seedUsd = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 1000,
          currency: 'USD',
          exchangeRate: 84.0,
          baseAmountMinor: 84000,
          description: 'Valid USD for CHECK',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    await expect(
      app.driver.runAsync(
        'UPDATE transactions SET base_amount_minor = 0 WHERE id = ?',
        [seedUsd.id],
      ),
    ).rejects.toThrow(/CHECK/i);
    await expect(
      app.driver.runAsync(
        'UPDATE transactions SET exchange_rate = 0 WHERE id = ?',
        [seedUsd.id],
      ),
    ).rejects.toThrow(/CHECK/i);

    await app.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: food.id,
        yearMonth: '2026-03',
        limitMinor: 50000,
      }),
    );
    const seedBudget = (await app.controller.budgets.listForMonth('2026-03'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    expect(seedBudget?.id).toBeTruthy();
    await expect(
      app.driver.runAsync(
        'UPDATE budgets SET limit_minor = 0 WHERE id = ?',
        [seedBudget!.id],
      ),
    ).rejects.toThrow(/CHECK/i);
  });

  it('T2-F07-06: withTransactionAsync rolls back row 1 atomically when a subsequent statement fails a CHECK constraint', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    // Seed and snapshot a controller-created row so we reuse the table's exact columns/defaults
    // without hardcoding uncontracted column names or risking nested BEGIN in withTransactionAsync
    const template = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 5000,
          description: 'Row 1 atomic rollback test',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    const rawTemplate = await app.driver.getFirstAsync<Record<string, unknown>>(
      'SELECT * FROM transactions WHERE id = ?',
      [template.id],
    );
    expect(rawTemplate).not.toBeNull();
    const clonedRow: Record<string, unknown> = { ...rawTemplate! };
    await app.controller.transactions.delete(template.id);
    expect(await app.controller.transactions.list()).toHaveLength(0);

    const cols = Object.keys(clonedRow);
    const placeholders = cols.map(() => '?').join(', ');
    const values = cols.map((col) => clonedRow[col]);

    let countAfterRow1 = 0;
    await expect(
      app.driver.withTransactionAsync(async () => {
        await app.driver.runAsync(
          `INSERT INTO transactions (${cols.join(', ')}) VALUES (${placeholders})`,
          values,
        );
        const midCount = await app.driver.getFirstAsync<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM transactions',
        );
        countAfterRow1 = Number(midCount?.cnt ?? 0);

        // Violates CHECK(amount_minor > 0) after Row 1 is confirmed present
        await app.driver.runAsync(
          'UPDATE transactions SET amount_minor = -100 WHERE id = ?',
          [clonedRow.id],
        );
      }),
    ).rejects.toThrow(/CHECK/i);

    expect(countAfterRow1).toBe(1);
    expect(await app.controller.transactions.list()).toHaveLength(0);
  });
});

describe('Tier 2 — F9: Categories & Multi-Account Wallets Edge & Negative Cases', () => {
  it('T2-F09-01: archiving account and category hides them from active lists while preserving historical ledger records', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const customAcc = normalizeAccount(
      await app.controller.accounts.create(
        buildAccountInput({ name: 'Old Wallet', type: 'wallet' }),
      ),
    );
    const customCat = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({ name: 'Old Hobby', type: 'expense' }),
      ),
    );
    const tx = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 45000,
          description: 'Vintage item',
          accountId: customAcc.id,
          categoryId: customCat.id,
          occurredDate: '2026-03-15',
        }),
      ),
    );

    await app.controller.accounts.archive(customAcc.id);
    await app.controller.categories.archive(customCat.id);

    expect(
      (await app.controller.accounts.list(false))
        .map(normalizeAccount)
        .some((a) => a.id === customAcc.id),
    ).toBe(false);
    expect(
      (await app.controller.accounts.list(true))
        .map(normalizeAccount)
        .some((a) => a.id === customAcc.id && a.isArchived),
    ).toBe(true);

    expect(
      (await app.controller.categories.list('expense', false))
        .map(normalizeCategory)
        .some((c) => c.id === customCat.id),
    ).toBe(false);
    expect(
      (await app.controller.categories.list('expense', true))
        .map(normalizeCategory)
        .some((c) => c.id === customCat.id && c.isArchived),
    ).toBe(true);

    const fetched = normalizeTransaction(
      await app.controller.transactions.getById(tx.id),
    );
    expect(fetched.accountId).toBe(customAcc.id);
    expect(fetched.categoryId).toBe(customCat.id);
  });

  it('T2-F09-02: rejects empty or whitespace-only category and account names', async () => {
    const app = await createTestApp({ storage: 'memory' });
    await expectRejectsOrFails(() =>
      app.controller.categories.create(buildCategoryInput({ name: '   ' })),
    );
    await expectRejectsOrFails(() =>
      app.controller.accounts.create(buildAccountInput({ name: '' })),
    );
  });

  it('T2-F09-03: archiving default account promotes another active default and protects the last active account', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const defaultAcc = accounts.find((a) => a.isDefault) ?? accounts[0];

    await app.controller.accounts.archive(defaultAcc.id);
    const activeAfter = (await app.controller.accounts.list(false)).map(
      normalizeAccount,
    );
    expect(activeAfter).toHaveLength(accounts.length - 1);
    expect(activeAfter.some((a) => a.isDefault)).toBe(true);

    // Archive down to a single remaining active account
    for (const acc of activeAfter.slice(1)) {
      await app.controller.accounts.archive(acc.id);
    }
    const lastActiveList = (await app.controller.accounts.list(false)).map(
      normalizeAccount,
    );
    expect(lastActiveList).toHaveLength(1);
    const lastActive = lastActiveList[0];

    // Archiving the final active account must be rejected
    await expectRejectsOrFails(() =>
      app.controller.accounts.archive(lastActive.id),
    );
    const finalActive = (await app.controller.accounts.list(false)).map(
      normalizeAccount,
    );
    expect(finalActive).toHaveLength(1);
    expect(finalActive[0].id).toBe(lastActive.id);
  });

  it('T2-F09-04: categories.reorder() handles partial or unknown IDs safely without corrupting categories', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const before = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const subsetWithUnknown = [before[2].id, 'unknown-cat-id-999', before[0].id];

    await app.controller.categories.reorder(subsetWithUnknown);
    const after = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    expect(after).toHaveLength(before.length);
  });

  it('T2-F09-05: Credit Card negative balance and Bank payoff transfer maintain Net Worth invariance', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const card = findAccountByName(accounts, /credit card/i);
    const shopping = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 1000000 });
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 500000,
        description: 'Laptop bag',
        accountId: card.id,
        categoryId: shopping.id,
        occurredDate: '2026-03-10',
      }),
    );

    const bal1 = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(bal1, card.id)).toBe(-500000);
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(500000);

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'transfer',
        amountMinor: 500000,
        description: 'Credit card bill payoff',
        accountId: bank.id,
        toAccountId: card.id,
        occurredDate: '2026-03-15',
      }),
    );

    const bal2 = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(bal2, card.id)).toBe(0);
    expect(getBalanceForAccount(bal2, bank.id)).toBe(500000);
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(500000);
  });
});

describe('Tier 2 — F10: Currency & Multi-Currency Edge & Negative Cases', () => {
  it('T2-F10-01: rejects invalid ISO currency codes in settings and transaction creation', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    for (const badCode of ['INVALID', '', '123']) {
      await expectRejectsOrFails(() =>
        app.controller.settings.setDefaultCurrency(badCode),
      );
      await expectRejectsOrFails(() =>
        app.controller.transactions.create(
          buildTransactionInput({
            type: 'expense',
            amountMinor: 1000,
            currency: badCode,
            description: 'Bad currency',
            accountId: upi.id,
            categoryId: food.id,
            occurredDate: '2026-03-18',
          }),
        ),
      );
    }
  });

  it('T2-F10-02: rejects 0, negative, NaN, and Infinity exchange rates', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    for (const rate of [0, -83.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expectRejectsOrFails(() =>
        app.controller.transactions.create(
          buildTransactionInput({
            type: 'expense',
            amountMinor: 1000,
            currency: 'USD',
            exchangeRate: rate,
            description: 'Bad rate',
            accountId: upi.id,
            categoryId: food.id,
            occurredDate: '2026-03-18',
          }),
        ),
      );
    }
  });

  it('T2-F10-03: handles foreign transaction without explicit exchangeRate safely with zero NaN in analytics or Net Worth', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    // Seed a non-zero INR baseline so analytics and Net Worth cannot vacuously pass on 0
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 10000,
        currency: 'INR',
        description: 'Baseline INR meal',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-17',
      }),
    );

    let createdForeign: ReturnType<typeof normalizeTransaction> | null = null;
    let domainErr: unknown = null;
    try {
      createdForeign = normalizeTransaction(
        await app.controller.transactions.create(
          buildTransactionInput({
            type: 'expense',
            amountMinor: 1500,
            currency: 'USD',
            description: 'No explicit rate',
            accountId: upi.id,
            categoryId: food.id,
            occurredDate: '2026-03-18',
          }),
        ),
      );
    } catch (err) {
      domainErr = err;
    }

    if (domainErr !== null) {
      expect(domainErr).toBeInstanceOf(Error);
      expect(domainErr).not.toBeInstanceOf(TypeError);
      expect(domainErr).not.toBeInstanceOf(ReferenceError);
      expect(String(domainErr)).not.toMatch(
        /SQLITE_ERROR|syntax error|is not a function|cannot read properties/i,
      );
      expect(String(domainErr)).toMatch(/exchange|rate|currency|base/i);
      expect(await app.controller.transactions.list()).toHaveLength(1);
    } else {
      expect(createdForeign).not.toBeNull();
      expect(createdForeign!.currency).toBe('USD');
      expect(createdForeign!.amountMinor).toBe(1500);
      expect(Number.isInteger(createdForeign!.baseAmountMinor)).toBe(true);
      expect(createdForeign!.baseAmountMinor).toBeGreaterThan(0);
      expect(Number.isFinite(createdForeign!.exchangeRate)).toBe(true);
      expect(createdForeign!.exchangeRate).toBeGreaterThan(0);
      expect(await app.controller.transactions.list()).toHaveLength(2);
    }

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    const netWorth = normalizeNetWorth(await app.controller.accounts.getNetWorth());
    expect(Number.isFinite(analytics.expenseMinor)).toBe(true);
    expect(Number.isInteger(analytics.expenseMinor)).toBe(true);
    expect(analytics.expenseMinor).toBeGreaterThanOrEqual(10000);
    expect(Number.isFinite(netWorth)).toBe(true);
    expect(Number.isInteger(netWorth)).toBe(true);
    expect(netWorth).toBeLessThanOrEqual(-10000);
  });

  it('T2-F10-04: rounds fractional exchange-rate conversion to exact integer baseAmountMinor', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const card = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /credit card/i,
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    const tx = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 133,
          currency: 'USD',
          exchangeRate: 83.3333,
          description: 'Fractional rate test',
          accountId: card.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );
    expect(Number.isInteger(tx.baseAmountMinor)).toBe(true);
    expect(tx.baseAmountMinor).toBe(Math.round(133 * 83.3333));
  });

  it('T2-F10-05: switching default currency preserves historical INR transactions unmodified', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    const first = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 50000,
          currency: 'INR',
          description: 'Historical INR meal',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-01',
        }),
      ),
    );

    await app.controller.settings.setDefaultCurrency('USD');
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 1000,
        currency: 'USD',
        description: 'New USD meal',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-02',
      }),
    );

    const reloaded = normalizeTransaction(
      await app.controller.transactions.getById(first.id),
    );
    expect(reloaded.currency).toBe('INR');
    expect(reloaded.amountMinor).toBe(50000);
  });
});
