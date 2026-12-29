import {
  assertAccountingInvariants,
  buildBudgetInput,
  buildTransactionFilters,
  findAccountByName,
  findCategoryByName,
  getBalanceForAccount,
  normalizeAccount,
  normalizeBudget,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCommitResult,
  normalizeCsvString,
  normalizeJsonBackupString,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeTransaction,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 3 — NL Capture × Multi-Currency × Budgets × Export/Restore', () => {
  it('T3-01: multi-item NL capture + multi-currency tagging + budget transitions (safe -> warning -> over) + CSV & JSON restore parity', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-10T06:00:00.000Z',
    });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const card = findAccountByName(accounts, /credit card/i);
    const categories = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const food = findCategoryByName(categories, /food/i);

    await app.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: food.id,
        yearMonth: '2026-06',
        limitMinor: 100000,
      }),
    );

    const cap1 = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 120 for chai and 350 for lunch via UPI',
        '2026-06-10',
      ),
    );
    expect(cap1.drafts).toHaveLength(2);
    expect(cap1.drafts.reduce((s, d) => s + d.amountMinor, 0)).toBe(47000);
    await app.controller.commitDrafts(
      cap1.rawDrafts.map((d) => ({ ...d, categoryId: food.id })),
    );

    const bSafe = (await app.controller.budgets.listForMonth('2026-06'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    expect(bSafe?.status).toBe('safe');
    expect(bSafe?.spentMinor).toBe(47000);
    expect(bSafe?.remainingMinor).toBe(53000);

    const cap2 = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid $5 for coffee via Credit Card',
        '2026-06-11',
      ),
    );
    await app.controller.commitDrafts([
      {
        ...cap2.rawDrafts[0],
        currency: 'USD',
        amountMinor: 500,
        exchangeRate: 84.0,
        baseAmountMinor: 42000,
        accountId: card.id,
        categoryId: food.id,
      },
    ]);

    const bWarn = (await app.controller.budgets.listForMonth('2026-06'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    expect(bWarn?.status).toBe('warning');
    expect(bWarn?.spentMinor).toBe(89000);

    const cap3 = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 250 for biryani via UPI',
        '2026-06-12',
      ),
    );
    await app.controller.commitDrafts(
      cap3.rawDrafts.map((d) => ({ ...d, categoryId: food.id })),
    );

    const bOver = (await app.controller.budgets.listForMonth('2026-06'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    expect(bOver?.status).toBe('over');
    expect(bOver?.spentMinor).toBe(114000);

    const csv = normalizeCsvString(await app.controller.portability.exportCsv());
    const parsedCsv = parseRfc4180Csv(csv);
    expect(parsedCsv.rows).toHaveLength(4);

    const backupJson = normalizeJsonBackupString(
      await app.controller.portability.exportJsonBackup(),
    );
    const balancesBefore = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );

    const freshApp = await createTestApp({ storage: 'memory' });
    await freshApp.controller.portability.restoreJsonBackup(backupJson);

    const restoredBudget = (
      await freshApp.controller.budgets.listForMonth('2026-06')
    )
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    expect(restoredBudget?.status).toBe('over');
    expect(restoredBudget?.spentMinor).toBe(114000);

    const restoredTxs = (await freshApp.controller.transactions.list()).map(
      normalizeTransaction,
    );
    expect(restoredTxs).toHaveLength(4);
    expect(
      restoredTxs.some((t) => t.currency === 'USD' && t.exchangeRate === 84.0),
    ).toBe(true);
    expect(
      normalizeLiveBalances(await freshApp.controller.accounts.getLiveBalances()),
    ).toEqual(balancesBefore);
    await assertAccountingInvariants(freshApp.controller, '2026-06');
  });

  it('T3-02: multi-item NL capture with pre-commit inline chip edits preserves NL provenance and matches Ledger search', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-10T06:00:00.000Z',
    });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const cash = findAccountByName(accounts, 'Cash');

    await app.controller.accounts.update(cash.id, { openingBalanceMinor: 100000 });
    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 100000 });

    const cap = normalizeCaptureResult(
      await app.controller.captureText(
        'Spent 180 on auto and 420 on zomato dinner via cash',
        '2026-06-10',
      ),
    );
    expect(cap.rawDrafts).toHaveLength(2);

    const editedDrafts = [
      cap.rawDrafts[0],
      {
        ...cap.rawDrafts[1],
        accountId: upi.id,
        amountMinor: 45000,
        note: 'Team dinner',
      },
    ];
    const committed = normalizeCommitResult(
      await app.controller.commitDrafts(editedDrafts),
    );
    expect(committed.transactions.length || committed.ids.length).toBe(2);

    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balances, cash.id)).toBe(100000 - 18000);
    expect(getBalanceForAccount(balances, upi.id)).toBe(100000 - 45000);

    const byZomato = (
      await app.controller.transactions.list(
        buildTransactionFilters({ search: 'zomato' }),
      )
    ).map(normalizeTransaction);
    expect(byZomato).toHaveLength(1);
    expect(byZomato[0].amountMinor).toBe(45000);
    expect(byZomato[0].rawInput).toContain('zomato');

    expect(
      await app.controller.transactions.list(
        buildTransactionFilters({ search: 'Team dinner' }),
      ),
    ).toHaveLength(1);
    expect(
      await app.controller.transactions.list(
        buildTransactionFilters({ search: 'auto' }),
      ),
    ).toHaveLength(1);
  });

  it('T3-03: NL relative dates crossing month boundary store exact dual UTC/local timestamps and isolate cross-month analytics', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-07-01T04:30:00.000Z',
    });

    const inputs = [
      { text: 'Paid 300 for coffee yesterday via UPI', expectedDate: '2026-06-30' },
      { text: 'Paid 900 for movie last Friday via Credit Card', expectedDate: '2026-06-26' },
      { text: 'Paid 500 for breakfast today via UPI', expectedDate: '2026-07-01' },
      { text: 'Paid 750 for groceries on 02/07 via UPI', expectedDate: '2026-07-02' },
    ];

    for (const item of inputs) {
      const cap = normalizeCaptureResult(
        await app.controller.captureText(item.text, '2026-07-01'),
      );
      expect(cap.drafts).toHaveLength(1);
      expect(cap.drafts[0].occurredDate).toBe(item.expectedDate);
      await app.controller.commitDrafts(cap.rawDrafts);
    }

    const june = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-06'),
    );
    const july = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-07'),
    );
    expect(june.expenseMinor).toBe(120000);
    expect(july.expenseMinor).toBe(125000);

    const allTxs = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );
    for (const tx of allTxs) {
      expect(tx.occurredAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(tx.occurredDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    await assertAccountingInvariants(app.controller, '2026-06');
    await assertAccountingInvariants(app.controller, '2026-07');
  });
});
