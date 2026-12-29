import {
  assertAccountingInvariants,
  buildBudgetInput,
  buildRecurringInput,
  expectRejectsOrFails,
  findAccountByName,
  findCategoryByName,
  normalizeAccount,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeMonthlyAnalytics,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 4 — Scenario S4-11: Multi-Session Cold-Start Restarts & WAL Durability', () => {
  it('S4-11: preserves WAL integrity, migration/recurring idempotency, cross-session NL edits, and failed-restore resilience across 4 cold restarts', async () => {
    // Session 1: 2026-06-01
    const s1 = await createTestApp({
      storage: 'temp-file',
      now: '2026-06-01T06:00:00.000Z',
    });

    const walRow = await s1.driver.getFirstAsync<{ journal_mode: string }>(
      'PRAGMA journal_mode',
    );
    const fkRow = await s1.driver.getFirstAsync<{ foreign_keys: number }>(
      'PRAGMA foreign_keys',
    );
    const uvRow = await s1.driver.getFirstAsync<{ user_version: number }>(
      'PRAGMA user_version',
    );
    expect((walRow?.journal_mode ?? '').toLowerCase()).toBe('wal');
    expect(fkRow?.foreign_keys).toBe(1);
    expect(uvRow?.user_version ?? 0).toBeGreaterThanOrEqual(1);

    const bank = findAccountByName(
      (await s1.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const food = findCategoryByName(
      (await s1.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await s1.controller.recurring.create(
      buildRecurringInput({
        type: 'expense',
        amountMinor: 2000000,
        description: 'Monthly Rent',
        accountId: bank.id,
        categoryId: food.id,
        frequency: 'monthly',
        startDate: '2026-06-01',
      }),
    );
    await s1.controller.recurring.materializeDue('2026-06-01');
    await s1.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: food.id, yearMonth: 'DEFAULT', limitMinor: 3000000 }),
    );

    for (const phrase of [
      'Paid 120 for chai via UPI',
      'Paid 350 for lunch via UPI',
      'Paid 200 for auto via cash',
    ]) {
      const cap = normalizeCaptureResult(
        await s1.controller.captureText(phrase, '2026-06-01'),
      );
      await s1.controller.commitDrafts(cap.rawDrafts);
    }
    expect(await s1.controller.transactions.list()).toHaveLength(4); // rent + 3 NL

    // Session 2: same-day relaunch -> 0 duplicate seeds, 0 duplicate recurring
    const s2 = await s1.reopen({ now: '2026-06-01T12:00:00.000Z' });
    expect(await s2.controller.accounts.list()).toHaveLength(5);
    expect(await s2.controller.categories.list()).toHaveLength(16);
    expect(await s2.controller.transactions.list()).toHaveLength(4);

    const extraCap = normalizeCaptureResult(
      await s2.controller.captureText('Paid 500 for dinner via UPI', '2026-06-01'),
    );
    await s2.controller.commitDrafts(extraCap.rawDrafts);
    expect(await s2.controller.transactions.list()).toHaveLength(5);

    // Session 3: next-month relaunch (2026-07-02) -> July rent auto-materializes once + cross-session NL edit
    const s3 = await s2.reopen({ now: '2026-07-02T06:00:00.000Z' });
    await s3.controller.recurring.materializeDue('2026-07-02');
    const rentCount = (await s3.controller.transactions.list())
      .map(normalizeTransaction)
      .filter((t) => t.description === 'Monthly Rent').length;
    expect(rentCount).toBe(2);

    const editChai = normalizeCaptureResult(
      await s3.controller.captureText('change chai to 180', '2026-07-02'),
    );
    expect(editChai.rawEditProposals.length).toBeGreaterThanOrEqual(1);
    await s3.controller.applyEditProposal(editChai.rawEditProposals[0]);
    expect(
      normalizeMonthlyAnalytics(
        await s3.controller.budgets.getMonthlyAnalytics('2026-06'),
      ).expenseMinor,
    ).toBe(2000000 + 18000 + 35000 + 20000 + 50000);

    // Session 4: failed corrupt restore + reopen + PRAGMA integrity_check === 'ok'
    const s4 = await s3.reopen({ now: '2026-07-02T10:00:00.000Z' });
    await expectRejectsOrFails(() =>
      s4.controller.portability.restoreJsonBackup('{corrupt_json_payload'),
    );

    const s4b = await s4.reopen({ now: '2026-07-02T11:00:00.000Z' });
    expect(s4b.dbPath).toBe(s1.dbPath);
    const integrity = await s4b.driver.getFirstAsync<{ integrity_check: string }>(
      'PRAGMA integrity_check',
    );
    expect((integrity?.integrity_check ?? '').toLowerCase()).toBe('ok');
    expect(await s4b.controller.transactions.list()).toHaveLength(6);

    await assertAccountingInvariants(s4b.controller, '2026-06');
    await assertAccountingInvariants(s4b.controller, '2026-07');
  });
});
