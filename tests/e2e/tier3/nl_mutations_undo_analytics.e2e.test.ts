import {
  assertAccountingInvariants,
  buildBudgetInput,
  expectRejectsOrFails,
  findAccountByName,
  findCategoryByName,
  getBalanceForAccount,
  normalizeAccount,
  normalizeBudget,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCommitResult,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 3 — NL Mutations (Edit/Delete) × 5s Undo × Balances & Analytics', () => {
  it('T3-08: NL edit (last & by_description) + 5s Undo accurately reverts and recalculates balances & budgets', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-15T06:00:00.000Z',
    });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const cash = findAccountByName(accounts, 'Cash');
    const card = findAccountByName(accounts, /credit card/i);
    const categories = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const food = findCategoryByName(categories, /food/i);
    const transport = findCategoryByName(categories, /transport/i);

    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 200000 });
    await app.controller.accounts.update(cash.id, { openingBalanceMinor: 200000 });

    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: '2026-06', limitMinor: 100000 }),
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: transport.id, yearMonth: '2026-06', limitMinor: 100000 }),
    );

    const c1 = normalizeCaptureResult(
      await app.controller.captureText('400 chai via UPI', '2026-06-15'),
    );
    await app.controller.commitDrafts(
      c1.rawDrafts.map((d) => ({ ...d, categoryId: food.id, accountId: upi.id })),
    );
    const c2 = normalizeCaptureResult(
      await app.controller.captureText('300 uber via cash', '2026-06-15'),
    );
    await app.controller.commitDrafts(
      c2.rawDrafts.map((d) => ({ ...d, categoryId: transport.id, accountId: cash.id })),
    );

    // Edit last (uber 300 -> 950)
    const edit1 = normalizeCaptureResult(
      await app.controller.captureText('Change last entry to 950', '2026-06-15'),
    );
    const applied1 = normalizeCommitResult(
      await app.controller.applyEditProposal(edit1.rawEditProposals[0]),
    );
    expect(typeof applied1.undoToken).toBe('string');
    expect((applied1.undoToken ?? '').length).toBeGreaterThan(0);
    expect(
      (await app.controller.budgets.listForMonth('2026-06'))
        .map(normalizeBudget)
        .find((b) => b.categoryId === transport.id)?.status,
    ).toBe('warning');
    expect(
      getBalanceForAccount(
        normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
        cash.id,
      ),
    ).toBe(105000);

    // Undo within 5s
    app.clock.advanceMs(2000);
    await app.controller.undoLastCommit(applied1.undoToken!);
    expect(
      getBalanceForAccount(
        normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
        cash.id,
      ),
    ).toBe(170000);
    expect(
      (await app.controller.budgets.listForMonth('2026-06'))
        .map(normalizeBudget)
        .find((b) => b.categoryId === transport.id)?.status,
    ).toBe('safe');

    // Edit chai by description -> 850 on Credit Card
    const edit2 = normalizeCaptureResult(
      await app.controller.captureText(
        'Edit chai to 850 and move to credit card',
        '2026-06-15',
      ),
    );
    await app.controller.applyEditProposal(edit2.rawEditProposals[0]);

    const finalBalances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(finalBalances, upi.id)).toBe(200000);
    expect(getBalanceForAccount(finalBalances, card.id)).toBe(-85000);
    expect(
      (await app.controller.budgets.listForMonth('2026-06'))
        .map(normalizeBudget)
        .find((b) => b.categoryId === food.id)?.status,
    ).toBe('warning');
    await assertAccountingInvariants(app.controller, '2026-06');
  });

  it('T3-09: NL delete (last & by_description) + 5s Undo reverts balances and analytics cleanly', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-15T06:00:00.000Z',
    });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');
    const bank = findAccountByName(accounts, /bank/i);
    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 500000 });
    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 500000 });

    const c1 = normalizeCaptureResult(
      await app.controller.captureText('600 lunch via UPI', '2026-06-15'),
    );
    await app.controller.commitDrafts(c1.rawDrafts);
    const c2 = normalizeCaptureResult(
      await app.controller.captureText('1200 flight bus via bank', '2026-06-15'),
    );
    await app.controller.commitDrafts(c2.rawDrafts);

    const delLast = normalizeCaptureResult(
      await app.controller.captureText('Delete last transaction', '2026-06-15'),
    );
    const appliedDel = normalizeCommitResult(
      await app.controller.applyDeleteProposal(delLast.rawDeleteProposals[0]),
    );
    expect(typeof appliedDel.undoToken).toBe('string');
    expect((appliedDel.undoToken ?? '').length).toBeGreaterThan(0);
    expect(await app.controller.transactions.list()).toHaveLength(1);
    expect(
      getBalanceForAccount(
        normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
        bank.id,
      ),
    ).toBe(500000);
    expect(
      normalizeMonthlyAnalytics(
        await app.controller.budgets.getMonthlyAnalytics('2026-06'),
      ).expenseMinor,
    ).toBe(60000);

    // Undo delete within 5s
    app.clock.advanceMs(3000);
    await app.controller.undoLastCommit(appliedDel.undoToken!);
    expect(await app.controller.transactions.list()).toHaveLength(2);
    expect(
      getBalanceForAccount(
        normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
        bank.id,
      ),
    ).toBe(380000);
    expect(
      normalizeMonthlyAnalytics(
        await app.controller.budgets.getMonthlyAnalytics('2026-06'),
      ).expenseMinor,
    ).toBe(180000);

    // Delete lunch by description without undo
    const delLunch = normalizeCaptureResult(
      await app.controller.captureText('Delete lunch', '2026-06-15'),
    );
    await app.controller.applyDeleteProposal(delLunch.rawDeleteProposals[0]);

    const remaining = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );
    expect(remaining).toHaveLength(1);
    expect(
      getBalanceForAccount(
        normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
        upi.id,
      ),
    ).toBe(500000);
    await assertAccountingInvariants(app.controller, '2026-06');
  });

  it('T3-10: multi-item batch Undo atomicity at 4900ms, token reuse rejection, and expiry at 5001ms', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-15T06:00:00.000Z',
    });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 500000 });

    const capA = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 100 tea, 200 snacks, 300 cab via UPI',
        '2026-06-15',
      ),
    );
    expect(capA.rawDrafts).toHaveLength(3);
    const commitA = normalizeCommitResult(
      await app.controller.commitDrafts(capA.rawDrafts),
    );
    expect(typeof commitA.undoToken).toBe('string');
    expect((commitA.undoToken ?? '').length).toBeGreaterThan(0);

    app.clock.advanceMs(4900);
    await app.controller.undoLastCommit(commitA.undoToken!);
    expect(await app.controller.transactions.list()).toHaveLength(0);
    expect(
      getBalanceForAccount(
        normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
        upi.id,
      ),
    ).toBe(500000);

    // Token reuse rejected
    await expectRejectsOrFails(() =>
      app.controller.undoLastCommit(commitA.undoToken!),
    );

    // Second commit expires after 5001ms
    const capB = normalizeCaptureResult(
      await app.controller.captureText('Paid 150 coffee via UPI', '2026-06-15'),
    );
    const commitB = normalizeCommitResult(
      await app.controller.commitDrafts(capB.rawDrafts),
    );
    expect(typeof commitB.undoToken).toBe('string');
    expect((commitB.undoToken ?? '').length).toBeGreaterThan(0);
    app.clock.advanceMs(5001);
    await expectRejectsOrFails(() =>
      app.controller.undoLastCommit(commitB.undoToken!),
    );
    expect(await app.controller.transactions.list()).toHaveLength(1);
  });
});
