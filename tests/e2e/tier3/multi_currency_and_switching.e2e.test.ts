import {
  assertAccountingInvariants,
  buildBudgetInput,
  buildTransactionFilters,
  buildTransactionInput,
  expectRejectsOrFails,
  findAccountByName,
  findCategoryByName,
  normalizeAccount,
  normalizeBudget,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCsvString,
  normalizeJsonBackupString,
  normalizeMonthlyAnalytics,
  normalizeSettings,
  normalizeTransaction,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 3 — Multi-Currency (INR/USD/EUR/JPY) × Switching × Budgets × Export/Backup', () => {
  it('T3-20: rolls up INR, USD, and zero-decimal JPY into Travel budget analytics and formats CSV cleanly', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const card = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /credit card/i,
    );
    const categories = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const travel =
      categories.find((c) => /travel/i.test(c.name)) ?? categories[0];

    await app.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: travel.id,
        yearMonth: '2026-06',
        limitMinor: 500000,
      }),
    );

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 100050,
        currency: 'INR',
        exchangeRate: 1,
        baseAmountMinor: 100050,
        description: 'Airport cab INR',
        accountId: card.id,
        categoryId: travel.id,
        occurredDate: '2026-06-05',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 2500,
        currency: 'USD',
        exchangeRate: 84.0,
        baseAmountMinor: 210000,
        description: 'Lounge USD',
        accountId: card.id,
        categoryId: travel.id,
        occurredDate: '2026-06-06',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 3500,
        currency: 'JPY',
        exchangeRate: 0.56,
        baseAmountMinor: 196000,
        description: 'Shinkansen snack JPY',
        accountId: card.id,
        categoryId: travel.id,
        occurredDate: '2026-06-07',
      }),
    );

    const travelBudget = (await app.controller.budgets.listForMonth('2026-06'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === travel.id);
    expect(travelBudget?.spentMinor).toBe(506050);
    expect(travelBudget?.status).toBe('over');

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-06'),
    );
    expect(analytics.expenseMinor).toBe(506050);

    const csv = normalizeCsvString(await app.controller.portability.exportCsv());
    const parsed = parseRfc4180Csv(csv);
    expect(parsed.rows).toHaveLength(3);
    expect(csv).toContain('JPY');
    expect(csv).toContain('3500');
    expect(csv).toContain('USD');
    expect(csv).toContain('25.00');
    expect(csv).toContain('1000.50');
    await assertAccountingInvariants(app.controller, '2026-06');
  });

  it('T3-21: switching default currency INR -> USD preserves historical INR entries and applies USD to new NL captures', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    const oldTx = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 150000,
          currency: 'INR',
          description: 'June INR dinner',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-06-15',
        }),
      ),
    );

    await app.controller.settings.setDefaultCurrency('USD');
    expect(
      normalizeSettings(await app.controller.settings.getAll()).defaultCurrency,
    ).toBe('USD');

    const cap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 20 for lunch via Credit Card',
        '2026-07-05',
      ),
    );
    expect(cap.drafts[0].currency).toBe('USD');
    expect(cap.drafts[0].amountMinor).toBe(2000);
    await app.controller.commitDrafts(cap.rawDrafts);

    const reloadedOld = normalizeTransaction(
      await app.controller.transactions.getById(oldTx.id),
    );
    expect(reloadedOld.currency).toBe('INR');
    expect(reloadedOld.amountMinor).toBe(150000);

    expect(
      await app.controller.transactions.list(
        buildTransactionFilters({ currency: 'INR' }),
      ),
    ).toHaveLength(1);
    expect(
      await app.controller.transactions.list(
        buildTransactionFilters({ currency: 'USD' }),
      ),
    ).toHaveLength(1);
  });

  it('T3-22: enforces foreign-currency DB constraints and round-trips EUR metadata losslessly across JSON backup/restore', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const card = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /credit card/i,
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 1000,
          currency: 'EUR',
          exchangeRate: 0,
          description: 'Zero rate',
          accountId: card.id,
          categoryId: food.id,
          occurredDate: '2026-06-10',
        }),
      ),
    );
    await expectRejectsOrFails(() =>
      app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 0,
          currency: 'EUR',
          exchangeRate: 91.2,
          description: 'Zero amount',
          accountId: card.id,
          categoryId: food.id,
          occurredDate: '2026-06-10',
        }),
      ),
    );

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 4275,
        currency: 'EUR',
        exchangeRate: 91.2,
        baseAmountMinor: 389880,
        description: 'Berlin Bistro',
        accountId: card.id,
        categoryId: food.id,
        occurredDate: '2026-06-10',
      }),
    );

    const backup = normalizeJsonBackupString(
      await app.controller.portability.exportJsonBackup(),
    );
    const fresh = await createTestApp({ storage: 'memory' });
    await fresh.controller.portability.restoreJsonBackup(backup);

    const restored = (await fresh.controller.transactions.list()).map(
      normalizeTransaction,
    );
    expect(restored).toHaveLength(1);
    expect(restored[0].currency).toBe('EUR');
    expect(restored[0].amountMinor).toBe(4275);
    expect(restored[0].exchangeRate).toBeCloseTo(91.2, 2);
    expect(restored[0].baseAmountMinor).toBe(389880);
  });
});
