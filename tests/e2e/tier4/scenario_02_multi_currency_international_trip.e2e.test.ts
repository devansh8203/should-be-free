import {
  assertAccountingInvariants,
  buildBudgetInput,
  buildTransactionFilters,
  buildTransactionInput,
  findAccountByName,
  normalizeAccount,
  normalizeCategory,
  normalizeCsvString,
  normalizeJsonBackupString,
  normalizeMonthlyAnalytics,
  normalizeTransaction,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 4 — Scenario S4-02: Multi-Currency International Trip (INR, JPY, GBP, USD)', () => {
  it('S4-02: tracks Bengaluru -> Tokyo -> London trip across 4 currencies with zero-decimal JPY, filtered CSV, and lossless JSON restore', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-07-01T06:00:00.000Z',
    });
    const card = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /credit card/i,
    );
    const expenseCats = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const travel =
      expenseCats.find((c) => /travel/i.test(c.name)) ?? expenseCats[0];

    await app.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: travel.id,
        yearMonth: '2026-07',
        limitMinor: 15000000,
      }),
    );

    const tripEntries = [
      {
        desc: 'IndiGo/ANA Flight',
        currency: 'INR',
        amountMinor: 6850000,
        rate: 1.0,
        baseMinor: 6850000,
        date: '2026-07-01',
      },
      {
        desc: 'Ichiran Ramen',
        currency: 'JPY',
        amountMinor: 1480,
        rate: 0.55,
        baseMinor: 81400,
        date: '2026-07-05',
      },
      {
        desc: 'Suica Transit',
        currency: 'JPY',
        amountMinor: 3000,
        rate: 0.55,
        baseMinor: 165000,
        date: '2026-07-06',
      },
      {
        desc: 'Shinkansen Bullet Train',
        currency: 'JPY',
        amountMinor: 14500,
        rate: 0.55,
        baseMinor: 797500,
        date: '2026-07-08',
      },
      {
        desc: 'Heathrow Express',
        currency: 'GBP',
        amountMinor: 2500,
        rate: 107.0,
        baseMinor: 267500,
        date: '2026-07-10',
      },
      {
        desc: 'Pret A Manger',
        currency: 'GBP',
        amountMinor: 1450,
        rate: 107.0,
        baseMinor: 155150,
        date: '2026-07-11',
      },
      {
        desc: 'Airport Lounge Pass',
        currency: 'USD',
        amountMinor: 3500,
        rate: 84.0,
        baseMinor: 294000,
        date: '2026-07-12',
      },
    ];

    for (const item of tripEntries) {
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: item.amountMinor,
          currency: item.currency,
          exchangeRate: item.rate,
          baseAmountMinor: item.baseMinor,
          description: item.desc,
          accountId: card.id,
          categoryId: travel.id,
          occurredDate: item.date,
        }),
      );
    }

    const jpyTxs = (
      await app.controller.transactions.list(
        buildTransactionFilters({ currency: 'JPY' }),
      )
    ).map(normalizeTransaction);
    expect(jpyTxs).toHaveLength(3);
    expect(jpyTxs.map((t) => t.amountMinor).sort((a, b) => a - b)).toEqual([
      1480, 3000, 14500,
    ]);

    const julyAnalytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-07'),
    );
    expect(julyAnalytics.expenseMinor).toBe(8610550);
    await assertAccountingInvariants(app.controller, '2026-07');

    // Filtered foreign-leg reimbursement CSV
    const foreignCsv = normalizeCsvString(
      await app.controller.portability.exportCsv(
        buildTransactionFilters({
          dateFrom: '2026-07-05',
          dateTo: '2026-07-12',
        }),
      ),
    );
    const parsedCsv = parseRfc4180Csv(foreignCsv);
    expect(parsedCsv.rows).toHaveLength(6);
    expect(foreignCsv).toContain('14500');
    expect(foreignCsv).toContain('25.00');
    expect(foreignCsv).toContain('14.50');
    expect(foreignCsv).toContain('35.00');

    // Lossless JSON backup & restore into fresh DB
    const backup = normalizeJsonBackupString(
      await app.controller.portability.exportJsonBackup(),
    );
    const fresh = await createTestApp({ storage: 'memory' });
    await fresh.controller.portability.restoreJsonBackup(backup);

    const restoredAnalytics = normalizeMonthlyAnalytics(
      await fresh.controller.budgets.getMonthlyAnalytics('2026-07'),
    );
    expect(restoredAnalytics.expenseMinor).toBe(8610550);
    const restoredJpy = (
      await fresh.controller.transactions.list(
        buildTransactionFilters({ currency: 'JPY' }),
      )
    ).map(normalizeTransaction);
    expect(restoredJpy.map((t) => t.amountMinor).sort((a, b) => a - b)).toEqual([
      1480, 3000, 14500,
    ]);
    await assertAccountingInvariants(fresh.controller, '2026-07');
  });
});
