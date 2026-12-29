import {
  assertAccountingInvariants,
  buildTransactionFilters,
  buildTransactionInput,
  findAccountByName,
  getBalanceForAccount,
  normalizeAccount,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCsvString,
  normalizeFilteredSummary,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeNetWorth,
  normalizeTransaction,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 4 — Scenario S4-07: Credit Card Billing Cycle & Statement Reconciliation', () => {
  it('S4-07: reconciles 30-day card statement with partial refund, filtered CSV statement, and Bank -> Card payoff transfer', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-18T06:00:00.000Z',
    });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const card = findAccountByName(accounts, /credit card/i);
    const upi = findAccountByName(accounts, 'UPI');
    const expCat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 10000000 });
    await app.controller.accounts.update(card.id, { openingBalanceMinor: 0 });
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(
      10000000,
    );

    // 6 Credit Card expenses between 2026-05-16 and 2026-06-15 = 1690000
    const amazon = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 450000,
          description: 'Amazon Electronics',
          merchant: 'Amazon',
          accountId: card.id,
          categoryId: expCat.id,
          occurredDate: '2026-05-18',
        }),
      ),
    );
    const cardItems = [
      { desc: 'Swiggy', minor: 120000, date: '2026-05-22' },
      { desc: 'Cult.fit', minor: 350000, date: '2026-05-28' },
      { desc: 'IndiGo', minor: 620000, date: '2026-06-03' },
      { desc: 'Netflix', minor: 64900, date: '2026-06-08' },
      { desc: 'Zomato', minor: 85100, date: '2026-06-14' },
    ];
    for (const item of cardItems) {
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: item.minor,
          description: item.desc,
          accountId: card.id,
          categoryId: expCat.id,
          occurredDate: item.date,
        }),
      );
    }

    // 2 non-card UPI expenses (100000 total) excluded from card statement
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 60000,
        description: 'UPI Groceries',
        accountId: upi.id,
        categoryId: expCat.id,
        occurredDate: '2026-06-02',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 40000,
        description: 'UPI Pharmacy',
        accountId: upi.id,
        categoryId: expCat.id,
        occurredDate: '2026-06-10',
      }),
    );

    // Merchant partial adjustment on Amazon (450000 -> 300000) => revised card due = 1540000
    await app.controller.transactions.update(amazon.id, { amountMinor: 300000 });

    const statementFilter = buildTransactionFilters({
      accountIds: [card.id],
      dateFrom: '2026-05-16',
      dateTo: '2026-06-15',
    });
    const statementSummary = normalizeFilteredSummary(
      await app.controller.transactions.getFilteredSummary(statementFilter),
    );
    expect(statementSummary.count).toBe(6);
    expect(statementSummary.totalExpenseMinor).toBe(1540000);

    const statementCsv = normalizeCsvString(
      await app.controller.portability.exportCsv(statementFilter),
    );
    expect(parseRfc4180Csv(statementCsv).rows).toHaveLength(6);

    // Pay card bill via NL transfer on 2026-06-18
    const juneExpenseBeforePayoff = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-06'),
    ).expenseMinor;

    const payoffCap = normalizeCaptureResult(
      await app.controller.captureText(
        'Transferred 15400 from bank to credit card',
        '2026-06-18',
      ),
    );
    await app.controller.commitDrafts(payoffCap.rawDrafts);

    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balances, card.id)).toBe(0);
    expect(getBalanceForAccount(balances, bank.id)).toBe(8460000);
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(
      8360000,
    );

    const juneExpenseAfterPayoff = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-06'),
    ).expenseMinor;
    expect(juneExpenseAfterPayoff).toBe(juneExpenseBeforePayoff);

    await assertAccountingInvariants(app.controller, '2026-05');
    await assertAccountingInvariants(app.controller, '2026-06');
  });
});
