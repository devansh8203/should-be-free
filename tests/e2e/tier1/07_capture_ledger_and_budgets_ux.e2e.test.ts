import fs from 'node:fs';
import path from 'node:path';

import {
  REPO_ROOT,
  buildBudgetInput,
  buildTransactionFilters,
  buildTransactionInput,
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
import { checkContractedAppRoutesAndComponents } from '../helpers/fsChecks';
import { createTestApp } from '../helpers/harness';

describe('Tier 1 — F14: One-Tap Voice/Text Capture & Confirm-and-Save UX', () => {
  it('T1-F14-01: single-item capture -> inline draft chip tweak -> commit persists tweaked amount & account', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const cash = findAccountByName(accounts, 'Cash');
    await app.controller.accounts.update(cash.id, { openingBalanceMinor: 100000 });

    const cap = normalizeCaptureResult(
      await app.controller.captureText('coffee 150', '2026-03-18'),
    );
    expect(cap.rawDrafts).toHaveLength(1);

    const tweaked = {
      ...cap.rawDrafts[0],
      amountMinor: 18000,
      accountId: cash.id,
    };
    const committed = normalizeCommitResult(
      await app.controller.commitDrafts([tweaked]),
    );
    expect(committed.undoToken).toBeDefined();

    const txs = (await app.controller.transactions.list()).map(normalizeTransaction);
    expect(txs).toHaveLength(1);
    expect(txs[0].amountMinor).toBe(18000);
    expect(txs[0].accountId).toBe(cash.id);

    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balances, cash.id)).toBe(82000);
  });

  it('T1-F14-02: multi-item batch review shows combined total 47000 minor and commits atomically', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const cap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 120 for chai and 350 for lunch via UPI',
        '2026-03-18',
      ),
    );
    expect(cap.drafts).toHaveLength(2);
    const runningTotal = cap.drafts.reduce((s, d) => s + d.amountMinor, 0);
    expect(runningTotal).toBe(47000);

    const committed = normalizeCommitResult(
      await app.controller.commitDrafts(cap.rawDrafts),
    );
    expect(committed.undoToken).toBeDefined();
    expect(await app.controller.transactions.list()).toHaveLength(2);
  });

  it('T1-F14-03: NL edit diff preview and applyEditProposal updates DB and returns undoToken', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const seed = normalizeCaptureResult(
      await app.controller.captureText('coffee 150 via UPI', '2026-03-18'),
    );
    await app.controller.commitDrafts(seed.rawDrafts);

    const editCap = normalizeCaptureResult(
      await app.controller.captureText('change last expense to 200', '2026-03-18'),
    );
    expect(editCap.rawEditProposals.length).toBeGreaterThanOrEqual(1);

    const applied = normalizeCommitResult(
      await app.controller.applyEditProposal(editCap.rawEditProposals[0]),
    );
    expect(applied.undoToken).toBeDefined();

    const txs = (await app.controller.transactions.list()).map(normalizeTransaction);
    expect(txs[0].amountMinor).toBe(20000);
  });

  it('T1-F14-04: NL delete preview and applyDeleteProposal removes row and returns undoToken', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const seed = normalizeCaptureResult(
      await app.controller.captureText('coffee 150 via UPI', '2026-03-18'),
    );
    await app.controller.commitDrafts(seed.rawDrafts);

    const delCap = normalizeCaptureResult(
      await app.controller.captureText('delete last transaction', '2026-03-18'),
    );
    expect(delCap.rawDeleteProposals.length).toBeGreaterThanOrEqual(1);

    const applied = normalizeCommitResult(
      await app.controller.applyDeleteProposal(delCap.rawDeleteProposals[0]),
    );
    expect(applied.undoToken).toBeDefined();
    expect(await app.controller.transactions.list()).toHaveLength(0);
  });

  it('T1-F14-05: 5s Undo rolls back single, batch, edit, and delete commits; Home capture UI files exist', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-03-18T06:00:00.000Z',
    });

    // (a) Single save undo
    const cap1 = normalizeCaptureResult(
      await app.controller.captureText('150 coffee via UPI', '2026-03-18'),
    );
    const c1 = normalizeCommitResult(
      await app.controller.commitDrafts(cap1.rawDrafts),
    );
    expect(typeof c1.undoToken).toBe('string');
    expect(c1.undoToken!.length).toBeGreaterThan(0);
    app.clock.advanceMs(3000);
    await app.controller.undoLastCommit(c1.undoToken!);
    expect(await app.controller.transactions.list()).toHaveLength(0);

    // (b) Multi-item batch undo
    const cap2 = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 120 for chai and 350 for lunch via UPI',
        '2026-03-18',
      ),
    );
    const c2 = normalizeCommitResult(
      await app.controller.commitDrafts(cap2.rawDrafts),
    );
    expect(typeof c2.undoToken).toBe('string');
    expect(c2.undoToken!.length).toBeGreaterThan(0);
    app.clock.advanceMs(2500);
    await app.controller.undoLastCommit(c2.undoToken!);
    expect(await app.controller.transactions.list()).toHaveLength(0);

    // (c) Edit undo
    const cap3 = normalizeCaptureResult(
      await app.controller.captureText('150 coffee via UPI', '2026-03-18'),
    );
    await app.controller.commitDrafts(cap3.rawDrafts);
    const editCap = normalizeCaptureResult(
      await app.controller.captureText('change last expense to 250', '2026-03-18'),
    );
    const cEdit = normalizeCommitResult(
      await app.controller.applyEditProposal(editCap.rawEditProposals[0]),
    );
    expect(typeof cEdit.undoToken).toBe('string');
    expect(cEdit.undoToken!.length).toBeGreaterThan(0);
    app.clock.advanceMs(2000);
    await app.controller.undoLastCommit(cEdit.undoToken!);
    expect(
      normalizeTransaction((await app.controller.transactions.list())[0])
        .amountMinor,
    ).toBe(15000);

    // (d) Delete undo
    const delCap = normalizeCaptureResult(
      await app.controller.captureText('delete last transaction', '2026-03-18'),
    );
    const cDel = normalizeCommitResult(
      await app.controller.applyDeleteProposal(delCap.rawDeleteProposals[0]),
    );
    expect(typeof cDel.undoToken).toBe('string');
    expect(cDel.undoToken!.length).toBeGreaterThan(0);
    expect(await app.controller.transactions.list()).toHaveLength(0);
    app.clock.advanceMs(2000);
    await app.controller.undoLastCommit(cDel.undoToken!);
    expect(await app.controller.transactions.list()).toHaveLength(1);

    // Contracted Home & Capture UI components exist
    const { missingRoutes, missingComponents } =
      checkContractedAppRoutesAndComponents();
    expect(missingRoutes).not.toContain('apps/expense-tracker/app/(tabs)/index.tsx');
    expect(missingComponents).not.toContain('CaptureDock');
    expect(missingComponents).not.toContain('ConfirmSaveSheet');
    expect(missingComponents).not.toContain('UndoToast');
  });
});

