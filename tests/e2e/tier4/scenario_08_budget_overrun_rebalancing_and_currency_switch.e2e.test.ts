import {
  assertAccountingInvariants,
  buildBudgetInput,
  buildTransactionFilters,
  buildTransactionInput,
  findAccountByName,
  findCategoryByName,
  normalizeAccount,
  normalizeBudget,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeMonthlyAnalytics,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 4 — Scenario S4-08: Budget Overrun, Rebalancing & INR -> USD Relocation Switch', () => {
  it('S4-08: tracks Jan-Feb INR warning/overrun, switches default to USD in March, preserves INR history, and rolls up mixed USD + INR', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-01-15T06:00:00.000Z',
    });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const card = findAccountByName(accounts, /credit card/i);
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await app.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: food.id,
        yearMonth: 'DEFAULT',
        limitMinor: 500000,
      }),
    );

    // Jan INR: 420000 (84% -> warning)
    const janTx = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 420000,
          currency: 'INR',
          description: 'Jan Dining',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-01-20',
        }),
      ),
    );
    expect(
      (await app.controller.budgets.listForMonth('2026-01'))
        .map(normalizeBudget)
        .find((b) => b.categoryId === food.id)?.status,
    ).toBe('warning');

    // Feb INR: 610000 (122% -> over)
    const febTx = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 610000,
          currency: 'INR',
          description: 'Feb Dining',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-02-18',
        }),
      ),
    );
    expect(
      (await app.controller.budgets.listForMonth('2026-02'))
        .map(normalizeBudget)
        .find((b) => b.categoryId === food.id)?.status,
    ).toBe('over');

    // March 1 relocation: switch default currency to USD + override March Food budget to $400 (40000)
    app.clock.set('2026-03-01T06:00:00.000Z');
    await app.controller.settings.setDefaultCurrency('USD');
    await app.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: food.id,
        yearMonth: '2026-03',
        limitMinor: 40000,
      }),
    );

    // Historical Jan & Feb INR records remain untouched
    expect(
      normalizeTransaction(await app.controller.transactions.getById(janTx.id))
        .currency,
    ).toBe('INR');
    expect(
      normalizeTransaction(await app.controller.transactions.getById(febTx.id))
        .amountMinor,
    ).toBe(610000);

    // Capture USD multi-item groceries & Chipotle
    const usdCap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 18.50 for Trader Joes groceries and 12.75 for Chipotle via Credit Card',
        '2026-03-05',
      ),
    );
    expect(usdCap.drafts).toHaveLength(2);
    expect(usdCap.drafts.every((d) => d.currency === 'USD')).toBe(true);
    expect(usdCap.drafts.map((d) => d.amountMinor)).toEqual([1850, 1275]);
    await app.controller.commitDrafts(
      usdCap.rawDrafts.map((d) => ({ ...d, categoryId: food.id })),
    );

    // Log INR gift remittance rolled up to USD base ($100.00 = 10000 minor)
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 840000,
        currency: 'INR',
        exchangeRate: 0.01190476,
        baseAmountMinor: 10000,
        description: 'Parents gift INR',
        accountId: card.id,
        categoryId: food.id,
        occurredDate: '2026-03-10',
      }),
    );

    const marAnalytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(marAnalytics.expenseMinor).toBe(1850 + 1275 + 10000);

    expect(
      await app.controller.transactions.list(
        buildTransactionFilters({ currency: 'INR' }),
      ),
    ).toHaveLength(3);
    expect(
      await app.controller.transactions.list(
        buildTransactionFilters({ currency: 'USD' }),
      ),
    ).toHaveLength(2);

    await assertAccountingInvariants(app.controller, '2026-03');
  });
});
