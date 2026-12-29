import {
  buildBudgetInput,
  buildCategoryInput,
  buildTransactionFilters,
  buildTransactionInput,
  expectRejectsOrFails,
  findAccountByName,
  findCategoryByName,
  getBalanceForAccount,
  normalizeAccount,
  normalizeBudget,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCommitResult,
  normalizeFilteredSummary,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 2 — F14: Capture & Confirm-and-Save UX Edge & Negative Cases', () => {
  it('T2-F14-01: rejects Undo after the 5-second window expires (+6000ms) while preserving persisted transaction', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-03-18T06:00:00.000Z',
    });
    const cap = normalizeCaptureResult(
      await app.controller.captureText('250 coffee via UPI', '2026-03-18'),
    );
    const committed = normalizeCommitResult(
      await app.controller.commitDrafts(cap.rawDrafts),
    );
    expect(typeof committed.undoToken).toBe('string');
    expect(committed.undoToken!.length).toBeGreaterThan(0);

    app.clock.advanceMs(6000);
    await expectRejectsOrFails(() =>
      app.controller.undoLastCommit(committed.undoToken!),
    );
    expect(await app.controller.transactions.list()).toHaveLength(1);
  });

  it('T2-F14-02: rejects double Undo reuse and fabricated Undo tokens safely', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-03-18T06:00:00.000Z',
    });
    const cap = normalizeCaptureResult(
      await app.controller.captureText('180 snack via UPI', '2026-03-18'),
    );
    const committed = normalizeCommitResult(
      await app.controller.commitDrafts(cap.rawDrafts),
    );
    expect(typeof committed.undoToken).toBe('string');
    expect(committed.undoToken!.length).toBeGreaterThan(0);

    app.clock.advanceMs(1000);
    await app.controller.undoLastCommit(committed.undoToken!);
    expect(await app.controller.transactions.list()).toHaveLength(0);

    await expectRejectsOrFails(() =>
      app.controller.undoLastCommit(committed.undoToken!),
    );
    await expectRejectsOrFails(() =>
      app.controller.undoLastCommit('fake-token-123'),
    );
  });

  it('T2-F14-03: handles NL edit and delete gracefully on an empty ledger without crashing', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const editCap = normalizeCaptureResult(
      await app.controller.captureText('change last expense to 100', '2026-03-18'),
    );
    expect(editCap.drafts).toEqual([]);
    if (editCap.rawEditProposals.length > 0) {
      await expectRejectsOrFails(() =>
        app.controller.applyEditProposal(editCap.rawEditProposals[0]),
      );
    }

    const delCap = normalizeCaptureResult(
      await app.controller.captureText('delete last transaction', '2026-03-18'),
    );
    expect(delCap.drafts).toEqual([]);
    if (delCap.rawDeleteProposals.length > 0) {
      await expectRejectsOrFails(() =>
        app.controller.applyDeleteProposal(delCap.rawDeleteProposals[0]),
      );
    }
    expect(await app.controller.transactions.list()).toHaveLength(0);
  });

  it('T2-F14-04: NL by_description miss leaves all existing transactions untouched', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const c1 = normalizeCaptureResult(
      await app.controller.captureText('120 chai via UPI', '2026-03-18'),
    );
    await app.controller.commitDrafts(c1.rawDrafts);
    const c2 = normalizeCaptureResult(
      await app.controller.captureText('450 uber via UPI', '2026-03-18'),
    );
    await app.controller.commitDrafts(c2.rawDrafts);

    const miss = normalizeCaptureResult(
      await app.controller.captureText('delete helicopter ride', '2026-03-18'),
    );
    expect(miss.drafts).toEqual([]);
    if (miss.rawDeleteProposals.length > 0) {
      await expectRejectsOrFails(() =>
        app.controller.applyDeleteProposal(miss.rawDeleteProposals[0]),
      );
    }
    expect(await app.controller.transactions.list()).toHaveLength(2);
  });

  it('T2-F14-05: rejects committing empty draft array or tweaked drafts with 0 or negative amounts', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const cap = normalizeCaptureResult(
      await app.controller.captureText('150 coffee via UPI', '2026-03-18'),
    );

    await expectRejectsOrFails(() => app.controller.commitDrafts([]));
    await expectRejectsOrFails(() =>
      app.controller.commitDrafts([{ ...cap.rawDrafts[0], amountMinor: 0 }]),
    );
    await expectRejectsOrFails(() =>
      app.controller.commitDrafts([{ ...cap.rawDrafts[0], amountMinor: -100 }]),
    );
    expect(await app.controller.transactions.list()).toHaveLength(0);
  });
});

