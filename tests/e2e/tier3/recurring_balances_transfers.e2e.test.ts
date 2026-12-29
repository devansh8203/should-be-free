import {
  assertAccountingInvariants,
  buildBudgetInput,
  buildRecurringInput,
  findAccountByName,
  findCategoryByName,
  getBalanceForAccount,
  normalizeAccount,
  normalizeBudget,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeNetWorth,
  normalizeRecurringRule,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 3 — Recurring Engine × Live Balances × Transfers × Cashflow', () => {
  it('T3-04: recurring expense, income, and SIP transfer update balances, Net Worth, and cashflow accurately', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const savings = findAccountByName(accounts, /savings/i);
    const upi = findAccountByName(accounts, 'UPI');
    const expCat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];
    const incCat = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    )[0];

    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 10000000 });
    await app.controller.accounts.update(savings.id, { openingBalanceMinor: 5000000 });
    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 500000 });
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(
      15500000,
    );

    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'income',
        amountMinor: 8000000,
        description: 'Monthly Salary',
        accountId: bank.id,
        categoryId: incCat.id,
        frequency: 'monthly',
        startDate: '2026-06-01',
      }),
    );
    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'expense',
        amountMinor: 2500000,
        description: 'Monthly Rent',
        accountId: bank.id,
        categoryId: expCat.id,
        frequency: 'monthly',
        startDate: '2026-06-01',
      }),
    );
    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'transfer',
        amountMinor: 2000000,
        description: 'Monthly SIP',
        accountId: bank.id,
        toAccountId: savings.id,
        frequency: 'monthly',
        startDate: '2026-06-01',
      }),
    );

    await app.controller.recurring.materializeDue('2026-06-05');

    const txs = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );
    expect(txs).toHaveLength(3);
    for (const tx of txs) {
      expect(tx.recurringRuleId).not.toBeNull();
      expect(tx.occurredDate).toBe('2026-06-01');
    }

    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balances, bank.id)).toBe(13500000);
    expect(getBalanceForAccount(balances, savings.id)).toBe(7000000);
    expect(getBalanceForAccount(balances, upi.id)).toBe(500000);
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(
      21000000,
    );

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-06'),
    );
    expect(analytics.incomeMinor).toBe(8000000);
    expect(analytics.expenseMinor).toBe(2500000);
    expect(analytics.netMinor).toBe(5500000);
    await assertAccountingInvariants(app.controller, '2026-06');
  });

  it('T3-05: month-end clamping (Jan 31 -> Feb 28 -> Mar 31) with idempotency aligns with DEFAULT carry-forward budget', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const bank = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const categories = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const bills =
      categories.find((c) => /bill|utilit/i.test(c.name)) ?? categories[0];

    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'expense',
        amountMinor: 150000,
        description: 'Month-end Utility',
        accountId: bank.id,
        categoryId: bills.id,
        frequency: 'monthly',
        startDate: '2026-01-31',
      }),
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: bills.id,
        yearMonth: 'DEFAULT',
        limitMinor: 200000,
      }),
    );

    await app.controller.recurring.materializeDue('2026-01-31');
    await app.controller.recurring.materializeDue('2026-01-31');
    await app.controller.recurring.materializeDue('2026-02-28');
    await app.controller.recurring.materializeDue('2026-02-28');
    await app.controller.recurring.materializeDue('2026-03-31');
    await app.controller.recurring.materializeDue('2026-03-31');

    const dates = (await app.controller.transactions.list())
      .map(normalizeTransaction)
      .map((t) => t.occurredDate)
      .sort();
    expect(dates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);

    for (const ym of ['2026-01', '2026-02', '2026-03']) {
      const b = (await app.controller.budgets.listForMonth(ym))
        .map(normalizeBudget)
        .find((entry) => entry.categoryId === bills.id);
      expect(b?.spentMinor).toBe(150000);
      expect(b?.status).toBe('safe');
    }
  });

  it('T3-06: interactive skipNext, postNow, pause, and resume coordinate cleanly with materializeDue and balances', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const cat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];
    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 500000 });

    const rule = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 50000,
          description: 'Weekly box',
          accountId: upi.id,
          categoryId: cat.id,
          frequency: 'weekly',
          intervalCount: 1,
          startDate: '2026-06-01',
        }),
      ),
    );

    await app.controller.recurring.materializeDue('2026-06-01');
    await app.controller.recurring.skipNext(rule.id);
    await app.controller.recurring.materializeDue('2026-06-10');
    expect(await app.controller.transactions.list()).toHaveLength(1);

    await app.controller.recurring.postNow(rule.id, '2026-06-12');
    expect(await app.controller.transactions.list()).toHaveLength(2);

    await app.controller.recurring.pause(rule.id, true);
    await app.controller.recurring.materializeDue('2026-07-01');
    expect(await app.controller.transactions.list()).toHaveLength(2);

    const balBeforeResume = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balBeforeResume, upi.id)).toBe(400000);

    await app.controller.recurring.pause(rule.id, false);
    await app.controller.recurring.materializeDue('2026-07-05');
    expect((await app.controller.transactions.list()).length).toBeGreaterThan(2);
  });

  it('T3-07: NL credit card purchase, ATM withdrawal, and card bill payoff keep Net Worth & expense budgets isolated', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-15T06:00:00.000Z',
    });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const cash = findAccountByName(accounts, 'Cash');
    const card = findAccountByName(accounts, /credit card/i);
    const upi = findAccountByName(accounts, 'UPI');

    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 5000000 });
    await app.controller.accounts.update(cash.id, { openingBalanceMinor: 200000 });
    await app.controller.accounts.update(card.id, { openingBalanceMinor: 0 });
    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 1000000 });

    const cap1 = normalizeCaptureResult(
      await app.controller.captureText(
        'Spent 4000 on sneakers via credit card',
        '2026-06-10',
      ),
    );
    await app.controller.commitDrafts(cap1.rawDrafts);

    const cap2 = normalizeCaptureResult(
      await app.controller.captureText(
        'Withdrew 3000 cash from bank',
        '2026-06-12',
      ),
    );
    await app.controller.commitDrafts(cap2.rawDrafts);

    const cap3 = normalizeCaptureResult(
      await app.controller.captureText(
        'Transferred 4000 from bank to credit card',
        '2026-06-15',
      ),
    );
    await app.controller.commitDrafts(cap3.rawDrafts);

    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balances, bank.id)).toBe(4300000);
    expect(getBalanceForAccount(balances, cash.id)).toBe(500000);
    expect(getBalanceForAccount(balances, card.id)).toBe(0);
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(
      5800000,
    );

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-06'),
    );
    expect(analytics.expenseMinor).toBe(400000);
    await assertAccountingInvariants(app.controller, '2026-06');
  });
});
