import {
  assertAccountingInvariants,
  buildRecurringInput,
  findAccountByName,
  getBalanceForAccount,
  normalizeAccount,
  normalizeCategory,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeRecurringRule,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 4 — Scenario S4-03: Recurring Bills, Month-End Clamping & Q1 Cashflow Quarter', () => {
  it('S4-03: manages Q1 2026 salary, 31st-clamped rent, SIP transfers, weekly groceries, and interactive skip/pause/resume', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-01-01T06:00:00.000Z',
    });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const savings = findAccountByName(accounts, /savings/i);
    const upi = findAccountByName(accounts, 'UPI');
    const card = findAccountByName(accounts, /credit card/i);
    const expCat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];
    const incCat = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    )[0];

    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 20000000 });
    await app.controller.accounts.update(savings.id, { openingBalanceMinor: 10000000 });
    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 2000000 });

    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'income',
        amountMinor: 15000000,
        description: 'Monthly Salary',
        accountId: bank.id,
        categoryId: incCat.id,
        frequency: 'monthly',
        startDate: '2026-01-01',
      }),
    );
    const rentRule = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 3000000,
          description: 'Month-End Rent',
          accountId: bank.id,
          categoryId: expCat.id,
          frequency: 'monthly',
          startDate: '2026-01-31',
        }),
      ),
    );
    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'transfer',
        amountMinor: 2500000,
        description: 'Monthly SIP',
        accountId: bank.id,
        toAccountId: savings.id,
        frequency: 'monthly',
        startDate: '2026-01-05',
      }),
    );
    const weeklyGroceries = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 150000,
          description: 'Weekly Groceries',
          accountId: upi.id,
          categoryId: expCat.id,
          frequency: 'weekly',
          startDate: '2026-01-05',
        }),
      ),
    );
    const gymRule = normalizeRecurringRule(
      await app.controller.recurring.create(
        buildRecurringInput({
          type: 'expense',
          amountMinor: 200000,
          description: 'Gym Membership',
          accountId: card.id,
          categoryId: expCat.id,
          frequency: 'monthly',
          startDate: '2026-01-10',
        }),
      ),
    );

    // January repeated materialization -> zero duplicates
    await app.controller.recurring.materializeDue('2026-01-05');
    await app.controller.recurring.materializeDue('2026-01-15');
    await app.controller.recurring.materializeDue('2026-01-31');
    await app.controller.recurring.materializeDue('2026-01-31');

    // February: skip Feb 10 Gym, pause groceries mid-Feb, materialize Feb 28 clamped rent
    await app.controller.recurring.skipNext(gymRule.id);
    await app.controller.recurring.materializeDue('2026-02-13');
    await app.controller.recurring.pause(weeklyGroceries.id, true);
    await app.controller.recurring.materializeDue('2026-02-28');

    // March: resume groceries, materialize through Mar 31
    await app.controller.recurring.pause(weeklyGroceries.id, false);
    await app.controller.recurring.materializeDue('2026-03-31');

    const allTxs = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );
    const rentDates = allTxs
      .filter((t) => t.recurringRuleId === rentRule.id)
      .map((t) => t.occurredDate)
      .sort();
    expect(rentDates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);

    const gymDates = allTxs
      .filter((t) => t.recurringRuleId === gymRule.id)
      .map((t) => t.occurredDate)
      .sort();
    expect(gymDates).toEqual(['2026-01-10', '2026-03-10']);

    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balances, savings.id)).toBe(17500000);

    for (const ym of ['2026-01', '2026-02', '2026-03']) {
      const m = normalizeMonthlyAnalytics(
        await app.controller.budgets.getMonthlyAnalytics(ym),
      );
      expect(m.incomeMinor).toBe(15000000);
      await assertAccountingInvariants(app.controller, ym);
    }
  });
});