describe('Tier 2 — F15: Ledger Search, Filters & Detail Editor Edge & Negative Cases', () => {
  it('T2-F15-01: search resists SQL injection payloads and LIKE wildcard abuse without leaking or mutating rows', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 12000,
        description: 'Regular chai',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-18',
      }),
    );

    for (const payload of [
      "%' OR 1=1 --",
      '"; DROP TABLE transactions; --',
      '50%_off',
    ]) {
      const results = await app.controller.transactions.list(
        buildTransactionFilters({ search: payload }),
      );
      expect(results).toEqual([]);
    }
    expect(await app.controller.transactions.list()).toHaveLength(1);
  });

  it('T2-F15-02: contradictory date and amount ranges return empty list and zeroed summary', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 25000,
        description: 'Normal spend',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-15',
      }),
    );

    const badDateFilter = buildTransactionFilters({
      dateFrom: '2026-04-01',
      dateTo: '2026-03-01',
    });
    expect(await app.controller.transactions.list(badDateFilter)).toEqual([]);
    expect(
      normalizeFilteredSummary(
        await app.controller.transactions.getFilteredSummary(badDateFilter),
      ).count,
    ).toBe(0);

    const badAmountFilter = buildTransactionFilters({
      minAmountMinor: 50000,
      maxAmountMinor: 10000,
    });
    expect(await app.controller.transactions.list(badAmountFilter)).toEqual([]);
    expect(
      normalizeFilteredSummary(
        await app.controller.transactions.getFilteredSummary(badAmountFilter),
      ).totalExpenseMinor,
    ).toBe(0);
  });

  it('T2-F15-03: handles getById, update, and delete on non-existent IDs safely without disturbing existing rows', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    const existing = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 12000,
          description: 'Keep intact',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );

    expect(await app.controller.transactions.getById('missing-id')).toBeNull();
    await expectRejectsOrFails(() =>
      app.controller.transactions.update('missing-id', { note: 'x' }),
    );

    let deleteErr: unknown = null;
    try {
      await app.controller.transactions.delete('missing-id');
    } catch (err) {
      deleteErr = err;
    }
    if (deleteErr !== null) {
      expect(deleteErr).toBeInstanceOf(Error);
      expect(deleteErr).not.toBeInstanceOf(TypeError);
      expect(deleteErr).not.toBeInstanceOf(ReferenceError);
      expect(String(deleteErr)).not.toMatch(
        /SQLITE_ERROR|syntax error|is not a function|cannot read properties/i,
      );
      expect(String(deleteErr)).toMatch(
        /not found|missing|does not exist|no such|invalid/i,
      );
    }

    const remaining = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(existing.id);
    expect(remaining[0].amountMinor).toBe(12000);
  });

  it('T2-F15-04: detail edit transitioning expense -> transfer enforces distinct non-null toAccountId and updates both balances', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const upi = findAccountByName(accounts, 'UPI');
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 500000 });
    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 100000 });

    const created = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 50000,
          description: 'Misclassified transfer',
          accountId: bank.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );

    await expectRejectsOrFails(() =>
      app.controller.transactions.update(created.id, {
        type: 'transfer',
        toAccountId: null,
        categoryId: null,
      }),
    );
    await expectRejectsOrFails(() =>
      app.controller.transactions.update(created.id, {
        type: 'transfer',
        toAccountId: bank.id,
        categoryId: null,
      }),
    );

    await app.controller.transactions.update(created.id, {
      type: 'transfer',
      toAccountId: upi.id,
      categoryId: null,
    });

    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balances, bank.id)).toBe(450000);
    expect(getBalanceForAccount(balances, upi.id)).toBe(150000);
  });

  it('T2-F15-05: supports Unicode, diacritics, Devanagari, and emoji search accurately', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 12000,
        description: '☕ Café chai चाय 120',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-18',
      }),
    );

    for (const term of ['चाय', 'Café', '☕']) {
      const hits = await app.controller.transactions.list(
        buildTransactionFilters({ search: term }),
      );
      expect(hits).toHaveLength(1);
    }
  });
});

