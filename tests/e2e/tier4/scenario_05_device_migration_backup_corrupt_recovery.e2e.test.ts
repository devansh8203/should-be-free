import {
  assertAccountingInvariants,
  buildAccountInput,
  buildBudgetInput,
  buildCategoryInput,
  buildRecurringInput,
  buildTransactionInput,
  expectRejectsOrFails,
  findAccountByName,
  findCategoryByName,
  normalizeAccount,
  normalizeBackupValidation,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCsvString,
  normalizeJsonBackupString,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeNetWorth,
  normalizeSettings,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 4 — Scenario S4-05: Device Migration (Android A -> iPhone B) & Corrupt Restore Recovery', () => {
  it('S4-05: defends Phone B against corrupt/tampered backups via atomic rollback, then achieves 100% lossless migration parity', async () => {
    // Phone A (file-backed SQLite A)
    const phoneA = await createTestApp({
      storage: 'temp-file',
      now: '2026-06-15T06:00:00.000Z',
    });
    const bankA = findAccountByName(
      (await phoneA.controller.accounts.list()).map(normalizeAccount),
      /bank/i,
    );
    const upiA = findAccountByName(
      (await phoneA.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    await phoneA.controller.accounts.update(bankA.id, { openingBalanceMinor: 8000000 });

    const petCare = normalizeCategory(
      await phoneA.controller.categories.create(
        buildCategoryInput({ name: 'Pet Care', type: 'expense', keywords: ['vet', 'kibble'] }),
      ),
    );
    const sideHustle = normalizeCategory(
      await phoneA.controller.categories.create(
        buildCategoryInput({ name: 'Side Hustle', type: 'income', keywords: ['freelance'] }),
      ),
    );
    const oldSbi = normalizeAccount(
      await phoneA.controller.accounts.create(
        buildAccountInput({ name: 'Old SBI', type: 'bank', openingBalanceMinor: 100000 }),
      ),
    );
    await phoneA.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 25000,
        description: 'Legacy fee',
        accountId: oldSbi.id,
        categoryId: petCare.id,
        occurredDate: '2026-05-10',
      }),
    );
    await phoneA.controller.accounts.archive(oldSbi.id);

    await phoneA.controller.recurring.create(
      buildRecurringInput({
        type: 'expense',
        amountMinor: 1800000,
        description: 'Rent',
        accountId: bankA.id,
        categoryId: petCare.id,
        frequency: 'monthly',
        startDate: '2026-05-01',
      }),
    );
    await phoneA.controller.recurring.materializeDue('2026-06-15');

    await phoneA.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: petCare.id, yearMonth: 'DEFAULT', limitMinor: 500000 }),
    );
    await phoneA.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: petCare.id, yearMonth: '2026-06', limitMinor: 750000 }),
    );

    // Multi-currency + NL edited provenance
    await phoneA.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 1500,
        currency: 'USD',
        exchangeRate: 84,
        baseAmountMinor: 126000,
        description: 'USD plugin',
        accountId: upiA.id,
        categoryId: petCare.id,
        occurredDate: '2026-06-05',
      }),
    );
    await phoneA.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 2200,
        currency: 'JPY',
        exchangeRate: 0.55,
        baseAmountMinor: 121000,
        description: 'JPY pet toy',
        accountId: upiA.id,
        categoryId: petCare.id,
        occurredDate: '2026-06-06',
      }),
    );
    await phoneA.controller.transactions.create(
      buildTransactionInput({
        type: 'income',
        amountMinor: 3000000,
        description: 'Freelance sprint',
        accountId: bankA.id,
        categoryId: sideHustle.id,
        occurredDate: '2026-06-08',
      }),
    );
    const nlCap = normalizeCaptureResult(
      await phoneA.controller.captureText('Paid 600 for vet via UPI', '2026-06-12'),
    );
    await phoneA.controller.commitDrafts(nlCap.rawDrafts);
    const editCap = normalizeCaptureResult(
      await phoneA.controller.captureText('change last expense to 650', '2026-06-12'),
    );
    await phoneA.controller.applyEditProposal(editCap.rawEditProposals[0]);

    await phoneA.controller.settings.setTheme('dark');
    await phoneA.controller.settings.setAiProfile('smart');

    const backupJsonA = normalizeJsonBackupString(
      await phoneA.controller.portability.exportJsonBackup(),
    );
    const csvA = normalizeCsvString(await phoneA.controller.portability.exportCsv());

    // Phone B (file-backed SQLite B with 2 local starter entries & 1 local budget)
    const phoneB = await createTestApp({
      storage: 'temp-file',
      now: '2026-06-15T06:00:00.000Z',
    });
    const upiB = findAccountByName(
      (await phoneB.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const foodB = findCategoryByName(
      (await phoneB.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    await phoneB.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 10000,
        description: 'Phone B starter 1',
        accountId: upiB.id,
        categoryId: foodB.id,
        occurredDate: '2026-06-14',
      }),
    );
    await phoneB.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 20000,
        description: 'Phone B starter 2',
        accountId: upiB.id,
        categoryId: foodB.id,
        occurredDate: '2026-06-15',
      }),
    );
    await phoneB.controller.budgets.setBudget(
      buildBudgetInput({ categoryId: foodB.id, yearMonth: '2026-06', limitMinor: 300000 }),
    );

    // Corrupt restore defenses on Phone B
    const tampered = backupJsonA.replace('126000', '126001');
    expect(tampered).not.toBe(backupJsonA);

    const parsedBackupA = JSON.parse(backupJsonA) as Record<string, unknown>;
    const hasDataWrapper =
      parsedBackupA.data !== null &&
      typeof parsedBackupA.data === 'object' &&
      !Array.isArray(parsedBackupA.data);
    const dataContainer = (
      hasDataWrapper ? parsedBackupA.data : parsedBackupA
    ) as Record<string, unknown>;
    const exportedTxs = dataContainer.transactions as Array<
      Record<string, unknown>
    >;
    expect(Array.isArray(exportedTxs)).toBe(true);
    expect(exportedTxs.length).toBeGreaterThanOrEqual(1);

    const clonedZeroTx: Record<string, unknown> = { ...exportedTxs[0] };
    let mutatedAmountKey = false;
    for (const key of [
      'amountMinor',
      'amount_minor',
      'baseAmountMinor',
      'base_amount_minor',
    ]) {
      if (key in clonedZeroTx) {
        clonedZeroTx[key] = 0;
        mutatedAmountKey = true;
      }
    }
    expect(mutatedAmountKey).toBe(true);
    const zeroAmountPayload = JSON.stringify(
      hasDataWrapper
        ? {
            ...parsedBackupA,
            data: { ...dataContainer, transactions: [clonedZeroTx] },
          }
        : {
            ...parsedBackupA,
            transactions: [clonedZeroTx],
          },
    );

    for (const badPayload of ['{corrupt', tampered, zeroAmountPayload]) {
      expect(
        normalizeBackupValidation(
          await phoneB.controller.portability.validateBackup(badPayload),
        ).valid,
      ).toBe(false);
      await expectRejectsOrFails(() =>
        phoneB.controller.portability.restoreJsonBackup(badPayload),
      );
      expect(await phoneB.controller.transactions.list()).toHaveLength(2);
      expect(await phoneB.controller.budgets.listForMonth('2026-06')).toHaveLength(1);
    }

    // Valid restore on Phone B
    const validation = normalizeBackupValidation(
      await phoneB.controller.portability.validateBackup(backupJsonA),
    );
    expect(validation.valid).toBe(true);
    await phoneB.controller.portability.restoreJsonBackup(backupJsonA);

    // 100% cross-device parity verification
    expect(normalizeNetWorth(await phoneB.controller.accounts.getNetWorth())).toBe(
      normalizeNetWorth(await phoneA.controller.accounts.getNetWorth()),
    );
    expect(
      normalizeLiveBalances(await phoneB.controller.accounts.getLiveBalances()),
    ).toEqual(
      normalizeLiveBalances(await phoneA.controller.accounts.getLiveBalances()),
    );
    expect((await phoneB.controller.accounts.list(true)).length).toBe(
      (await phoneA.controller.accounts.list(true)).length,
    );
    expect((await phoneB.controller.categories.list(undefined, true)).length).toBe(
      (await phoneA.controller.categories.list(undefined, true)).length,
    );
    expect((await phoneB.controller.recurring.list()).length).toBe(
      (await phoneA.controller.recurring.list()).length,
    );
    expect(
      normalizeMonthlyAnalytics(
        await phoneB.controller.budgets.getMonthlyAnalytics('2026-06'),
      ).expenseMinor,
    ).toBe(
      normalizeMonthlyAnalytics(
        await phoneA.controller.budgets.getMonthlyAnalytics('2026-06'),
      ).expenseMinor,
    );
    expect(normalizeSettings(await phoneB.controller.settings.getAll()).theme).toBe('dark');

    const csvB = normalizeCsvString(await phoneB.controller.portability.exportCsv());
    expect(parseRfc4180Csv(csvB).rows.length).toBe(parseRfc4180Csv(csvA).rows.length);
    await assertAccountingInvariants(phoneB.controller, '2026-06');
  });
});