describe('Tier 1 — F15: Ledger Search, Multi-Facet Filter & Detail Editor', () => {
  it('T1-F15-01: returns transactions ordered chronologically newest-first', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    const dates = ['2026-03-05', '2026-03-18', '2026-03-01', '2026-03-12', '2026-03-09'];
    for (const d of dates) {
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 10000,
          description: `tx-${d}`,
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: d,
        }),
      );
    }

    const listed = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );
    expect(listed.map((t) => t.occurredDate)).toEqual([
      '2026-03-18',
      '2026-03-12',
      '2026-03-09',
      '2026-03-05',
      '2026-03-01',
    ]);
  });

  it('T1-F15-02: cross-field case-insensitive search matches merchant, note, category, account, raw input, and amount', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const card = findAccountByName(accounts, /credit card/i);
    const categories = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const food = findCategoryByName(categories, /food/i);
    const transport = findCategoryByName(categories, /transport/i);

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 45000,
        description: 'Biryani order',
        merchant: 'Zomato',
        note: 'team outing dinner',
        accountId: card.id,
        categoryId: food.id,
        occurredDate: '2026-03-15',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 18000,
        description: 'Airport metro',
        accountId: card.id,
        categoryId: transport.id,
        occurredDate: '2026-03-16',
      }),
    );
    const nlCap = normalizeCaptureResult(
      await app.controller.captureText('chai and samosa 250', '2026-03-17'),
    );
    await app.controller.commitDrafts(nlCap.rawDrafts);

    expect((await app.controller.transactions.list(buildTransactionFilters({ search: 'zomato' }))).length).toBeGreaterThanOrEqual(1);
    expect((await app.controller.transactions.list(buildTransactionFilters({ search: 'team outing' }))).length).toBeGreaterThanOrEqual(1);
    expect((await app.controller.transactions.list(buildTransactionFilters({ search: 'transport' }))).length).toBeGreaterThanOrEqual(1);
    expect((await app.controller.transactions.list(buildTransactionFilters({ search: 'credit card' }))).length).toBeGreaterThanOrEqual(2);
    expect((await app.controller.transactions.list(buildTransactionFilters({ search: 'chai and samosa' }))).length).toBeGreaterThanOrEqual(1);
    expect((await app.controller.transactions.list(buildTransactionFilters({ search: '450' }))).length).toBeGreaterThanOrEqual(1);
  });

  it('T1-F15-03: composable multi-facet filters return exact intersection', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const cash = findAccountByName(accounts, 'Cash');
    const categories = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const food = findCategoryByName(categories, /food/i);
    const transport = findCategoryByName(categories, /transport/i);

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 25000,
        currency: 'INR',
        description: 'Target match',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 25000,
        currency: 'INR',
        description: 'Wrong account',
        accountId: cash.id,
        categoryId: food.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 25000,
        currency: 'INR',
        description: 'Wrong category',
        accountId: upi.id,
        categoryId: transport.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 95000,
        currency: 'INR',
        description: 'Too expensive',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-10',
      }),
    );

    const filter = buildTransactionFilters({
      dateFrom: '2026-03-01',
      dateTo: '2026-03-15',
      type: 'expense',
      categoryIds: [food.id],
      accountIds: [upi.id],
      currency: 'INR',
      minAmountMinor: 10000,
      maxAmountMinor: 50000,
    });
    const matched = (await app.controller.transactions.list(filter)).map(
      normalizeTransaction,
    );
    expect(matched).toHaveLength(1);
    expect(matched[0].description).toBe('Target match');
  });

  it('T1-F15-04: getFilteredSummary matches filtered row count, income, expense, and net totals', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const expCat = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];
    const incCat = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    )[0];

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'income',
        amountMinor: 100000,
        description: 'Freelance',
        accountId: upi.id,
        categoryId: incCat.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 35000,
        description: 'Lunch',
        accountId: upi.id,
        categoryId: expCat.id,
        occurredDate: '2026-03-12',
      }),
    );

    const filter = buildTransactionFilters({
      dateFrom: '2026-03-01',
      dateTo: '2026-03-15',
      accountIds: [upi.id],
    });
    const summary = normalizeFilteredSummary(
      await app.controller.transactions.getFilteredSummary(filter),
    );
    expect(summary.count).toBe(2);
    expect(summary.totalIncomeMinor).toBe(100000);
    expect(summary.totalExpenseMinor).toBe(35000);
    expect(summary.netMinor).toBe(65000);
  });

  it('T1-F15-05: detail getById preserves NL provenance, update recalculates balances, delete removes row, and routes exist', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const transport = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /transport/i,
    );

    const cap = normalizeCaptureResult(
      await app.controller.captureText('150 coffee via UPI', '2026-03-18'),
    );
    const committed = normalizeCommitResult(
      await app.controller.commitDrafts(cap.rawDrafts),
    );
    const txId = committed.ids[0];
    const detail = normalizeTransaction(
      await app.controller.transactions.getById(txId),
    );
    expect(detail.rawInput).toContain('coffee');

    await app.controller.transactions.update(txId, {
      amountMinor: 30000,
      categoryId: transport.id,
      note: 'Updated to cab',
    });
    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balances, upi.id)).toBe(-30000);

    await app.controller.transactions.delete(txId);
    expect(await app.controller.transactions.getById(txId)).toBeNull();

    const { missingRoutes } = checkContractedAppRoutesAndComponents();
    expect(missingRoutes).not.toContain('apps/expense-tracker/app/(tabs)/ledger.tsx');
    expect(missingRoutes).not.toContain('apps/expense-tracker/app/transaction/[id].tsx');
  });
});

