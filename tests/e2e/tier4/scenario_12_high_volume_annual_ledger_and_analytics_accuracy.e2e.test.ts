import {
  assertAccountingInvariants,
  buildRecurringInput,
  buildTransactionFilters,
  buildTransactionInput,
  findAccountByName,
  normalizeAccount,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCsvString,
  normalizeFilteredSummary,
  normalizeJsonBackupString,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeNetWorth,
  normalizeTransaction,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 4 — Scenario S4-12: High-Volume Annual Ledger (~480 Tx), Analytics Precision & Tier 2 Latency', () => {
  it('S4-12: maintains exact integer minor-unit accuracy, <10ms median Tier 2 latency, and lossless annual export/restore across 12 months', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-12-31T06:00:00.000Z',
    });
    await app.controller.settings.setAiProfile('tier2_only');

    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const upi = findAccountByName(accounts, 'UPI');
    const card = findAccountByName(accounts, /credit card/i);
    const savings = findAccountByName(accounts, /savings/i);
    const expCats = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const incCats = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    );

    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 50000000 });
    await app.controller.accounts.update(savings.id, { openingBalanceMinor: 25000000 });

    // 3 annual recurring rules -> 36 materialized transactions
    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'income',
        amountMinor: 12000000,
        description: 'Annual Salary',
        accountId: bank.id,
        categoryId: incCats[0].id,
        frequency: 'monthly',
        startDate: '2026-01-01',
      }),
    );
    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'expense',
        amountMinor: 2500000,
        description: 'Annual Rent',
        accountId: bank.id,
        categoryId: expCats[0].id,
        frequency: 'monthly',
        startDate: '2026-01-05',
      }),
    );
    await app.controller.recurring.create(
      buildRecurringInput({
        type: 'transfer',
        amountMinor: 1500000,
        description: 'Annual SIP',
        accountId: bank.id,
        toAccountId: savings.id,
        frequency: 'monthly',
        startDate: '2026-01-10',
      }),
    );
    await app.controller.recurring.materializeDue('2026-12-31');

    // Generate 37 varied transactions per month across 12 months (444 + 36 = 480 total)
    const mutableIds: string[] = [];
    for (let month = 1; month <= 12; month += 1) {
      const mm = String(month).padStart(2, '0');
      for (let i = 0; i < 37; i += 1) {
        const dd = String((i % 28) + 1).padStart(2, '0');
        const date = `2026-${mm}-${dd}`;
        const cat = expCats[(month + i) % expCats.length];

        if (i === 0) {
          // Multi-currency USD entry
          const tx = normalizeTransaction(
            await app.controller.transactions.create(
              buildTransactionInput({
                type: 'expense',
                amountMinor: 1299,
                currency: 'USD',
                exchangeRate: 84.0,
                baseAmountMinor: Math.round(1299 * 84.0),
                description: `SaaS sub ${mm}`,
                accountId: card.id,
                categoryId: cat.id,
                occurredDate: date,
              }),
            ),
          );
          mutableIds.push(tx.id);
        } else if (i === 1) {
          // Credit card settlement transfer
          await app.controller.transactions.create(
            buildTransactionInput({
              type: 'transfer',
              amountMinor: 100000,
              description: `Card settle ${mm}`,
              accountId: bank.id,
              toAccountId: card.id,
              occurredDate: date,
            }),
          );
        } else {
          const amountMinor = 10000 + ((month * 13 + i * 37) % 900) * 50;
          const tx = normalizeTransaction(
            await app.controller.transactions.create(
              buildTransactionInput({
                type: 'expense',
                amountMinor,
                description: `Spend m${mm}-i${i}`,
                accountId: i % 2 === 0 ? upi.id : card.id,
                categoryId: cat.id,
                occurredDate: date,
              }),
            ),
          );
          if (i === 2 || i === 3) {
            mutableIds.push(tx.id);
          }
        }
      }
    }

    // 15 mid-year edits and 10 deletes
    for (let e = 0; e < 15; e += 1) {
      await app.controller.transactions.update(mutableIds[e], {
        amountMinor: 42000 + e * 100,
      });
    }
    for (let d = 15; d < 25; d += 1) {
      await app.controller.transactions.delete(mutableIds[d]);
    }

    // Verify invariants and sum parity across all 12 months
    let sumMonthlyExpense = 0;
    let sumMonthlyIncome = 0;
    for (let month = 1; month <= 12; month += 1) {
      const ym = `2026-${String(month).padStart(2, '0')}`;
      await assertAccountingInvariants(app.controller, ym);
      const m = normalizeMonthlyAnalytics(
        await app.controller.budgets.getMonthlyAnalytics(ym),
      );
      expect(Number.isInteger(m.expenseMinor)).toBe(true);
      expect(Number.isInteger(m.incomeMinor)).toBe(true);
      sumMonthlyExpense += m.expenseMinor;
      sumMonthlyIncome += m.incomeMinor;
    }

    const fullYearSummary = normalizeFilteredSummary(
      await app.controller.transactions.getFilteredSummary(
        buildTransactionFilters({
          dateFrom: '2026-01-01',
          dateTo: '2026-12-31',
        }),
      ),
    );
    expect(sumMonthlyExpense).toBe(fullYearSummary.totalExpenseMinor);
    expect(sumMonthlyIncome).toBe(fullYearSummary.totalIncomeMinor);

    // Warm Tier 2 latency benchmark across 20 representative sentences -> median < 10ms
    const benchmarkPrompts = [
      '450 uber',
      'Paid 120 for chai and 350 for lunch via UPI',
      'got coffee 150',
      'got 500 cashback',
      'Transferred 5000 from Bank to UPI',
      'withdrew 2000 from ATM',
      '1.5k shoes yesterday',
      'chai and samosa 250',
      'Paid Rs 299 for Netflix',
      '₹1,250 groceries at DMart via UPI',
    ];
    await app.controller.captureText('warmup 100 tea', '2026-12-31');
    const tier2Latencies: number[] = [];
    const wallTimings: number[] = [];
    for (let r = 0; r < 2; r += 1) {
      for (const p of benchmarkPrompts) {
        const t0 = performance.now();
        const res = normalizeCaptureResult(
          await app.controller.captureText(p, '2026-12-31'),
        );
        wallTimings.push(performance.now() - t0);
        expect(res.tierUsed).toBe('tier2_deterministic');
        const tier2Trace = res.trace.find(
          (t) => t.tier === 'tier2_deterministic',
        );
        expect(tier2Trace).toBeDefined();
        expect(typeof tier2Trace!.latencyMs).toBe('number');
        expect(tier2Trace!.latencyMs).toBeGreaterThanOrEqual(0);
        tier2Latencies.push(tier2Trace!.latencyMs);
      }
    }
    tier2Latencies.sort((a, b) => a - b);
    wallTimings.sort((a, b) => a - b);
    const medianTier2Ms = tier2Latencies[Math.floor(tier2Latencies.length / 2)];
    const medianWallMs = wallTimings[Math.floor(wallTimings.length / 2)];
    expect(medianTier2Ms).toBeLessThan(10);
    expect(medianWallMs).toBeLessThan(50);

    // Full-year CSV and JSON restore parity
    const totalTxCount = (await app.controller.transactions.list()).length;
    expect(totalTxCount).toBeGreaterThanOrEqual(460);

    const csv = normalizeCsvString(await app.controller.portability.exportCsv());
    expect(parseRfc4180Csv(csv).rows).toHaveLength(totalTxCount);

    const backupJson = normalizeJsonBackupString(
      await app.controller.portability.exportJsonBackup(),
    );
    const origNetWorth = normalizeNetWorth(
      await app.controller.accounts.getNetWorth(),
    );
    const origBalances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );

    const freshApp = await createTestApp({ storage: 'memory' });
    await freshApp.controller.portability.restoreJsonBackup(backupJson);

    expect(
      normalizeNetWorth(await freshApp.controller.accounts.getNetWorth()),
    ).toBe(origNetWorth);
    expect(
      normalizeLiveBalances(await freshApp.controller.accounts.getLiveBalances()),
    ).toEqual(origBalances);
    const restoredFullYear = normalizeFilteredSummary(
      await freshApp.controller.transactions.getFilteredSummary(
        buildTransactionFilters({
          dateFrom: '2026-01-01',
          dateTo: '2026-12-31',
        }),
      ),
    );
    expect(restoredFullYear.totalExpenseMinor).toBe(sumMonthlyExpense);
    expect(restoredFullYear.totalIncomeMinor).toBe(sumMonthlyIncome);
  });
});