describe('Tier 2 — F16: Budgets & Spending Charts Edge & Negative Cases', () => {
  it('T2-F16-01: single-category Donut breakdown produces 1 slice at exactly 100%', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 33300,
        description: 'Only category',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-12',
      }),
    );

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(analytics.categoryBreakdown).toHaveLength(1);
    expect(analytics.categoryBreakdown[0].percentage).toBeCloseTo(100, 1);
  });

  it('T2-F16-02: high category cardinality (12 categories) sums cleanly to exact totalExpenseMinor and ~100%', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const expenseCats = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    expect(expenseCats.length).toBeGreaterThanOrEqual(12);

    let expectedTotal = 0;
    for (let i = 0; i < 12; i += 1) {
      const amt = (i + 1) * 10000;
      expectedTotal += amt;
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: amt,
          description: `Spend cat ${i}`,
          accountId: upi.id,
          categoryId: expenseCats[i].id,
          occurredDate: '2026-03-14',
        }),
      );
    }

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(analytics.categoryBreakdown).toHaveLength(12);
    expect(analytics.expenseMinor).toBe(expectedTotal);
    const pctSum = analytics.categoryBreakdown.reduce(
      (s, c) => s + c.percentage,
      0,
    );
    expect(pctSum).toBeGreaterThanOrEqual(99);
    expect(pctSum).toBeLessThanOrEqual(101);
  });

  it('T2-F16-03: archived category remains represented in historical monthly analytics breakdown', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const customCat = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({ name: 'Temporary Event', type: 'expense' }),
      ),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 200000,
        description: 'Event tickets',
        accountId: upi.id,
        categoryId: customCat.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.categories.archive(customCat.id);

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(analytics.expenseMinor).toBe(200000);
    expect(
      analytics.categoryBreakdown.some(
        (c) => c.categoryId === customCat.id && c.spentMinor === 200000,
      ),
    ).toBe(true);
  });

  it('T2-F16-04: deleting a non-existent budget is safe and does not affect existing budgets', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: '2026-03', limitMinor: 500000 }),
    );

    let deleteErr: unknown = null;
    try {
      await app.controller.budgets.deleteBudget('does-not-exist');
    } catch (err) {
      deleteErr = err;
    }
    if (deleteErr !== null) {
      expect(deleteErr).toBeInstanceOf(Error);
      expect(deleteErr).not.toBeInstanceOf(TypeError);
      expect(deleteErr).not.toBeInstanceOf(ReferenceError);
      expect(String(deleteErr)).not.toMatch(
        /SQLITE_ERROR|syntax error|is not a function|cannot read properties/i,
      );
      expect(String(deleteErr)).toMatch(
        /not found|missing|does not exist|no such|invalid/i,
      );
    }

    const budgets = (await app.controller.budgets.listForMonth('2026-03')).map(
      normalizeBudget,
    );
    expect(budgets).toHaveLength(1);
    expect(budgets[0].categoryId).toBe(food.id);
    expect(budgets[0].limitMinor).toBe(500000);
  });

  it('T2-F16-05: handles leap-year February 2024 (29 days) vs non-leap February 2025 (28 days) accurately', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2024-02-01T06:00:00.000Z',
    });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: 'DEFAULT', limitMinor: 290000 }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 10000,
        description: 'Leap day meal',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2024-02-29',
      }),
    );

    const leapAnalytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2024-02'),
    );
    expect(leapAnalytics.expenseMinor).toBe(10000);

    app.clock.set('2025-02-01T06:00:00.000Z');
    const nonLeapAnalytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2025-02'),
    );
    expect(nonLeapAnalytics.expenseMinor).toBe(0);
    const feb25Budget = (await app.controller.budgets.listForMonth('2025-02'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === food.id);
    expect(feb25Budget?.limitMinor).toBe(290000);
  });
});