describe('Tier 1 — F16: Budgets & Spending Charts UI', () => {
  it('T1-F16-01: month switcher isolates budgets, cashflow, and chart payloads across Jan, Feb, and Mar', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    const entries = [
      { month: '2026-01', date: '2026-01-10', spent: 100000, limit: 300000 },
      { month: '2026-02', date: '2026-02-10', spent: 200000, limit: 400000 },
      { month: '2026-03', date: '2026-03-10', spent: 350000, limit: 500000 },
    ];
    for (const e of entries) {
      await app.controller.budgets.setBudget(
        buildBudgetInput({ categoryId: food.id, yearMonth: e.month, limitMinor: e.limit }),
      );
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: e.spent,
          description: `Spend ${e.month}`,
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: e.date,
        }),
      );
    }

    for (const e of entries) {
      const analytics = normalizeMonthlyAnalytics(
        await app.controller.budgets.getMonthlyAnalytics(e.month),
      );
      const budget = (await app.controller.budgets.listForMonth(e.month))
        .map(normalizeBudget)
        .find((b) => b.categoryId === food.id);
      expect(analytics.expenseMinor).toBe(e.spent);
      expect(budget?.limitMinor).toBe(e.limit);
      expect(budget?.spentMinor).toBe(e.spent);
    }
  });

  it('T1-F16-02: budget create -> Warning -> raise limit -> Safe -> delete lifecycle', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const transport = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /transport/i,
    );

    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: transport.id, yearMonth: '2026-03', limitMinor: 300000 }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 260000,
        description: 'Monthly commute',
        accountId: upi.id,
        categoryId: transport.id,
        occurredDate: '2026-03-12',
      }),
    );

    const warnBudget = (await app.controller.budgets.listForMonth('2026-03'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === transport.id);
    expect(warnBudget?.status).toBe('warning');

    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: transport.id, yearMonth: '2026-03', limitMinor: 600000 }),
    );
    const safeBudget = (await app.controller.budgets.listForMonth('2026-03'))
      .map(normalizeBudget)
      .find((b) => b.categoryId === transport.id);
    expect(safeBudget?.status).toBe('safe');
    expect(safeBudget?.id).toBeTruthy();

    await app.controller.budgets.deleteBudget(safeBudget!.id);
    const remaining = (await app.controller.budgets.listForMonth('2026-03'))
      .map(normalizeBudget)
      .filter((b) => b.categoryId === transport.id);
    expect(remaining).toHaveLength(0);
  });

  it('T1-F16-03: SVG Donut chart payload exposes category metadata and percentages summing to 100%', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const cats = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 30000,
        description: 'Cat 0',
        accountId: upi.id,
        categoryId: cats[0].id,
        occurredDate: '2026-03-05',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 50000,
        description: 'Cat 1',
        accountId: upi.id,
        categoryId: cats[1].id,
        occurredDate: '2026-03-06',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 20000,
        description: 'Cat 2',
        accountId: upi.id,
        categoryId: cats[2].id,
        occurredDate: '2026-03-07',
      }),
    );

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(analytics.categoryBreakdown).toHaveLength(3);
    const pctSum = analytics.categoryBreakdown.reduce(
      (s, c) => s + c.percentage,
      0,
    );
    expect(pctSum).toBeGreaterThanOrEqual(99.5);
    expect(pctSum).toBeLessThanOrEqual(100.5);
    for (const slice of analytics.categoryBreakdown) {
      expect(slice.categoryName.length).toBeGreaterThan(0);
    }
  });

  it('T1-F16-04: daily/weekly trend bar chart payload is chronological and matches underlying sums', async () => {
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
        amountMinor: 15000,
        description: 'Day 2',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-02',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 25000,
        description: 'Day 10',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 40000,
        description: 'Day 20',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-20',
      }),
    );

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(analytics.dailyTrends.length).toBeGreaterThanOrEqual(3);
    const dates = analytics.dailyTrends.map((d) => d.date).filter(Boolean);
    expect(dates.length).toBeGreaterThanOrEqual(3);
    expect(dates).toEqual([...dates].sort());
    expect(analytics.dailyTrends.reduce((s, d) => s + d.expenseMinor, 0)).toBe(
      80000,
    );

    expect(analytics.weeklyTrends.length).toBeGreaterThanOrEqual(3);
    expect(analytics.weeklyTrends.reduce((s, w) => s + w.expenseMinor, 0)).toBe(
      80000,
    );
  });

  it('T1-F16-05: Budgets screen, SVG chart components exist, and package uses react-native-svg', () => {
    const { missingRoutes, missingComponents } =
      checkContractedAppRoutesAndComponents();
    expect(missingRoutes).not.toContain('apps/expense-tracker/app/(tabs)/budgets.tsx');
    expect(missingComponents).not.toContain('BudgetCard');
    expect(missingComponents).not.toContain('DonutChart');
    expect(missingComponents).not.toContain('TrendBarChart');

    const pkg = JSON.parse(
      fs.readFileSync(
        path.join(REPO_ROOT, 'apps/expense-tracker/package.json'),
        'utf8',
      ),
    ) as { dependencies?: Record<string, string> };
    expect(pkg.dependencies?.['react-native-svg']).toBeDefined();
  });
});
