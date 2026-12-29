import {
  assertAccountingInvariants,
  buildAccountInput,
  buildBudgetInput,
  buildCategoryInput,
  buildTransactionFilters,
  buildTransactionInput,
  findAccountByName,
  findCategoryByName,
  normalizeAccount,
  normalizeBudget,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeFilteredSummary,
  normalizeMonthlyAnalytics,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 3 — Custom Categories × Archiving × Reordering × Ledger & Budgets', () => {
  it('T3-11: custom category NL keywords auto-categorize multi-item capture and match multi-facet ledger summaries', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    const petCare = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({
          name: 'Pet Care',
          type: 'expense',
          keywords: ['vet', 'pedigree', 'kibble', 'grooming'],
        }),
      ),
    );

    const cap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 1450 for pedigree kibble via UPI and 800 for vet checkup via cash',
        '2026-06-14',
      ),
    );
    expect(cap.drafts).toHaveLength(2);
    for (const d of cap.drafts) {
      expect(
        d.categoryId === petCare.id ||
          (d.categoryName ?? '').toLowerCase() === 'pet care',
      ).toBe(true);
    }
    await app.controller.commitDrafts(cap.rawDrafts);

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 50000,
        description: 'Coffee',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-06-14',
      }),
    );

    const filterA = buildTransactionFilters({ categoryIds: [petCare.id] });
    expect(await app.controller.transactions.list(filterA)).toHaveLength(2);
    expect(
      normalizeFilteredSummary(
        await app.controller.transactions.getFilteredSummary(filterA),
      ).totalExpenseMinor,
    ).toBe(225000);

    const filterB = buildTransactionFilters({
      categoryIds: [petCare.id],
      accountIds: [upi.id],
    });
    const listB = (await app.controller.transactions.list(filterB)).map(
      normalizeTransaction,
    );
    expect(listB).toHaveLength(1);
    expect(listB[0].amountMinor).toBe(145000);

    const filterC = buildTransactionFilters({
      minAmountMinor: 100000,
      maxAmountMinor: 200000,
    });
    const listC = (await app.controller.transactions.list(filterC)).map(
      normalizeTransaction,
    );
    expect(listC).toHaveLength(1);
    expect(listC[0].amountMinor).toBe(145000);
  });

  it('T3-12: archived account and category are excluded from new NL capture while preserving historical filter & analytics visibility', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const paytm = normalizeAccount(
      await app.controller.accounts.create(
        buildAccountInput({ name: 'Paytm Wallet', type: 'wallet' }),
      ),
    );
    const oldGym = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({
          name: 'Old Gym',
          type: 'expense',
          keywords: ['goldsgym'],
        }),
      ),
    );

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 200000,
        description: 'goldsgym membership',
        accountId: paytm.id,
        categoryId: oldGym.id,
        occurredDate: '2026-06-10',
      }),
    );

    await app.controller.accounts.archive(paytm.id);
    await app.controller.categories.archive(oldGym.id);

    expect(
      (await app.controller.accounts.list(false))
        .map(normalizeAccount)
        .some((a) => a.id === paytm.id),
    ).toBe(false);
    expect(
      (await app.controller.accounts.list(true))
        .map(normalizeAccount)
        .some((a) => a.id === paytm.id && a.isArchived),
    ).toBe(true);

    // New NL capture must fall back to active entities, not archived ones
    const capNew = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 500 for goldsgym via Paytm Wallet',
        '2026-06-15',
      ),
    );
    expect(capNew.drafts[0].accountId).not.toBe(paytm.id);
    expect(capNew.drafts[0].categoryId).not.toBe(oldGym.id);

    // Historical ledger and filters still return archived entity transactions
    expect(
      await app.controller.transactions.list(
        buildTransactionFilters({ accountIds: [paytm.id] }),
      ),
    ).toHaveLength(1);
    expect(
      await app.controller.transactions.list(
        buildTransactionFilters({ categoryIds: [oldGym.id] }),
      ),
    ).toHaveLength(1);
    expect(
      normalizeMonthlyAnalytics(
        await app.controller.budgets.getMonthlyAnalytics('2026-06'),
      ).expenseMinor,
    ).toBe(200000);
  });

  it('T3-13: category reordering persists while DEFAULT budgets carry forward and honor month-specific overrides', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const expenseCats = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const reversedIds = [...expenseCats].reverse().map((c) => c.id);
    await app.controller.categories.reorder(reversedIds);

    const reordered = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    expect(reordered[0].id).toBe(reversedIds[0]);

    const food = findCategoryByName(reordered, /food/i);
    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: 'DEFAULT', limitMinor: 500000 }),
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: null, yearMonth: 'DEFAULT', limitMinor: 2000000 }),
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: '2026-07', limitMinor: 800000 }),
    );

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 600000,
        description: 'June dining',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-06-15',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 600000,
        description: 'July dining',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-07-15',
      }),
    );

    const jun = (await app.controller.budgets.listForMonth('2026-06')).map(
      normalizeBudget,
    );
    const jul = (await app.controller.budgets.listForMonth('2026-07')).map(
      normalizeBudget,
    );
    const aug = (await app.controller.budgets.listForMonth('2026-08')).map(
      normalizeBudget,
    );

    expect(jun.find((b) => b.categoryId === food.id)?.status).toBe('over');
    expect(jul.find((b) => b.categoryId === food.id)?.status).toBe('safe');
    expect(aug.find((b) => b.categoryId === food.id)?.limitMinor).toBe(500000);
    expect(aug.find((b) => b.categoryId === food.id)?.spentMinor).toBe(0);
    expect(jun.find((b) => b.categoryId === null)?.limitMinor).toBe(2000000);
    expect(jul.find((b) => b.categoryId === null)?.limitMinor).toBe(2000000);
    expect(aug.find((b) => b.categoryId === null)?.limitMinor).toBe(2000000);

    await assertAccountingInvariants(app.controller, '2026-06');
    await assertAccountingInvariants(app.controller, '2026-07');
  });
});
